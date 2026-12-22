"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Button, Text } from "@salt-ds/core";
import type { EChartsOption } from "echarts";
import { EChart } from "@/components/EChart";
import { useVault } from "@/components/Providers";
import { AreaRow, BackSwitch, Legend, Meter, MoveChip, TakeawayGrid, tone, trendOption } from "@/components/report";
import { ErrorBanner, PageHeader, Section } from "@/components/ui";
import type { Obs } from "@/lib/consumer";
import { area, areas, BACK_TEXT, earlier, moverCards, moving, view, type Back, type Takeaway } from "@/lib/consumer-story";
import { fmtDate } from "@/lib/format";
import { agree, bets, betsCard, curveCard, flowWord, MOOD, pct, percentile, rotation, sectorCard, SECTORS, side, stretch, vixCard, type Bet, type Sector } from "@/lib/sentiment";
import { keptFred, loadFred, loadPositions, loadSectors, loadSlopes, loadVix, type FredLoad } from "@/lib/sentiment-load";

type Loading<T> = { data: T | null; err: string | null };
/** Loads once when the page opens. */
function useOnce<T>(load: () => Promise<T>): Loading<T> {
  const [state, set] = useState<Loading<T>>({ data: null, err: null });
  useEffect(() => { load().then((data) => set({ data, err: null }), (e: Error) => set({ data: null, err: e.message })); }, [load]);
  return state;
}
const whole = (n: number) => n.toLocaleString("en-AU");
const cap = (t: string) => t.replace(/^./, (c) => c.toUpperCase());

const line = (points: Obs[], name: string, digits: number): EChartsOption => ({
  tooltip: { trigger: "axis", valueFormatter: (v) => Number(v).toFixed(digits) }, grid: { left: 48, right: 24, top: 32, bottom: 32 },
  xAxis: { type: "time" }, yAxis: { type: "value", scale: true, name, nameTextStyle: { align: "left" } },
  series: [{ name, type: "line", showSymbol: false, data: points.map((p) => [p.date, p.value]) }],
});

const waiting = (label: string, err: string | null): Takeaway => ({ label, title: err ? "Did not load" : "Loading", text: err ?? undefined, tone: "info" });

const SPANS = [["week", "1 week"], ["month", "1 month"], ["quarter", "3 months"]] as const;
function SectorBars({ sectors }: { sectors: Sector[] }) {
  const [span, setSpan] = useState<"week" | "month" | "quarter">("month");
  const rows = [...sectors].sort((a, b) => b[span] - a[span]), top = Math.max(1, ...rows.map((r) => Math.abs(r[span])));
  return (
    <>
      <div className="health-bar"><div role="group" aria-label="Period">{SPANS.map(([k, t]) => <Button key={k} appearance="bordered" aria-pressed={span === k} onClick={() => setSpan(k)}>{t}</Button>)}</div></div>
      <ul className="bars">{rows.map((r) => {
        const w = (Math.abs(r[span]) / top) * 50, up = r[span] >= 0;
        return (
          <li key={r.symbol} title={`${r.name} ${pct(r[span])}`}>
            <span className="bar-name"><strong>{r.name}</strong><span>{r.type}, {r.symbol}</span></span>
            <span className="bar-track" aria-hidden="true"><i className={up ? "up" : "down"} style={{ width: `${w}%`, left: `${up ? 50 : 50 - w}%` }} /></span>
            <b className="bar-value">{pct(r[span])}</b>
            <span className={`move ${r.flow >= 60 ? "better" : r.flow <= 40 ? "worse" : "steady"}`}>{flowWord(r.flow)} {r.flow.toFixed(0)}</span>
          </li>
        );
      })}</ul>
    </>
  );
}

