"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button, Text } from "@salt-ds/core";
import type { EChartsOption } from "echarts";
import { EChart } from "@/components/EChart";
import { Verdict, type Stat } from "@/components/summary";
import { ErrorBanner, PageHeader, Section, VerifyPill } from "@/components/ui";
import { monthsAgo, num } from "@/lib/catalog";
import { proxyFetch } from "@/lib/client-fetch";
import { fmtDate } from "@/lib/format";
import { todayAEST } from "@/lib/freshness";
import { CURRENCIES, REPORT, above, checkRate, currency, euroPath, imfRows, outlookPath, pairView, pppOf, ratesPath, imfBook, standing, type Books, type PairView, type Row, type Stand } from "@/lib/imf";
import { defaultStore as storage } from "@/lib/quota";
import { EURO, OUTLOOK, SAVED_ON } from "@/lib/imf-saved";
import type { Point, Series } from "@/lib/series";
import type { Check } from "@/lib/verify";

type Pair = [string, string];
interface Loaded { views: (PairView | null)[]; checks: (Check | null)[]; outlook: Row[]; year: number; failed: string[]; ecbDown: boolean; savedOn: string | null }
const TONE: Record<Stand, string> = { expensive: "worse", cheap: "better", near: "mid" }, WORD: Record<Stand, string> = { expensive: "expensive", cheap: "cheap", near: "close to fair value" };
const the = (name: string) => `the ${name.replace(/^Euro$/, "euro")}`, cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const side = (g: number) => `${num(Math.abs(g), 1)}% ${g >= 0 ? "above" : "below"}`;
const names = (a: string[]) => a.join(", ");

/** Fills the page as soon as each pair has a rate. The ECB can take most of a minute, so where the RBA has the pair it only supplies the check, later. */
async function load(pairs: Pair[], onReady: (l: Loaded) => void): Promise<void> {
  const cs = [...new Set(pairs.flat())].map(currency), day = todayAEST(), year = Number(day.slice(0, 4)), failed: string[] = [], late: string[] = [], spare: string[] = [], saved: string[] = [], books: Books = {};
  const attempt = async <T,>(what: string, run: () => Promise<T>, into = failed): Promise<T | null> => { try { return await run(); } catch (e) { into.push(`${what}: ${(e as Error).message}`); return null; } };
  // The outlook covers every currency at once, so one saved copy serves any pair if the IMF stops answering.
  const kept = (what: string, path: string, copy: typeof OUTLOOK, into = failed) => attempt(what, async () => {
    const at = `frd.imf.${path}`;
    try {
      const text = await proxyFetch<string>("imf", { path }), rows = imfRows(text);
      if (!rows.length) throw new Error("the reply was empty.");
      storage.set(at, JSON.stringify({ day, text }));
      return rows;
    } catch (e) {
      try { const old = JSON.parse(storage.get(at) ?? "") as { day: string; text: string }, rows = imfRows(old.text); saved.push(old.day); return rows; } catch { /* nothing saved in this browser */ }
      if (!copy.some((r) => r[2] === String(year))) throw e;
      saved.push(SAVED_ON);
      return copy.map(([country, indicator, period, value]) => ({ country, indicator, period, value }));
    }
  }, into);
  const imf = (path: string) => async () => imfRows(await proxyFetch<unknown>("imf", { path }));
  // The day makes each address new, so a stored copy never hides a newer rate.
  const book = async (name: "RBA" | "ECB", home: string, codes: string[], ref: (c: string) => string) => {
    const got = await Promise.all(codes.filter((c) => c !== home).map(async (c) => [c, await attempt(`${c} rate from the ${name}`, async () => (await proxyFetch<Series>(name.toLowerCase(), { series: ref(c), day })).points, name === "ECB" ? late : failed)] as const));
    books[name] = Object.fromEntries([[home, null], ...got.filter(([, p]) => p)]);
  };
  const atRba = (p: Pair) => p.every((c) => currency(c).rba), fromRba = [...new Set(pairs.filter(atRba).flat())];
  const ecb = book("ECB", "EUR", cs.map((c) => c.code), (c) => `ecb:EXR/D.${c}.EUR.SP00.A`);
  const [outlook, euro] = await Promise.all([
    kept("IMF economic outlook", outlookPath(CURRENCIES, year), OUTLOOK),
    kept("IMF euro area output", euroPath(year), EURO, cs.some((c) => c.code === "EUR") ? failed : spare),
    attempt("IMF monthly rates", imf(ratesPath(cs, `${year - 3}-01`)), spare).then((r) => { if (r) books.IMF = imfBook(r); }),
    fromRba.length ? book("RBA", "AUD", fromRba, (c) => `rba:F11.1/${currency(c).rba}`) : null,
  ]);
  const ppp = Object.fromEntries(cs.map((c) => [c.code, pppOf(c, year, outlook ?? [], euro ?? [])]));
  const build = (done: boolean): Loaded => {
    const views = pairs.map(([b, q]) => pairView(currency(b), currency(q), books, ppp));
    return { year, failed: [...failed, ...(done && views.includes(null) ? spare : [])], savedOn: saved.sort()[0] ?? null, ecbDown: done && late.length > 0, outlook: outlook ?? [], views, checks: views.map((v) => (v && done ? checkRate(v, books) : null)) };
  };
  onReady(build(false));
  await ecb;
  onReady(build(true));
}

