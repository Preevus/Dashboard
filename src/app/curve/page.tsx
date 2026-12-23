"use client";
import { useEffect, useMemo, useState } from "react";
import { FormField, FormFieldLabel, Input, Text } from "@salt-ds/core";
import type { EChartsOption } from "echarts";
import { EChart } from "@/components/EChart";
import { BackSwitch } from "@/components/report";
import { arrowOf, Verdict, type Stat } from "@/components/summary";
import { ErrorBanner, Section, PageHeader } from "@/components/ui";
import { CURVES, newYearGap, parseCurveCsv } from "@/lib/adapters/ust";
import { priceOffCurve, type CurvePoint } from "@/lib/analytics";
import { basisPoints, num, readChange, upDown } from "@/lib/catalog";
import { tracked } from "@/lib/client-fetch";
import { BACK_TEXT, OVER_TEXT, type Back } from "@/lib/consumer-story";
import { fmtDate } from "@/lib/format";
import { todayAEST } from "@/lib/freshness";

type Row = { date: string; v: Record<string, number> };
const TENORS: [string, number][] = [["1_mo", 1 / 12], ["3_mo", 0.25], ["6_mo", 0.5], ["1_yr", 1], ["2_yr", 2], ["3_yr", 3], ["5_yr", 5], ["7_yr", 7], ["10_yr", 10], ["20_yr", 20], ["30_yr", 30]];
const tenorName = (k: string) => { const [n, u] = k.split("_"); return `${n} ${u === "mo" ? "month" : "year"}`; };
const curveOf = (r: Row): CurvePoint[] => TENORS.filter(([k]) => k in r.v).map(([k, t]) => ({ t, y: r.v[k] }));
/** The last row on or before the latest date moved back by the given number of months. */
function monthsBefore(rows: Row[], months: number): Row | undefined {
  const end = rows.at(-1);
  if (!end) return undefined;
  const d = new Date(`${end.date}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - months);
  const cut = d.toISOString().slice(0, 10);
  return rows.findLast((r) => r.date <= cut);
}
const val = (e: unknown) => (e as { target: HTMLInputElement }).target.value;

async function year(y: number): Promise<Row[]> {
  const qs = new URLSearchParams({ path: `/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/${y}/all`, type: CURVES.nominal, field_tdr_date_value: String(y), _format: "csv" });
  const r = await tracked("ust", `Treasury curve ${y}`, "daily-treasury-rates.csv", `/api/data/ust?${qs}`);
  if (!r.ok) throw new Error(`Treasury returned HTTP ${r.status} for ${y}.`);
  return parseCurveCsv(await r.text());
}

export default function YieldCurve() {
  const [rows, setRows] = useState<Row[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [coupon, setCoupon] = useState("4");
  const [years, setYears] = useState("10");
  const [back, setBack] = useState<Back>(12);

  useEffect(() => {
    const y = Number(todayAEST().slice(0, 4));
    Promise.all([year(y - 1), year(y).catch((e: Error) => { if (newYearGap(todayAEST())) return [] as Row[]; throw e; })]).then(([a, b]) => setRows([...a, ...b].sort((x, z) => x.date.localeCompare(z.date))), (e: Error) => setErr(e.message));
  }, []);

  const latest = rows.at(-1);
  const was = useMemo(() => monthsBefore(rows, back), [rows, back]);
  const when = BACK_TEXT[back];
  const charts = useMemo(() => rows.length ? ({
    curve: {
      tooltip: { trigger: "axis", valueFormatter: (v) => (v == null ? "none" : `${num(Number(v))}%`) }, legend: { top: 0 }, grid: { left: 56, right: 16, top: 40, bottom: 32 },
      xAxis: { type: "category", data: TENORS.map(([k]) => tenorName(k)) }, yAxis: { type: "value", scale: true, axisLabel: { formatter: "{value}%" } },
      series: [rows.at(-1)!, ...(was ? [was] : [])].map((r, i) => ({ name: `${i ? when.replace(/^./, (c) => c.toUpperCase()) : "Latest"}, ${fmtDate(r.date)}`, type: "line" as const, symbolSize: 8, lineStyle: i ? { type: "dashed" as const, width: 2 } : { width: 3.5 }, data: TENORS.map(([k]) => r.v[k] ?? null) })),
    } as EChartsOption,
    spread: {
      tooltip: { trigger: "axis", valueFormatter: (v) => `${num(Number(v), 0)} basis points` }, legend: { top: 0 }, grid: { left: 56, right: 16, top: 56, bottom: 32 },
      xAxis: { type: "time" }, yAxis: { type: "value", name: "basis points", nameTextStyle: { align: "left" } },
      series: ([["10 year less 2 year", "10_yr", "2_yr"], ["10 year less 3 month", "10_yr", "3_mo"]] as const).map(([name, a, b], i) => ({
        name, type: "line" as const, showSymbol: false, data: rows.filter((r) => a in r.v && b in r.v).map((r) => [r.date, Math.round((r.v[a] - r.v[b]) * 100)]),
        ...(i ? {} : { markLine: { silent: true, symbol: "none", lineStyle: { color: "#b4232a", width: 2 }, label: { position: "insideStartBottom" as const, formatter: "Below this line the curve is inverted", color: "#b4232a" }, data: [{ yAxis: 0 }] } }),
      })),
    } as EChartsOption,
  }) : null, [rows, was, when]);

  const gap = (r: Row | undefined, b: string) => (r && "10_yr" in r.v && b in r.v ? r.v["10_yr"] - r.v[b] : null);
  const g2 = gap(latest, "2_yr"), g3 = gap(latest, "3_mo"), g2was = gap(was, "2_yr"), under = [g2, g3].filter((x) => x !== null && x < 0).length;
  const shift = g2 !== null && g2was !== null ? g2 - g2was : null;
  const stats: Stat[] = latest ? ["3_mo", "2_yr", "10_yr", "30_yr"].flatMap((k) => { const v = latest.v[k], b = was?.v[k]; if (v === undefined) return []; const d = b === undefined ? null : v - b; return [{ label: `${tenorName(k)} yield`, value: `${num(v)}%`, ...(d === null ? {} : { note: `${upDown(d, basisPoints(d))} ${OVER_TEXT[back]}`, move: readChange("rate", d), arrow: arrowOf(Number(d.toFixed(2))) }) }]; }) : [];

  let price: number | null = null;
  try {
    const n = Number(years), c = Number(coupon);
    if (latest && n >= 0.5 && n <= 30 && coupon.trim() && c >= 0) price = priceOffCurve(curveOf(latest), c, n);
  } catch { price = null; }

  return (
    <div className="health">
      <PageHeader title="Yield curve">What the US government pays to borrow for each length of time, straight from the US Treasury.</PageHeader>
      <ErrorBanner message={err} />
      {!rows.length && !err && <Text role="status">Loading two years of curves</Text>}
      {charts && latest && (
        <>
          <Verdict label="Yield curve summary" side={<BackSwitch back={back} onBack={setBack} />} stats={stats} title={<>
            <span>The curve is <em className={under === 2 ? "weak" : under ? "mid" : "good"}>{under === 2 ? "inverted" : under ? "partly inverted" : "sloping up as normal"}</em>{shift === null ? "" : <> and <em className="mid">{shift >= 0.1 ? "getting steeper" : shift <= -0.1 ? "getting flatter" : "holding its shape"}</em></>}. </span>
          </>}>
            <p className="verdict-text">{g2 !== null && <>The 10 year pays {basisPoints(g2)} {g2 >= 0 ? "more" : "less"} than the 2 year{g2was !== null && `, against ${basisPoints(g2was)} ${g2was >= 0 ? "more" : "less"} ${when}`}. </>}{under ? "Short loans paying more than long ones has often come before a US recession." : "Lenders are paid more for lending longer, which is the usual state."}</p>
          </Verdict>
          <Section title={`The curve now and ${when}`}><EChart option={charts.curve} /></Section>
          <Section title="How far long yields sit above short ones"><EChart option={charts.spread} /><Text color="secondary">The long yield less the short yield, in basis points, over two years. An inverted curve has a gap below zero.</Text></Section>
          <Section title="Every length, now and before">
            <div className="table-wrap" tabIndex={0}><table className="data-table">
              <thead><tr><th>Length</th><th className="num">Now</th><th className="num">{when.replace(/^./, (c) => c.toUpperCase())}</th><th>Change {OVER_TEXT[back]}</th></tr></thead>
              <tbody>{TENORS.filter(([k]) => k in latest.v).map(([k]) => { const b = was?.v[k], d = b === undefined ? null : latest.v[k] - b; return <tr key={k}><th scope="row">{tenorName(k)}</th><td className="num"><strong>{num(latest.v[k])}%</strong></td><td className="num">{b === undefined ? "No figure" : `${num(b)}%`}</td><td>{d !== null && <span className={`move ${readChange("rate", d)}`}>{upDown(d, basisPoints(d))}</span>}</td></tr>; })}</tbody>
            </table></div>
            <Text color="secondary">Yields at {fmtDate(latest.date)}. Red marks a rise, because existing bonds lose value when yields go up.</Text>
          </Section>
          <Section title="What would a bond be worth today?">
            <div className="form-row">
              <FormField><FormFieldLabel>Coupon % a year</FormFieldLabel><Input value={coupon} onChange={(e) => setCoupon(val(e))} /></FormField>
              <FormField><FormFieldLabel>Years left (0.5 to 30)</FormFieldLabel><Input value={years} onChange={(e) => setYears(val(e))} /></FormField>
            </div>
            <div className="answer" role="status">{price !== null ? <><b>{num(price, 2)}</b><span>for each 100 of face value. {Math.abs(price - 100) < 0.005 ? "That is face value." : price > 100 ? "Above face value, because its coupon beats today's yields." : "Below face value, because its coupon is lower than today's yields."}</span></> : <span>Enter a coupon of 0 or more, and years from 0.5 to 30 in half year steps.</span>}</div>
            <Text color="secondary">Assumes coupons twice a year and a sale on a coupon date. Uses the {fmtDate(latest.date)} curve, with straight lines between the published lengths.</Text>
          </Section>
        </>
      )}
    </div>
  );
}
