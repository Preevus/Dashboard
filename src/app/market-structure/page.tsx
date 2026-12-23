"use client";
import { useMemo, useState } from "react";
import { Button, FormField, FormFieldLabel, Input, Text } from "@salt-ds/core";
import type { EChartsOption } from "echarts";
import { EChart } from "@/components/EChart";
import { useVault } from "@/components/Providers";
import { arrowOf, Empty, NeedsKey, Verdict } from "@/components/summary";
import { ErrorBanner, onEnter, PageHeader, Section, SeriesMeta } from "@/components/ui";
import { num } from "@/lib/catalog";
import { proxyFetch } from "@/lib/client-fetch";
import { fmtBig, fmtDate } from "@/lib/format";
import type { Series } from "@/lib/series";
import { shortStory } from "@/lib/stories";

const PARTS = [
  { id: "ratio", label: "Share of trading that was short selling", path: "regShoDaily/short_ratio", about: "The share of each day's reported off exchange volume that was sold short. Market makers sell short to fill orders, so a high figure on its own is normal. A jump from the usual level is what to look for.", show: (v: number) => `${num(v * 100, 1)}%` },
  { id: "interest", label: "Shares still sold short", path: "consolidatedShortInterest/short_interest", about: "Shares borrowed and sold that have not been bought back, reported twice a month. A rise means more money is betting on a fall.", show: (v: number) => fmtBig(String(v)) },
  { id: "cover", label: "Days needed to buy them back", path: "consolidatedShortInterest/days_to_cover", about: "Shares sold short divided by average daily volume. The higher it is, the longer short sellers would need to get out, and the sharper a squeeze could be.", show: (v: number) => `${num(v, 1)} days` },
] as const;
type Id = (typeof PARTS)[number]["id"];

function Bars({ s, show }: { s: Series; show: (v: number) => string }) {
  const option = useMemo<EChartsOption>(() => ({
    tooltip: { trigger: "axis", valueFormatter: (v) => show(Number(v)) }, grid: { left: 72, right: 16, top: 16, bottom: 32 },
    xAxis: { type: "category", data: s.points.map((p) => fmtDate(p.date)) }, yAxis: { type: "value", axisLabel: { formatter: (v: number) => show(v) } },
    series: [{ type: "bar", barMaxWidth: 28, itemStyle: { borderRadius: [4, 4, 0, 0] }, data: s.points.map((p) => p.value) }],
  }), [s, show]);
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
    setBad([]); setGot({}); setBusy(true); setLoaded(sym);
    const out: Partial<Record<Id, Series>> = {}, failed: string[] = [];
    await Promise.all(PARTS.map(async (p) => {
      try { out[p.id] = await proxyFetch<Series>("finra", { series: `finra:otcMarket/${p.path}?symbol=${sym}` }, keys.finra); }
      catch (e) { failed.push(`${p.label}: ${(e as Error).message}`); }
    }));
    setGot(out); setBad(failed); setBusy(false);
  }

  const st = useMemo(() => shortStory(got.ratio?.points ?? null, got.interest?.points ?? null, got.cover?.points ?? null), [got]);
  const jump = st.ratio ? st.ratio.now - st.ratio.usual : 0, any = Object.keys(got).length > 0, moved = st.interest?.pct ?? null;
  return (
    <div className="health">
      <PageHeader title="Short selling">How heavily a US share is being bet against, from FINRA, the US brokers&apos; regulator.</PageHeader>
      <div className="form-row">
        <FormField><FormFieldLabel>Symbol</FormFieldLabel><Input value={symbol} inputProps={onEnter(load, !busy && !!symbol.trim())} onChange={(e) => setSymbol((e.target as HTMLInputElement).value)} /></FormField>
        <Button sentiment="accented" onClick={load} disabled={busy || !symbol.trim()}>{busy ? "Loading" : "Show short selling"}</Button>
      </div>
      <ErrorBanner message={bad.length ? `${any ? "Some data did not load. " : ""}${[...new Set(bad)].join("; ")}` : null} />
      {!any && !busy && !bad.length && (keys.finra ? <Empty title="Enter a symbol to start"><p>You will see how much of the trading is short selling, how many shares are still sold short, and how long it would take to buy them back.</p></Empty> : <NeedsKey names="FINRA" what="short selling" />)}
      {any && (
        <Verdict label={`${loaded} short selling summary`} title={<>
          {st.interest && <span>{moved === null ? `${fmtBig(String(st.interest.now))} ${loaded} shares are sold short` : <>Bets against {loaded} are <em className={moved >= 5 ? "weak" : moved <= -5 ? "good" : "mid"}>{moved >= 5 ? "growing" : moved <= -5 ? "shrinking" : "little changed"}</em></>}. </span>}
          {st.ratio && <span>Daily short selling is <em className={jump >= 5 ? "weak" : jump <= -5 ? "good" : "mid"}>{jump >= 5 ? "above" : jump <= -5 ? "below" : "close to"}</em> its usual level. </span>}
        </>} stats={[
          ...(st.interest ? [{ label: "Shares sold short", value: fmtBig(String(st.interest.now)), ...(moved === null ? {} : { note: `${moved > 0 ? "Up" : moved < 0 ? "Down" : "No change,"} ${num(Math.abs(moved), 1)}% since ${fmtDate(st.interest.since!)}`, move: (moved > 0 ? "worse" : moved < 0 ? "better" : "steady") as "worse", arrow: arrowOf(moved) }) }] : []),
          ...(st.cover ? [{ label: "Days to buy them back", value: num(st.cover.now, 1), note: st.cover.was === null ? undefined : `was ${num(st.cover.was, 1)}` }] : []),
          ...(st.ratio ? [{ label: "Short share of volume", value: `${num(st.ratio.now, 1)}%`, note: `average ${num(st.ratio.usual, 1)}% in this period` }] : []),
        ]} />
      )}
      {PARTS.map((p) => { const s = got[p.id]; return s && <Section key={p.id} title={p.label}><Text>{p.about}</Text><Bars s={s} show={p.show} /><SeriesMeta s={s} name={`${p.label}, ${loaded}`} show={p.show} /></Section>; })}
      <Text color="secondary">Source and owner of the data: FINRA. Its terms allow non-commercial personal or professional use, with FINRA credited. Daily volume counts as above or below usual when it is 5% or more of total volume away from the average shown.</Text>
    </div>
  );
}
