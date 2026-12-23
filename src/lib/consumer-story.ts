/**
 * Turns scored measures into plain takeaways: how healthy, which way it is moving and why.
 * Earlier values are scored on today's scale (the latest 10 year average and spread), so a score only moves when the figure itself moves.
 */
import { basisPoints } from "./catalog";
import { mean } from "./analytics";
import type { Indicator, Obs, Scored } from "./consumer";

export type Move = "better" | "worse" | "steady";
export type Back = 3 | 12;
export const BACK_TEXT: Record<Back, string> = { 3: "3 months ago", 12: "a year ago" };
/** Goes with every move, so its period is never left to guess. */
export const OVER_TEXT: Record<Back, string> = { 3: "over the last 3 months", 12: "over the last year" };
export const MOVE_TEXT: Record<Move, string> = { better: "Improving", worse: "Worsening", steady: "Steady" };
/** A quarter of a standard deviation for one measure, and a smaller step for an average of several. */
const MEASURE_STEP = 5, AVERAGE_STEP = 3;

type Unit = "%" | "gap" | "index" | "count" | "thousands" | "of income";
/** Plain name, unit and decimals. A gap between two rates is in basis points. Percentages keep two decimals so a move in basis points matches the figures beside it. Anything not listed keeps its label and is a percentage. */
export const INFO: Record<string, [name: string, unit?: Unit, decimals?: number]> = {
  UMCSENT: ["Consumer sentiment (Michigan)", "index", 1], MICH: ["Inflation people expect next year"], UNRATE: ["Unemployment"], U6RATE: ["Underemployment"],
  SAHMREALTIME: ["Sahm rule recession signal", "%", 2], PAYEMS: ["Jobs growth over the year"], ICSA: ["New jobless claims a week", "count"], JTSQUR: ["Workers quitting for other jobs"],
  JTSJOL: ["Job openings", "thousands"], PSAVERT: ["Share of income saved"], DSPIC96: ["Real income growth"], REALWAGE: ["Wage growth after inflation"],
  PCEC96: ["Real spending growth"], RRSFS: ["Real retail sales growth"], CPIAUCSL: ["Inflation"], GASREGW: ["Petrol price over the year"], MORTGAGE30US: ["30 year mortgage rate", "%", 2],
  REVGAP: ["Card debt growth above income growth"], NFCICREDIT: ["Credit stress index", "index", 2],
  DRALACBS: ["Late on any bank loan", "%", 2], DRCCLACBS: ["Late on credit cards", "%", 2], DRCLACBS: ["Late on consumer loans", "%", 2], DROCLACBS: ["Late on other consumer loans", "%", 2],
  DRSFRMACBS: ["Late on mortgages", "%", 2], CORCCACBS: ["Card debt written off", "%", 2], CORCACBS: ["Consumer loans written off", "%", 2],
  RCCCBBALDPD30P: ["Card balances 30+ days late", "%", 2], RCCCBBALDPD60P: ["Card balances 60+ days late", "%", 2], RCCCBBALDPD90P: ["Card balances 90+ days late", "%", 2],
  RCCCBACTDPD30P: ["Card accounts 30+ days late", "%", 2], CARDS3059A: ["Card accounts 30 to 59 days late", "%", 2], CARDS3059B: ["Card balances 30 to 59 days late", "%", 2],
  MORT3059A: ["Mortgages 30 to 59 days late", "%", 2], RCCCBSHRMIN: ["Card holders paying only the minimum"],
  TDSP: ["Income going to all debt payments"], CDSP: ["Income going to consumer debt payments", "%", 2], TERMCBCCINTNS: ["Credit card interest rate"], TERMCBPER24NS: ["Personal loan rate"], TERMCBAUTO48NS: ["New car loan rate"],
  HNONWPDPI: ["Household wealth", "of income", 0], DRTSCLCC: ["Banks tightening card rules (net)"], DRIWCIL: ["Banks keener to lend (net)"],
  NFCI: ["Financial conditions index", "index", 2], NFCILEVERAGE: ["Leverage index", "index", 2],
  GICWMICS: ["Consumer sentiment (Westpac)", "index", 1], GCONEXP: ["Inflation people expect next year"], GGDPICHDISR: ["Share of income saved"], GGDPICHRDIY: ["Real income growth"],
  GGDPECCVPSHY: ["Real spending growth"], GCPIAGYP: ["Inflation"], GCPIOCPMTMYP: ["Underlying inflation (trimmed mean)"], FILRHLBVS: ["Standard variable mortgage rate", "%", 2], FILRPLRCCS: ["Credit card interest rate", "%", 2],
  BHFDDIT: ["Household debt", "of income", 0], BHFDA: ["Household debt against assets"], LPHTICRI: ["Income going to home loan interest"], LPHTSPRI: ["Income going to home loan repayments"],
  LPHTEXRI: ["Extra paid into home loans, share of income"], BHFADIFA: ["Household financial assets", "of income", 0], CARDSHARE: ["Card balances being charged interest"], DGFACOP12: ["Personal credit growth"],
  VIXCLS: ["VIX", "index", 2], BAMLH0A0HYM2: ["High yield bond spread", "gap"], BAA10Y: ["Baa corporate bond spread", "gap"], AAA10Y: ["Aaa corporate bond spread", "gap"], STLFSI4: ["Financial stress index", "index", 2],
  DRTSCILM: ["Banks tightening business loans (net)"], SUBLPDRCSC: ["Banks tightening construction loans (net)"], SUBLPDRCSM: ["Banks tightening apartment loans (net)"],
  GLFSURSA: ["Unemployment"], GLFSEPTSYP: ["Jobs growth over the year"], GLFOSVTLF: ["Job vacancies, share of workforce"],
};
export const nameOf = (s: Scored) => INFO[s.ind.id]?.[0] ?? s.ind.label;

