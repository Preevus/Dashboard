"use client";
import { useState } from "react";
import { Button, FlexLayout, FormField, FormFieldLabel, Input, StackLayout, Text } from "@salt-ds/core";
import { ErrorBanner, Section, PageHeader } from "@/components/ui";
import { dcf } from "@/lib/analytics";
import { proxyFetch } from "@/lib/client-fetch";
import type { Series } from "@/lib/series";

const val = (e: unknown) => (e as { target: HTMLInputElement }).target.value;
const M = 1e6;
const FIELDS = [
  ["fcf", "Free cash flow (millions)"], ["growth", "Growth % a year"], ["years", "Forecast years"], ["terminalGrowth", "Terminal growth %"], ["rate", "Discount rate %"],
  ["cash", "Cash (millions)"], ["debt", "Debt (millions)"], ["shares", "Shares (millions)"],
] as const;
type Key = (typeof FIELDS)[number][0];

async function latest(ticker: string, taxonomy: string, tag: string, freq: "A" | "Q") {
  const s = await proxyFetch<Series>("sec", { series: `sec:${ticker}/${taxonomy}/${tag}?freq=${freq}` });
  return s.points.at(-1)!;
}

export default function Valuation() {
  const [ticker, setTicker] = useState("AAPL");
  const [f, setF] = useState<Record<Key, string>>({ fcf: "", growth: "5", years: "5", terminalGrowth: "2.5", rate: "9", cash: "", debt: "", shares: "" });
  const [notes, setNotes] = useState<string[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState("");

  async function prefill() {
    setBusy(true); setErr(null); setNotes([]);
    setF((x) => ({ ...x, fcf: "", cash: "", debt: "", shares: "" }));
    const t = ticker.trim().toUpperCase();
    const out: string[] = [];
    const attempt = async (label: string, fn: () => Promise<void>) => {
      try { await fn(); } catch (e) { out.push(`${label}: ${(e as Error).message} Enter it by hand.`); }
    };
    const put = (k: Key, v: number) => setF((x) => ({ ...x, [k]: (v / M).toFixed(0) }));
    await attempt("Free cash flow", async () => {
      const [cfo, capex] = await Promise.all([latest(t, "us-gaap", "NetCashProvidedByUsedInOperatingActivities", "A"), latest(t, "us-gaap", "PaymentsToAcquirePropertyPlantAndEquipment", "A")]);
      if (cfo.date !== capex.date) throw new Error(`Operating cash flow (${cfo.date}) and capital spending (${capex.date}) are for different years.`);
      put("fcf", cfo.value - capex.value); out.push(`Free cash flow is operating cash flow less capital spending for the year to ${cfo.date}.`);
    });
    await attempt("Cash", async () => { const p = await latest(t, "us-gaap", "CashAndCashEquivalentsAtCarryingValue", "Q"); put("cash", p.value); out.push(`Cash as at ${p.date}. Marketable securities are not included.`); });
    await attempt("Debt", async () => { const p = await latest(t, "us-gaap", "LongTermDebt", "Q"); put("debt", p.value); out.push(`Long term debt as at ${p.date}. Short term borrowings are not included.`); });
    await attempt("Shares", async () => { const p = await latest(t, "dei", "EntityCommonStockSharesOutstanding", "Q"); put("shares", p.value); out.push(`Shares as reported at ${p.date}. Check companies with several share classes.`); });
    setNotes(out); setLoaded(t); setBusy(false);
  }

  let result: ReturnType<typeof dcf> | null = null, grid: { r: number; row: { g: number; v: number | null }[] }[] = [], problem: string | null = null;
  const n = (k: Key) => (f[k].trim() === "" ? NaN : Number(f[k]));
  if (f.fcf && f.shares) {
    const base = { fcf: n("fcf"), growth: n("growth") / 100, terminalGrowth: n("terminalGrowth") / 100, rate: n("rate") / 100, years: n("years"), cash: n("cash"), debt: n("debt"), shares: n("shares") };
    try {
      result = dcf(base);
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
      <FlexLayout gap={1} align="end">
        <FormField><FormFieldLabel>US ticker</FormFieldLabel><Input value={ticker} onChange={(e) => setTicker(val(e))} /></FormField>
        <Button sentiment="accented" onClick={prefill} disabled={busy || !ticker.trim()}>{busy ? "Reading filings" : "Load from SEC"}</Button>
      </FlexLayout>
      {notes.map((x) => <Text key={x} color="secondary">{x}</Text>)}
      <Section title={loaded ? `Inputs for ${loaded}` : "Inputs"}>
        <FlexLayout gap={1} wrap align="end">
          {FIELDS.map(([k, label]) => <FormField key={k}><FormFieldLabel>{label}</FormFieldLabel><Input value={f[k]} onChange={(e) => { const v = val(e); setF((x) => ({ ...x, [k]: v })); }} /></FormField>)}
        </FlexLayout>
      </Section>
      <ErrorBanner message={err ?? problem} />
      {result && (
        <Section title={`Value per share ${result.perShare.toFixed(2)}`}>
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
