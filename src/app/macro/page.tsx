"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button, FlexLayout, FormField, FormFieldLabel, Input, StackLayout, Text } from "@salt-ds/core";
import type { EChartsOption } from "echarts";
import { EChart } from "@/components/EChart";
import { useVault } from "@/components/Providers";
import { onEnter, ErrorBanner, Section, SeriesMeta, VerifyPill, PageHeader } from "@/components/ui";
import { proxyFetch } from "@/lib/client-fetch";
import { loadChecked } from "@/lib/verify-client";
import { OVER_TEXT } from "@/lib/consumer-story";
import { checkFresh } from "@/lib/freshness";
import { fmtDate } from "@/lib/format";
import { arrowOf, Switch, Verdict } from "@/components/summary";
import { basisPoints, CATALOG, findItem, monthsAgo, nameFor, num, readChange, startMeasure, upDown, withUnit } from "@/lib/catalog";
import { missingKey } from "@/lib/check-pairs";
import type { Series } from "@/lib/series";
import { applyMeasure, type Measure } from "@/lib/transform";
import type { Check } from "@/lib/verify";

const MEASURES: { id: Measure; label: string }[] = [
  { id: "level", label: "Actual value" },
  { id: "yoy", label: "Change over a year, %" },
  { id: "pct", label: "Change since last figure, %" },
  { id: "change", label: "Change since last figure" },
];
const SPANS = [[12, "1 year"], [60, "5 years"], [120, "10 years"], [0, "All"]] as const;
const FIRST = "rba:F1/FIRMMCRTD";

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
  const [span, setSpan] = useState<number>(60);
  const started = useRef(false), jump = useRef(false), result = useRef<HTMLDivElement>(null);
  // The pressed button is hidden with the list, so keyboard focus moves to the answer.
  useEffect(() => { if (s && jump.current) { jump.current = false; result.current?.focus(); } }, [s]);

  // Open on a series, the one in the link if there is one, so the page is never blank.
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const asked = new URLSearchParams(window.location.search).get("ref");
    void load(asked ?? FIRST, !asked, false);
  });

  async function load(ref: string, keepOpen = false, focus = true) {
    setBusy(true); setErr(null);
    try {
      const body = await loadChecked(ref, keys);
      setS(body.series); setB(body.secondary); setCheck(body.check); setMeasure(startMeasure(body.series.ref)); setPickerOpen(keepOpen); jump.current = focus;
    } catch (e) { setS(null); setB(null); setCheck(null); setPickerOpen(true); setErr((e as Error).message); }
    setBusy(false);
  }

  async function search() {
    setBusy(true); setErr(null); setHits(null);
    try {
      if (!keys.fred) throw new Error("Searching all of FRED needs your free FRED API key in the Vault.");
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
  const item = s ? findItem(s.ref) : undefined, name = s ? nameFor(s.ref, s.title) : "", digits = item?.digits ?? 2, unit = item?.unit ?? s?.units ?? "";
  const percent = measure === "yoy" || measure === "pct" || unit === "%";
  const option = useMemo<EChartsOption | null>(() => {
    if (!s || !shown) return null;
    const from = (span && monthsAgo(s.points, span)?.date) || "", cut = (pts: { date: string; value: number }[]) => pts.filter((p) => p.date >= from).map((p) => [p.date, p.value]);
    return {
      tooltip: { trigger: "axis", valueFormatter: (v) => `${num(Number(v), percent ? 2 : digits)}${percent ? "%" : ""}` }, grid: { left: 64, right: 16, top: b ? 40 : 16, bottom: 32 },
      xAxis: { type: "time" }, yAxis: { type: "value", scale: true, axisLabel: { formatter: (v: number) => `${v.toLocaleString("en-AU")}${percent ? "%" : ""}` } },
      legend: b ? { top: 0 } : undefined,
      series: [
        { name: b ? `${name}, ${s.ref.split(":")[0].toUpperCase()}` : name, type: "line", showSymbol: false, data: cut(shown) },
        ...(b && shownB ? [{ name: `Second source, ${b.ref.split(":")[0].toUpperCase()}`, type: "line" as const, showSymbol: false, lineStyle: { type: "dashed" as const }, data: cut(shownB) }] : []),
      ],
    };
  }, [s, b, shown, shownB, span, name, digits, percent]);

  // The headline reads prices and output through their yearly change, and everything else as published.
  const story = useMemo(() => {
    if (!s) return null;
    const yearly = startMeasure(s.ref) === "yoy", pts = yearly ? applyMeasure(s.points, "yoy", s.frequency) : s.points, last = pts.at(-1);
    if (!last) return null;
    const d = yearly ? 2 : digits, u = yearly ? "%" : unit, fmt = (v: number) => withUnit(v, u, d);
    const at = [["3 months ago", monthsAgo(pts, 3), OVER_TEXT[3]], ["A year ago", monthsAgo(pts, 12), OVER_TEXT[12]]] as const, ten = pts.filter((p) => p.date >= (monthsAgo(pts, 120)?.date ?? ""));
    const gap = (v: number) => last.value - v, 
      // Rates move in basis points. Prices, currencies and amounts move in %. Gauges with no unit move in their own numbers.
      size = (from: number) => (u === "%" ? basisPoints(gap(from)) : u && from > 0 ? `${num(Math.abs(last.value / from - 1) * 100, 1)}%` : num(Math.abs(gap(from)), d));
    const hi = ten.reduce((a, p) => (p.value > a.value ? p : a)), lo = ten.reduce((a, p) => (p.value < a.value ? p : a));
    return { yearly, last, fmt, year: at[1][1], gap, size, d, stats: [
      ...at.flatMap(([label, p, over]) => (p ? [{ label, value: fmt(p.value), note: `${upDown(gap(p.value), size(p.value), d)} ${over}`, move: readChange(item?.kind, gap(p.value), d), arrow: arrowOf(Number(gap(p.value).toFixed(d))) }] : [])),
      { label: ten.length < pts.length ? "10 year high" : "High on record here", value: fmt(hi.value), note: fmtDate(hi.date) }, { label: ten.length < pts.length ? "10 year low" : "Low on record here", value: fmt(lo.value), note: fmtDate(lo.date) },
    ] };
  }, [s, digits, unit, item]);

  return (
    <StackLayout gap={3}>
      <PageHeader title="Macro">Chart one figure from its official source, see which way it is heading, and check it against a second source.</PageHeader>
      <Section title="Choose a series">
        {s && (
          <div>
            <Button appearance="bordered" aria-expanded={pickerOpen} aria-controls="series-picker" onClick={() => setPickerOpen((o) => !o)}>{pickerOpen ? "Hide the list" : "Choose another series"}</Button>
          </div>
        )}
        <div id="series-picker" hidden={!!s && !pickerOpen}>
          <div className="picker">
            {CATALOG.map((g) => (
              <div className="picker-group" key={g.title} style={{ "--group": g.colour } as React.CSSProperties}>
                <h3>{g.title}</h3>
                {g.items.map((p) => <Button key={p.ref} appearance="bordered" aria-pressed={s?.ref === p.ref} disabled={busy} onClick={() => load(p.ref)}><span>{p.label}{missingKey(p.ref, keys) && <span className="muted small"> needs {missingKey(p.ref, keys)} key</span>}</span></Button>)}
              </div>
            ))}
          </div>
        </div>
      </Section>
      <ErrorBanner message={err} />
      {busy && !s && <Text role="status">Loading</Text>}
      <div ref={result} tabIndex={-1} className="result" hidden={!s || !story}>{s && story && (
        <Verdict label={`${name} summary`} stats={story.stats} title={<>
          <span>{name} {story.yearly ? `${story.last.value < 0 ? "fell" : "rose"} ` : "is "}<em>{story.fmt(story.yearly ? Math.abs(story.last.value) : story.last.value)}</em>{story.yearly ? " over the year" : ""}. </span>
          {story.year && <span>{(() => { const g = story.gap(story.year.value), way = arrowOf(Number(g.toFixed(story.d))); return way === "flat" ? "That is the same as a year ago." : <>That is <em className={readChange(item?.kind, g, story.d)}>{story.size(story.year!.value)} {way === "up" ? "higher" : "lower"}</em> than a year ago.</>; })()}</span>}
        </>}><p className="verdict-text">{s.ref.startsWith("imf:WEO/") ? `Latest figure is the IMF's estimate for ${story.last.date.slice(0, 4)}.` : s.frequency === "A" ? `Latest figure covers the year ${story.last.date.slice(0, 4)}.` : `Latest figure is for ${fmtDate(story.last.date)}.`}</p></Verdict>
      )}</div>
      {s && option && (
        <Section title={name}>
          <div className="controls">
            <Switch label="Show" options={MEASURES.map((m) => [m.id, m.label] as const)} value={measure} onPick={setMeasure} />
            <Switch label="Period" options={SPANS} value={span} onPick={setSpan} />
          </div>
          {measure === "yoy" && shown && !shown.length && <Text color="secondary">No year on year values. The series has no clear frequency, or no values a year apart.</Text>}
          <EChart option={option} />
          <SeriesMeta s={s} />
          {s.note && <Text><strong>{s.note}</strong></Text>}
          <VerifyPill c={check} />
          {b?.latest && s.latest && b.latest < s.latest && <Text color="secondary">The second source runs to {fmtDate(b.latest)}, so the {fmtDate(s.latest)} value is not cross-checked yet.</Text>}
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
            <thead><tr><th>ID</th><th>Title</th><th>How often</th><th>Units</th><th>Latest</th><th>Chart</th></tr></thead>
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
