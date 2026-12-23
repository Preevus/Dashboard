"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Button, Text } from "@salt-ds/core";
import type { EChartsOption } from "echarts";
import { EChart } from "@/components/EChart";
import { useVault } from "@/components/Providers";
import { BackSwitch, Spark, TakeawayGrid } from "@/components/report";
import { arrowOf, NeedsKey, Verdict } from "@/components/summary";
import { ErrorBanner, PageHeader, Section } from "@/components/ui";
import { num } from "@/lib/catalog";
import { proxyFetch } from "@/lib/client-fetch";
import type { Obs } from "@/lib/consumer";
import { BACK_TEXT, OVER_TEXT, type Back, type Takeaway } from "@/lib/consumer-story";
import { goodWay, GROUPS, keptEconomy, loadEconomy, reading, row, SIGNALS, TREASURY_PAIRS, turn, value, type Loaded, type Reading, type Turn } from "@/lib/economy";
import { fmtDate } from "@/lib/format";
import { agree, type Agreement } from "@/lib/sentiment";
import type { Series } from "@/lib/series";

const cap = (t: string) => t.replace(/^./, (c) => c.toUpperCase());
const ARROW = { up: "↑", down: "↓", flat: "→" };
const HEADLINE = ["PCEPI", "UNRATE", "GDPC1", "DFF"];

function History({ label, unit, points }: { label: string; unit: string; points: Obs[] }) {
  const chart = useMemo<EChartsOption>(() => ({
    tooltip: { trigger: "axis", valueFormatter: (v) => num(Number(v), unit === "basis points" ? 0 : 2) }, grid: { left: 64, right: 24, top: 32, bottom: 32 },
    xAxis: { type: "time" }, yAxis: { type: "value", scale: true, name: unit, nameTextStyle: { align: "left" } },
    series: [{ type: "line", showSymbol: false, data: points.map((p) => [p.date, p.value]) }],
  }), [points, unit]);
  return <><h3>History: {label}</h3><div className="chart-mid"><EChart option={chart} /></div></>;
}

function Signals({ list }: { list: Reading[] }) {
  const [pick, setPick] = useState<string | null>(null);
  const chosen = list.find((r) => r.s.id === pick);
  return (
    <div className="area-body plain">
      <div className="table-wrap" tabIndex={0}><table className="data-table stack">
        <thead><tr><th>Signal</th><th>Reading</th><th className="num">Now</th><th>Warns when</th><th>3 years</th><th>Chart</th></tr></thead>
        <tbody>{list.map((r) => <tr key={r.s.id}>
          <th scope="row">{r.s.label}<span className="sub">{fmtDate(r.date)}, {r.s.id}</span></th>
          <td data-label="Reading"><span className={`move ${r.warn ? "worse" : "better"}`}>{r.warn ? "Warning" : "Clear"}</span></td>
          <td className="num" data-label="Now"><strong>{r.s.unit === "%" ? `${num(r.value, r.s.measure === "level" ? 2 : 1)}%` : `${num(r.value, 0)} ${r.s.unit}`}</strong></td><td data-label="Warns when">{r.s.line}</td>
          <td className="spark-cell"><Spark points={r.history} /></td>
          <td><Button appearance="transparent" aria-label={`Chart ${r.s.label}`} aria-pressed={pick === r.s.id} onClick={() => setPick(pick === r.s.id ? null : r.s.id)}>Chart</Button></td>
        </tr>)}</tbody>
      </table></div>
      {chosen && <History label={chosen.s.label} unit={chosen.s.unit} points={chosen.history} />}
    </div>
  );
}

