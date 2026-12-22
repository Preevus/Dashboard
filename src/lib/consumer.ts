/**
 * Consumer health scores. Our own model, following the two view design in the "Econometric Measures" notes:
 * a monthly fast pulse and a mostly quarterly credit panel, never blended into one number.
 */
import { mean, std } from "./analytics";
import { applyMeasure } from "./transform";

export type Obs = { date: string; value: number };
export type Signal = "Leading" | "Coincident" | "Lagging";
export interface Indicator {
  id: string; label: string; panel: "pulse" | "credit" | "au"; group: string; signal: Signal; higherIsBetter: boolean; freq: "M" | "Q" | "W";
  transform?: "yoy" | "monthlyAverage" | "growthGap" | "sharePercent"; needs?: string[];
}

const pulse = (id: string, label: string, signal: Signal, higherIsBetter: boolean, extra: Partial<Indicator> = {}): Indicator =>
  ({ id, label, panel: "pulse", group: "Fast pulse", signal, higherIsBetter, freq: "M", ...extra });
const credit = (id: string, label: string, group: string, signal: Signal, freq: "M" | "Q" | "W" = "Q"): Indicator =>
  ({ id, label, panel: "credit", group, signal, higherIsBetter: false, freq });

export const INDICATORS: Indicator[] = [
  pulse("PSAVERT", "Personal saving rate (% of disposable income)", "Leading", true),
  pulse("DSPIC96", "Real disposable income, year on year", "Leading", true, { transform: "yoy" }),
  pulse("REVGAP", "Revolving credit growth less real income growth", "Leading", false, { transform: "growthGap", needs: ["REVOLSL", "DSPIC96"] }),
  pulse("UMCSENT", "Michigan consumer sentiment", "Leading", true),
  pulse("UNRATE", "Unemployment rate", "Coincident", false),
  pulse("SAHMREALTIME", "Real time Sahm rule indicator", "Coincident", false),
  pulse("NFCICREDIT", "Chicago Fed credit subindex, monthly average", "Leading", false, { freq: "W", transform: "monthlyAverage" }),
  credit("DRCCLACBS", "Credit card delinquency, all banks", "Delinquency and losses", "Lagging"),
  credit("DRCLACBS", "Consumer loan delinquency, all banks", "Delinquency and losses", "Lagging"),
  credit("DRSFRMACBS", "Mortgage delinquency, all banks", "Delinquency and losses", "Lagging"),
  credit("CORCCACBS", "Credit card charge-off rate", "Delinquency and losses", "Lagging"),
  credit("RCCCBBALDPD30P", "Large bank cards 30+ days past due (balances)", "Early stress", "Coincident"),
  credit("RCCCBBALDPD60P", "Large bank cards 60+ days past due (balances)", "Early stress", "Coincident"),
  credit("RCCCBBALDPD90P", "Large bank cards 90+ days past due (balances)", "Early stress", "Lagging"),
  credit("RCCCBACTDPD30P", "Large bank cards 30+ days past due (accounts)", "Early stress", "Coincident"),
  credit("RCCCBSHRMIN", "Card accounts paying only the minimum", "Early stress", "Coincident"),
  credit("TDSP", "Household debt service (% of income)", "Debt burden and pricing", "Leading"),
  credit("CDSP", "Consumer debt service (% of income)", "Debt burden and pricing", "Leading"),
  credit("TERMCBCCINTNS", "Card interest rate, accounts charged interest", "Debt burden and pricing", "Leading"),
  credit("DRTSCLCC", "Banks tightening card standards (net %)", "Credit conditions", "Leading"),
  credit("NFCI", "Chicago Fed financial conditions index", "Credit conditions", "Leading", "W"),
  credit("NFCILEVERAGE", "Chicago Fed leverage subindex", "Credit conditions", "Leading", "W"),
];

const au = (id: string, label: string, group: string, signal: Signal, higherIsBetter: boolean, needs: string[], extra: Partial<Indicator> = {}): Indicator =>
  ({ id, label, panel: "au", group, signal, higherIsBetter, freq: "Q", needs, ...extra });

