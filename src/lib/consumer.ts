/**
 * Consumer health scores. Our own model, following the two view design in the "Econometric Measures" notes:
 * a monthly fast pulse and a mostly quarterly credit panel, never blended into one number.
 */
import { mean, std, varies } from "./analytics";
import { applyMeasure } from "./transform";

export type Obs = { date: string; value: number };
export type Signal = "Leading" | "Coincident" | "Lagging";
export interface Indicator {
  id: string; label: string; panel: "pulse" | "credit" | "au" | "sentiment"; group: string; signal: Signal; higherIsBetter: boolean; freq: "M" | "Q" | "W" | "D";
  transform?: "yoy" | "monthlyAverage" | "monthlyYoy" | "growthGap" | "difference" | "sharePercent"; needs?: string[];
}

const pulse = (id: string, label: string, group: string, signal: Signal, higherIsBetter: boolean, extra: Partial<Indicator> = {}): Indicator =>
  ({ id, label, panel: "pulse", group, signal, higherIsBetter, freq: "M", ...extra });
const credit = (id: string, label: string, group: string, signal: Signal, freq: "M" | "Q" | "W" = "Q", higherIsBetter = false): Indicator =>
  ({ id, label, panel: "credit", group, signal, higherIsBetter, freq });

/** The published series are "30 or more" and "60 or more" days past due, so the gap between them is the 30 to 59 day band. */
const late = (id: string, label: string, needs: string[]): Indicator => ({ ...credit(id, label, "Early stress", "Leading"), transform: "difference", needs });

export const INDICATORS: Indicator[] = [
  pulse("UMCSENT", "Michigan consumer sentiment", "Sentiment", "Leading", true),
  pulse("MICH", "Michigan inflation expectation, next year", "Sentiment", "Leading", false),
  pulse("UNRATE", "Unemployment rate", "Jobs", "Coincident", false),
  pulse("U6RATE", "Underemployment rate (U-6)", "Jobs", "Coincident", false),
  pulse("SAHMREALTIME", "Real time Sahm rule indicator", "Jobs", "Coincident", false),
  pulse("PAYEMS", "Payroll jobs, year on year", "Jobs", "Coincident", true, { transform: "yoy" }),
  pulse("ICSA", "New jobless claims, monthly average", "Jobs", "Leading", false, { freq: "W", transform: "monthlyAverage" }),
  pulse("JTSQUR", "Quits rate", "Jobs", "Leading", true),
  pulse("JTSJOL", "Job openings", "Jobs", "Leading", true),
  pulse("PSAVERT", "Personal saving rate (% of disposable income)", "Income and spending", "Leading", true),
  pulse("DSPIC96", "Real disposable income, year on year", "Income and spending", "Leading", true, { transform: "yoy" }),
  pulse("REALWAGE", "Hourly earnings growth less inflation", "Income and spending", "Coincident", true, { transform: "growthGap", needs: ["CES0500000003", "CPIAUCSL"] }),
  pulse("PCEC96", "Real consumer spending, year on year", "Income and spending", "Coincident", true, { transform: "yoy" }),
  pulse("RRSFS", "Real retail sales, year on year", "Income and spending", "Coincident", true, { transform: "yoy" }),
  pulse("CPIAUCSL", "Consumer price inflation, year on year", "Costs and borrowing", "Coincident", false, { transform: "yoy" }),
  pulse("GASREGW", "Petrol price, year on year", "Costs and borrowing", "Leading", false, { freq: "W", transform: "monthlyYoy" }),
  pulse("MORTGAGE30US", "30 year mortgage rate, monthly average", "Costs and borrowing", "Leading", false, { freq: "W", transform: "monthlyAverage" }),
  pulse("REVGAP", "Revolving credit growth less real income growth", "Costs and borrowing", "Leading", false, { transform: "growthGap", needs: ["REVOLSL", "DSPIC96"] }),
  pulse("NFCICREDIT", "Chicago Fed credit subindex, monthly average", "Costs and borrowing", "Leading", false, { freq: "W", transform: "monthlyAverage" }),
  credit("DRALACBS", "Delinquency, all loans", "Delinquency and losses", "Lagging"),
  credit("DRCCLACBS", "Credit card delinquency, all banks", "Delinquency and losses", "Lagging"),
  credit("DRCLACBS", "Consumer loan delinquency, all banks", "Delinquency and losses", "Lagging"),
  credit("DROCLACBS", "Other consumer loan delinquency", "Delinquency and losses", "Lagging"),
  credit("DRSFRMACBS", "Mortgage delinquency, all banks", "Delinquency and losses", "Lagging"),
  credit("CORCCACBS", "Credit card charge-off rate", "Delinquency and losses", "Lagging"),
  credit("CORCACBS", "Consumer loan charge-off rate", "Delinquency and losses", "Lagging"),
  credit("RCCCBBALDPD30P", "Large bank cards 30+ days past due (balances)", "Early stress", "Coincident"),
  credit("RCCCBBALDPD60P", "Large bank cards 60+ days past due (balances)", "Early stress", "Coincident"),
  credit("RCCCBBALDPD90P", "Large bank cards 90+ days past due (balances)", "Early stress", "Lagging"),
  credit("RCCCBACTDPD30P", "Large bank cards 30+ days past due (accounts)", "Early stress", "Coincident"),
  late("CARDS3059A", "Card accounts 30 to 59 days late", ["RCCCBACTDPD30P", "RCCCBACTDPD60P"]),
  late("CARDS3059B", "Card balances 30 to 59 days late", ["RCCCBBALDPD30P", "RCCCBBALDPD60P"]),
  late("MORT3059A", "Mortgage accounts 30 to 59 days late", ["RCMFLBACTDPDPCT30P", "RCMFLBACTDPDPCT60P"]),
  credit("RCCCBSHRMIN", "Card accounts paying only the minimum", "Early stress", "Coincident"),
  credit("TDSP", "Household debt service (% of income)", "Debt burden and pricing", "Leading"),
  credit("CDSP", "Consumer debt service (% of income)", "Debt burden and pricing", "Leading"),
  credit("TERMCBCCINTNS", "Card interest rate, accounts charged interest", "Debt burden and pricing", "Leading"),
  credit("TERMCBPER24NS", "Personal loan rate, 24 months", "Debt burden and pricing", "Leading"),
  credit("TERMCBAUTO48NS", "New car loan rate, 48 months", "Debt burden and pricing", "Leading"),
  credit("HNONWPDPI", "Household net worth to disposable income", "Wealth", "Coincident", "Q", true),
  credit("DRTSCLCC", "Banks tightening card standards (net %)", "Credit conditions", "Leading"),
  credit("DRIWCIL", "Banks more willing to lend to consumers (net %)", "Credit conditions", "Leading", "Q", true),
  credit("NFCI", "Chicago Fed financial conditions index", "Credit conditions", "Leading", "W"),
  credit("NFCILEVERAGE", "Chicago Fed leverage subindex", "Credit conditions", "Leading", "W"),
];

