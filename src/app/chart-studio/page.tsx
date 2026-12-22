"use client";
import { useMemo, useState } from "react";
import { Button, FormField, FormFieldLabel, Input, Text } from "@salt-ds/core";
import { LWChart } from "@/components/LWChart";
import { useVault } from "@/components/Providers";
import { onEnter, ErrorBanner, ProvenancePill, Section, VerifyPill, PageHeader } from "@/components/ui";
import { barsChain, checkBars, checkQuotes, collectTwo, quoteChain, type Provenance, type Quote } from "@/lib/router";
import { arrowOf, Empty, NeedsKey, Switch, Verdict } from "@/components/summary";
import { num } from "@/lib/catalog";
import { fmtDate } from "@/lib/format";
import { priceStory } from "@/lib/stories";
import type { Check } from "@/lib/verify";
import { sma, toLine, type Bar } from "@/lib/transform";

const serviceOn = process.env.NEXT_PUBLIC_SERVICE_ENABLED === "1";

const SPANS = [[21, "1 month"], [63, "3 months"], [126, "6 months"], [0, "All"]] as const;
const signed = (n: number, d = 1) => `${n > 0 ? "Up " : n < 0 ? "Down " : ""}${num(Math.abs(n), d)}%`;
const way = (n: number) => (n > 0 ? "better" : n < 0 ? "worse" : "steady");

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
  const [span, setSpan] = useState<number>(0);
  const story = useMemo(() => priceStory(bars), [bars]);
  // The average is worked out on every bar first, so a short view still starts with a full 20 days behind it.
  const view = useMemo(() => { const shown = span ? bars.slice(-span) : bars, from = shown[0]?.time ?? ""; return { bars: shown, overlay: sma(toLine(bars), 20).filter((p) => p.time >= from) }; }, [bars, span]);
  const canLoad = serviceOn || ["massive", "alphavantage", "finimpulse", "eodhd"].some((k) => keys[k]);

  async function load() {
    setBusy(true); setErr(null); setBars([]); setQuote(null); setBarsCheck(null); setQuoteCheck(null); setBarsProv(null); setQuoteProv(null); setSpan(0);
    const sym = symbol.trim().toUpperCase();
    setLoaded(sym);
    const bc = barsChain(sym, keys, serviceOn);
    const qc = quoteChain(sym, keys, serviceOn);
    if (!bc.length) setErr("No price source available. Unlock the Vault with a Massive, Alpha Vantage, EODHD or FinImpulse key.");
    const [b, q] = await Promise.all([collectTwo(`${sym} daily bars`, bc), collectTwo(`${sym} quote`, qc)]);
    setBars(b.results[0]?.data ?? []); setBarsProv(bc.length ? b.provenance : null);
    setQuote(q.results[0]?.data ?? null); setQuoteProv(qc.length ? q.provenance : null);
    setBarsCheck(bc.length ? checkBars(b.results, bc.length) : null);
    setQuoteCheck(qc.length ? checkQuotes(q.results, qc.length) : null);
    if (bc.length && !b.results.length) setErr("Every price source failed. Open the source pill for each error.");
    setBusy(false);
  }

  const now = quote?.price ?? story?.last, month = story?.changes.find((c) => c.label === "1 month"), above = story && story.average !== null && now !== undefined ? now - story.average : null;
  return (
    <div className="health">
      <PageHeader title="Chart studio">Daily prices for one share or fund, where the price sits in its own range, and a check against a second source.</PageHeader>
      <div className="form-row">
        <FormField><FormFieldLabel>Symbol</FormFieldLabel><Input inputProps={onEnter(load, !busy && !!symbol.trim())} value={symbol} onChange={(e) => setSymbol((e.target as HTMLInputElement).value)} /></FormField>
        <Button sentiment="accented" onClick={load} disabled={busy || !symbol.trim()}>{busy ? "Loading" : "Show chart"}</Button>
      </div>
      <ErrorBanner message={err} />
      {!bars.length && !busy && !err && (canLoad ? <Empty title="Enter a symbol to start"><p>You will see daily candles, the 20 day average, and how far the price is from its high and low.</p></Empty> : <NeedsKey names="Massive, Alpha Vantage, EODHD or FinImpulse" what="prices" />)}
      {story && now !== undefined && (
        <Verdict label={`${loaded} summary`} title={<>
          <span>{loaded} is at <em>{num(now)}</em>{month && <>, <em className={way(month.pct)}>{signed(month.pct).toLowerCase()}</em> over the past month</>}. </span>
          {above !== null && <span>It is {above >= 0 ? "above" : "below"} its 20 day average of {num(story.average!)}. </span>}
        </>} stats={[
          ...(quote && Number.isFinite(quote.changePct) ? [{ label: "Latest day", value: signed(quote.changePct, 2), move: way(quote.changePct) as "better", arrow: arrowOf(quote.changePct) }] : []),
          ...story.changes.map((c) => ({ label: `Past ${c.label.replace(/^1 /, "")}`, value: signed(c.pct), move: way(c.pct) as "better" })),
          { label: "High in this history", value: num(story.high.value), note: `last close is ${num(Math.abs(story.fromHigh), 1)}% below, ${fmtDate(story.high.date)}` }, { label: "Low in this history", value: num(story.low.value), note: fmtDate(story.low.date) },
          ...(story.swing !== null ? [{ label: "Yearly swing (volatility)", value: `${num(story.swing, 0)}%`, note: "from the last 3 months" }] : []),
        ]} />
      )}
      {(bars.length > 0 || barsProv) && (
        <Section title={bars.length ? `${loaded} daily prices` : loaded}>
          {bars.length > 0 && <>
            <Switch label="Period" options={SPANS.filter(([n]) => n < bars.length)} value={span} onPick={setSpan} />
            <LWChart bars={view.bars} overlay={view.overlay} />
            <Text color="secondary">Each candle is one day: green closed higher than it opened, red closed lower. The blue line is the average of the last 20 closes. Last close {fmtDate(story!.date)}.</Text>
          </>}
          <div className="pills">
            <ProvenancePill p={barsProv} />
            <ProvenancePill p={quoteProv} />
            <VerifyPill c={barsCheck} />
            <VerifyPill c={quoteCheck} />
          </div>
        </Section>
      )}
    </div>
  );
}
