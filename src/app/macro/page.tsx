"use client";
import { useMemo, useState } from "react";
import { Button, FlexLayout, StackLayout, Text } from "@salt-ds/core";
import type { EChartsOption } from "echarts";
import { EChart } from "@/components/EChart";
import { useVault } from "@/components/Providers";
import { ErrorBanner, Section, SeriesMeta, VerifyPill } from "@/components/ui";
import { ProxyError } from "@/lib/client-fetch";
import type { Check } from "@/lib/verify";
import type { Series } from "@/lib/series";

const PRESETS: { label: string; ref: string }[] = [
  { label: "US fed funds (DFF)", ref: "fred:DFF" },
  { label: "US 10y yield (DGS10)", ref: "fred:DGS10" },
  { label: "US 2y yield (DGS2)", ref: "fred:DGS2" },
  { label: "RBA cash rate (F1)", ref: "rba:F1/FIRMMCRTD" },
  { label: "AUD/USD (RBA F11.1)", ref: "rba:F11.1/FXRUSD" },
  { label: "EUR/USD (ECB)", ref: "ecb:EXR/D.USD.EUR.SP00.A" },
];

export default function Macro() {
  const { keys } = useVault();
  const [s, setS] = useState<Series | null>(null);
  const [b, setB] = useState<Series | null>(null);
  const [check, setCheck] = useState<Check | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function load(p: (typeof PRESETS)[number]) {
    setBusy(true); setErr(null);
    try {
      const r = await fetch(`/api/verify?${new URLSearchParams({ ref: p.ref })}`, { headers: keys.fred ? { "x-provider-key": keys.fred } : {} });
      const body = (await r.json()) as { series?: Series; secondary?: Series | null; check?: Check; message?: string };
      if (!r.ok || !body.series || !body.check) throw new ProxyError(body.message ?? `HTTP ${r.status}`, r.status, body);
      setS(body.series); setB(body.secondary ?? null); setCheck(body.check);
    } catch (e) { setS(null); setB(null); setCheck(null); setErr((e as Error).message); }
    setBusy(false);
  }
  const option = useMemo<EChartsOption | null>(() => s && ({
    tooltip: { trigger: "axis" }, grid: { left: 48, right: 16, top: 16, bottom: 32 },
    xAxis: { type: "time" }, yAxis: { type: "value", scale: true },
    legend: b ? { top: 0 } : undefined,
    series: [
      { name: s.ref, type: "line", showSymbol: false, data: s.points.map((p) => [p.date, p.value]) },
      ...(b ? [{ name: b.ref, type: "line" as const, showSymbol: false, lineStyle: { type: "dashed" as const }, data: b.points.map((p) => [p.date, p.value]) }] : []),
    ],
  }), [s, b]);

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
          <VerifyPill c={check} />
          {b && <SeriesMeta s={b} />}
        </Section>
      )}
    </StackLayout>
  );
}
