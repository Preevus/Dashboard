"use client";
import { useMemo, useState } from "react";
import { Button, FlexLayout, FormField, FormFieldLabel, Input, StackLayout, Text } from "@salt-ds/core";
import type { EChartsOption } from "echarts";
import { EChart } from "@/components/EChart";
import { useVault } from "@/components/Providers";
import { onEnter, ErrorBanner, Section, SeriesMeta, VerifyPill, PageHeader } from "@/components/ui";
import { ProxyError, proxyFetch, tracked } from "@/lib/client-fetch";
import { checkFresh } from "@/lib/freshness";
import { fmtDate } from "@/lib/format";
import type { Series } from "@/lib/series";
import { applyMeasure, type Measure } from "@/lib/transform";
import type { Check } from "@/lib/verify";

const GROUPS: { title: string; colour: string; items: { label: string; ref: string }[] }[] = [
  { title: "Inflation", colour: "#b83c08", items: [
    { label: "CPI (all items)", ref: "fred:CPIAUCSL" },
    { label: "PCE price index", ref: "fred:PCEPI" },
    { label: "Core PCE price index", ref: "fred:PCEPILFE" },
    { label: "Euro area HICP (ECB)", ref: "ecb:HICP/M.U2.N.000000.4D0.INX" },
    { label: "AU CPI (ABS)", ref: "abs:CPI/1.10001.10.50.Q" },
  ] },
  { title: "Growth and jobs", colour: "#04703f", items: [
    { label: "Real GDP", ref: "fred:GDPC1" },
    { label: "PCE (level)", ref: "fred:PCE" },
    { label: "Real PCE", ref: "fred:PCEC96" },
    { label: "Unemployment rate", ref: "fred:UNRATE" },
  ] },
  { title: "Rates", colour: "#0050c8", items: [
    { label: "RBA cash rate (F1)", ref: "rba:F1/FIRMMCRTD" },
    { label: "US fed funds (DFF)", ref: "fred:DFF" },
    { label: "BoE Bank Rate", ref: "boe:IUDBEDR" },
    { label: "US 10y yield (DGS10)", ref: "fred:DGS10" },
    { label: "US 2y yield (DGS2)", ref: "fred:DGS2" },
    { label: "Treasury 10y (home.treasury.gov)", ref: "ust:nominal/10_yr" },
    { label: "Treasury 2y (home.treasury.gov)", ref: "ust:nominal/2_yr" },
    { label: "Treasury 10y real", ref: "ust:real/10_yr" },
  ] },
  { title: "Currencies", colour: "#7b2cbf", items: [
    { label: "AUD/USD (RBA F11.1)", ref: "rba:F11.1/FXRUSD" },
    { label: "GBP/USD (BoE)", ref: "boe:XUDLUSS" },
    { label: "EUR/USD (ECB)", ref: "ecb:EXR/D.USD.EUR.SP00.A" },
  ] },
];

const MEASURES: { id: Measure; label: string }[] = [
  { id: "level", label: "Level" },
  { id: "yoy", label: "Year on year %" },
  { id: "pct", label: "Period % change" },
  { id: "change", label: "Period change" },
];

interface Hit { id: string; title: string; end: string; freq: string; units: string; sa: string; fresh: boolean }