function Group({ name, note, list, back, checks }: { name: string; note: string; list: Turn[]; back: Back; checks: Record<string, Agreement | null> }) {
  const [open, setOpen] = useState(false);
  const [pick, setPick] = useState<string | null>(null);
  const worse = list.filter((t) => t.move === "worse").length, better = list.filter((t) => t.move === "better").length, judged = list.filter((t) => goodWay(t.r.m.id)).length;
  const lead = list[0], chosen = list.find((t) => t.r.m.id === pick) ?? lead, when = cap(BACK_TEXT[back]), lean = worse > better ? "worse" : better > worse ? "better" : "steady";
  return (
    <div className={`area ${lean === "worse" ? "weak" : lean === "better" ? "good" : ""}`}>
      <button type="button" className="area-head economy" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className="area-name"><strong>{name}</strong><span>{note}</span></span>
        <span className="area-score"><b>{value(lead.r.m, lead.r.value)}</b><span>{lead.r.m.label}, {lead.text.toLowerCase()}{lead.was === null ? "" : ` ${OVER_TEXT[back]}`}</span></span>
        <span className="tally" role="img" aria-label={`Of ${judged} measures, ${worse} worse and ${better} better`}><i className="t-better" style={{ flexGrow: better }} /><i className="t-steady" style={{ flexGrow: judged - worse - better }} /><i className="t-worse" style={{ flexGrow: worse }} /></span>
        <span className="area-move"><span className={`move ${lean}`}>{lean === "worse" ? "Mostly worsening" : lean === "better" ? "Mostly improving" : "Mixed or steady"}</span><span>{worse} worse, {better} better, {judged - worse - better} steady</span></span>
        <span className="area-open">{open ? "Hide" : "Details"}</span>
      </button>
      {open && (
        <div className="area-body">
          <div className="table-wrap" tabIndex={0}><table className="data-table stack">
            <thead><tr><th>Measure</th><th className="num">Now</th><th className="num">{when}</th><th>Change {OVER_TEXT[back]}</th><th>3 years</th>{Object.keys(checks).some((id) => list.some((t) => t.r.m.id === id)) && <th>US Treasury check</th>}<th>Chart</th></tr></thead>
            <tbody>{list.map((t) => {
              const { m } = t.r, c = checks[m.id];
              return <tr key={m.id}>
                <th scope="row">{m.label}<span className="sub">{fmtDate(t.r.date)}, {m.id}</span></th>
                <td className="num" data-label="Now"><strong>{value(m, t.r.value)}</strong></td><td className="num" data-label={when}>{t.was === null ? "No figure" : value(m, t.was)}</td>
                <td data-label={`Change ${OVER_TEXT[back]}`}><span className={`move ${t.move ?? "steady"}`}><span aria-hidden="true">{ARROW[t.way]}</span> {t.text}</span></td>
                <td className="spark-cell"><Spark points={t.r.history} /></td>
                {Object.keys(checks).some((id) => list.some((x) => x.r.m.id === id)) && <td data-label="US Treasury check">{c ? `${c.ok ? "Match" : `Differs, ${num(c.b)}`} on ${fmtDate(c.date)}` : TREASURY_PAIRS[m.id] ? "Not checked, no answer" : "One source"}</td>}
                <td><Button appearance="transparent" aria-label={`Chart ${m.label}`} aria-pressed={chosen === t} onClick={() => setPick(m.id)}>Chart</Button></td>
              </tr>;
            })}</tbody>
          </table></div>
          <History label={chosen.r.m.label} unit={chosen.r.m.unit} points={chosen.r.history} />
        </div>
      )}
    </div>
  );
}

