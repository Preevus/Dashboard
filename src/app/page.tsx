"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Card } from "@salt-ds/core";
import { BackSwitch } from "@/components/report";
import { arrowOf, Verdict } from "@/components/summary";
import { PageHeader } from "@/components/ui";
import { basisPoints, CATALOG, findItem, lastMove, macroLink, monthsAgo, num, readChange, upDown, withUnit, type Item } from "@/lib/catalog";
import { proxyFetch } from "@/lib/client-fetch";
import type { Obs } from "@/lib/consumer";
import { BACK_TEXT, OVER_TEXT, type Back } from "@/lib/consumer-story";
import { fmtDate } from "@/lib/format";
import { parseRef } from "@/lib/refs-client";
import type { Series } from "@/lib/series";

const RATES = ["rba:F1/FIRMMCRTD", "boe:IUDBEDR", "ust:nominal/2_yr", "ust:nominal/10_yr"], MONEY = ["rba:F11.1/FXRUSD", "boe:XUDLUSS", "ecb:EXR/D.USD.EUR.SP00.A"];
const POLICY = new Set(RATES.slice(0, 2));
const colourOf = (ref: string) => CATALOG.find((g) => g.items.some((i) => i.ref === ref))!.colour;
const LINKS: [string, string, string][] = [
  ["/consumer", "Consumer health", "How households are coping in the US and Australia"], ["/sentiment", "Market sentiment", "How nervous markets are, sectors and hedge fund bets"],
  ["/economy", "US economy", "Recession signals, inflation, housing and jobs"], ["/curve", "Yield curve", "What US government bonds pay at each length"], ["/currencies", "Currency value", "Two currency pairs against the IMF's fair rates"],
  ["/valuation", "Valuation", "What a company could be worth from its cash flow"], ["/portfolio", "Portfolio lab", "Risk and return of a set of shares"],
];

/** The last year as a line, with the ends labelled so the scale is clear. */
function YearLine({ points, item, colour }: { points: Obs[]; item: Item; colour: string }) {
  const from = monthsAgo(points, 12)?.date ?? points[0].date, v = points.filter((p) => p.date >= from).map((p) => p.value);
  if (v.length < 2) return null;
  const lo = Math.min(...v), hi = Math.max(...v), span = hi - lo;
  const pts = v.map((n, i) => `${((i / (v.length - 1)) * 200).toFixed(1)},${(span ? 44 - ((n - lo) / span) * 40 : 24).toFixed(1)}`).join(" ");
  return (
    <>
      <svg className="spark" viewBox="0 0 200 48" preserveAspectRatio="none" role="img" aria-label={`${item.label} over the past year, from ${num(v[0], item.digits)} to ${num(v[v.length - 1], item.digits)}`}><polyline points={pts} fill="none" stroke={colour} strokeWidth="2.5" vectorEffect="non-scaling-stroke" /></svg>
      <div className="muted small">Past year: low {num(lo, item.digits)}, high {num(hi, item.digits)}</div>
    </>
  );
}

function Tile({ item, s, err, back }: { item: Item; s?: Series; err?: string; back: Back }) {
  const last = s?.points.at(-1), was = s ? monthsAgo(s.points, back) : null, d = last && was ? last.value - was.value : null, move = POLICY.has(item.ref) && s ? lastMove(s.points) : null;
  const colour = colourOf(item.ref), size = d === null ? "" : item.kind === "fx" ? `${num(Math.abs(d / was!.value) * 100, 1)}%` : basisPoints(d);
  return (
    <Card className="tile" style={{ "--tile": colour } as React.CSSProperties}>
      <h3 className="tile-label">{item.label}</h3>
      {last && s ? (
        <>
          <div className="big">{withUnit(last.value, item.unit === "%" ? "%" : "", item.digits)}</div>
          <div>{d === null ? <span className="move steady">No figure {BACK_TEXT[back]}</span> : <><span className={`move ${readChange(item.kind, d, item.digits)}`}><span aria-hidden="true">{d > 0 ? "↑" : d < 0 ? "↓" : "→"}</span> {upDown(d, size, item.digits)} {OVER_TEXT[back]}</span> <span className="muted">from {withUnit(was!.value, item.unit === "%" ? "%" : "", item.digits)}</span></>}</div>
          <YearLine points={s.points} item={item} colour={colour} />
          <div className="muted small">{move ? `Last moved ${move.by > 0 ? "up" : "down"} ${basisPoints(move.by)} on ${fmtDate(move.date)}. ` : ""}{item.source}, {fmtDate(last.date)}</div>
          <Link href={macroLink(item.ref)}>See the full history</Link>
        </>
      ) : <p className="muted">{err ?? "Loading"}</p>}
    </Card>
  );
}

