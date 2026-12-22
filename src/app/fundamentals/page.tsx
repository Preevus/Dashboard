"use client";
import { useState } from "react";
import { Button, FormField, FormFieldLabel, Input, Text } from "@salt-ds/core";
import { useVault } from "@/components/Providers";
import { arrowOf, Empty, Verdict } from "@/components/summary";
import { onEnter, ErrorBanner, PageHeader, Section } from "@/components/ui";
import { num } from "@/lib/catalog";
import { proxyFetch, proxyPost, shareClass, tracked } from "@/lib/client-fetch";
import { fmtBig, fmtFraction } from "@/lib/format";
import { finimpulseTargets, type Targets } from "@/lib/transform";
import { guarded } from "@/lib/quota";

const plain = (v: string) => (Number.isFinite(Number(v)) && v.trim() !== "" ? num(Number(v)) : v);
/** What each figure is, its Alpha Vantage name, and what it means. */
const FIELDS: [string, string, string, (v: string) => string][] = [
  ["Market value", "MarketCapitalization", "What all its shares are worth together", (v) => fmtBig(v)],
  ["Price to earnings", "PERatio", "Years of current profit you pay for", plain],
  ["Earnings per share", "EPS", "Yearly profit for each share", plain],
  ["Dividend yield", "DividendYield", "Yearly dividends against the price", (v) => fmtFraction(v)],
  ["Profit margin", "ProfitMargin", "Profit kept from each dollar of sales", (v) => fmtFraction(v)],
];
const missing = (v: string | undefined) => !v || v === "None" || v === "-";

/** The Python function in api/yf.py. It only runs on Vercel, so a local copy of the app has no answer. */
async function yfinanceTargets(symbol: string): Promise<{ targets: Targets | null; price: number | null }> {
  const r = await tracked("yfinance", symbol, "/api/yf", `/api/yf?symbol=${encodeURIComponent(symbol)}`);
  const j = (await r.json().catch(() => null)) as { targets?: (Targets & { current?: number | null }) | null; message?: string } | null;
  if (!r.ok || !j) throw new Error(j?.message ?? `yfinance function returned HTTP ${r.status}. It only runs on the deployed site.`);
  const t = j.targets ?? null, any = t && [t.low, t.mean, t.median, t.high].some((v) => v != null);
  return { targets: any ? t : null, price: t?.current ?? null };
}

type TargetRow = { source: string; t: Targets | null; note?: string };

/** Alpha Vantage answers with a sales message both for paid endpoints and for a used up daily limit. */
const avProblem = (j: Record<string, string> | null) => {
  if (j?.["Error Message"]) return /apikey/i.test(j["Error Message"]) ? "Alpha Vantage refused the key. Check it in the Vault." : "Alpha Vantage did not recognise that request.";
  const raw = j?.Note || j?.Information;
  if (!raw) return "No overview returned for that symbol.";
  return /premium|rate limit|requests per day/i.test(raw) ? "Alpha Vantage declined this request. It needs a paid plan, or today's free limit is used up." : raw;
};

/** A line from low to high with marks on it. */
function Range({ low, high, marks, label }: { low: number; high: number; marks: { at: number; name: string; kind: "now" | "was" }[]; label: string }) {
  const lo = Math.min(low, ...marks.map((m) => m.at)), span = Math.max(high, ...marks.map((m) => m.at)) - lo || 1, x = (v: number) => ((v - lo) / span) * 100;
  return (
    <div className="range">
      <div className="meter" role="img" aria-label={label}><span className="range-fill" style={{ left: `${x(low)}%`, width: `${x(high) - x(low)}%` }} />{marks.map((m) => <span key={m.name} className={m.kind === "now" ? "meter-now plain" : "meter-was"} style={{ left: `${x(m.at)}%` }} />)}</div>
      <p className="legend"><span>Low {num(low)}</span>{marks.map((m) => <span key={m.name}><i className={`dot ${m.kind === "now" ? "blue" : "was"}`} /> {m.name} {num(m.at)}</span>)}<span>High {num(high)}</span></p>
    </div>
  );
}

