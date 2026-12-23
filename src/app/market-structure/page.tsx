"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button, FormField, FormFieldLabel, Input, Text } from "@salt-ds/core";
import type { EChartsOption } from "echarts";
import { EChart } from "@/components/EChart";
import { useVault } from "@/components/Providers";
import { arrowOf, Verdict } from "@/components/summary";
import { ErrorBanner, onEnter, PageHeader, Section, SeriesMeta } from "@/components/ui";
import { num } from "@/lib/catalog";
import { proxyFetch } from "@/lib/client-fetch";
import { fmtBig, fmtDate } from "@/lib/format";
import type { Series } from "@/lib/series";
import { shortStory } from "@/lib/stories";

const count = (v: number) => (Math.abs(v) < 1e6 ? num(v, 0) : fmtBig(String(v)));
const PARTS = [
  { id: "ratio", label: "Share of trading that was short selling", path: "regShoDaily/short_ratio", about: "The share of each day's reported off exchange volume that was sold short. The dashed line is the usual level. Market makers sell short to fill orders, so a high figure on its own is normal. A jump from the usual level is what to look for.", show: (v: number) => `${num(v * 100, 1)}%` },
  { id: "interest", label: "Shares still sold short", path: "consolidatedShortInterest/short_interest", about: "Shares borrowed and sold that have not been bought back, reported twice a month. A rise means more money is betting on a fall.", show: (v: number) => count(v) },
  { id: "cover", label: "Days needed to buy them back", path: "consolidatedShortInterest/days_to_cover", about: "Shares sold short divided by average daily volume. The higher it is, the longer short sellers would need to get out, and the sharper a squeeze could be.", show: (v: number) => `${num(v, 1)} days` },
] as const;
type Id = (typeof PARTS)[number]["id"];

function Bars({ s, show, usual }: { s: Series; show: (v: number) => string; usual?: number }) {
  const option = useMemo<EChartsOption>(() => ({
    tooltip: { trigger: "axis", valueFormatter: (v) => show(Number(v)) }, grid: { left: 72, right: 16, top: 16, bottom: 32 },
    xAxis: { type: "category", data: s.points.map((p) => fmtDate(p.date)) }, yAxis: { type: "value", axisLabel: { formatter: (v: number) => show(v) } },
    series: [{ type: "bar", barMaxWidth: 28, itemStyle: { borderRadius: [4, 4, 0, 0] }, data: s.points.map((p) => p.value),
      ...(usual === undefined ? {} : { markLine: { silent: true, symbol: "none", label: { show: false }, lineStyle: { type: "dashed" as const, width: 2, color: "#C2410C" }, data: [{ yAxis: usual }] } }) }],
  }), [s, show, usual]);
  return <div className="chart-mid"><EChart option={option} label="Bar chart of this measure over time" /></div>;
}