/** Australian measures from RBA statistical tables. `needs` holds the series refs. Third party series in those tables are left out. */
export const AU_INDICATORS: Indicator[] = [
  au("GGDPICHDISR", "Household saving ratio", "Savings and income", "Leading", true, ["rba:H2/GGDPICHDISR"]),
  au("GGDPICHRDIY", "Real household disposable income, year on year", "Savings and income", "Leading", true, ["rba:H2/GGDPICHRDIY"]),
  au("BHFDDIT", "Household debt to income", "Debt burden", "Leading", false, ["rba:E2/BHFDDIT"]),
  au("LPHTICRI", "Housing interest to income", "Debt burden", "Leading", false, ["rba:E13/LPHTICRI"]),
  au("LPHTSPRI", "Scheduled housing repayments to income", "Debt burden", "Coincident", false, ["rba:E13/LPHTSPRI"]),
  au("LPHTEXRI", "Extra mortgage payments to income", "Buffers", "Leading", true, ["rba:E13/LPHTEXRI"]),
  au("CARDSHARE", "Card balances accruing interest (% of all balances)", "Credit use", "Coincident", false, ["rba:C1/CCCCSBAISA", "rba:C1/CCCCSBTSA"], { freq: "M", transform: "sharePercent" }),
  au("DGFACOP12", "Other personal credit, 12 month growth", "Credit use", "Leading", false, ["rba:D1/DGFACOP12"], { freq: "M" }),
  au("GLFSURSA", "Unemployment rate", "Labour", "Coincident", false, ["rba:H5/GLFSURSA"], { freq: "M" }),
];

/** Fetch from here so that the 10 year window is full for scores from 2015. */
export const HISTORY_START = "2005-01-01";
const WINDOW_YEARS = 10;
const MIN_OBS = 8;

export const fredIds = (): string[] => [...new Set(INDICATORS.flatMap((i) => i.needs ?? [i.id]))];

function monthlyAverage(raw: Obs[]): Obs[] {
  const by = new Map<string, number[]>();
  for (const p of raw) { const k = `${p.date.slice(0, 7)}-01`; by.set(k, [...(by.get(k) ?? []), p.value]); }
  return [...by].map(([date, v]) => ({ date, value: mean(v) }));
}

/** Turns the fetched FRED series into the series that gets scored. */
export function prepare(ind: Indicator, data: Record<string, Obs[]>): Obs[] {
  const get = (id: string) => { const s = data[id]; if (!s) throw new RangeError(`${id} did not load.`); return s; };
  if (ind.transform === "growthGap") {
    const [a, b] = (ind.needs ?? []).map((id) => new Map(applyMeasure(get(id), "yoy", "M").map((p) => [p.date, p.value])));
    return [...a].flatMap(([date, v]) => (b.has(date) ? [{ date, value: v - b.get(date)! }] : []));
  }
  if (ind.transform === "sharePercent") {
    const [part, whole] = (ind.needs ?? []).map((id) => new Map(get(id).map((p) => [p.date, p.value])));
    return [...part].flatMap(([date, v]) => (whole.get(date) ? [{ date, value: (100 * v) / whole.get(date)! }] : []));
  }
  if (ind.panel === "au") return get((ind.needs ?? [])[0]);
  if (ind.transform === "yoy") return applyMeasure(get(ind.id), "yoy", ind.freq);
  if (ind.transform === "monthlyAverage") return monthlyAverage(get(ind.id));
  return get(ind.id);
}

export interface Scored { ind: Indicator; value: number; date: string; z: number; score: number; history: { date: string; score: number }[] }

/**
 * Each observation is compared with the 10 years ending on its own date. 50 is that window's average,
 * each standard deviation in the healthy direction adds 20 points, clipped to 0 to 100.
 */
export function scoreIndicator(ind: Indicator, series: Obs[]): Scored {
  const scored: { date: string; z: number; score: number }[] = [];
  let from = 0;
  for (let i = 0; i < series.length; i++) {
    const cutoff = `${Number(series[i].date.slice(0, 4)) - WINDOW_YEARS}${series[i].date.slice(4)}`;
    while (series[from].date <= cutoff) from++;
    if (i - from + 1 < MIN_OBS) continue;
    const vals = series.slice(from, i + 1).map((p) => p.value), s = std(vals);
    const z = s > 0 ? (series[i].value - mean(vals)) / s : 0;
    scored.push({ date: series[i].date, z, score: Math.min(100, Math.max(0, 50 + 20 * z * (ind.higherIsBetter ? 1 : -1))) });
  }
  if (!scored.length) throw new RangeError(`${ind.id}: too little history to score.`);
  const last = scored[scored.length - 1];
  return { ind, value: series[series.length - 1].value, date: last.date, z: last.z, score: last.score, history: scored.map(({ date, score }) => ({ date, score })) };
}

export function groupScores(scored: Scored[]): { group: string; score: number; n: number }[] {
  return [...new Set(scored.map((s) => s.ind.group))].map((group) => { const g = scored.filter((s) => s.ind.group === group); return { group, score: mean(g.map((s) => s.score)), n: g.length }; });
}

/** The pulse is a plain average of its measures. The other panels average their group averages, so a group with many series does not dominate. */
export function composite(scored: Scored[]): { pulse: number | null; credit: number | null; groups: { group: string; score: number; n: number }[] } {
  const p = scored.filter((s) => s.ind.panel === "pulse");
  const groups = groupScores(scored.filter((s) => s.ind.panel !== "pulse"));
  return { pulse: p.length ? mean(p.map((s) => s.score)) : null, credit: groups.length ? mean(groups.map((g) => g.score)) : null, groups };
}
