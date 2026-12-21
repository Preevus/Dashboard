"use client";
import { useMemo, useState } from "react";
import { Button, FlexLayout, FormField, FormFieldLabel, Input, StackLayout, Text } from "@salt-ds/core";
import { LWChart } from "@/components/LWChart";
import { useVault } from "@/components/Providers";
import { ErrorBanner, Section } from "@/components/ui";
import { proxyFetch } from "@/lib/client-fetch";
import { alphaVantageBars, alphaVantageQuote, finnhubQuote, massiveBars, sma, toLine, type Bar } from "@/lib/transform";

export default function ChartStudio() {
  const { keys } = useVault();
  const [symbol, setSymbol] = useState("IBM");
  const [bars, setBars] = useState<Bar[]>([]);
  const [src, setSrc] = useState("");
  const [quote, setQuote] = useState<string>("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const overlay = useMemo(() => sma(toLine(bars), 20), [bars]);

  async function load() {
    setBusy(true); setErr(null); setBars([]); setQuote("");
    const sym = symbol.trim().toUpperCase();
    const errors: string[] = [];
    const attempts: [string, () => Promise<Bar[]>][] = [];
    if (keys.massive) attempts.push(["Massive", async () => {
      const to = new Date().toISOString().slice(0, 10);
      const from = new Date(Date.now() - 400 * 86400000).toISOString().slice(0, 10);
      return massiveBars(await proxyFetch("massive", { path: `/v2/aggs/ticker/${encodeURIComponent(sym)}/range/1/day/${from}/${to}`, adjusted: "true", sort: "asc" }, keys.massive));
    }]);
    if (keys.alphavantage) attempts.push(["Alpha Vantage", async () => alphaVantageBars(await proxyFetch("alphavantage", { path: "/query", function: "TIME_SERIES_DAILY", symbol: sym, outputsize: "compact" }, keys.alphavantage))]);
    if (!attempts.length) errors.push("Add a Massive or Alpha Vantage key in the vault");
    for (const [name, fn] of attempts) {
      try { const b = await fn(); if (b.length) { setBars(b); setSrc(name); break; } errors.push(`${name} returned no bars`); }
      catch (e) { errors.push(`${name}: ${(e as Error).message}`); }
    }
    // Quote failover: Finnhub first, then Alpha Vantage.
    let q = "";
    try {
      if (keys.finnhub) { const f = finnhubQuote(await proxyFetch("finnhub", { path: "/quote", symbol: sym }, keys.finnhub)); if (f) q = `${f.price} (${f.changePct}%) via Finnhub`; }
      if (!q && keys.alphavantage) { const a = alphaVantageQuote(await proxyFetch("alphavantage", { path: "/query", function: "GLOBAL_QUOTE", symbol: sym }, keys.alphavantage)); if (a) q = `${a.price} (${a.changePct}%) via Alpha Vantage`; }
    } catch (e) { errors.push(`Quote: ${(e as Error).message}`); }
    setQuote(q);
    setErr(errors.length ? errors.join(". ") : null);
    setBusy(false);
  }

  return (
    <StackLayout gap={3}>
      <Text styleAs="h1" as="h1">Chart studio</Text>
      <FlexLayout gap={1} align="end">
        <FormField><FormFieldLabel>Symbol</FormFieldLabel><Input value={symbol} onChange={(e) => setSymbol((e.target as HTMLInputElement).value)} /></FormField>
        <Button sentiment="accented" onClick={load} disabled={busy || !symbol.trim()}>Load daily bars</Button>
      </FlexLayout>
      <ErrorBanner message={err} />
      <Section title={`${symbol.toUpperCase()}${src ? ` (${src})` : ""}${quote ? `, last ${quote}` : ""}`}>
        {bars.length ? <LWChart bars={bars} overlay={overlay} /> : <Text color="secondary">Load a symbol to draw candles with a 20 day moving average.</Text>}
      </Section>
    </StackLayout>
  );
}
