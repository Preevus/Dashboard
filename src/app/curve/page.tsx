"use client";
import { useEffect, useMemo, useState } from "react";
import { FlexLayout, FormField, FormFieldLabel, Input, StackLayout, Text } from "@salt-ds/core";
import type { EChartsOption } from "echarts";
import { EChart } from "@/components/EChart";
import { ErrorBanner, Section, PageHeader } from "@/components/ui";
import { CURVES, newYearGap, parseCurveCsv } from "@/lib/adapters/ust";
import { priceOffCurve, type CurvePoint } from "@/lib/analytics";
import { tracked } from "@/lib/client-fetch";
import { fmtDate } from "@/lib/format";
import { todayAEST } from "@/lib/freshness";

type Row = { date: string; v: Record<string, number> };
const TENORS: [string, number][] = [["1_mo", 1 / 12], ["3_mo", 0.25], ["6_mo", 0.5], ["1_yr", 1], ["2_yr", 2], ["3_yr", 3], ["5_yr", 5], ["7_yr", 7], ["10_yr", 10], ["20_yr", 20], ["30_yr", 30]];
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

  useEffect(() => {
    const y = Number(todayAEST().slice(0, 4));
    Promise.all([year(y - 1), year(y).catch((e: Error) => { if (newYearGap(todayAEST())) return [] as Row[]; throw e; })]).then(([a, b]) => setRows([...a, ...b].sort((x, z) => x.date.localeCompare(z.date))), (e: Error) => setErr(e.message));
  }, []);

  const latest = rows.at(-1);
  const marks = useMemo(() => [0, 1, 12].flatMap((m) => { const r = monthsBefore(rows, m); return r ? [r] : []; }), [rows]);
  const charts = useMemo(() => rows.length ? ({
    curve: {
      tooltip: { trigger: "axis" }, legend: { top: 0 }, grid: { left: 48, right: 16, top: 40, bottom: 32 },
      xAxis: { type: "category", data: TENORS.map(([k]) => k.replace("_", " ")) }, yAxis: { type: "value", scale: true, name: "%" },
      series: marks.map((r) => ({ name: fmtDate(r.date), type: "line" as const, data: TENORS.map(([k]) => r.v[k] ?? null) })),
    } as EChartsOption,
    spread: {
      tooltip: { trigger: "axis" }, legend: { top: 0 }, grid: { left: 48, right: 16, top: 40, bottom: 32 },
      xAxis: { type: "time" }, yAxis: { type: "value", name: "bp" },
      series: ([["10y minus 2y", "10_yr", "2_yr"], ["10y minus 3m", "10_yr", "3_mo"]] as const).map(([name, a, b]) => ({
        name, type: "line" as const, showSymbol: false, data: rows.filter((r) => a in r.v && b in r.v).map((r) => [r.date, Math.round((r.v[a] - r.v[b]) * 100)]),
      })),
    } as EChartsOption,
  }) : null, [rows, marks]);

  let price: string | null = null;
  try {
    const n = Number(years), c = Number(coupon);
    if (latest && n >= 0.5 && n <= 30 && Number.isFinite(c)) price = priceOffCurve(curveOf(latest), c, n).toFixed(4);
  } catch { price = null; }

  return (
    <StackLayout gap={3}>
      <PageHeader title="Yield curve">
        US Treasury daily par yields, straight from home.treasury.gov.
      </PageHeader>
      <ErrorBanner message={err} />
      {!rows.length && !err && <Text>Loading two years of curves</Text>}
      {charts && latest && (
        <>
          <Section title="Curve today, about a month ago and about a year ago"><EChart option={charts.curve} /></Section>
          <Section title="Spreads in basis points"><EChart option={charts.spread} /></Section>
          <Section title={`Price a bond off the ${fmtDate(latest.date)} curve`}>
            <FlexLayout gap={1} wrap align="end">
              <FormField><FormFieldLabel>Coupon % a year</FormFieldLabel><Input value={coupon} onChange={(e) => setCoupon(val(e))} /></FormField>
              <FormField><FormFieldLabel>Years (0.5 to 30)</FormFieldLabel><Input value={years} onChange={(e) => setYears(val(e))} /></FormField>
              <Text styleAs="h2">{price ? `Price ${price}` : "Enter a coupon, and a maturity from 0.5 to 30 years in half year steps"}</Text>
            </FlexLayout>
            <Text color="secondary">Semi annual coupons, per 100 face, on a coupon date. Zero rates are bootstrapped from the par curve with straight line interpolation.</Text>
          </Section>
        </>
      )}
    </StackLayout>
  );
}
