"use client";
import { useMemo, useState } from "react";
import { Button, FlexLayout, FormField, FormFieldLabel, Input, StackLayout, Text } from "@salt-ds/core";
import { LWChart } from "@/components/LWChart";
import { useVault } from "@/components/Providers";
import { ErrorBanner, ProvenancePill, Section } from "@/components/ui";
import { barsChain, quoteChain, withFailover, type Provenance, type Quote } from "@/lib/router";
import { sma, toLine, type Bar } from "@/lib/transform";

const serviceOn = process.env.NEXT_PUBLIC_SERVICE_ENABLED === "1";

export default function ChartStudio() {
  const { keys } = useVault();
  const [symbol, setSymbol] = useState("IBM");
  const [bars, setBars] = useState<Bar[]>([]);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [barsProv, setBarsProv] = useState<Provenance | null>(null);
  const [quoteProv, setQuoteProv] = useState<Provenance | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const overlay = useMemo(() => sma(toLine(bars), 20), [bars]);

  async function load() {
    setBusy(true); setErr(null); setBars([]); setQuote(null);
    const sym = symbol.trim().toUpperCase();
    const bc = barsChain(sym, keys, serviceOn);
    const qc = quoteChain(sym, keys, serviceOn);
    if (!bc.length) setErr("No price source available. Add a Massive or Alpha Vantage key in the vault.");
    const [b, q] = await Promise.all([withFailover(`${sym} daily bars`, bc), withFailover(`${sym} quote`, qc)]);
    setBars(b.data ?? []); setBarsProv(bc.length ? b.provenance : null);
    setQuote(q.data); setQuoteProv(qc.length ? q.provenance : null);
    if (bc.length && !b.data) setErr("Every price source failed. Open the source pill for each error.");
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
      <Section title={`${symbol.toUpperCase()}${quote ? `, last ${quote.price} (${quote.changePct.toFixed(2)}%)` : ""}`}>
        {bars.length ? <LWChart bars={bars} overlay={overlay} /> : <Text color="secondary">Load a symbol to draw candles with a 20 day moving average. Order: Massive, then Alpha Vantage, then yfinance if the service is configured.</Text>}
        <ProvenancePill p={barsProv} />
        <ProvenancePill p={quoteProv} />
      </Section>
    </StackLayout>
  );
}
