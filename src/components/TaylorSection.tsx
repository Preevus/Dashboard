"use client";
import { useMemo, useState } from "react";
import { Button, FlexLayout, FormField, FormFieldLabel, Input, Text } from "@salt-ds/core";
import type { EChartsOption } from "echarts";
import { EChart } from "@/components/EChart";
import { useVault } from "@/components/Providers";
import { ErrorBanner, Section } from "@/components/ui";
import type { Obs } from "@/lib/consumer";
import { fredObservations } from "@/lib/fred-client";
import { TAYLOR_DEFAULTS, taylorRule } from "@/lib/taylor";

const IDS = ["GDPC1", "GDPPOT", "PCEPILFE", "FEDFUNDS"] as const;

export function TaylorSection() {
  const { keys } = useVault();
  const [data, setData] = useState<Obs[][] | null>(null);
  const [rStar, setRStar] = useState(String(TAYLOR_DEFAULTS.rStar));
  const [target, setTarget] = useState(String(TAYLOR_DEFAULTS.target));
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    setBusy(true); setErr(null); setData(null);
    try {
      if (!keys.fred) throw new Error("Unlock the Vault with your free FRED key first.");
      const out: Obs[][] = [];
      for (const id of IDS) out.push(await fredObservations(id, keys.fred, "2005-01-01"));
      setData(out);
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }

  const rows = useMemo(() => {
    const r = Number(rStar), t = Number(target);
    return data && rStar.trim() && target.trim() && Number.isFinite(r) && Number.isFinite(t)
      ? taylorRule(data[0], data[1], data[2], data[3], { ...TAYLOR_DEFAULTS, rStar: r, target: t }) : [];
  }, [data, rStar, target]);
  const last = rows.at(-1);
  const chart = useMemo<EChartsOption>(() => ({
    tooltip: { trigger: "axis", valueFormatter: (v) => (v == null ? "" : Number(v).toFixed(2)) }, legend: { top: 0 }, grid: { left: 40, right: 16, top: 40, bottom: 32 },
    xAxis: { type: "time" }, yAxis: { type: "value", name: "%" },
    series: [
      { name: "Taylor rule rate", type: "line", showSymbol: false, data: rows.map((r) => [r.date, r.rule]) },
      { name: "Fed funds rate", type: "line", showSymbol: false, data: rows.map((r) => [r.date, r.actual]) },
      { name: "Output gap", type: "line", showSymbol: false, lineStyle: { type: "dashed" }, data: rows.map((r) => [r.date, r.gap]) },
    ],
  }), [rows]);

  return (
    <Section title="Taylor rule">
      <Text color="secondary">Rate = r* + inflation + 0.5 × (inflation − target) + 0.5 × output gap. Output gap is real GDP (GDPC1) against CBO potential (GDPPOT). Inflation is core PCE year on year (PCEPILFE), averaged over each quarter.</Text>
      <FlexLayout gap={1} align="end" wrap>
        <FormField><FormFieldLabel>Neutral real rate r* %</FormFieldLabel><Input value={rStar} onChange={(e) => setRStar((e.target as HTMLInputElement).value)} /></FormField>
        <FormField><FormFieldLabel>Inflation target %</FormFieldLabel><Input value={target} onChange={(e) => setTarget((e.target as HTMLInputElement).value)} /></FormField>
        <Button sentiment="accented" onClick={load} disabled={busy}>{busy ? "Loading" : "Calculate rule"}</Button>
      </FlexLayout>
      <ErrorBanner message={err} />
      {last && (
        <>
          <Text>
            Quarter starting {last.date}: output gap {last.gap.toFixed(2)}%, core inflation {last.inflation.toFixed(2)}%, rule rate {last.rule.toFixed(2)}%
            {last.actual != null ? `, fed funds ${last.actual.toFixed(2)}% (${(last.actual - last.rule >= 0 ? "above" : "below")} the rule by ${Math.abs(last.actual - last.rule).toFixed(2)} points).` : "."}
          </Text>
          <EChart option={chart} />
        </>
      )}
    </Section>
  );
}
