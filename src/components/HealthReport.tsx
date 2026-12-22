"use client";
import { useMemo, useState } from "react";
import { Button, Text } from "@salt-ds/core";
import type { EChartsOption } from "echarts";
import { EChart } from "@/components/EChart";
import { Section } from "@/components/ui";
import type { Obs, Scored } from "@/lib/consumer";
import { ABOUT, area, areas, BACK_TEXT, level, MOVE_TEXT, moving, nameOf, scoreAt, show, showChange, takeaways, type Area, type Back, type MeasureView, type Move } from "@/lib/consumer-story";
import { fmtDate } from "@/lib/format";

export interface Panel { name: string; note: string; scored: Scored[]; colour: string }
const tone = (n: number) => (n >= 60 ? "good" : n >= 40 ? "mid" : "weak");
const ICON: Record<Move, string> = { better: "↗", worse: "↘", steady: "→" };

function MoveChip({ move, points }: { move: Move | null; points?: number | null }) {
  if (!move) return <span className="move steady">No earlier figure</span>;
  const n = points == null ? 0 : Math.round(Math.abs(points));
  return <span className={`move ${move}`}><span aria-hidden="true">{ICON[move]}</span> {MOVE_TEXT[move]}{n > 0 && move !== "steady" ? ` ${n}` : ""}</span>;
}

/** Where a score sits from 0 to 100 (solid) and where it was (hollow). The band in the middle is the normal range. */
function Meter({ score, was, when, small }: { score: number; was: number | null; when: string; small?: boolean }) {
  const label = `Score ${score.toFixed(0)} out of 100${was === null ? "" : `, ${was.toFixed(0)} ${when}`}`;
  return (
    <div className={`meter${small ? " small" : ""}`} role="img" aria-label={label} title={label}>
      <span className="meter-band" />
      {was !== null && <span className={`meter-line ${score >= was ? "better" : "worse"}`} style={{ left: `${Math.min(score, was)}%`, width: `${Math.abs(score - was)}%` }} />}
      {was !== null && <span className="meter-was" style={{ left: `${was}%` }} />}
      <span className={`meter-now ${tone(score)}`} style={{ left: `${score}%` }} />
    </div>
  );
}

function Spark({ points }: { points: Obs[] }) {
  const from = `${Number(points[points.length - 1].date.slice(0, 4)) - 3}${points[points.length - 1].date.slice(4)}`;
  const v = points.filter((p) => p.date >= from).map((p) => p.value);
  if (v.length < 2) return null;
  const lo = Math.min(...v), span = Math.max(...v) - lo || 1;
  return <svg className="mini-spark" viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true"><polyline points={v.map((n, i) => `${(i / (v.length - 1)) * 100},${25 - ((n - lo) / span) * 22}`).join(" ")} /></svg>;
}

function MeasureChart({ v }: { v: MeasureView }) {
  const option = useMemo<EChartsOption>(() => {
    const end = v.s.series[v.s.series.length - 1].date, from = `${Number(end.slice(0, 4)) - 10}${end.slice(4)}`;
    return {
      tooltip: { trigger: "axis", valueFormatter: (n) => show(v.s, Number(n)) }, grid: { left: 64, right: 24, top: 24, bottom: 32 },
      xAxis: { type: "time" }, yAxis: { type: "value", scale: true },
      series: [{ type: "line", name: nameOf(v.s), showSymbol: false, data: v.s.series.filter((p) => p.date > from).map((p) => [p.date, p.value]),
        markLine: { symbol: "none", silent: true, lineStyle: { type: "dashed", color: "#22304a" }, label: { position: "insideStartTop", formatter: "10 year average", color: "#22304a" }, data: [{ yAxis: v.s.mean }] } }],
    };
  }, [v]);
  return <div className="chart-mid"><EChart option={option} /></div>;
}

