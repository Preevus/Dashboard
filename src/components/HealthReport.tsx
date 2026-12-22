"use client";
import { useMemo, useState } from "react";
import { Text } from "@salt-ds/core";
import { EChart } from "@/components/EChart";
import { AreaRow, BackSwitch, Legend, Meter, MoveChip, TakeawayGrid, tone, trendOption, type Panel } from "@/components/report";
import { Section } from "@/components/ui";
import { area, areas, BACK_TEXT, HEALTH, level, moving, takeaways, type Back } from "@/lib/consumer-story";

export function HealthReport({ who, panels }: { who: string; panels: Panel[] }) {
  const [back, setBack] = useState<Back>(12);
  const when = BACK_TEXT[back];
  const live = useMemo(() => panels.filter((p) => p.scored.length), [panels]);
  const totals = useMemo(() => live.map((p) => ({ p, a: area(p.name, p.scored, back) })), [live, back]);
  const split = useMemo(() => live.map((p) => ({ p, list: areas(p.scored, back).sort((a, b) => a.score - b.score) })), [live, back]);
  const points = useMemo(() => takeaways(split.flatMap((x) => x.list), back), [split, back]);
  const trend = useMemo(() => trendOption(live), [live]);

  if (!live.length) return null;
  return (
    <>
      <section className="verdict" aria-label={`${who} summary`}>
        <div className="verdict-top">
          <h2>{totals.map(({ a }) => <span key={a.name}>{live.length > 1 ? `${who === "US households" ? "US " : ""}${a.name.toLowerCase()}`.replace(/^./, (c) => c.toUpperCase()) : who} are <em className={tone(a.score)}>{level(a.score)}</em> and <em className={a.move ?? "steady"}>{moving(a.move)}</em>. </span>)}</h2>
          <BackSwitch back={back} onBack={setBack} />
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
        <TakeawayGrid points={points} />
      </Section>

      <Section title="Which way it has been heading">
        <div className="chart-mid"><EChart option={trend} /></div>
        <Text color="secondary">Scores over 3 years, all measured on today&apos;s scale. The shaded band is the normal range.</Text>
      </Section>

      {split.map(({ p, list }) => (
        <Section key={p.name} title={live.length > 1 ? `${p.name}, weakest first` : "Areas, weakest first"}>
          <Legend when={when} right={HEALTH.right} />
          <div className="areas">{list.map((a) => <AreaRow key={a.name} a={a} back={back} words={HEALTH} />)}</div>
        </Section>
      ))}
    </>
  );
}
