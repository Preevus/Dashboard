"use client";
import { useMemo, useState } from "react";
import { Button, FlexLayout, FormField, FormFieldLabel, Input, StackLayout, Text } from "@salt-ds/core";
import type { EChartsOption } from "echarts";
import { EChart } from "@/components/EChart";
import { useVault } from "@/components/Providers";
import { ErrorBanner, ProvenancePill, Section, PageHeader } from "@/components/ui";
import { serviceFetch } from "@/lib/client-fetch";
import { alignReturns } from "@/lib/returns";
import { barsChain, withFailover, type Provenance } from "@/lib/router";
import type { Bar } from "@/lib/transform";

const serviceOn = process.env.NEXT_PUBLIC_SERVICE_ENABLED === "1";

interface Result { weights: Record<string, number>; annual_return: number; annual_volatility: number; return_to_risk: number | null; observations: number; model: string; rm: string; attribution: string }

export default function Optimiser() {
  const { keys } = useVault();
  const [symbols, setSymbols] = useState("AAPL, MSFT, JNJ, XOM");
  const [model, setModel] = useState<"Classic" | "HRP">("Classic");
  const [maxW, setMaxW] = useState("0.4");
  const [res, setRes] = useState<Result | null>(null);
  const [provs, setProvs] = useState<Provenance[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run() {
    setBusy(true); setErr(null); setRes(null); setProvs([]);
    try {
      // Stop here before spending any free price requests.
      if (!serviceOn) throw new Error("The optimiser service is not switched on yet. Portfolio lab works out best Sharpe, minimum variance and risk parity weights without it.");
      const cap = Number(maxW);
      if (model === "Classic" && !(cap > 0 && cap <= 1)) throw new Error("Max weight must be above 0 and up to 1, for example 0.4 for 40%.");
      const syms = [...new Set(symbols.split(/[,\s]+/).map((s) => s.toUpperCase()).filter(Boolean))].slice(0, 10);
      if (syms.length < 2) throw new Error("Enter at least two symbols.");
      const bars: Record<string, Bar[]> = {};
      const ps: Provenance[] = [];
      for (const s of syms) {
        const r = await withFailover(`${s} daily bars (optimiser)`, barsChain(s, keys, true, { adjusted: true }));
        ps.push(r.provenance);
        if (!r.data?.length) throw new Error(`No price data for ${s}.`);
        bars[s] = r.data;
      }
      setProvs(ps);
      const m = alignReturns(bars);
      if (m.data.length < 30) throw new Error(`Only ${m.data.length} shared trading days. Need at least 30.`);
      setRes(await serviceFetch<Result>("optimise", { ...m, model, rm: "MV", obj: model === "Classic" ? "Sharpe" : undefined, ...(model === "Classic" ? { max_weight: cap } : {}) }));
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }

  const option = useMemo<EChartsOption | null>(() => res && ({
    tooltip: { trigger: "axis", valueFormatter: (v) => `${(Number(v) * 100).toFixed(1)}%` }, grid: { left: 48, right: 16, top: 16, bottom: 32 },
    xAxis: { type: "category", data: Object.keys(res.weights) }, yAxis: { type: "value", axisLabel: { formatter: (v: number) => `${v * 100}%` } },
    series: [{ type: "bar", data: Object.values(res.weights) }],
  }), [res]);

  return (
    <StackLayout gap={3}>
      <PageHeader title="Optimiser">
        Finds portfolio weights from past daily prices. Your keys are not sent to the optimiser. The optimiser service is not switched on yet, so Optimise will report an error. A historical model result is not advice.
      </PageHeader>
      <FlexLayout gap={1} align="end" wrap>
        <FormField className="wide"><FormFieldLabel>Symbols (2 to 10)</FormFieldLabel><Input value={symbols} onChange={(e) => setSymbols((e.target as HTMLInputElement).value)} /></FormField>
        <FormField><FormFieldLabel>Max weight (Classic)</FormFieldLabel><Input value={maxW} onChange={(e) => setMaxW((e.target as HTMLInputElement).value)} /></FormField>
        <Button appearance="bordered" aria-pressed={model === "Classic"} onClick={() => setModel("Classic")}>Max Sharpe</Button>
        <Button appearance="bordered" aria-pressed={model === "HRP"} onClick={() => setModel("HRP")}>Hierarchical risk parity</Button>
        <Button sentiment="accented" onClick={run} disabled={busy}>Optimise</Button>
      </FlexLayout>
      <ErrorBanner message={err} />
      {res && option && (
        <Section title={`${res.model} weights (${res.observations} daily observations)`}>
          <EChart option={option} />
          <Text>Annualised return {(res.annual_return * 100).toFixed(1)}%, volatility {(res.annual_volatility * 100).toFixed(1)}%{res.return_to_risk != null ? `, return to risk ${res.return_to_risk.toFixed(2)}` : ""}. In sample, historical simple returns. {res.attribution}</Text>
          <div className="pills">{provs.map((p, i) => <ProvenancePill key={i} p={p} />)}</div>
        </Section>
      )}
    </StackLayout>
  );
}