function AreaRow({ a, back }: { a: Area; back: Back }) {
  const [open, setOpen] = useState(false);
  const [pick, setPick] = useState<string | null>(null);
  const chosen = a.items.find((v) => v.s.ind.id === pick) ?? a.items[0], when = BACK_TEXT[back];
  const worse = a.items.filter((v) => v.move === "worse").length, better = a.items.filter((v) => v.move === "better").length;
  return (
    <div className={`area ${tone(a.score)}`}>
      <button type="button" className="area-head" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className="area-name"><strong>{a.name}</strong><span>{ABOUT[a.name]}</span></span>
        <span className="area-score"><b>{a.score.toFixed(0)}</b><span>{level(a.score)}</span></span>
        <Meter score={a.score} was={a.was} when={when} />
        <span className="area-move"><MoveChip move={a.move} points={a.change} /><span>{worse} of {a.items.length} worse, {better} better</span></span>
        <span className="area-open">{open ? "Hide" : "Details"}</span>
      </button>
      {open && (
        <div className="area-body">
          <div className="table-wrap" tabIndex={0}><table className="data-table stack">
            <thead><tr><th>Measure</th><th className="num">Now</th><th className="num">{when.replace(/^./, (c) => c.toUpperCase())}</th><th>Change</th><th>Against 10 year average</th><th>3 years</th><th>Chart</th></tr></thead>
            <tbody>{a.items.map((v) => (
              <tr key={v.s.ind.id}>
                <th scope="row">{nameOf(v.s)}<span className="sub">{fmtDate(v.s.date)}, {v.s.ind.id}</span></th>
                <td className="num" data-label="Now"><strong>{show(v.s, v.now)}</strong></td>
                <td className="num" data-label={when.replace(/^./, (c) => c.toUpperCase())}>{v.was ? show(v.s, v.was.value) : "No figure"}</td>
                <td data-label="Change">{v.change === null ? "" : <span className="change">{show(v.s, v.now) === show(v.s, v.was!.value) ? "No change" : `${v.change > 0 ? "Up" : "Down"} ${showChange(v.s, v.change)}`} <MoveChip move={v.move} /></span>}</td>
                <td data-label="Against 10 year average"><Meter small score={v.score} was={v.wasScore} when={when} /></td>
                <td className="spark-cell"><Spark points={v.s.series} /></td>
                <td><Button appearance="transparent" aria-label={`Chart ${nameOf(v.s)}`} aria-pressed={chosen === v} onClick={() => setPick(v.s.ind.id)}>Chart</Button></td>
              </tr>
            ))}</tbody>
          </table></div>
          <h3>{nameOf(chosen.s)}, last 10 years</h3>
          <Text color="secondary">{chosen.s.ind.higherIsBetter ? "Higher is healthier." : "Lower is healthier."} Official name: {chosen.s.ind.label}.</Text>
          <MeasureChart v={chosen} />
        </div>
      )}
    </div>
  );
}

function Legend({ when }: { when: string }) {
  return <p className="legend"><span><i className="dot now" /> Now</span><span><i className="dot was" /> {when.replace(/^./, (c) => c.toUpperCase())}</span><span><i className="band" /> Normal range, 40 to 60</span><span>Further right is healthier</span></p>;
}