export default function Fundamentals() {
  const { keys } = useVault();
  const [symbol, setSymbol] = useState("IBM");
  const [loaded, setLoaded] = useState("");
  const [targets, setTargets] = useState<TargetRow[]>([]);
  const [price, setPrice] = useState<number | null>(null);
  const [data, setData] = useState<Record<string, string> | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    const sym = symbol.trim().toUpperCase();
    setErr(null); setBusy(true); setData(null); setTargets([]); setPrice(null); setLoaded(sym);
    // One Alpha Vantage request serves the company figures and its target, because the free plan allows only 25 a day.
    const overview = keys.alphavantage ? guarded("alphavantage", () => proxyFetch<Record<string, string> | null>("alphavantage", { path: "/query", function: "OVERVIEW", symbol: sym }, keys.alphavantage)).then((j) => { if (!j?.Symbol) throw new Error(avProblem(j)); return j; }) : null;
    const jobs: [string, (() => Promise<Targets | null>) | null, string][] = [
      ["Yahoo Finance", async () => { const r = await yfinanceTargets(shareClass(sym)); setPrice(r.price); return r.targets; }, ""],
      ["FinImpulse", keys.finimpulse ? () => guarded("finimpulse", async () => finimpulseTargets(await proxyPost("finimpulse", "/v1/summary", { symbol: sym }, keys.finimpulse))) : null, "Unlock the Vault with your FinImpulse key."],
      ["Alpha Vantage, mean only", overview ? async () => { const mean = Number((await overview).AnalystTargetPrice); return mean > 0 ? { mean, median: null, low: null, high: null } : null; } : null, "Unlock the Vault with your Alpha Vantage key."],
    ];
    const rows = await Promise.all(jobs.map(async ([source, run, need]): Promise<TargetRow> => {
      if (!run) return { source, t: null, note: need };
      try { const t = await run(); return { source, t, note: t ? undefined : "No target returned." }; }
      catch (e) { return { source, t: null, note: (e as Error).message }; }
    }));
    if (overview) await overview.then(setData, (e: Error) => setErr(e.message));
    setTargets(rows); setBusy(false);
  }

  const first = targets.find((r) => r.t?.mean), t = first?.t ?? null, gap = t?.mean && price ? (t.mean / price - 1) * 100 : null;
  const others = targets.filter((r) => r.t?.mean && r !== first), agree = first && others.length ? others.every((r) => Math.abs(r.t!.mean! / t!.mean! - 1) <= 0.05) : null;
  const low52 = Number(data?.["52WeekLow"]), high52 = Number(data?.["52WeekHigh"]), name = missing(data?.Name) ? loaded : data!.Name;
  return (
    <div className="health">
      <PageHeader title="Company snapshot">What analysts think a share is worth, where its price sits in its year, and the main figures behind it.</PageHeader>
      <div className="form-row">
        <FormField><FormFieldLabel>Symbol</FormFieldLabel><Input inputProps={onEnter(load, !busy && !!symbol.trim())} value={symbol} onChange={(e) => setSymbol((e.target as HTMLInputElement).value)} /></FormField>
        <Button sentiment="accented" onClick={load} disabled={busy || !symbol.trim()}>{busy ? "Loading" : "Show company"}</Button>
      </div>
      <ErrorBanner message={err} />
      {!loaded && <Empty title="Enter a symbol to start"><p>Analyst price targets work without a key. Company figures need your Alpha Vantage key from the Vault.</p></Empty>}
      {!busy && targets.length > 0 && (
        <>
          <Verdict label={`${loaded} summary`} title={!t?.mean ? <span>No analyst target was found for {name}.</span> : gap === null ? <span>Analysts expect {name} to reach <em>{num(t.mean)}</em> on average.</span>
            : <span>Analysts expect {name} to reach <em>{num(t.mean)}</em> on average, <em className={gap >= 0 ? "good" : "weak"}>{num(Math.abs(gap), 1)}% {gap >= 0 ? "above" : "below"}</em> its price of {num(price!)}.</span>}
            stats={data ? FIELDS.filter(([, k]) => !missing(data[k])).map(([label, k, about, fmt]) => ({ label, value: fmt(data[k]), note: about, arrow: undefined })) : []}>
            {data && (!missing(data.Sector) || !missing(data.Industry)) && <p className="verdict-text">{[data.Sector, data.Industry].filter((x) => !missing(x)).map((x) => x.toLowerCase().replace(/(^|\s)\S/, (c) => c.toUpperCase())).join(", ")}</p>}
            {!data && !keys.alphavantage && <p className="verdict-text">Company figures such as market value and profit margin need your Alpha Vantage key. Unlock the Vault and load again.</p>}
          </Verdict>
          {t?.low != null && t.high != null && (
            <Section title="Range of analyst targets"><Range label={`Targets from ${num(t.low)} to ${num(t.high)}`} low={t.low} high={t.high} marks={[...(price ? [{ at: price, name: "Price now", kind: "now" as const }] : []), ...(t.mean ? [{ at: t.mean, name: "Average target", kind: "was" as const }] : [])]} />
              {price && <Text>{t.low > price ? "Even the lowest target is above today's price." : t.high < price ? "Even the highest target is below today's price." : "Today's price sits inside the range, so analysts disagree on its direction."}</Text>}
            </Section>
          )}
          {data && low52 > 0 && high52 > low52 && <Section title="Price over the past 52 weeks"><Range label={`52 week range from ${num(low52)} to ${num(high52)}`} low={low52} high={high52} marks={price ? [{ at: price, name: "Price now", kind: "now" }] : []} /></Section>}
          <Section title="Targets from each source">
            {agree !== null && <div><span className={`move ${agree ? "better" : "worse"}`}>{agree ? "Sources agree" : "Sources differ"}</span> <span className="muted">Averages are {agree ? "within" : "more than"} 5% {agree ? "of each other" : "apart"}.</span></div>}
            <div className="table-wrap" tabIndex={0}><table className="data-table stack">
              <thead><tr><th>Source</th><th className="num">Average</th><th className="num">Middle</th><th className="num">Low</th><th className="num">High</th><th>Note</th></tr></thead>
              <tbody>{targets.map((r) => <tr key={r.source}><th scope="row">{r.source}</th>{([["Average", r.t?.mean], ["Middle", r.t?.median], ["Low", r.t?.low], ["High", r.t?.high]] as const).map(([k, v]) => <td key={k} className="num" data-label={v != null ? k : undefined}>{v != null ? num(v) : ""}</td>)}<td>{r.note}</td></tr>)}</tbody>
            </table></div>
            <Text color="secondary">Targets are opinions about the next year and are often wrong. Yahoo Finance figures come through yfinance, an unofficial source, and may be delayed.</Text>
          </Section>
        </>
      )}
    </div>
  );
}
