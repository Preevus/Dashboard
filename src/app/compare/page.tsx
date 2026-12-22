"use client";
import { useMemo, useState } from "react";
import { Button, FlexLayout, FormField, FormFieldLabel, Input, StackLayout, Text } from "@salt-ds/core";
import type { EChartsOption } from "echarts";
import { EChart } from "@/components/EChart";
import { useVault } from "@/components/Providers";
import { onEnter, ErrorBanner, Section, SeriesMeta, PageHeader } from "@/components/ui";
import { corr, regression, rollingCorr } from "@/lib/analytics";
import { proxyFetch } from "@/lib/client-fetch";
import { parseRef } from "@/lib/refs-client";
import type { Series } from "@/lib/series";
import { toMonthly } from "@/lib/verify";

const val = (e: unknown) => (e as { target: HTMLInputElement }).target.value;

export default function Compare() {
  const { keys } = useVault();
  const [a, setA] = useState("ust:nominal/10_yr");
  const [b, setB] = useState("rba:F1/FIRMMCRTD");
  const [out, setOut] = useState<{ a: Series; b: Series } | null>(null);
  const [changes, setChanges] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run() {
    setBusy(true); setErr(null); setOut(null);
    try {
      const get = async (ref: string) => { const p = parseRef(ref.trim()); return proxyFetch<Series>(p, { series: ref.trim() }, keys[p]); };
      const [x, y] = await Promise.all([get(a), get(b)]);
      setOut({ a: x, b: y });
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }

  const m = useMemo(() => {
    if (!out) return null;
    const monthly = (pts: Series["points"]) => toMonthly(pts.map((p) => ({ t: p.date, v: p.value })));
    const bm = new Map(monthly(out.b.points).map((p) => [p.t, p.v]));
    const joined = monthly(out.a.points).flatMap((p) => { const v = bm.get(p.t); return v === undefined ? [] : [{ d: p.t.slice(0, 7), a: p.v, b: v }]; });
    const x = changes ? joined.slice(1).map((r, i) => r.a - joined[i].a) : joined.map((r) => r.a);
    const y = changes ? joined.slice(1).map((r, i) => r.b - joined[i].b) : joined.map((r) => r.b);
    const dates = joined.slice(changes ? 1 : 0).map((r) => r.d);
    const enough = x.length >= 6 && new Set(x).size > 1 && new Set(y).size > 1;
    return { joined, x, y, enough, corr: enough ? corr(x, y) : null, reg: enough ? regression(x, y) : null, roll: enough && x.length > 12 ? rollingCorr(x, y, 12) : [], rollDates: dates.slice(11) };
  }, [out, changes]);

  const charts = useMemo(() => m && out && ({
    lines: {
      tooltip: { trigger: "axis" }, legend: { top: 0 }, grid: { left: 48, right: 48, top: 40, bottom: 32 },
      xAxis: { type: "category", data: m.joined.map((r) => r.d) }, yAxis: [{ type: "value", scale: true }, { type: "value", scale: true, splitLine: { show: false } }],
      series: [{ name: out.a.ref, type: "line", showSymbol: false, data: m.joined.map((r) => r.a) }, { name: out.b.ref, type: "line", yAxisIndex: 1, showSymbol: false, data: m.joined.map((r) => r.b) }],
    } as EChartsOption,
    scatter: {
      tooltip: {}, grid: { left: 56, right: 16, top: 16, bottom: 48 },
      xAxis: { type: "value", scale: true, name: out.a.ref, nameLocation: "middle", nameGap: 28 }, yAxis: { type: "value", scale: true, name: out.b.ref },
      series: [{ type: "scatter", data: m.x.map((v, i) => [v, m.y[i]]) }],
    } as EChartsOption,
    roll: {
      tooltip: { trigger: "axis" }, grid: { left: 48, right: 16, top: 16, bottom: 32 },
      xAxis: { type: "category", data: m.rollDates }, yAxis: { type: "value", min: -1, max: 1 },
      series: [{ type: "line", showSymbol: false, data: m.roll }],
    } as EChartsOption,
  }), [m, out]);

  return (
    <StackLayout gap={3}>
      <PageHeader title="Compare two series">
        Monthly averages on shared months. Refs look like ust:nominal/10_yr, rba:F1/FIRMMCRTD, boe:IUDBEDR, ecb:EXR/D.USD.EUR.SP00.A or fred:UNRATE.
      </PageHeader>
      <FlexLayout gap={1} align="end" wrap>
        <FormField className="wide"><FormFieldLabel>Series A (x)</FormFieldLabel><Input inputProps={onEnter(run, !busy)} value={a} onChange={(e) => setA(val(e))} /></FormField>
        <FormField className="wide"><FormFieldLabel>Series B (y)</FormFieldLabel><Input inputProps={onEnter(run, !busy)} value={b} onChange={(e) => setB(val(e))} /></FormField>
        <Button sentiment="accented" onClick={run} disabled={busy}>Compare</Button>
        <Button appearance="bordered" aria-pressed={changes} onClick={() => setChanges(true)}>Monthly changes</Button>
        <Button appearance="bordered" aria-pressed={!changes} onClick={() => setChanges(false)}>Levels</Button>
      </FlexLayout>
      <ErrorBanner message={err} />
      {out && m && charts && (
        <>
          <Section title={`${m.joined.length} shared months`}><EChart option={charts.lines} /><SeriesMeta s={out.a} /><SeriesMeta s={out.b} /></Section>
          {m.enough && m.reg ? (
            <Section title={`Correlation ${m.corr!.toFixed(2)}, slope ${m.reg.beta.toFixed(3)}, R squared ${m.reg.r2.toFixed(2)}`}>
              {!changes && <Text color="secondary">Levels that trend together can show high correlation with no real link. Check monthly changes too.</Text>}
              <EChart option={charts.scatter} />
              {m.roll.length > 0 && <><Text>Rolling 12 month correlation</Text><EChart option={charts.roll} /></>}
            </Section>
          ) : <Text>Not enough varying data to measure correlation.</Text>}
        </>
      )}
    </StackLayout>
  );
}