const au = (id: string, label: string, group: string, signal: Signal, higherIsBetter: boolean, needs: string[], extra: Partial<Indicator> = {}): Indicator =>
  ({ id, label, panel: "au", group, signal, higherIsBetter, freq: "Q", needs, ...extra });

/**
 * Australian measures from RBA statistical tables. `needs` holds the series refs. The sentiment index is Westpac and
 * Melbourne Institute data, and inflation expectations are Melbourne Institute data, both as republished by the RBA.
 */
export const AU_INDICATORS: Indicator[] = [
  au("GICWMICS", "Westpac-Melbourne Institute consumer sentiment", "Sentiment", "Leading", true, ["rba:H3/GICWMICS"], { freq: "M" }),
  au("GCONEXP", "Consumer inflation expectations, next year", "Sentiment", "Leading", false, ["rba:G3/GCONEXP"]),
  au("GGDPICHDISR", "Household saving ratio", "Savings and income", "Leading", true, ["rba:H2/GGDPICHDISR"]),
  au("GGDPICHRDIY", "Real household disposable income, year on year", "Savings and income", "Leading", true, ["rba:H2/GGDPICHRDIY"]),
  au("REALWAGE", "Wage growth less inflation", "Savings and income", "Coincident", true, ["rba:H4/GWPIYP", "rba:G1/GCPIAGYP"], { transform: "difference" }),
  au("GGDPECCVPSHY", "Real household consumption, year on year", "Savings and income", "Coincident", true, ["rba:H2/GGDPECCVPSHY"]),
  au("GCPIAGYP", "Consumer price inflation, year on year", "Costs and rates", "Coincident", false, ["rba:G1/GCPIAGYP"]),
  au("GCPIOCPMTMYP", "Trimmed mean inflation, year on year", "Costs and rates", "Coincident", false, ["rba:G1/GCPIOCPMTMYP"]),
  au("FILRHLBVS", "Standard variable mortgage rate", "Costs and rates", "Leading", false, ["rba:F5/FILRHLBVS"], { freq: "M" }),
  au("FILRPLRCCS", "Standard credit card rate", "Costs and rates", "Leading", false, ["rba:F5/FILRPLRCCS"], { freq: "M" }),
  au("BHFDDIT", "Household debt to income", "Debt burden", "Leading", false, ["rba:E2/BHFDDIT"]),
  au("BHFDA", "Household debt to assets", "Debt burden", "Leading", false, ["rba:E2/BHFDA"]),
  au("LPHTICRI", "Housing interest to income", "Debt burden", "Leading", false, ["rba:E13/LPHTICRI"]),
  au("LPHTSPRI", "Scheduled housing repayments to income", "Debt burden", "Coincident", false, ["rba:E13/LPHTSPRI"]),
  au("LPHTEXRI", "Extra mortgage payments to income", "Buffers and wealth", "Leading", true, ["rba:E13/LPHTEXRI"]),
  au("BHFADIFA", "Household financial assets to income", "Buffers and wealth", "Coincident", true, ["rba:E2/BHFADIFA"]),
  au("CARDSHARE", "Card balances accruing interest (% of all balances)", "Credit use", "Coincident", false, ["rba:C1/CCCCSBAISA", "rba:C1/CCCCSBTSA"], { freq: "M", transform: "sharePercent" }),
  au("DGFACOP12", "Other personal credit, 12 month growth", "Credit use", "Leading", false, ["rba:D1/DGFACOP12"], { freq: "M" }),
  au("GLFSURSA", "Unemployment rate", "Labour", "Coincident", false, ["rba:H5/GLFSURSA"], { freq: "M" }),
  au("GLFSEPTSYP", "Employment growth, year on year", "Labour", "Coincident", true, ["rba:H5/GLFSEPTSYP"], { freq: "M" }),
  au("GLFOSVTLF", "Job vacancies to labour force", "Labour", "Leading", true, ["rba:H5/GLFOSVTLF"]),
];

