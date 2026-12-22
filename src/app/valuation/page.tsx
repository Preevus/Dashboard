"use client";
import { useState } from "react";
import { Button, FlexLayout, FormField, FormFieldLabel, Input, StackLayout, Text } from "@salt-ds/core";
import { onEnter, ErrorBanner, Section, PageHeader } from "@/components/ui";
import { dcf, impliedGrowth } from "@/lib/analytics";
import { proxyFetch, shareClass, tracked } from "@/lib/client-fetch";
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
const millions = (v: number) => `${(v / M).toFixed(0)}m`;
const FIELDS = [
  ["fcf", "Free cash flow (millions)"], ["growth", "Growth % a year"], ["years", "Forecast years"], ["terminalGrowth", "Terminal growth %"], ["rate", "Discount rate %"],
  ["cash", "Cash and securities (millions)"], ["debt", "Debt (millions)"], ["shares", "Shares (millions)"], ["price", "Market price per share"],
] as const;
type Key = (typeof FIELDS)[number][0];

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
    setBusy(true); setErr(null); setNotes([]); setCurrency("USD");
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
      if (!capex) throw new Error(`No capital spending figure was found for the year to ${cfo.date}.`);
      put("fcf", cfo.value - capex.value);
      out.push(`Free cash flow is operating cash flow (${millions(cfo.value)}) less capital spending (${millions(capex.value)}) for the year to ${cfo.date}.`);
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
      out.push(`Cash${added.length ? ` plus ${added.join(" and ")}` : ""} as at ${p.date}.${added.length ? "" : " No marketable securities were found for that date."}`);
    });
    if (cur && cur !== "USD") out.push(`${t} reports in ${cur} and its US price is in US dollars, so the price was not filled in. To compare, enter a price in ${cur}.`);
    else await attempt("Market price", async () => {
      const r = await tracked("yfinance", t, "/api/yf", `/api/yf?symbol=${encodeURIComponent(t)}`);
      const price = r.ok ? ((await r.json()) as { targets?: { current?: number } }).targets?.current : undefined;
      if (!price) throw new Error("yfinance did not return a price.");
      setF((x) => ({ ...x, price: price.toFixed(2) })); out.push("Market price is from yfinance, an unofficial source, and may be delayed.");
    });
    await attempt("Debt", async () => { const p = await money("LongTermDebt", "Q"); put("debt", p.value); out.push(`Long term debt as at ${p.date}. Short term borrowings are not included.`); });
    await attempt("Shares", async () => {
      let first: unknown;
      for (const [taxonomy, tag, note] of SHARE_TAGS) {
        try {
          const p = await latest(t, taxonomy, tag, "Q");
          put("shares", p.value); out.push(`${note} ${p.date}. Check companies with several share classes, and foreign companies, where one US listed share can stand for several ordinary shares.`);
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

  return (
    <StackLayout gap={3}>
      <PageHeader title="Discounted cash flow">
        Starting figures come from SEC filings. Every input is editable. The result depends heavily on your growth and discount rate assumptions, and is not advice.
      </PageHeader>
      <FlexLayout gap={1} align="end" wrap>
        <FormField><FormFieldLabel>US ticker</FormFieldLabel><Input value={ticker} onChange={(e) => setTicker(val(e))} inputProps={onEnter(prefill, !busy && !!ticker.trim())} /></FormField>
        <Button sentiment="accented" onClick={prefill} disabled={busy || !ticker.trim()}>{busy ? "Reading filings" : "Load from SEC"}</Button>
      </FlexLayout>
      {notes.map((x) => <Text key={x} color="secondary">{x}</Text>)}
      <Section title={loaded ? `Inputs for ${loaded}` : "Inputs"}>
        <FlexLayout gap={1} wrap align="end">
          {FIELDS.map(([k, label]) => <FormField key={k}><FormFieldLabel>{label}</FormFieldLabel><Input value={f[k]} onChange={(e) => { const v = val(e); setF((x) => ({ ...x, [k]: v })); }} /></FormField>)}
        </FlexLayout>
      </Section>
      <ErrorBanner message={err ?? problem} />
      {noValue && <Section title="No value per share"><Text>{noValue}</Text></Section>}
      {result && (
        <Section title={`Value per share ${result.perShare.toFixed(2)}${currency === "USD" ? "" : ` ${currency}`}`}>
          {market !== null && (
            <Text>
              <strong>Market price {market.toFixed(2)}.</strong> With your inputs the model is {Math.abs((result.perShare / market - 1) * 100).toFixed(0)}% {result.perShare < market ? "below" : "above"} it.
              {implied === null ? " No growth rate between -50% and 100% a year matches the price." : ` The price matches ${(implied * 100).toFixed(1)}% free cash flow growth a year for ${f.years} years, with the same discount and terminal rates. You entered ${f.growth}%.`}
            </Text>
          )}
          <Text>Forecast cash flows {result.pvFlows.toFixed(0)}m, terminal value {result.pvTerminal.toFixed(0)}m, equity {result.equity.toFixed(0)}m (present values).</Text>
          <div className="table-wrap" tabIndex={0}><table className="data-table">
            <thead><tr><th>Discount rate / terminal growth</th>{grid[1].row.map((c) => <th key={c.g} className="num">{(c.g * 100).toFixed(1)}%</th>)}</tr></thead>
            <tbody>{grid.map((g) => <tr key={g.r}><th>{(g.r * 100).toFixed(1)}%</th>{g.row.map((c) => <td key={c.g} className="num">{c.v == null ? "n/a" : c.v.toFixed(2)}</td>)}</tr>)}</tbody>
          </table></div>
        </Section>
      )}
    </StackLayout>
  );
}