function BetRow({ b, when }: { b: Bet; when: string }) {
  const [open, setOpen] = useState(false);
  const { p } = b, chart = useMemo(() => line(p.history, "% of open interest", 1), [p]);
  return (
    <div className="area info">
      <button type="button" className="area-head" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className="area-name"><strong>{p.contract.name}</strong><span>{stretch(p, b.rank)}</span></span>
        <span className="area-score"><b>{b.rank.toFixed(0)}</b><span>{side(p).toLowerCase()}</span></span>
        <Meter plain score={b.rank} was={b.wasRank} when={when} />
        <span className="area-move"><span className="move steady">{b.shift === null ? "No earlier figure" : <><span aria-hidden="true">{b.shift === "more bullish" ? "↑" : b.shift === "more bearish" ? "↓" : "→"}</span> {cap(b.shift)}</>}</span></span>
        <span className="area-open">{open ? "Hide" : "Details"}</span>
      </button>
      {open && (
        <div className="area-body">
          <p>{side(p)} {whole(Math.abs(p.net))} contracts, {Math.abs(p.share).toFixed(1)}% of all open contracts.{p.change !== null && p.previous ? ` ${p.change === 0 ? "No change" : `Funds moved ${whole(Math.abs(p.change))} contracts ${p.change > 0 ? "towards buying" : "towards selling"}`} since the report for ${fmtDate(p.previous)}.` : ""}</p>
          <h3>Net position, last 3 years</h3>
          <div className="chart-mid"><EChart option={chart} /></div>
        </div>
      )}
    </div>
  );
}

