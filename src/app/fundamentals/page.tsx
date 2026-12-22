"use client";
import { useState } from "react";
import { Button, FlexLayout, FormField, FormFieldLabel, Input, StackLayout, Text } from "@salt-ds/core";
import { fmtBig, fmtFraction } from "@/lib/format";
import { useVault } from "@/components/Providers";
import { onEnter, ErrorBanner, Section, PageHeader } from "@/components/ui";
import { proxyFetch, proxyPost, shareClass, tracked } from "@/lib/client-fetch";
import { finimpulseTargets, type Targets } from "@/lib/transform";
import { guarded } from "@/lib/quota";

const FIELDS: [string, string][] = [
  ["Name", "Name"], ["Sector", "Sector"], ["Industry", "Industry"], ["Market cap", "MarketCapitalization"], ["P/E", "PERatio"],
  ["EPS", "EPS"], ["Dividend yield", "DividendYield"], ["Profit margin", "ProfitMargin"], ["52 week high", "52WeekHigh"], ["52 week low", "52WeekLow"],
];

/** The Python function in api/yf.py. It only runs on Vercel, so a local copy of the app has no answer. */
async function yfinanceTargets(symbol: string): Promise<Targets | null> {
  const r = await tracked("yfinance", symbol, "/api/yf", `/api/yf?symbol=${encodeURIComponent(symbol)}`);
  const j = (await r.json().catch(() => null)) as { targets?: Targets | null; message?: string } | null;
  if (!r.ok || !j) throw new Error(j?.message ?? `yfinance function returned HTTP ${r.status}. It only runs on the deployed site.`);
  return j.targets ?? null;
}

type TargetRow = { source: string; t: Targets | null; note?: string };

/** Alpha Vantage answers with a sales message both for paid endpoints and for a used up daily limit. */
const avProblem = (j: Record<string, string> | null) => {
  if (j?.["Error Message"]) return /apikey/i.test(j["Error Message"]) ? "Alpha Vantage refused the key. Check it in the Vault." : "Alpha Vantage did not recognise that request.";
  const raw = j?.Note || j?.Information;
  if (!raw) return "No overview returned for that symbol.";
  return /premium|rate limit|requests per day/i.test(raw) ? "Alpha Vantage declined this request. It needs a paid plan, or today's free limit is used up." : raw;
};

export default function Fundamentals() {
  const [targets, setTargets] = useState<TargetRow[]>([]);
  const { keys } = useVault();
  const [loadingTargets, setLoadingTargets] = useState(false);
  const [symbol, setSymbol] = useState("IBM");
  const [data, setData] = useState<Record<string, string> | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [targetsFor, setTargetsFor] = useState("");

  async function load() {
    setErr(null); setBusy(true);
    try {
      if (!keys.alphavantage) throw new Error("Unlock the Vault with your free Alpha Vantage key first.");
      const j = await guarded("alphavantage", () => proxyFetch<Record<string, string> | null>("alphavantage", { path: "/query", function: "OVERVIEW", symbol: symbol.trim().toUpperCase() }, keys.alphavantage));
      if (!j?.Symbol) throw new Error(avProblem(j));
      setData(j);
    } catch (e) { setData(null); setErr((e as Error).message); }
    setBusy(false);
  }

  async function loadTargets() {
    setTargets([]);
    setLoadingTargets(true);
    const sym = symbol.trim().toUpperCase();
    setTargetsFor(sym);
    const jobs: [string, (() => Promise<Targets | null>) | null, string][] = [
      ["yfinance", () => yfinanceTargets(shareClass(sym)), ""],
      ["FinImpulse", keys.finimpulse ? () => guarded("finimpulse", async () => finimpulseTargets(await proxyPost("finimpulse", "/v1/summary", { symbol: sym }, keys.finimpulse))) : null, "Needs your FinImpulse key in the Vault."],
      ["Alpha Vantage (mean only)", keys.alphavantage ? () => guarded("alphavantage", async () => {
        const j = await proxyFetch<Record<string, string>>("alphavantage", { path: "/query", function: "OVERVIEW", symbol: sym }, keys.alphavantage);
        if (!j.Symbol) throw new Error(avProblem(j));
        const mean = Number(j.AnalystTargetPrice);
        return mean > 0 ? { mean, median: null, low: null, high: null } : null;
      }) : null, "Needs your Alpha Vantage key in the Vault."],
    ];
    setTargets(await Promise.all(jobs.map(async ([source, run, missing]) => {
      if (!run) return { source, t: null, note: missing };
      try { const t = await run(); return { source, t, note: t ? undefined : "No target returned." }; }
      catch (e) { return { source, t: null, note: (e as Error).message }; }
    })));
    setLoadingTargets(false);
  }

  return (
    <StackLayout gap={3}>
      <PageHeader title="Fundamentals" />
      <FlexLayout gap={1} align="end" wrap>
        <FormField><FormFieldLabel>Symbol</FormFieldLabel><Input inputProps={onEnter(load, !busy && !!symbol.trim())} value={symbol} onChange={(e) => setSymbol((e.target as HTMLInputElement).value)} /></FormField>
        <Button sentiment="accented" onClick={load} disabled={busy || !symbol.trim()}>Load overview</Button>
        <Button onClick={loadTargets} disabled={loadingTargets || !symbol.trim()}>Load price targets</Button>
      </FlexLayout>
      <ErrorBanner message={err} />
      {loadingTargets && <Text role="status">Loading price targets</Text>}
      {targets.length > 0 && (
        <Section title={`Analyst price targets for ${targetsFor}`}>
          <div className="table-wrap" tabIndex={0}><table className="data-table">
            <thead><tr><th>Source</th><th className="num">Low</th><th className="num">Mean</th><th className="num">Median</th><th className="num">High</th><th>Note</th></tr></thead>
            <tbody>{targets.map((r) => <tr key={r.source}><td>{r.source}</td><td className="num">{r.t?.low?.toFixed(2)}</td><td className="num">{r.t?.mean?.toFixed(2)}</td><td className="num">{r.t?.median?.toFixed(2)}</td><td className="num">{r.t?.high?.toFixed(2)}</td><td>{r.note}</td></tr>)}</tbody>
          </table></div>
        </Section>
      )}
      {data && (
        <Section title={`${data.Symbol} company overview (Alpha Vantage)`}>
          <div className="table-wrap" tabIndex={0}><table className="data-table"><tbody>
            {FIELDS.map(([label, k]) => <tr key={k}><th>{label}</th><td>{k === "MarketCapitalization" ? fmtBig(data[k]) : k === "DividendYield" || k === "ProfitMargin" ? fmtFraction(data[k]) : data[k]}</td></tr>)}
          </tbody></table></div>
        </Section>
      )}
    </StackLayout>
  );
}
