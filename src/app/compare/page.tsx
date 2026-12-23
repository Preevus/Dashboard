"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button, FormField, FormFieldLabel, Input, Text } from "@salt-ds/core";
import type { EChartsOption } from "echarts";
import { EChart } from "@/components/EChart";
import { useVault } from "@/components/Providers";
import { onEnter, ErrorBanner, Section, SeriesMeta, PageHeader } from "@/components/ui";
import { corr, regression, rollingCorr } from "@/lib/analytics";
import { proxyFetch } from "@/lib/client-fetch";
import { parseRef } from "@/lib/refs-client";
import { Switch, Verdict } from "@/components/summary";
import { CATALOG, findItem, nameFor, num } from "@/lib/catalog";
import { missingKey } from "@/lib/check-pairs";
import { linkWords } from "@/lib/stories";
import type { Series } from "@/lib/series";
import { pair, stepAdjective, stepWord } from "@/lib/pairs";

const val = (e: unknown) => (e as { target: HTMLInputElement }).target.value;

const OTHER = "other";
const PAIRS: [string, string, string][] = [["US 10 year yield and RBA cash rate", "ust:nominal/10_yr", "rba:F1/FIRMMCRTD"], ["US 2 year yield and Australian dollar", "ust:nominal/2_yr", "rba:F11.1/FXRUSD"], ["Australian dollar and British pound", "rba:F11.1/FXRUSD", "boe:XUDLUSS"]];

/** A list of named series, with room to type any other reference. */
function Pick({ label, value, onChange, onEnterKey }: { label: string; value: string; onChange: (v: string) => void; onEnterKey: () => void }) {
  const known = !!findItem(value), { keys } = useVault();
  return (
    <div className="pick">
      <FormField className="wide"><FormFieldLabel>{label}</FormFieldLabel>
        <select className="select" aria-label={label} value={known ? value : OTHER} onChange={(e) => onChange(e.target.value === OTHER ? "" : e.target.value)}>
          {CATALOG.map((g) => <optgroup key={g.title} label={g.title}>{g.items.map((i) => <option key={i.ref} value={i.ref}>{i.label}{missingKey(i.ref, keys) ? ` (needs your free ${missingKey(i.ref, keys)} key)` : ""}</option>)}</optgroup>)}
          <option value={OTHER}>Another series, by reference</option>
        </select>
      </FormField>
      {!known && <FormField className="wide"><FormFieldLabel>{label} reference, for example fred:UNRATE</FormFieldLabel><Input inputProps={onEnter(onEnterKey)} value={value} onChange={(e) => onChange(val(e))} /></FormField>}
    </div>
  );
}

