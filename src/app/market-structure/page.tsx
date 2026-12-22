"use client";
import { useMemo, useState } from "react";
import { Button, FlexLayout, FormField, FormFieldLabel, Input, StackLayout } from "@salt-ds/core";
import type { EChartsOption } from "echarts";
import { EChart } from "@/components/EChart";
import { useVault } from "@/components/Providers";
import { ErrorBanner, Section, SeriesMeta, PageHeader } from "@/components/ui";
import { proxyFetch } from "@/lib/client-fetch";
import type { Series } from "@/lib/series";

const MEASURES = [
  { label: "Short sale volume ratio", ref: (s: string) => `finra:otcMarket/regShoDaily/short_ratio?symbol=${s}` },
  { label: "Short interest", ref: (s: string) => `finra:otcMarket/consolidatedShortInterest/short_interest?symbol=${s}` },
  { label: "Days to cover", ref: (s: string) => `finra:otcMarket/consolidatedShortInterest/days_to_cover?symbol=${s}` },
];

export default function MarketStructure() {
  const { keys } = useVault();
  const [symbol, setSymbol] = useState("AAPL");
  const [s, setS] = useState<Series | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function load(ref: string) {
    setErr(null); setBusy(true);
    try { setS(await proxyFetch<Series>("finra", { series: ref }, keys.finra)); }
    catch (e) { setS(null); setErr((e as Error).message); }
    setBusy(false);
  }
  const option = useMemo<EChartsOption | null>(() => s && ({
    tooltip: { trigger: "axis" }, grid: { left: 56, right: 16, top: 16, bottom: 32 },
    xAxis: { type: "time" }, yAxis: { type: "value", scale: true },
    series: [{ type: "bar", data: s.points.map((p) => [p.date, p.value]) }],
  }), [s]);

  return (
    <StackLayout gap={3}>
      <PageHeader title="Market structure">
        FINRA short sale volume and short interest. Needs your FINRA credential (CLIENT_ID:CLIENT_SECRET) in the vault. FINRA terms limit use to non-commercial personal or professional purposes, with FINRA credited.
      </PageHeader>
      <FlexLayout gap={1} align="end" wrap>
        <FormField><FormFieldLabel>Symbol</FormFieldLabel><Input value={symbol} onChange={(e) => setSymbol((e.target as HTMLInputElement).value)} /></FormField>
        {MEASURES.map((m) => <Button key={m.label} onClick={() => load(m.ref(symbol.trim().toUpperCase()))} disabled={busy || !symbol.trim()}>{m.label}</Button>)}
      </FlexLayout>
      <ErrorBanner message={err} />
      {s && option && <Section title={s.title}><EChart option={option} /><SeriesMeta s={s} /></Section>}
    </StackLayout>
  );
}
