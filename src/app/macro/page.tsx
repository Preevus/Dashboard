"use client";
import { useMemo, useState } from "react";
import { Button, FlexLayout, StackLayout, Text } from "@salt-ds/core";
import type { EChartsOption } from "echarts";
import { EChart } from "@/components/EChart";
import { useVault } from "@/components/Providers";
import { ErrorBanner, Section, SeriesMeta } from "@/components/ui";
import { proxyFetch } from "@/lib/client-fetch";
import type { Series } from "@/lib/series";

const PRESETS: { label: string; provider: "fred" | "rba"; ref: string }[] = [
  { label: "US fed funds (DFF)", provider: "fred", ref: "fred:DFF" },
  { label: "US 10y yield (DGS10)", provider: "fred", ref: "fred:DGS10" },
  { label: "US 2y yield (DGS2)", provider: "fred", ref: "fred:DGS2" },
  { label: "RBA cash rate (F1)", provider: "rba", ref: "rba:F1/FIRMMCRTD" },
];

export default function Macro() {
  const { keys } = useVault();
  const [s, setS] = useState<Series | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function load(p: (typeof PRESETS)[number]) {
    setBusy(true); setErr(null);
    try { setS(await proxyFetch<Series>(p.provider, { series: p.ref }, keys[p.provider])); }
    catch (e) { setS(null); setErr((e as Error).message); }
    setBusy(false);
  }
  const option = useMemo<EChartsOption | null>(() => s && ({
    tooltip: { trigger: "axis" }, grid: { left: 48, right: 16, top: 16, bottom: 32 },
    xAxis: { type: "time" }, yAxis: { type: "value", scale: true },
    series: [{ type: "line", showSymbol: false, data: s.points.map((p) => [p.date, p.value]) }],
  }), [s]);

  return (
    <StackLayout gap={3}>
      <Text styleAs="h1" as="h1">Macro</Text>
      <FlexLayout gap={1} wrap>
        {PRESETS.map((p) => <Button key={p.ref} disabled={busy} onClick={() => load(p)}>{p.label}</Button>)}
      </FlexLayout>
      <ErrorBanner message={err} />
      {s && option && (
        <Section title={s.ref}>
          <EChart option={option} />
          <SeriesMeta s={s} />
        </Section>
      )}
    </StackLayout>
  );
}