export default function Compare() {
  const { keys } = useVault();
  const [a, setA] = useState("ust:nominal/10_yr");
  const [b, setB] = useState("rba:F1/FIRMMCRTD");
  const [out, setOut] = useState<{ a: Series; b: Series } | null>(null);
  const [changes, setChanges] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const started = useRef(false);
  useEffect(() => { if (!started.current) { started.current = true; void run(); } });

  async function run(x0 = a, y0 = b) {
    setBusy(true); setErr(null); setOut(null);
    try {
      const get = async (ref: string) => { const p = parseRef(ref.trim()); return proxyFetch<Series>(p, { series: ref.trim() }, keys[p]); };
      const [x, y] = await Promise.all([get(x0), get(y0)]);
      setOut({ a: x, b: y });
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }

  const m = useMemo(() => {
    if (!out) return null;
    const p = pair(out.a.points, out.b.points, changes), { x, y, enough } = p;
    return { ...p, corr: enough ? corr(x, y) : null, reg: enough ? regression(x, y) : null, roll: enough && x.length > 12 ? rollingCorr(x, y, 12) : [], rollDates: p.dates.slice(11) };
  }, [out, changes]);

  const names = out ? { a: nameFor(out.a.ref, out.a.title), b: nameFor(out.b.ref, out.b.title) } : null;
  const charts = useMemo(() => m && names && ({
    // Two charts on one time line. A shared chart with two scales can make unrelated series look linked.
    lines: {
      tooltip: { trigger: "axis", valueFormatter: (v) => num(Number(v), 2) }, axisPointer: { link: [{ xAxisIndex: "all" }] },
      title: [{ text: names.a, top: 0, left: 0, textStyle: { fontSize: 14 } }, { text: names.b, top: "50%", left: 0, textStyle: { fontSize: 14 } }],
      grid: [{ left: 56, right: 16, top: 32, height: "34%" }, { left: 56, right: 16, top: "58%", height: "32%" }],
      xAxis: [0, 1].map((gridIndex) => ({ type: "category" as const, gridIndex, data: m.joined.map((r) => r.d), axisLabel: { show: gridIndex === 1 } })), yAxis: [0, 1].map((gridIndex) => ({ type: "value" as const, scale: true, gridIndex, splitNumber: 3 })),
      series: [{ name: names.a, type: "line", showSymbol: false, data: m.joined.map((r) => r.a) }, { name: names.b, type: "line", xAxisIndex: 1, yAxisIndex: 1, showSymbol: false, data: m.joined.map((r) => r.b) }],
    } as EChartsOption,
    scatter: {
      tooltip: { formatter: (p: unknown) => { const { data } = p as { data: number[] }; return `${names.a}: ${num(data[0], 3)}<br>${names.b}: ${num(data[1], 3)}`; } }, grid: { left: 64, right: 24, top: 40, bottom: 56 },
      xAxis: { type: "value", scale: true, name: names.a, nameLocation: "middle", nameGap: 32 }, yAxis: { type: "value", scale: true, name: names.b, nameTextStyle: { align: "left" } },
      series: [{ type: "scatter", symbolSize: 9, itemStyle: { opacity: 0.7 }, data: m.x.map((v, i) => [v, m.y[i]]) }],
    } as EChartsOption,
    roll: {
      tooltip: { trigger: "axis", valueFormatter: (v) => (v == null ? "no change to measure" : num(Number(v))) }, grid: { left: 48, right: 16, top: 16, bottom: 32 },
      xAxis: { type: "category", data: m.rollDates }, yAxis: { type: "value", min: -1, max: 1 },
      series: [{ type: "line", showSymbol: false, data: m.roll.map((v) => (Number.isFinite(v) ? v : null)) }],
    } as EChartsOption,
  }), [m, names?.a, names?.b]); // eslint-disable-line react-hooks/exhaustive-deps

  const r = m?.corr ?? null, recent = m?.roll.at(-1), word = stepWord(m?.step ?? 1);
  return (
    <div className="health">
      <PageHeader title="Compare two series">Do two figures move together? Uses monthly averages for the months both have.</PageHeader>
      <div className="form-row">
        <Pick label="First series" value={a} onChange={setA} onEnterKey={() => run()} />
        <Pick label="Second series" value={b} onChange={setB} onEnterKey={() => run()} />
        <Button sentiment="accented" onClick={() => run()} disabled={busy || !a.trim() || !b.trim()}>{busy ? "Loading" : "Compare"}</Button>
      </div>
      <div className="form-row"><span className="muted">Or try</span>{PAIRS.map(([label, x, y]) => <Button key={label} appearance="bordered" disabled={busy} onClick={() => { setA(x); setB(y); void run(x, y); }}>{label}</Button>)}</div>
      <ErrorBanner message={err} />
      {out && m && charts && names && (
        <>
          {m.enough && m.reg && r !== null ? (
            <Verdict label="Comparison summary" side={<Switch label="Measure" options={[["changes", `${stepAdjective(m.step)} changes`], ["levels", "Levels"]] as const} value={changes ? "changes" : "levels"} onPick={(v) => setChanges(v === "changes")} />}
              title={<span>{names.a} and {names.b} <em className="mid">{linkWords(r)}</em>. </span>}
              stats={[{ label: "Correlation", value: num(r), note: "1 is in step, 0 is no link, -1 is opposite" }, { label: "Shared movement", value: `${num(m.reg.r2 * 100, 0)}%`, note: "of one moves with the other" }, ...(recent !== undefined && Number.isFinite(recent) ? [{ label: `Past 12 ${word}s`, value: num(recent), note: `correlation, ${linkWords(recent)}` }] : []), { label: `${word.replace(/^./, (c) => c.toUpperCase())}s compared`, value: String(m.x.length) }]}>
              <p className="verdict-text">{changes ? `For each extra 0.1 that ${names.a} rises in a ${word}, ${names.b} ${m.reg.beta >= 0 ? "rises" : "falls"} by about ${num(Math.abs(m.reg.beta * 0.1), 3)}.` : "Levels that trend together can look linked when they are not. Check the changes too."} Moving together does not show that one causes the other.</p>
            </Verdict>
          ) : <Text>These two share too few months, or one of them never changes, so a link cannot be measured.</Text>}
          <Section title={`Both series over ${m.joined.length} shared ${word}s`}><div className="chart-tall"><EChart option={charts.lines} /></div><SeriesMeta s={out.a} /><SeriesMeta s={out.b} /></Section>
          {m.enough && <Section title={changes ? `Each dot is one ${word}'s change` : `Each dot is one ${word}`}><EChart option={charts.scatter} label={`Scatter chart of ${names.a} against ${names.b}`} /><Text color="secondary">Dots along a rising line mean the two move together. A round cloud means little link.</Text></Section>}
          {m.enough && m.roll.length > 0 && <Section title="Has the link changed over time?"><div className="chart-mid"><EChart option={charts.roll} label="Chart of the correlation over time" /></div><Text color="secondary">Correlation over the 12 {word}s to each point. Above zero they moved together, below zero they moved apart.</Text></Section>}
        </>
      )}
    </div>
  );
}
