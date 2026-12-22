"use client";
import { useState } from "react";
import { Button, FormField, FormFieldLabel, Input, Text } from "@salt-ds/core";
import { Empty, Verdict } from "@/components/summary";
import { onEnter, ErrorBanner, Section, PageHeader } from "@/components/ui";
import { dcf, impliedGrowth } from "@/lib/analytics";
import { proxyFetch, shareClass, tracked } from "@/lib/client-fetch";
import { num } from "@/lib/catalog";
import { fmtBig, fmtDate } from "@/lib/format";
import type { Series } from "@/lib/series";

const val = (e: unknown) => (e as { target: HTMLInputElement }).target.value;
const M = 1e6;
const CAPEX_TAGS = ["PaymentsToAcquirePropertyPlantAndEquipment", "PaymentsToAcquireProductiveAssets"];
/** Companies with several share classes leave out the first, so the later ones stand in. */
const SHARE_TAGS = [
  ["dei", "EntityCommonStockSharesOutstanding", "Shares as reported at"],
  ["us-gaap", "CommonStockSharesOutstanding", "All share classes together, from the balance sheet at"],
  ["us-gaap", "WeightedAverageNumberOfDilutedSharesOutstanding", "Average diluted shares for the quarter to"],
] as const;
const millions = (v: number) => fmtBig(String(v));
const fromM = (v: number) => fmtBig(String(v * M));
const VIEWS = [["growth", "Growth % a year"], ["years", "Forecast years"], ["terminalGrowth", "Growth after that %"], ["rate", "Return you want % (discount rate)"]] as const;
const FACTS = [["fcf", "Free cash flow (millions)"], ["cash", "Cash and securities (millions)"], ["debt", "Debt (millions)"], ["shares", "Shares (millions)"], ["price", "Market price per share"]] as const;
type Key = (typeof VIEWS)[number][0] | (typeof FACTS)[number][0];

async function latest(ticker: string, taxonomy: string, tag: string, freq: "A" | "Q") {
  const s = await proxyFetch<Series>("sec", { series: `sec:${ticker}/${taxonomy}/${tag}?freq=${freq}` });
  return { ...s.points.at(-1)!, units: s.units ?? "" };
}

