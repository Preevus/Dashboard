"use client";
import { useMemo, useState } from "react";
import { Button, FlexLayout, FormField, FormFieldLabel, Input, StackLayout, Text } from "@salt-ds/core";
import { LWChart } from "@/components/LWChart";
import { useVault } from "@/components/Providers";
import { onEnter, ErrorBanner, ProvenancePill, Section, VerifyPill, PageHeader } from "@/components/ui";
import { barsChain, checkBars, checkQuotes, collectTwo, quoteChain, type Provenance, type Quote } from "@/lib/router";
import type { Check } from "@/lib/verify";
import { sma, toLine, type Bar } from "@/lib/transform";

const serviceOn = process.env.NEXT_PUBLIC_SERVICE_ENABLED === "1";

export default function ChartStudio() {
  const { keys } = useVault();
  const [symbol, setSymbol] = useState("IBM");
  const [loaded, setLoaded] = useState("");
  const [bars, setBars] = useState<Bar[]>([]);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [barsProv, setBarsProv] = useState<Provenance | null>(null);
  const [quoteProv, setQuoteProv] = useState<Provenance | null>(null);
  const [barsCheck, setBarsCheck] = useState<Check | null>(null);
  const [quoteCheck, setQuoteCheck] = useState<Check | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const overlay = useMemo(() => sma(toLine(bars), 20), [bars]);

  async function load() {
    setBusy(true); setErr(null); setBars([]); setQuote(null); setBarsCheck(null); setQuoteCheck(null);
    const sym = symbol.trim().toUpperCase();
    setLoaded(sym);
    const bc = barsChain(sym, keys, serviceOn);
    const qc = quoteChain(sym, keys, serviceOn);
    if (!bc.length) setErr("No price source available. Add a free Massive, Alpha Vantage or FinImpulse key in the vault.");
    const [b, q] = await Promise.all([collectTwo(`${sym} daily bars`, bc), collectTwo(`${sym} quote`, qc)]);
    setBars(b.results[0]?.data ?? []); setBarsProv(bc.length ? b.provenance : null);
    setQuote(q.results[0]?.data ?? null); setQuoteProv(qc.length ? q.provenance : null);
    setBarsCheck(bc.length ? checkBars(b.results, bc.length) : null);
    setQuoteCheck(qc.length ? checkQuotes(q.results, qc.length) : null);
    if (bc.length && !b.results.length) setErr("Every price source failed. Open the source pill for each error.");
    setBusy(false);
  }

  return (
    <StackLayout gap={3}>
      <PageHeader title="Chart studio" />
      <FlexLayout gap={1} align="end" wrap>
        <FormField><FormFieldLabel>Symbol</FormFieldLabel><Input inputProps={onEnter(load, !busy && !!symbol.trim())} value={symbol} onChange={(e) => setSymbol((e.target as HTMLInputElement).value)} /></FormField>
        <Button sentiment="accented" onClick={load} disabled={busy || !symbol.trim()}>Load daily bars</Button>
      </FlexLayout>
      <ErrorBanner message={err} />
      <Section title={`${loaded || "Price chart"}${quote ? `, last ${quote.price}` : ""}`}>
        {quote && Number.isFinite(quote.changePct) && <div><span className={`delta ${quote.changePct > 0 ? "up" : quote.changePct < 0 ? "down" : ""}`}>{quote.changePct > 0 ? "▲ +" : quote.changePct < 0 ? "▼ " : ""}{quote.changePct.toFixed(2)}%</span></div>}
        {bars.length ? <LWChart bars={bars} overlay={overlay} /> : <div className="empty">Press <strong>Load daily bars</strong> to see candles with a 20 day moving average, checked against a second source. Needs a free Massive, Alpha Vantage or FinImpulse key in the Vault.</div>}
        <div className="pills">
          <ProvenancePill p={barsProv} />
          <ProvenancePill p={quoteProv} />
          <VerifyPill c={barsCheck} />
          <VerifyPill c={quoteCheck} />
        </div>
      </Section>
    </StackLayout>
  );
}