export default function Macro() {
  const { keys } = useVault();
  const [s, setS] = useState<Series | null>(null);
  const [b, setB] = useState<Series | null>(null);
  const [check, setCheck] = useState<Check | null>(null);
  const [measure, setMeasure] = useState<Measure>("level");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState("");
  const [id, setId] = useState("");
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [pickerOpen, setPickerOpen] = useState(true);

  async function load(ref: string) {
    setBusy(true); setErr(null);
    try {
      const r = await tracked("two source check", ref, "/api/verify", `/api/verify?${new URLSearchParams({ ref })}`, { headers: keys.fred ? { "x-provider-key": keys.fred } : {} });
      const body = (await r.json().catch(() => ({}))) as { series?: Series; secondary?: Series | null; check?: Check; message?: string };
      if (!r.ok || !body.series || !body.check) throw new ProxyError(body.message ?? `HTTP ${r.status}`, r.status, body);
      setS(body.series); setB(body.secondary ?? null); setCheck(body.check); setPickerOpen(false);
    } catch (e) { setS(null); setB(null); setCheck(null); setPickerOpen(true); setErr((e as Error).message); }
    setBusy(false);
  }

  async function search() {
    setBusy(true); setErr(null); setHits(null);
    try {
      if (!keys.fred) throw new Error("Searching all of FRED needs your free FRED API key in the Vault. Without one you can still load any series by its ID below.");
      const j = await proxyFetch<{ seriess?: Record<string, string>[] }>("fred", { path: "/series/search", search_text: q.trim(), file_type: "json", limit: "40", order_by: "popularity", sort_order: "desc" }, keys.fred);
      setHits((j.seriess ?? []).map((x) => ({
        id: x.id, title: x.title, end: x.observation_end, freq: x.frequency_short, units: x.units_short, sa: x.seasonal_adjustment_short, fresh: checkFresh(x.observation_end).fresh,
      })));
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }

  const idReady = !busy && /^[A-Za-z0-9_.-]{1,40}$/.test(id.trim());
  const shown = useMemo(() => s && applyMeasure(s.points, measure, s.frequency), [s, measure]);
  const shownB = useMemo(() => b && applyMeasure(b.points, measure, b.frequency), [b, measure]);
  const option = useMemo<EChartsOption | null>(() => s && shown && ({
    tooltip: { trigger: "axis" }, grid: { left: 48, right: 16, top: b ? 32 : 16, bottom: 32 },
    xAxis: { type: "time" }, yAxis: { type: "value", scale: true },
    legend: b ? { top: 0 } : undefined,
    series: [
      { name: s.ref, type: "line", showSymbol: false, data: shown.map((p) => [p.date, p.value]) },
      ...(b && shownB ? [{ name: b.ref, type: "line" as const, showSymbol: false, lineStyle: { type: "dashed" as const }, data: shownB.map((p) => [p.date, p.value]) }] : []),
    ],
  }), [s, b, shown, shownB]);

  return (
    <StackLayout gap={3}>
      <PageHeader title="Macro" />
      <Section title="Choose a series">
        {s && (
          <div>
            <Button appearance="bordered" aria-expanded={pickerOpen} aria-controls="series-picker" onClick={() => setPickerOpen((o) => !o)}>{pickerOpen ? "Hide the list" : "Choose another series"}</Button>
          </div>
        )}
        <div id="series-picker" hidden={!!s && !pickerOpen}>
          <div className="picker">
            {GROUPS.map((g) => (
              <div className="picker-group" key={g.title} style={{ "--group": g.colour } as React.CSSProperties}>
                <h3>{g.title}</h3>
                {g.items.map((p) => <Button key={p.ref} appearance="bordered" aria-pressed={s?.ref === p.ref} disabled={busy} onClick={() => load(p.ref)}>{p.label}</Button>)}
              </div>
            ))}
          </div>
        </div>
      </Section>
      <ErrorBanner message={err} />
      {s && option && (
        <Section title={GROUPS.flatMap((g) => g.items).find((p) => p.ref === s.ref)?.label ?? s.title}>
          <FlexLayout gap={1} wrap>
            {MEASURES.map((m) => <Button key={m.id} appearance="bordered" aria-pressed={measure === m.id} onClick={() => setMeasure(m.id)}>{m.label}</Button>)}
          </FlexLayout>
          {measure === "yoy" && shown && !shown.length && <Text color="secondary">No year on year values. The series has no clear frequency, or no values a year apart.</Text>}
          <EChart option={option} />
          <SeriesMeta s={s} />
          <VerifyPill c={check} />
          {b?.latest && s.latest && b.latest < s.latest && <Text color="secondary">The second source runs to {b.latest}, so the {s.latest} value is not cross-checked yet.</Text>}
          {b && <SeriesMeta s={b} />}
        </Section>
      )}
      <Section title="Find any FRED series">
        <FlexLayout gap={1} align="end" wrap>
          <FormField><FormFieldLabel>Search FRED (needs your FRED key)</FormFieldLabel><Input inputProps={onEnter(search, !busy && !!q.trim())} value={q} onChange={(e) => setQ((e.target as HTMLInputElement).value)} /></FormField>
          <Button sentiment="accented" disabled={busy || !q.trim()} onClick={search}>Search</Button>
          <FormField><FormFieldLabel>Or a series ID, for example PCEPI</FormFieldLabel><Input inputProps={onEnter(() => load(`fred:${id.trim().toUpperCase()}`), idReady)} value={id} onChange={(e) => setId((e.target as HTMLInputElement).value)} /></FormField>
          <Button disabled={!idReady} onClick={() => load(`fred:${id.trim().toUpperCase()}`)}>Load</Button>
        </FlexLayout>
        {hits && (
          <div className="table-wrap" tabIndex={0}><table className="data-table">
            <thead><tr><th>ID</th><th>Title</th><th>Freq</th><th>Units</th><th>Last</th><th></th></tr></thead>
            <tbody>
              {hits.map((h) => (
                <tr key={h.id}>
                  <td><code>{h.id}</code></td><td>{h.title}{h.sa && h.sa !== "NSA" ? ` (${h.sa})` : ""}</td><td>{h.freq}</td><td>{h.units}</td><td>{fmtDate(h.end)}</td>
                  <td>{h.fresh ? <Button appearance="bordered" disabled={busy} onClick={() => load(`fred:${h.id}`)}>Chart</Button> : <Text color="secondary">Stale, refused</Text>}</td>
                </tr>
              ))}
              {!hits.length && <tr><td colSpan={6}>No series found.</td></tr>}
            </tbody>
          </table></div>
        )}
      </Section>
    </StackLayout>
  );
}