const plain = (n: number, d: number) => { const r = Number(n.toFixed(d)) || 0; return r.toLocaleString("en-AU", { minimumFractionDigits: d, maximumFractionDigits: d }); };
export function show(s: Scored, n: number): string {
  const [, unit = "%", d = 2] = INFO[s.ind.id] ?? [];
  if (unit === "count") return plain(n, 0);
  if (unit === "thousands") return `${plain(n / 1000, 2)}m`;
  if (unit === "index") return plain(n, d);
  if (unit === "gap") return `${plain(n * 100, 0)} basis points`;
  return `${plain(n, d)}%${unit === "of income" ? " of income" : ""}`;
}
/** The size of a change. A move in a percentage is in basis points. */
export function showChange(s: Scored, change: number): string {
  const [, unit = "%", d = 2] = INFO[s.ind.id] ?? [], n = Math.abs(change);
  if (unit === "count") return plain(n, 0);
  if (unit === "thousands") return `${plain(n / 1000, 2)}m`;
  return unit === "index" ? plain(n, d) : unit === "%" || unit === "gap" ? basisPoints(n) : show(s, n);
}

const month = (d: string) => Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7)) - 1;
/** Months an earlier value may be older than asked for, to allow for a missed release. */
const SLACK = { D: 1, W: 1, M: 2, Q: 3 } as const;

/** The value `back` months before the measure's own latest date, or null when the series has a gap there. */
export const valueAt = (s: Scored, back: number): Obs | null => earlier(s.series, back, s.ind.freq);
export function earlier(series: Obs[], back: number, freq: Indicator["freq"]): Obs | null {
  const last = series[series.length - 1], want = month(last.date) - back;
  if (back === 0) return last;
  const byDay = freq === "W" || freq === "D";
  const day = `${Math.floor(want / 12)}-${String((want % 12) + 1).padStart(2, "0")}${last.date.slice(7)}`;
  for (let i = series.length - 1; i >= 0; i--) {
    const p = series[i];
    if (byDay ? p.date <= day : month(p.date) <= want) return want - month(p.date) <= SLACK[freq] ? p : null;
  }
  return null;
}