export default function Sentiment() {
  const { keys } = useVault();
  const vix = useOnce(loadVix), slopes = useOnce(loadSlopes), cot = useOnce(loadPositions), sectors = useOnce(loadSectors);
  const [fred, setFred] = useState<FredLoad | null>(keptFred);
  const [back, setBack] = useState<Back>(3);
  const [allBets, setAllBets] = useState(false);
  const key = keys.fred ?? "", when = BACK_TEXT[back];

  useEffect(() => {
    if (fred || !key) return;
    let live = true;
    loadFred(key).then((r) => { if (live) setFred(r); });
    return () => { live = false; };
  }, [key, fred]);

  const scored = useMemo(() => fred?.scored ?? [], [fred]);
  const total = useMemo(() => (scored.length ? area("Sentiment score", scored, back) : null), [scored, back]);
  const list = useMemo(() => areas(scored, back).sort((a, b) => a.score - b.score), [scored, back]);
  const trend = useMemo(() => trendOption([{ name: "Sentiment score", note: "", scored, colour: "#0050c8" }]), [scored]);
  const vixChart = useMemo(() => (vix.data ? line(vix.data.all.slice(-756), "VIX", 2) : null), [vix.data]);
  const ranked = useMemo(() => (cot.data ? bets(cot.data, back) : []), [cot.data, back]);
  const checks = useMemo(() => (fred ? [
    { label: "VIX", from: "CBOE", r: vix.data && fred.raw.VIXCLS ? agree(vix.data.all, fred.raw.VIXCLS, 0.01) : null },
    { label: "10 year less 2 year", from: "US Treasury", r: slopes.data && fred.raw.T10Y2Y ? agree(slopes.data.y2, fred.raw.T10Y2Y, 0.02) : null },
    { label: "10 year less 3 month", from: "US Treasury", r: slopes.data && fred.raw.T10Y3M ? agree(slopes.data.m3, fred.raw.T10Y3M, 0.02) : null },
  ] : []), [fred, vix.data, slopes.data]);

  const v = vix.data ? view(vix.data.scored, back) : null, rank = vix.data ? percentile(vix.data.all, 10) : null, rot = sectors.data ? rotation(sectors.data) : null;
  const missing = sectors.data ? Object.keys(SECTORS).filter((s) => !sectors.data!.some((x) => x.symbol === s)) : [];
  const cards: Takeaway[] = [
    vix.data ? vixCard(vix.data.scored, vix.data.all, back) : waiting("Fear (VIX)", vix.err),
    sectors.data ? sectorCard(sectors.data) : waiting("Sectors over 1 month", sectors.err),
    slopes.data ? curveCard(slopes.data, back) : waiting("Yield curve", slopes.err),
    cot.data ? betsCard(ranked) : waiting("Hedge fund bets", cot.err),
    ...(list.length ? moverCards(list, back) : []),
  ];

  return (
    <div className="health">
      <PageHeader title="Market sentiment">How nervous or confident US markets are, which way that is moving and what is driving it.</PageHeader>

      <section className="verdict" aria-label="Market sentiment summary">
        <div className="verdict-top">
          <h2>
            {v && rank !== null ? <span>Fear is <em className={rank >= 80 ? "weak" : rank >= 40 ? "mid" : "good"}>{rank >= 80 ? "high" : rank >= 40 ? "normal" : "low"}</em>{v.move && <> and <em className={v.move}>{v.move === "better" ? "easing" : v.move === "worse" ? "rising" : "steady"}</em></>}. </span> : <span>{vix.err ? "The VIX did not load. " : "Loading the VIX. "}</span>}
            {rot && <span>{rot.gap > 1 ? <>Investors <em className="good">favour riskier sectors</em>. </> : rot.gap < -1 ? <>Investors <em className="weak">favour safer sectors</em>. </> : <>Riskier and safer sectors are <em className="mid">level</em>. </>}</span>}
            {total && <span>Overall, conditions are <em className={tone(total.score)}>{MOOD.level(total.score)}</em> and <em className={total.move ?? "steady"}>{moving(total.move)}</em>. </span>}
          </h2>
          <BackSwitch back={back} onBack={setBack} />
        </div>
        <div className="verdict-panels">
          <div className="verdict-panel"><h3>VIX</h3><p>The swing traders expect in US shares. Lower is calmer.</p>
            {v ? <><div className="verdict-num"><b>{v.now.toFixed(2)}</b><span>{fmtDate(v.s.date)}{v.was && <><br />{v.was.value.toFixed(2)} {when}</>}</span><MoveChip move={v.move} /></div><Meter score={v.score} was={v.wasScore} when={when} /></> : <p>{vix.err ?? "Loading"}</p>}
          </div>
          <div className="verdict-panel"><h3>Sentiment score</h3><p>Volatility, credit, lending and public mood. Higher is calmer.</p>
            {total ? <><div className="verdict-num"><b>{total.score.toFixed(0)}</b><span>out of 100{total.was !== null && <><br />{total.was.toFixed(0)} {when}</>}</span><MoveChip move={total.move} points={total.change} /></div><Meter score={total.score} was={total.was} when={when} /></>
              : <p className="verdict-wait">{fred ? "No FRED measure loaded." : key ? "Loading FRED figures" : <>This score uses FRED. <Link href="/vault">Unlock the Vault</Link> to see it.</>}</p>}
          </div>
        </div>
      </section>
      {fred && fred.failed.length > 0 && <ErrorBanner message={`Some FRED data did not load, so it is left out. ${fred.failed.join("; ")}`} />}

      <Section title="What to take from this"><TakeawayGrid points={cards} /></Section>

      <Section title="Which way it has been heading">
        <div className="split">
          <div><h3 className="chart-title">VIX, last 3 years</h3>{vixChart ? <div className="chart-mid"><EChart option={vixChart} /></div> : <Text>{vix.err ?? "Loading"}</Text>}</div>
          {total && <div><h3 className="chart-title">Sentiment score, last 3 years</h3><div className="chart-mid"><EChart option={trend} /></div><Text color="secondary">Measured on today&apos;s scale. The shaded band is the normal range.</Text></div>}
        </div>
      </Section>

      {list.length > 0 && <Section title="Where the stress is, most stressed first"><Legend when={when} right={MOOD.right} /><div className="areas">{list.map((a) => <AreaRow key={a.name} a={a} back={back} words={MOOD} />)}</div></Section>}

      <Section title="Sectors, best first">
        <Text color="secondary">Price change of the 11 S&amp;P 500 sector funds, without dividends. The label on the right is the 14 day money flow index: 60 or more suggests buying, 40 or less suggests selling.</Text>
        {!sectors.data && !sectors.err && <Text>Loading</Text>}
        <ErrorBanner message={sectors.err} />
        {missing.length > 0 && <ErrorBanner message={`Left out because Yahoo sent too little data: ${missing.join(", ")}.`} />}
        {sectors.data && <><SectorBars sectors={sectors.data} /><Text color="secondary">Prices to {fmtDate(sectors.data[0].date)} from Yahoo Finance through yfinance, an unofficial source. One source only.</Text></>}
      </Section>

      <Section title="Hedge fund bets, most stretched first">
        <Text color="secondary">Where each net position sits in its own last 3 years. 100 is the most bullish they have been and 0 the most bearish. A market can be net short and still rank high, which means funds were more short before.</Text>
        {!cot.data && !cot.err && <Text>Loading</Text>}
        <ErrorBanner message={cot.err} />
        {ranked.length > 0 && <>
          <p className="legend"><span><i className="dot now" /> Now</span><span><i className="dot was" /> {cap(when)}</span><span>Further right is more bullish</span></p>
          <div className="areas">{(allBets ? ranked : ranked.slice(0, 6)).map((b) => <BetRow key={b.p.contract.code} b={b} when={when} />)}</div>
          {ranked.length > 6 && <div><Button appearance="bordered" aria-expanded={allBets} onClick={() => setAllBets((x) => !x)}>{allBets ? "Show the 6 most stretched" : `Show all ${ranked.length} markets`}</Button></div>}
          <Text color="secondary">Positions at {fmtDate(ranked[0].p.date)}. Source: US Commodity Futures Trading Commission, the only publisher of these figures. Large Treasury shorts are often one side of a trade that also owns the bonds, so they are weak evidence of a bearish view.</Text>
        </>}
      </Section>

      {checks.length > 0 && (
        <Section title="Checked against a second source">
          <ul className="checks">{checks.map((c) => <li key={c.label}><span className={`move ${c.r ? (c.r.ok ? "better" : "worse") : "steady"}`}>{c.r ? (c.r.ok ? "Match" : "Differ") : "Not checked"}</span> <strong>{c.label}</strong> {c.r ? `${c.r.a.toFixed(2)} from ${c.from}, ${c.r.b.toFixed(2)} from FRED, ${fmtDate(c.r.date)}` : "One source did not load, or they share no date."}</li>)}</ul>
        </Section>
      )}

      {fred && fred.background.length > 0 && (
        <Section title="Background">
          <Text color="secondary">Not scored, because a rise in these is neither clearly good nor clearly bad for sentiment.</Text>
          <div className="table-wrap" tabIndex={0}><table className="data-table">
            <thead><tr><th>Measure</th><th className="num">Now</th><th className="num">{cap(when)}</th><th>Change</th><th>Date</th></tr></thead>
            <tbody>{fred.background.map((c) => { const last = c.series[c.series.length - 1], was = earlier(c.series, back, c.id === "M2SL" ? "M" : "D"), d = was ? Number((last.value - was.value).toFixed(2)) : null; return <tr key={c.id}><td>{c.label}, {c.unit}</td><td className="num"><strong>{last.value.toFixed(2)}</strong></td><td className="num">{was ? was.value.toFixed(2) : "No figure"}</td><td>{d === null ? "" : d === 0 ? "No change" : `${d > 0 ? "Up" : "Down"} ${Math.abs(d).toFixed(2)}`}</td><td>{fmtDate(last.date)}</td></tr>; })}</tbody>
          </table></div>
        </Section>
      )}

      <details className="source"><summary>How the scores work, and sources</summary>
        <p>The sentiment score is this dashboard&apos;s own model and describes conditions now. It does not forecast prices. A score of 50 is a measure&apos;s average over its latest 10 years, or less where the series is shorter. Each standard deviation in the calmer direction adds 20 points, limited to 0 to 100. Measures average into areas, and areas count equally.</p>
        <p>Earlier figures are placed on today&apos;s scale. A measure counts as improving or worsening when it moves 5 points or more, and an area or the total when it moves 3 or more. An area with a single measure needs 5. A futures position counts as more bullish or bearish when its rank moves 10 or more.</p>
        <p>Riskier sectors are the cyclical ones and safer sectors are the defensive ones: staples, real estate, utilities and health care. One side leads when its average 1 month move is more than 1 point ahead.</p>
        <p>Sources: CBOE for the VIX, US Treasury for the yield curve, the CFTC for futures, Yahoo Finance for sectors, and FRED, Federal Reserve Bank of St. Louis, for the rest. FRED carries only 3 years of the high yield spread. See also <Link href="/consumer">Consumer health</Link> and <Link href="/economy">US economy</Link>.</p>
      </details>
    </div>
  );
}