export function HealthReport({ who, panels }: { who: string; panels: Panel[] }) {
  const [back, setBack] = useState<Back>(12);
  const when = BACK_TEXT[back];
  const live = useMemo(() => panels.filter((p) => p.scored.length), [panels]);
  const totals = useMemo(() => live.map((p) => ({ p, a: area(p.name, p.scored, back) })), [live, back]);
  const split = useMemo(() => live.map((p) => ({ p, list: areas(p.scored, back).sort((a, b) => a.score - b.score) })), [live, back]);
  const points = useMemo(() => takeaways(split.flatMap((x) => x.list), back), [split, back]);
  const trend = useMemo<EChartsOption>(() => ({
    tooltip: { trigger: "axis", valueFormatter: (v) => Number(v).toFixed(0) }, legend: live.length > 1 ? { top: 0 } : undefined, grid: { left: 40, right: 24, top: live.length > 1 ? 40 : 16, bottom: 28 },
    xAxis: { type: "category", boundaryGap: false, data: Array.from({ length: 37 }, (_, i) => (i === 36 ? "Now" : `${36 - i} months ago`)), axisLabel: { interval: (i: number) => i % 12 === 0, formatter: (t: string) => ({ "36 months ago": "3 years ago", "24 months ago": "2 years ago", "12 months ago": "1 year ago" })[t] ?? t, alignMinLabel: "left", alignMaxLabel: "right" } },
    yAxis: { type: "value", min: (v) => Math.min(30, Math.floor(v.min / 10) * 10), max: (v) => Math.max(70, Math.ceil(v.max / 10) * 10), interval: 10 },
    series: live.map((p, i) => ({ type: "line", name: p.name, showSymbol: false, lineStyle: { width: 3, color: p.colour }, itemStyle: { color: p.colour }, data: Array.from({ length: 37 }, (_, k) => scoreAt(p.scored, 36 - k)),
      ...(i === 0 ? { markArea: { silent: true, itemStyle: { color: "rgba(199,119,0,0.10)" }, data: [[{ yAxis: 40 }, { yAxis: 60 }]] } } : {}) })),
  }), [live]);

  if (!live.length) return null;
  return (
    <>
      <section className="verdict" aria-label={`${who} summary`}>
        <div className="verdict-top">
          <h2>{totals.map(({ a }) => <span key={a.name}>{live.length > 1 ? `${who === "US households" ? "US " : ""}${a.name.toLowerCase()}`.replace(/^./, (c) => c.toUpperCase()) : who} are <em className={tone(a.score)}>{level(a.score)}</em> and <em className={a.move ?? "steady"}>{moving(a.move)}</em>. </span>)}</h2>
          <div className="switch" role="group" aria-label="Compare with">
            <span>Compare with</span>
            {([3, 12] as Back[]).map((b) => <button key={b} type="button" aria-pressed={back === b} onClick={() => setBack(b)}>{BACK_TEXT[b].replace(/^./, (c) => c.toUpperCase())}</button>)}
          </div>
        </div>
        <div className="verdict-panels">
          {totals.map(({ p, a }) => (
            <div key={p.name} className="verdict-panel">
              <h3>{p.name}</h3><p>{p.note}</p>
              <div className="verdict-num"><b>{a.score.toFixed(0)}</b><span>out of 100{a.was !== null && <><br />{a.was.toFixed(0)} {when}</>}</span><MoveChip move={a.move} points={a.change} /></div>
              <Meter score={a.score} was={a.was} when={when} />
            </div>
          ))}
        </div>
      </section>

      <Section title="What to take from this">
        <div className="takeaways">{points.map((t) => <div key={t.label} className={`takeaway ${t.tone}`}><span>{t.label}</span><h3>{t.title}</h3>{t.text && <p>{t.text}</p>}{t.facts && <ul>{t.facts.map((f) => <li key={f.name}><span>{f.name}</span><span className="fact"><b>{f.now}</b> {f.was} {f.move && <span className={`arrow ${f.move}`} role="img" aria-label={MOVE_TEXT[f.move]} title={MOVE_TEXT[f.move]}>{ICON[f.move]}</span>}</span></li>)}</ul>}</div>)}</div>
      </Section>

      <Section title="Which way it has been heading">
        <div className="chart-mid"><EChart option={trend} /></div>
        <Text color="secondary">Scores over 3 years, all measured on today&apos;s scale. The shaded band is the normal range.</Text>
      </Section>

      {split.map(({ p, list }) => (
        <Section key={p.name} title={live.length > 1 ? `${p.name}, weakest first` : "Areas, weakest first"}>
          <Legend when={when} />
          <div className="areas">{list.map((a) => <AreaRow key={a.name} a={a} back={back} />)}</div>
        </Section>
      ))}
    </>
  );
}