export default function Valuation() {
  const [ticker, setTicker] = useState("AAPL");
  const [f, setF] = useState<Record<Key, string>>({ fcf: "", growth: "5", years: "5", terminalGrowth: "2.5", rate: "9", cash: "", debt: "", shares: "", price: "" });
  const [notes, setNotes] = useState<string[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState("");
  const [currency, setCurrency] = useState("USD");

  async function prefill() {
    setBusy(true); setErr(null); setNotes([]); setLoaded(""); setCurrency("USD");
    let cur = "";
    // Foreign companies can report in another currency, so amounts in different currencies are never mixed.
    const money = async (tag: string, freq: "A" | "Q") => {
      const p = await latest(t, "us-gaap", tag, freq);
      if (cur && p.units !== cur) throw new Error(`It is reported in ${p.units}, while cash flow is in ${cur}.`);
      return p;
    };
    setF((x) => ({ ...x, fcf: "", cash: "", debt: "", shares: "", price: "" }));
    const t = shareClass(ticker.trim().toUpperCase());
    const out: string[] = [];
    const attempt = async (label: string, fn: () => Promise<void>) => {
      try { await fn(); } catch (e) { out.push(`${label}: ${(e as Error).message} Enter it by hand.`); }
    };
    const put = (k: Key, v: number) => setF((x) => ({ ...x, [k]: (v / M).toFixed(0) }));
    await attempt("Free cash flow", async () => {
      const cfo = await money("NetCashProvidedByUsedInOperatingActivities", "A");
      cur = cfo.units; setCurrency(cur);
      // Companies file capital spending under either label (Newmont uses the second), so take the one for the same year.
      const found = await Promise.all(CAPEX_TAGS.map((tag) => money(tag, "A").catch(() => null)));
      const capex = found.find((x) => x?.date === cfo.date);
      if (!capex) throw new Error(`No capital spending figure was found for the year to ${fmtDate(cfo.date)}.`);
      put("fcf", cfo.value - capex.value);
      out.push(`Free cash flow is operating cash flow (${millions(cfo.value)}) less capital spending (${millions(capex.value)}) for the year to ${fmtDate(cfo.date)}.`);
    });
    await attempt("Cash", async () => {
      const p = await money("CashAndCashEquivalentsAtCarryingValue", "Q");
      let total = p.value;
      const added: string[] = [];
      // Not every company holds these. Only figures from the same balance sheet date are added.
      for (const [tag, name] of [["MarketableSecuritiesCurrent", "short term securities"], ["MarketableSecuritiesNoncurrent", "long term securities"]]) {
        const m = await money(tag, "Q").catch(() => null);
        if (m && m.date === p.date) { total += m.value; added.push(name); }
      }
      put("cash", total);
      out.push(`Cash${added.length ? ` plus ${added.join(" and ")}` : ""} as at ${fmtDate(p.date)}.${added.length ? "" : " No marketable securities were found for that date."}`);
    });
    if (cur && cur !== "USD") out.push(`${t} reports in ${cur} and its US price is in US dollars, so the price was not filled in. To compare, enter a price in ${cur}.`);
    else await attempt("Market price", async () => {
      const r = await tracked("yfinance", t, "/api/yf", `/api/yf?symbol=${encodeURIComponent(t)}`);
      const price = r.ok ? ((await r.json()) as { targets?: { current?: number } }).targets?.current : undefined;
      if (!price) throw new Error("yfinance did not return a price.");
      setF((x) => ({ ...x, price: price.toFixed(2) })); out.push("Market price is from yfinance, an unofficial source, and may be delayed.");
    });
    await attempt("Debt", async () => { const p = await money("LongTermDebt", "Q"); put("debt", p.value); out.push(`Long term debt as at ${fmtDate(p.date)}. Short term borrowings are not included.`); });
    await attempt("Shares", async () => {
      let first: unknown;
      for (const [taxonomy, tag, note] of SHARE_TAGS) {
        try {
          const p = await latest(t, taxonomy, tag, "Q");
          put("shares", p.value); out.push(`${note} ${fmtDate(p.date)}. Check companies with several share classes, and foreign companies, where one US listed share can stand for several ordinary shares.`);
          return;
        } catch (e) { first ??= e; }
      }
      throw first;
    });
    setNotes(out); setLoaded(t); setBusy(false);
  }

  let implied: number | null = null, market: number | null = null;
  let result: ReturnType<typeof dcf> | null = null, grid: { r: number; row: { g: number; v: number | null }[] }[] = [], problem: string | null = null;
  const n = (k: Key) => (f[k].trim() === "" ? NaN : Number(f[k]));
  // Say why there is no value instead of leaving the space empty.
  const noValue = !loaded || busy ? null
    : f.fcf.trim() === "" ? "Free cash flow was not found in the filings, so there is no value per share. Enter it by hand if you have it."
    : n("fcf") <= 0 ? `Free cash flow is ${n("fcf") === 0 ? "zero" : "negative"} (${f.fcf}m), so a discounted cash flow cannot value this company from it.`
    : f.shares.trim() === "" ? "The share count was not found, so there is no value per share."
    : null;
  if (f.fcf && f.shares && !(n("fcf") <= 0)) {
    const base = { fcf: n("fcf"), growth: n("growth") / 100, terminalGrowth: n("terminalGrowth") / 100, rate: n("rate") / 100, years: n("years"), cash: n("cash"), debt: n("debt"), shares: n("shares") };
    try {
      result = dcf(base);
      if (n("price") > 0 && Number.isFinite(n("price"))) { market = n("price"); implied = impliedGrowth(base, market); }
      grid = [-0.01, 0, 0.01].map((dr) => ({ r: base.rate + dr, row: [-0.01, 0, 0.01].map((dg) => {
        const g = base.terminalGrowth + dg;
        try { return { g, v: dcf({ ...base, rate: base.rate + dr, terminalGrowth: g }).perShare }; } catch { return { g, v: null }; }
      }) }));
    } catch (e) { problem = (e as Error).message; }
  }

  const field = ([k, label]: readonly [Key, string]) => <FormField key={k}><FormFieldLabel>{label}</FormFieldLabel><Input value={f[k]} onChange={(e) => { const v = val(e); setF((x) => ({ ...x, [k]: v })); }} /></FormField>;
  const gap = result && market !== null ? (result.perShare / market - 1) * 100 : null, later = result ? result.pvTerminal / (result.pvFlows + result.pvTerminal) : 0, cur = currency === "USD" ? "" : ` ${currency}`;
  return (
    <div className="health">
      <PageHeader title="What is it worth?">Adds up a company&apos;s future cash, in today&apos;s money, and compares that with its share price. Company figures come from SEC filings. The answer depends heavily on your growth and return assumptions, and is not advice.</PageHeader>
      <div className="form-row">
        <FormField><FormFieldLabel>US ticker</FormFieldLabel><Input value={ticker} onChange={(e) => setTicker(val(e))} inputProps={onEnter(prefill, !busy && !!ticker.trim())} /></FormField>
        <Button sentiment="accented" onClick={prefill} disabled={busy || !ticker.trim()}>{busy ? "Reading filings" : "Load from SEC"}</Button>
      </div>
      <ErrorBanner message={err ?? problem} />
      {!loaded && !busy && !result && <Empty title="Enter a ticker to start"><p>The company&apos;s cash flow, cash, debt and share count fill in from its latest filings, and the price from Yahoo Finance. No key is needed. You can also type every figure yourself below.</p></Empty>}
      {noValue && <Empty title="No value per share"><p>{noValue}</p></Empty>}
      {result && (
        <Verdict label="Valuation summary" title={<>
          <span>With your assumptions {loaded || "this company"} is worth <em>{num(result.perShare)}{cur}</em> a share. </span>
          {gap !== null && <span>That is <em className={gap >= 0 ? "good" : "weak"}>{num(Math.abs(gap), 0)}% {gap >= 0 ? "above" : "below"}</em> the market price of {num(market!)}. </span>}
        </>} stats={[
          ...(implied !== null ? [{ label: "Growth the price assumes", value: `${num(implied * 100, 1)}% a year`, note: `you entered ${f.growth}% for ${f.years} years` }] : []),
          { label: "Value of the company", value: fromM(result.equity), note: "after cash and debt" },
          { label: "From the years after the forecast", value: `${num(later * 100, 0)}%`, note: "of the cash value" },
        ]}>
          {market !== null && <p className="verdict-text">{implied === null ? "No growth rate between -50% and 100% a year matches the price." : implied * 100 > n("growth") ? `The market is counting on faster growth than you are. If ${num(implied * 100, 1)}% a year looks too high to you, the share looks dear.` : `The market is counting on slower growth than you are. If ${f.growth}% a year is realistic, the share looks cheap.`}</p>}
        </Verdict>
      )}
      <div className="split">
        <Section title="Your assumptions"><div className="form-row">{VIEWS.map(field)}</div><Text color="secondary">Growth is how fast free cash flow rises each year. Change any of these and the answer updates at once.</Text></Section>
        <Section title={loaded ? `Company figures for ${loaded}` : "Company figures"}>
          <div className="form-row">{FACTS.map(field)}</div>
          {notes.length > 0 && <details className="source" open={notes.some((x) => x.endsWith("Enter it by hand."))}><summary>Where these figures came from</summary>{notes.map((x) => <p key={x}>{x}</p>)}</details>}
        </Section>
      </div>
      {result && (
        <Section title="If your assumptions are a little off">
          <div className="table-wrap" tabIndex={0}><table className="data-table grid-table">
            <thead><tr><th>Return you want</th>{grid[1].row.map((c) => <th key={c.g} className="num">{(c.g * 100).toFixed(1)}% growth after</th>)}</tr></thead>
            <tbody>{grid.map((g, i) => <tr key={g.r}><th scope="row">{(g.r * 100).toFixed(1)}%</th>{g.row.map((c, j) => <td key={c.g} className={`num ${c.v === null || market === null ? "" : c.v >= market ? "above" : "below"}${i === 1 && j === 1 ? " base" : ""}`}>{c.v == null ? "n/a" : num(c.v)}</td>)}</tr>)}</tbody>
          </table></div>
          <Text color="secondary">Value per share when the return you want and the later growth each move by 1 point. {market !== null ? "Green is above the market price and red is below it. " : ""}The outlined box is your own case. Forecast cash is worth {fromM(result.pvFlows)} today and the years after it {fromM(result.pvTerminal)}.</Text>
        </Section>
      )}
    </div>
  );
}