function PairCard({ v, year }: { v: PairView; year: number }) {
  const { base, quote, rate, staff, ppp } = v, fmt = (n: number) => num(n, quote.digits === 0 && n < 100 ? 4 : rate.value < 0.1 ? 6 : quote.digits);
  const main = staff?.mid ?? ppp, gap = main ? above(rate.value, main) : null, inside = !!staff && rate.value >= staff.low && rate.value <= staff.high, is = gap === null ? null : standing(gap, inside), move = v.yearAgo ? above(rate.value, v.yearAgo.value) : null;
  const stats: Stat[] = [
    { label: "Rate now", value: fmt(rate.value), note: `${v.source === "IMF" ? `average for ${fmtDate(rate.date).slice(2)}` : fmtDate(rate.date)}${move === null ? "" : `, ${move >= 0 ? "up" : "down"} ${num(Math.abs(move), 1)}% in a year`}` },
    { label: "IMF staff fair value", value: staff ? fmt(staff.mid) : "Not given", note: staff ? `range ${fmt(staff.low)} to ${fmt(staff.high)}` : `The IMF does not assess ${names([base, quote].filter((c) => c.gap === undefined).map((c) => the(c.name)))}` },
    { label: "IMF purchasing power rate", value: ppp ? fmt(ppp) : "Not loaded", note: ppp ? `rate now is ${side(above(rate.value, ppp))}` : undefined },
  ];
  const chart = useMemo<EChartsOption>(() => {
    const from = monthsAgo(v.points, 36)?.date ?? "", pts = v.points.filter((p) => p.date >= from), start = pts[0].date, end = pts.at(-1)!.date;
    const flat = (name: string, y: number, type: "dashed" | "dotted") => ({ name, type: "line" as const, showSymbol: false, lineStyle: { type, width: 2 }, data: [[start, y], [end, y]] });
    return {
      tooltip: { trigger: "axis", valueFormatter: (x) => num(Number(x), rate.value < 0.1 ? 6 : quote.digits || 0) }, legend: { top: 0, type: "plain" }, grid: { left: 64, right: 16, top: 56, bottom: 32 },
      xAxis: { type: "time" }, yAxis: { type: "value", scale: true },
      series: [{ name: "Rate", type: "line", showSymbol: false, data: pts.map((p) => [p.date, p.value]) }, ...(staff ? [flat("Staff fair value", staff.mid, "dashed")] : []), ...(ppp ? [flat("Purchasing power", ppp, "dotted")] : [])],
    };
  }, [v]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="stack-16">
      <Verdict label={`${base.code}/${quote.code} valuation`} stats={stats} title={is && gap !== null && main ? <>
        <span>{cap(the(base.name))} looks <em className={TONE[is]}>{WORD[is]}</em> against {the(quote.name)}. </span>
        <span>It is <em className={TONE[is]}>{side(gap)}</em> the {staff ? "IMF staff fair value" : "purchasing power rate"} of {fmt(main)}.</span>
      </> : <span>One {base.name} buys {fmt(rate.value)} {quote.code}. No IMF value could be worked out.</span>}>
        <p className="verdict-text">{staff ? (inside ? "Today's rate is inside the IMF's own range, so the gap may not be real." : `Today's rate is outside the IMF's own range${ppp && Math.sign(above(rate.value, ppp)) !== Math.sign(gap ?? 0) ? ", but the purchasing power rate points the other way" : ""}.`) : "Purchasing power is a weaker guide. Rates can stay far from it for many years."}</p>
      </Verdict>
      <Section title={`${base.code}/${quote.code} over 3 years`}>
        <div className="chart-mid"><EChart option={chart} label={`Chart of ${base.code}/${quote.code} with its IMF fair values`} /></div>
        <Text color="secondary">{quote.code} for one {base.code}. The flat lines are the {REPORT.year} staff view and the {year} purchasing power rate.</Text>
      </Section>
    </div>
  );
}