/** Fetch from here so that the 10 year window is full for scores from 2015. */
export const HISTORY_START = "2005-01-01";
const WINDOW_YEARS = 10;
const MIN_OBS = 8;
/** A daily series needs a year of values first, because a few days say nothing about what is normal. */
const MIN_DAILY = 250;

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
  if (ind.transform === "difference") {
    const [a, b] = (ind.needs ?? []).map((id) => new Map(get(id).map((p) => [p.date, p.value])));
    return [...a].flatMap(([date, v]) => (b.has(date) ? [{ date, value: v - b.get(date)! }] : []));
  }
  if (ind.panel === "au") return get((ind.needs ?? [])[0]);
  if (ind.transform === "yoy") return applyMeasure(get(ind.id), "yoy", ind.freq);
  if (ind.transform === "monthlyAverage") return monthlyAverage(get(ind.id));
  if (ind.transform === "monthlyYoy") return applyMeasure(monthlyAverage(get(ind.id)), "yoy", "M");
  return get(ind.id);
}

export interface Scored { ind: Indicator; value: number; date: string; z: number; score: number; history: { date: string; score: number }[]; /** The scored series, with the average and spread of its latest 10 years. */ series: Obs[]; mean: number; sd: number }

/**
 * Each observation is compared with the 10 years ending on its own date. 50 is that window's average,
 * each standard deviation in the healthy direction adds 20 points, clipped to 0 to 100.
 */
export function scoreIndicator(ind: Indicator, series: Obs[]): Scored {
  const scored: { date: string; z: number; score: number }[] = [];
  // Running totals keep a daily series fast. Values are taken from the first one so the totals stay small and exact.
  const base = series[0]?.value ?? 0, raw = series.map((p) => p.value);
  let avg = 0, sd = 0, from = 0, sum = 0, squares = 0;
  for (let i = 0; i < series.length; i++) {
    const cutoff = `${Number(series[i].date.slice(0, 4)) - WINDOW_YEARS}${series[i].date.slice(4)}`;
    const add = raw[i] - base; sum += add; squares += add * add;
    while (series[from].date <= cutoff) { const d = raw[from++] - base; sum -= d; squares -= d * d; }
    if (i - from + 1 < (ind.freq === "D" ? MIN_DAILY : MIN_OBS)) continue;
    const n = i - from + 1;
    avg = base + sum / n; sd = Math.sqrt(Math.max(0, (squares - (sum * sum) / n) / (n - 1)));
    // Near flat, or at the end, work it out in full. A flat series has no spread, only rounding noise.
    if (i === series.length - 1 || sd < 1e-5 * Math.max(1, Math.abs(avg), Math.abs(base))) { const vals = raw.slice(from, i + 1); avg = mean(vals); sd = varies(vals) ? std(vals) : 0; }
    const z = sd > 0 ? (raw[i] - avg) / sd : 0;
    scored.push({ date: series[i].date, z, score: Math.min(100, Math.max(0, 50 + 20 * z * (ind.higherIsBetter ? 1 : -1))) });
  }
  if (!scored.length) throw new RangeError(`${ind.id}: too little history to score.`);
  const last = scored[scored.length - 1];
  return { ind, value: series[series.length - 1].value, date: last.date, z: last.z, score: last.score, history: scored.map(({ date, score }) => ({ date, score })), series, mean: avg, sd };
}

export function groupScores(scored: Scored[]): { group: string; score: number; n: number }[] {
  return [...new Set(scored.map((s) => s.ind.group))].map((group) => { const g = scored.filter((s) => s.ind.group === group); return { group, score: mean(g.map((s) => s.score)), n: g.length }; });
}

/** Each panel averages its group averages, so a group with many series does not dominate. */
export function composite(scored: Scored[]) {
  const pulseGroups = groupScores(scored.filter((s) => s.ind.panel === "pulse"));
  const groups = groupScores(scored.filter((s) => s.ind.panel !== "pulse"));
  const avg = (g: { score: number }[]) => (g.length ? mean(g.map((x) => x.score)) : null);
  return { pulse: avg(pulseGroups), credit: avg(groups), pulseGroups, groups };
}