export default function MarketStructure() {
  const { keys } = useVault();
  const [symbol, setSymbol] = useState("AAPL");
  const [loaded, setLoaded] = useState("");
  const [got, setGot] = useState<Partial<Record<Id, Series>>>({});
  const [bad, setBad] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  async function load() {
    const sym = symbol.trim().toUpperCase();
    if (!sym) return;
    setBad([]); setGot({}); setBusy(true); setLoaded(sym);
    const out: Partial<Record<Id, Series>> = {}, failed: { label: string; why: string }[] = [];
    await Promise.all(PARTS.map(async (p) => {
      try { out[p.id] = await proxyFetch<Series>("finra", { series: `finra:otcMarket/${p.path}?symbol=${encodeURIComponent(sym)}` }, keys.finra); }
      catch (e) { failed.push({ label: p.label, why: (e as Error).message }); }
    }));
    setGot(out); // The same reason is said once, however many measures it stopped.
    setBad([...new Set(failed.map((f) => f.why))].map((why) => { const hit = failed.filter((f) => f.why === why); return hit.length === PARTS.length ? why : `${hit.map((f) => f.label).join(" and ")}: ${why}`; })); setBusy(false);
  }

  // The figures are open to everyone, so the page starts with an answer.
  const first = useRef(true);
  useEffect(() => { if (first.current) { first.current = false; void load(); } }); // eslint-disable-line react-hooks/exhaustive-deps

  const st = useMemo(() => shortStory(got.ratio?.points ?? null, got.interest?.points ?? null, got.cover?.points ?? null), [got]);
  const jump = st.ratio && st.ratio.usual !== null ? st.ratio.now - st.ratio.usual : null, any = Object.keys(got).length > 0, moved = st.interest?.pct ?? null;
  return (
    <div className="health">
      <PageHeader title="Short selling">How heavily a US share is being bet against, from FINRA, the US brokers&apos; regulator.</PageHeader>
      <div className="form-row">
        <FormField><FormFieldLabel>Symbol</FormFieldLabel><Input value={symbol} inputProps={onEnter(load, !busy && !!symbol.trim())} onChange={(e) => setSymbol((e.target as HTMLInputElement).value)} /></FormField>
        <Button sentiment="accented" onClick={load} disabled={busy || !symbol.trim()}>{busy ? "Loading" : "Show short selling"}</Button>
      </div>
      <ErrorBanner message={bad.length ? `${any ? "Some data did not load. " : ""}${bad.join(" ")}` : null} />
      {!any && busy && <Text role="status">Loading {loaded} from FINRA.</Text>}
      {any && (
        <Verdict label={`${loaded} short selling summary`} title={<>
          {st.interest && <span>{moved === null ? `${count(st.interest.now)} ${loaded} shares are sold short` : <>Bets against {loaded} are <em className={moved >= 5 ? "weak" : moved <= -5 ? "good" : "mid"}>{moved >= 5 ? "growing" : moved <= -5 ? "shrinking" : "little changed"}</em></>}{st.interest.extreme ? `, with the ${st.interest.extreme} number of shares sold short in a year` : ""}. </span>}
          {jump !== null && <span>Short selling in the last five trading days is <em className={jump >= 5 ? "weak" : jump <= -5 ? "good" : "mid"}>{jump >= 5 ? "above" : jump <= -5 ? "below" : "close to"}</em> its usual level. </span>}
        </>} stats={[
          ...(st.interest ? [{ label: "Shares sold short", value: count(st.interest.now), ...(moved === null ? {} : { note: `${moved > 0 ? "Up" : moved < 0 ? "Down" : "No change,"} ${num(Math.abs(moved), 1)}% since ${fmtDate(st.interest.since!)}`, move: (moved > 0 ? "worse" : moved < 0 ? "better" : "steady") as "worse", arrow: arrowOf(moved) }) }] : []),
          ...(st.cover ? [{ label: "Days to buy them back", value: num(st.cover.now, 1), note: st.cover.was === null ? undefined : `was ${num(st.cover.was, 1)} in the report before` }] : []),
          ...(st.ratio ? [{ label: "Short share of volume", value: `${num(st.ratio.now, 1)}%`, note: st.ratio.usual === null ? "average of the last five trading days" : `last five trading days, usually ${num(st.ratio.usual, 1)}%` }] : []),
        ]} />
      )}
      {PARTS.map((p) => { const s = got[p.id]; return s && <Section key={p.id} title={p.label}><Text>{p.about}</Text>{s.note && <Text><strong>{s.note}</strong></Text>}<Bars s={s} show={p.show} usual={p.id === "ratio" && st.ratio?.usual ? st.ratio.usual / 100 : undefined} /><SeriesMeta s={s} name={`${p.label}, ${loaded}`} show={p.show} /></Section>; })}
      <Text color="secondary">Source and owner of the data: FINRA. Its terms allow non-commercial personal or professional use, with FINRA credited. The last five trading days count as above or below usual when their average is 5% or more of total volume away from the average of the days before them. Bets count as growing or shrinking when shares sold short move 5% or more between reports.</Text>
    </div>
  );
}