const COLUMNS = [["NGDP_RPCH", "Growth"], ["PCPIPCH", "Inflation"], ["BCA_NGDPD", "Current account, % of GDP"]] as const;

export default function Currencies() {
  const [pairs, setPairs] = useState<Pair[]>([["AUD", "USD"], ["USD", "JPY"]]);
  const [out, setOut] = useState<Loaded | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = useRef(0), started = useRef(false);

  async function show(next: Pair[]) {
    const mine = ++run.current;
    setPairs(next); setErr(null);
    if (next.some(([a, b]) => a === b)) { setBusy(false); setOut(null); setErr("Pick two different currencies for each pair."); return; }
    setBusy(true);
    try { await load(next, (r) => { if (mine === run.current) { setOut(r); setBusy(false); } }); } catch (e) { if (mine === run.current) { setOut(null); setErr((e as Error).message); } }
    if (mine === run.current) setBusy(false);
  }
  useEffect(() => { if (!started.current) { started.current = true; void show(pairs); } });

  const set = (i: number, p: Pair) => void show(pairs.map((x, n) => (n === i ? p : x)));
  const views = out?.views.filter((v) => v !== null) ?? [], shown = [...new Set(views.flatMap((v) => [v.base, v.quote]))];
  const pick = (i: number, at: 0 | 1) => (
    <label className="field"><span>{at ? "Priced in" : `Pair ${i + 1}, currency`}</span>
      <select className="select" value={pairs[i][at]} onChange={(e) => set(i, at ? [pairs[i][0], e.target.value] : [e.target.value, pairs[i][1]])}>
        {CURRENCIES.map((c) => <option key={c.code} value={c.code}>{c.code}, {c.name}</option>)}
      </select>
    </label>
  );
  const val = (country: string, id: string, year: number) => { const r = out?.outlook.find((x) => x.country === country && x.indicator === id && x.period === String(year)); return r ? `${num(r.value, 1)}%` : "Not given"; };
  return (
    <div className="health">
      <PageHeader title="Currency value">Two currency pairs, each with today&apos;s rate and the fair rate implied by the International Monetary Fund&apos;s numbers. No key needed.</PageHeader>
      <div className="split">{pairs.map((p, i) => (
        <div className="pair-pick" key={i} role="group" aria-label={`Pair ${i + 1}`}>{pick(i, 0)}{pick(i, 1)}<Button appearance="bordered" aria-label={`Swap pair ${i + 1}`} onClick={() => set(i, [p[1], p[0]])}>Swap</Button></div>
      ))}</div>
      <ErrorBanner message={err} />
      {out && out.failed.length > 0 && <ErrorBanner message={`Some figures did not load, so they are left out. ${out.failed.join(" ")}`} />}
      {out?.savedOn && <p className="muted">The IMF is not answering right now, so its figures here are the ones saved on {fmtDate(out.savedOn)}.</p>}
      <p role="status" className="muted status-line">{busy ? "Loading rates" : ""}</p>
      {out && <div className="split" aria-busy={busy}>{out.views.map((v, i) => (v ? <PairCard key={i} v={v} year={out.year} /> : <Text key={i}>This pair could not be loaded.</Text>))}</div>}
      {out && views.length > 0 && (
        <>
          <Section title="What the IMF says about each currency">
            <div className="table-wrap" tabIndex={0}><table className="data-table stack">
              <thead><tr><th>Currency</th><th>Staff view, {REPORT.year}</th><th className="num">Gap</th><th className="num">Range</th><th>Trade and savings position</th></tr></thead>
              <tbody>{shown.map((c) => (
                <tr key={c.code}><td data-label="Currency"><strong>{c.name}</strong></td>
                  {c.gap === undefined || c.range === undefined ? <td data-label="Staff view" colSpan={4}>Not covered by the report</td> : <>
                    <td data-label="Staff view"><span className={`move ${Math.abs(c.gap) < 0.05 ? "steady" : c.gap > 0 ? "worse" : "better"}`}>{c.gap > 0 ? "Overvalued" : "Undervalued"}</span></td>
                    <td data-label="Gap" className="num">{num(Math.abs(c.gap), 1)}%</td><td data-label="Range" className="num">{num(c.gap - c.range, 1)}% to {num(c.gap + c.range, 1)}%</td><td data-label="Position">{c.view === "Broadly in line" ? "Broadly in line with fundamentals" : `${c.view} than fundamentals suggest`}</td></>}
                </tr>))}</tbody>
            </table></div>
            <Text color="secondary">Each gap is measured against all of that country&apos;s trading partners together. A minus sign means undervalued.</Text>
          </Section>
          <Section title="IMF outlook for each economy">
            <div className="table-wrap" tabIndex={0}><table className="data-table stack">
              <thead><tr><th>Economy</th>{COLUMNS.flatMap(([id, label]) => [0, 1].map((n) => <th key={id + n} className="num">{label} {out.year + n}</th>))}</tr></thead>
              <tbody>{shown.map((c) => <tr key={c.code}><td data-label="Economy"><strong>{c.area}</strong></td>{COLUMNS.flatMap(([id, label]) => [0, 1].map((n) => <td key={id + n} className="num" data-label={`${label} ${out.year + n}`}>{val(c.country, id, out.year + n)}</td>))}</tr>)}</tbody>
            </table></div>
            <Text color="secondary">IMF estimates and forecasts from its latest World Economic Outlook.</Text>
          </Section>
          <Section title="Is the current rate right?">{out.views.map((v, i) => v && <div key={i}><Text><strong>{v.base.code}/{v.quote.code}</strong></Text>{out.checks[i] ? <VerifyPill c={out.checks[i]} /> : <Text color="secondary">Rate from the {v.source}. Waiting for a second source, which can take up to a minute.</Text>}</div>)}
            {out.ecbDown && <Text color="secondary">The European Central Bank did not answer for at least one currency, so the IMF&apos;s monthly averages stand in where needed.</Text>}
            <Text color="secondary">Fair values come from the IMF alone. No second source publishes them.</Text></Section>
          <Section title="How the fair rates are worked out">
            <ul className="notes-list">
              {views.map((v) => v.staff && <li key={v.base.code + v.quote.code}><strong>{v.base.code}/{v.quote.code}.</strong> The average rate over the period the IMF assessed was {num(v.staff.average, v.staff.average < 0.1 ? 6 : 4)}. Taking off the staff gap for each currency ({v.base.code} {num(v.base.gap!, 1)}%, {v.quote.code} {num(v.quote.gap!, 1)}%) gives {num(v.staff.mid, v.staff.mid < 0.1 ? 6 : 4)}.</li>)}
              <li><strong>This is our sum, using IMF numbers.</strong> The IMF does not publish a fair rate for a single pair. Its gaps are for {REPORT.year} against all trading partners, so the pair rate is an approximation, and price rises since then are not counted.</li>
              <li><strong>Purchasing power</strong> is the rate at which the same goods would cost the same in both countries. Richer countries tend to look expensive on it.{shown.some((c) => c.code === "EUR") && " The euro figure is built from the output of its 21 members, because the IMF gives none for the euro."}</li>
              {shown.some((c) => c.code === "INR") && <li><strong>Indian rupee.</strong> The IMF assessed April 2025 to March 2026, so its average covers those months.</li>}
              {shown.some((c) => c.code === "MXN") && <li><strong>Mexican peso.</strong> The report gives minus 0.4% in its tables and plus 0.4% on its Mexico page. The tables are used here.</li>}
            </ul>
            <Text>Sources: <a href={REPORT.url} target="_blank" rel="noreferrer">IMF {REPORT.title}</a>, {REPORT.table}. <a href="https://www.imf.org/en/Publications/WEO" target="_blank" rel="noreferrer">IMF World Economic Outlook</a>. Rates from the {[...new Set(views.map((v) => ({ RBA: "Reserve Bank of Australia", ECB: "European Central Bank", IMF: "IMF" })[v.source]))].join(" and the ")}. The staff view is updated once a year. General information, not advice.</Text>
          </Section>
        </>
      )}
    </div>
  );
}