const healthy = (s: Scored) => (s.ind.higherIsBetter ? 1 : -1);
const onScale = (s: Scored, v: number) => (s.sd > 0 ? Math.min(100, Math.max(0, 50 + (20 * healthy(s) * (v - s.mean)) / s.sd)) : 50);

export interface MeasureView { s: Scored; now: number; was: Obs | null; score: number; wasScore: number | null; change: number | null; push: number; move: Move | null }
/** push is the move in score points before clipping, positive when healthier, so a measure pinned at 0 or 100 still shows its direction. */
export function view(s: Scored, back: Back): MeasureView {
  const was = valueAt(s, back), change = was ? s.value - was.value : null;
  const push = change !== null && s.sd > 0 ? (20 * healthy(s) * change) / s.sd : 0;
  return { s, now: s.value, was, score: s.score, wasScore: was ? onScale(s, was.value) : null, change, push, move: was ? step(push, MEASURE_STEP) : null };
}
const step = (n: number, size: number): Move => (n >= size ? "better" : n <= -size ? "worse" : "steady");

function average(scored: Scored[], back: number): number {
  const groups = new Map<string, number[]>();
  for (const s of scored) groups.set(s.ind.group, [...(groups.get(s.ind.group) ?? []), onScale(s, valueAt(s, back)!.value)]);
  return mean([...groups.values()].map(mean));
}
/**
 * Average of group averages at a point `back` months before each measure's latest figure.
 * The change comes only from measures with a figure at both dates, so a series that starts late cannot move the score.
 */
export function scoreAt(scored: Scored[], back: number): number | null {
  const both = scored.filter((s) => valueAt(s, back));
  if (!both.length) return null;
  return back === 0 ? average(both, 0) : Math.min(100, Math.max(0, average(scored, 0) - average(both, 0) + average(both, back)));
}

export interface Area { name: string; score: number; was: number | null; change: number | null; move: Move | null; items: MeasureView[] }
/** One group or one whole panel. Weakest measures come first. */
export function area(name: string, scored: Scored[], back: Back): Area {
  const score = scoreAt(scored, 0)!, was = scoreAt(scored, back), change = was === null ? null : score - was;
  return { name, score, was, change, move: change === null ? null : step(change, scored.length > 1 ? AVERAGE_STEP : MEASURE_STEP), items: scored.map((s) => view(s, back)).sort((a, b) => a.score - b.score) };
}
export const areas = (scored: Scored[], back: Back): Area[] =>
  [...new Set(scored.map((s) => s.ind.group))].map((g) => area(g, scored.filter((s) => s.ind.group === g), back));

export const level = (n: number) => (n >= 60 ? "healthier than average" : n >= 40 ? "near average" : "weaker than average");
/** How a page describes its scale. */
export interface Wording { level: (n: number) => string; right: string; higher: string; lower: string }
export const HEALTH: Wording = { level, right: "Further right is healthier", higher: "Higher is healthier.", lower: "Lower is healthier." };
export const moving = (m: Move | null) => (m ? MOVE_TEXT[m].toLowerCase() : "no earlier figure");

export interface Fact { name: string; now: string; was: string; move: Move | null }
export function fact(v: MeasureView, back: Back): Fact {
  const now = show(v.s, v.now), was = v.was ? show(v.s, v.was.value) : "";
  return { name: nameOf(v.s), now, was: !was ? "" : `${was === now ? "the same" : `was ${was}`} ${BACK_TEXT[back]}`, move: v.move };
}

export interface Takeaway { label: string; title: string; text?: string; facts?: Fact[]; tone: "good" | "mid" | "weak" | "info" }
const toneOf = (n: number) => (n >= 60 ? "good" : n >= 40 ? "mid" : "weak") as Takeaway["tone"];