export default function Economy() {
  const { keys } = useVault();
  const [got, setGot] = useState<Loaded | null>(keptEconomy);
  const [progress, setProgress] = useState<[number, number]>([0, 1]);
  const [checks, setChecks] = useState<Record<string, Agreement | null>>({});
  const [back, setBack] = useState<Back>(12);
  const key = keys.fred ?? "", when = BACK_TEXT[back];

  useEffect(() => {
    if (got || !key) return;
    let live = true;
    loadEconomy(key, (a, b) => { if (live) setProgress([a, b]); }).then((r) => { if (live) setGot(r); });
    return () => { live = false; };
  }, [got, key]);
  useEffect(() => {
    if (!got) return;
    for (const [id, ref] of Object.entries(TREASURY_PAIRS)) if (got.data[id]) proxyFetch<Series>("ust", { series: ref }).then((s) => agree(got.data[id], s.points, 0.02), () => null).then((a) => setChecks((c) => ({ ...c, [id]: a })));
  }, [got]);

  const { readings, groups, broken } = useMemo(() => {
    const broken: string[] = [], readings: Reading[] = [], tryIt = <T,>(id: string, f: () => T): T[] => { if (!got?.data[id]) return []; try { return [f()]; } catch (e) { broken.push(`${id}: ${(e as Error).message}`); return []; } };
    for (const s of SIGNALS) readings.push(...tryIt(s.id, () => reading(s, got!.data[s.id])));
    const groups = GROUPS.map((g) => ({ ...g, list: g.items.flatMap((m) => tryIt(m.id, () => turn(row(m, got!.data[m.id]), back))) })).filter((g) => g.list.length);
    return { readings: readings.sort((a, b) => Number(b.warn) - Number(a.warn)), groups, broken };
  }, [got, back]);

  const all = groups.flatMap((g) => g.list.map((t) => ({ t, group: g.name }))), find = (id: string) => all.find((x) => x.t.r.m.id === id)?.t;
  const warned = readings.filter((r) => r.warn), pce = find("PCEPI"), jobs = find("UNRATE"), gdp = find("GDPC1");
  const top = (move: "better" | "worse") => { const seen = new Set<string>(); return all.filter((x) => x.t.move === move).sort((a, b) => Math.abs(b.t.size) - Math.abs(a.t.size)).filter((x) => !seen.has(x.group) && seen.add(x.group)).slice(0, 3).map((x) => x.t); };
  const facts = (list: (Turn | undefined)[]) => list.flatMap((t) => (t ? [{ name: t.r.m.label, now: value(t.r.m, t.r.value), was: t.was === null ? "" : value(t.r.m, t.was) === value(t.r.m, t.r.value) ? `the same ${when}` : `was ${value(t.r.m, t.was)} ${when}`, move: t.move }] : []));
  const worse = top("worse"), better = top("better"), span = back === 12 ? "year" : "3 months";
  const cards: Takeaway[] = [
    ...(pce ? [{ label: "Inflation against the 2% goal", title: `${num(pce.r.value, 1)}%, ${Math.abs(pce.r.value - 2) < 0.05 ? "at" : pce.r.value > 2 ? "above" : "below"} the 2% goal`, tone: pce.r.value > 2.5 ? "weak" : pce.r.value > 1.5 ? "good" : "mid", facts: facts([find("PCEPILFE"), find("CPIAUCSL"), find("CUSR0000SEHA")]) } as Takeaway] : []),
    ...(jobs ? [{ label: "Jobs", title: `Unemployment is ${num(jobs.r.value, 1)}%, ${jobs.text.toLowerCase()}${jobs.was === null ? "" : ` ${OVER_TEXT[back]}`}`, tone: jobs.move === "worse" ? "weak" : jobs.move === "better" ? "good" : "mid", facts: facts([find("PAYEMS"), find("IC4WSA"), find("JTSJOL")]) } as Takeaway] : []),
    ...(all.length ? [
      { label: `Worsened most over the past ${span}`, title: worse[0]?.r.m.label ?? "Nothing clearly worse", facts: facts(worse), tone: worse.length ? "weak" : "mid" } as Takeaway,
      { label: `Improved most over the past ${span}`, title: better[0]?.r.m.label ?? "Nothing clearly better", facts: facts(better), tone: better.length ? "good" : "mid" } as Takeaway,
    ] : []),
  ];
  const problems = [...(got?.failed ?? []), ...broken];

  return (
    <div className="health">
      <PageHeader title="US economy">Whether a recession looks close, and which parts of the economy are getting better or worse. For household scores and Australia, open <Link href="/consumer">Consumer health</Link>.</PageHeader>
      {!key && !got && <NeedsKey names="FRED" what="the US economy" />}
      {key && !got && <div><Text role="status">Loading {progress[0]} of {progress[1] > 1 ? progress[1] : "all"} FRED series</Text><progress className="load" aria-label="Loading FRED series" value={progress[0]} max={progress[1]} /></div>}
      {problems.length > 0 && <ErrorBanner message={`Some data did not load, so it is left out. ${problems.join("; ")}`} />}
      {readings.length > 0 && (
        <Verdict label="US economy summary" side={<BackSwitch back={back} onBack={setBack} />}
          title={<><span><em className={warned.length === 0 ? "good" : warned.length * 2 < readings.length ? "mid" : "weak"}>{warned.length} of {readings.length}</em> recession signals are warning. </span>{pce && gdp && <span>The economy {gdp.r.value < 0 ? "shrank" : "grew"} <em className={gdp.r.value < 0 ? "weak" : "good"}>{num(Math.abs(gdp.r.value), 1)}%</em> over the year while prices {pce.r.value < 0 ? "fell" : "rose"} <em className={pce.r.value > 2.5 ? "weak" : "good"}>{num(Math.abs(pce.r.value), 1)}%</em>. </span>}</>}
          stats={HEADLINE.flatMap((id) => { const t = find(id); return t ? [{ label: t.r.m.label, value: value(t.r.m, t.r.value), note: t.was === null ? t.text : `${t.text} ${OVER_TEXT[back]}`, move: t.move ?? undefined, arrow: arrowOf(t.way === "up" ? 1 : t.way === "down" ? -1 : 0) }] : []; })}>
          <p className="verdict-text">{warned.length ? `Warning now: ${warned.map((r) => r.s.label.toLowerCase().replace("sahm", "Sahm").replace("treasury", "Treasury").replace("gdp", "GDP").replace("chauvet and piger", "Chauvet and Piger")).join("; ")}.` : "None has crossed its line."}</p>
        </Verdict>
      )}
      {cards.length > 0 && <Section title="What to take from this"><TakeawayGrid points={cards} /></Section>}
      {groups.length > 0 && (
        <Section title="Each part of the economy">
          <p className="legend"><span><i className="band t-better" /> Improving</span><span><i className="band t-steady" /> Steady</span><span><i className="band t-worse" /> Worsening</span><span>Compared with {when}</span></p>
          <div className="areas">{groups.map((g) => <Group key={g.name} name={g.name} note={g.note} list={g.list} back={back} checks={checks} />)}</div>
        </Section>
      )}
      {readings.length > 0 && (
        <Section title="Recession signals, warnings first">
          <Text color="secondary">Each signal is tested against one line. The Sahm rule line is its published one. The others are plain tests chosen for this dashboard, so read the count as a guide. It gives no probability.</Text>
          <Signals list={readings} />
        </Section>
      )}
      {groups.length > 0 && <details className="source"><summary>How changes are judged, and sources</summary>
        <p>A rate or growth figure counts as better or worse when it moves by a quarter of its own standard deviation over the last 10 years. A level, such as jobs or homes started, counts when it moves 2%. Measures where a rise is good for some and bad for others, such as home prices, show the direction only and are left out of the counts.</p>
        <p>Source: FRED, Federal Reserve Bank of St. Louis. Treasury yields are checked against the US Treasury&apos;s own figures. Monthly and quarterly dates show the start of the period.</p>
      </details>}
    </div>
  );
}
