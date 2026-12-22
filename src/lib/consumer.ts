/** Consumer health score. This is our own model: each measure is scored against its own history since 2012, then averaged by group. */
import { mean, std } from "./analytics";
import { applyMeasure } from "./transform";

export interface Indicator { id: string; label: string; group: string; higherIsBetter: boolean; yoy?: boolean; freq: "M" | "Q" | "W" }
export const INDICATORS: Indicator[] = [
  { id: "PSAVERT", label: "Personal saving rate (% of disposable income)", group: "Savings and income", higherIsBetter: true, freq: "M" },
  { id: "DSPIC96", label: "Real disposable income, year on year", group: "Savings and income", higherIsBetter: true, yoy: true, freq: "M" },
  { id: "TDSP", label: "Household debt service (% of income)", group: "Debt burden", higherIsBetter: false, freq: "Q" },
  { id: "CDSP", label: "Consumer debt service (% of income)", group: "Debt burden", higherIsBetter: false, freq: "Q" },
  { id: "REVOLSL", label: "Revolving consumer credit, year on year", group: "Debt burden", higherIsBetter: false, yoy: true, freq: "M" },
  { id: "DRCCLACBS", label: "Credit card delinquency, all banks", group: "Delinquency", higherIsBetter: false, freq: "Q" },
  { id: "DRCLACBS", label: "Consumer loan delinquency, all banks", group: "Delinquency", higherIsBetter: false, freq: "Q" },
  { id: "DRSFRMACBS", label: "Mortgage delinquency, all banks", group: "Delinquency", higherIsBetter: false, freq: "Q" },
  { id: "CORCCACBS", label: "Credit card charge-off rate", group: "Delinquency", higherIsBetter: false, freq: "Q" },
  { id: "RCCCBACTDPD30P", label: "Large bank cards 30+ days past due (accounts)", group: "Early stress", higherIsBetter: false, freq: "Q" },
  { id: "RCCCBBALDPD90P", label: "Large bank cards 90+ days past due (balances)", group: "Early stress", higherIsBetter: false, freq: "Q" },
  { id: "RCCCBSHRMIN", label: "Card accounts paying only the minimum", group: "Early stress", higherIsBetter: false, freq: "Q" },
  { id: "NFCICREDIT", label: "Chicago Fed credit conditions subindex", group: "Credit conditions", higherIsBetter: false, freq: "W" },
  { id: "NFCI", label: "Chicago Fed financial conditions index", group: "Credit conditions", higherIsBetter: false, freq: "W" },
  { id: "UMCSENT", label: "Michigan consumer sentiment", group: "Sentiment", higherIsBetter: true, freq: "M" },
];

export const HISTORY_START = "2012-07-01";

export interface Scored { ind: Indicator; value: number; date: string; z: number; score: number; history: { date: string; score: number }[] }

/** 50 is the measure's own average since 2012. Each standard deviation in the healthy direction adds 20 points, clipped to 0 to 100. */
export function scoreIndicator(ind: Indicator, raw: { date: string; value: number }[]): Scored {
  const series = (ind.yoy ? applyMeasure(raw, "yoy", ind.freq) : raw).filter((p) => p.date >= HISTORY_START);
  if (series.length < 8) throw new RangeError(`${ind.id}: too little history to score.`);
  const vals = series.map((p) => p.value), m = mean(vals), s = std(vals);
  const toScore = (v: number) => (s > 0 ? Math.min(100, Math.max(0, 50 + 20 * ((v - m) / s) * (ind.higherIsBetter ? 1 : -1))) : 50);
  const last = series[series.length - 1];
  return { ind, value: last.value, date: last.date, z: s > 0 ? (last.value - m) / s : 0, score: toScore(last.value), history: series.map((p) => ({ date: p.date, score: toScore(p.value) })) };
}

/** Composite is the plain average of group averages, so a group with many series does not dominate. */
export function composite(scored: Scored[]): { total: number | null; groups: { group: string; score: number; n: number }[] } {
  const names = [...new Set(scored.map((s) => s.ind.group))];
  const groups = names.map((group) => { const g = scored.filter((s) => s.ind.group === group); return { group, score: mean(g.map((s) => s.score)), n: g.length }; });
  return { total: groups.length ? mean(groups.map((g) => g.score)) : null, groups };
}