export default function Home() {
  const [got, setGot] = useState<Record<string, Series>>({});
  const [bad, setBad] = useState<Record<string, string>>({});
  const [back, setBack] = useState<Back>(12);
  useEffect(() => {
    for (const ref of [...RATES, ...MONEY]) proxyFetch<Series>(parseRef(ref), { series: ref }).then((s) => setGot((g) => ({ ...g, [ref]: s })), (e: Error) => setBad((b) => ({ ...b, [ref]: e.message })));
  }, []);

  const moves = (refs: string[]) => refs.flatMap((ref) => { const p = got[ref]?.points, now = p?.at(-1), was = p && monthsAgo(p, back); return now && was ? [{ item: findItem(ref)!, now, d: now.value - was.value, pct: (now.value / was.value - 1) * 100 }] : []; });
  const rates = moves(RATES), up = rates.filter((r) => r.d > 0.004).length, down = rates.filter((r) => r.d < -0.004).length, aud = moves(MONEY)[0], when = BACK_TEXT[back];
  const loading = [...RATES, ...MONEY].some((r) => !got[r] && !bad[r]);
  const hasAud = aud?.item.ref === MONEY[0] ? aud : null, ten = rates.find((r) => r.item.ref === "ust:nominal/10_yr"), two = rates.find((r) => r.item.ref === "ust:nominal/2_yr");

  return (
    <div className="health">
      <PageHeader title="Markets today">Interest rates and currencies from the central banks and the US Treasury, and which way each is heading.</PageHeader>
      <Verdict label="Markets summary" side={<BackSwitch back={back} onBack={setBack} />}
        title={!rates.length ? (loading ? "Loading the latest rates." : "The rates did not load. Try again shortly.") : <>
          <span>Borrowing costs are <em className={up > down ? "weak" : down > up ? "good" : "mid"}>{up > down ? "mostly higher" : down > up ? "mostly lower" : up ? "mixed" : "unchanged"}</em> than {when}: {up ? `${up} of ${rates.length} are up` : ""}{up && down ? " and " : ""}{down ? `${down}${up ? "" : ` of ${rates.length}`} ${down === 1 ? "is" : "are"} down` : ""}{!up && !down ? "none has moved" : ""}. </span>
          {hasAud && <span>The Australian dollar is <em className={Math.abs(hasAud.pct) < 1 ? "mid" : hasAud.pct > 0 ? "good" : "weak"}>{Math.abs(hasAud.pct) < 1 ? "little changed" : hasAud.pct > 0 ? "stronger" : "weaker"}</em> at {num(hasAud.now.value, 4)} US dollars. </span>}
        </>}
        stats={rates.map((r) => ({ label: r.item.label, value: `${num(r.now.value)}%`, note: `${upDown(r.d, basisPoints(r.d))} ${OVER_TEXT[back]}`, move: readChange("rate", r.d), arrow: arrowOf(Number(r.d.toFixed(2))) }))}>
        {ten && two && <p className="verdict-text">{ten.d > 0.004 ? "US yields have risen, so existing US government bonds have lost value." : ten.d < -0.004 ? "US yields have fallen, so existing US government bonds have gained value." : "The US 10 year yield is unchanged."} The 10 year pays {basisPoints(ten.now.value - two.now.value)} {ten.now.value >= two.now.value ? "more" : "less"} than the 2 year.</p>}
      </Verdict>
      <h2 className="group-title">Interest rates</h2>
      <div className="tiles">{RATES.map((r) => <Tile key={r} item={findItem(r)!} s={got[r]} err={bad[r]} back={back} />)}</div>
      <h2 className="group-title">Currencies in US dollars</h2>
      <div className="tiles">{MONEY.map((r) => <Tile key={r} item={findItem(r)!} s={got[r]} err={bad[r]} back={back} />)}</div>
      <h2 className="group-title">Go deeper</h2>
      <ul className="links">{LINKS.map(([href, name, about]) => <li key={href}><Link href={href}><strong>{name}</strong><span>{about}</span></Link></li>)}</ul>
      <p className="muted small">Each figure here comes from one source. Macro checks a figure against a second source where one exists.</p>
    </div>
  );
}