/** The biggest moves one way, at most one from each group so one theme cannot fill the list. */
export function movers(all: Area[], move: Move, n = 3): MeasureView[] {
  const seen = new Set<string>();
  return all.flatMap((a) => a.items).filter((v) => v.move === move).sort((a, b) => Math.abs(b.push) - Math.abs(a.push))
    .filter((v) => !seen.has(v.s.ind.group) && seen.add(v.s.ind.group)).slice(0, n);
}

export function moverCards(all: Area[], back: Back): Takeaway[] {
  const worse = movers(all, "worse"), better = movers(all, "better"), when = back === 12 ? "year" : "3 months";
  const out: Takeaway[] = [];
  out.push({ label: `Worsened most over the past ${when}`, title: worse.length ? nameOf(worse[0].s) : "Nothing clearly worse", ...(worse.length ? { facts: worse.map((v) => fact(v, back)) } : { text: "No measure moved far enough to count." }), tone: worse.length ? "weak" : "mid" });
  out.push({ label: `Improved most over the past ${when}`, title: better.length ? nameOf(better[0].s) : "Nothing clearly better", ...(better.length ? { facts: better.map((v) => fact(v, back)) } : { text: "No measure moved far enough to count." }), tone: better.length ? "good" : "mid" });
  return out;
}

export function takeaways(all: Area[], back: Back): Takeaway[] {
  if (!all.length) return [];
  const ranked = [...all].sort((a, b) => a.score - b.score), low = ranked[0], high = ranked[ranked.length - 1];
  const out: Takeaway[] = [{ label: "Weakest area", title: `${low.name}: ${level(low.score)}, ${moving(low.move)}`, facts: low.items.slice(0, 3).map((v) => fact(v, back)), tone: toneOf(low.score) }];
  if (high !== low) out.push({ label: "Strongest area", title: `${high.name}: ${level(high.score)}, ${moving(high.move)}`, facts: high.items.slice(-3).reverse().map((v) => fact(v, back)), tone: toneOf(high.score) });
  out.push(...moverCards(all, back));
  const lead = all.flatMap((a) => a.items).filter((v) => v.s.ind.signal === "Leading" && v.move), up = lead.filter((v) => v.move === "better").length, down = lead.filter((v) => v.move === "worse").length;
  if (lead.length) {
    const gap = up - down, lean = Math.abs(gap) < Math.max(2, lead.length * 0.15) ? 0 : gap;
    out.push({ label: "Early signals", title: lean > 0 ? "Leaning better" : lean < 0 ? "Leaning worse" : "Mixed", text: `Of ${lead.length} measures that tend to move first, ${down} ${down === 1 ? "is" : "are"} worsening, ${up} ${up === 1 ? "is" : "are"} improving and ${lead.length - up - down} ${lead.length - up - down === 1 ? "is" : "are"} steady.`, tone: lean > 0 ? "good" : lean < 0 ? "weak" : "mid" });
  }
  return out;
}

export const ABOUT: Record<string, string> = {
  Sentiment: "How people feel about their finances and prices", Jobs: "Whether work is easy to find and keep", "Income and spending": "What people earn, save and spend after inflation",
  "Costs and borrowing": "Prices, mortgage rates and reliance on cards", "Delinquency and losses": "Loans already late or written off", "Early stress": "People just starting to fall behind",
  "Debt burden and pricing": "How much debt costs to carry", Wealth: "What households own against what they earn", "Credit conditions": "How willing banks are to lend",
  "Savings and income": "What people earn, save and spend after inflation", "Costs and rates": "Prices and borrowing rates", "Debt burden": "How much debt households carry",
  Volatility: "How big a swing traders expect in shares", "Credit spreads": "The extra yield lenders want for taking risk", "Financial conditions": "How easily money moves through markets",
  "Bank lending": "Whether banks are making loans harder to get", "Consumer mood": "How confident the public feels",
  "Buffers and wealth": "Savings and assets to fall back on", "Credit use": "Reliance on cards and personal loans", Labour: "Whether work is easy to find and keep",
};
