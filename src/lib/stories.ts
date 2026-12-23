/** Plain readings of prices, short selling, two series and a portfolio. Pure, so each is unit tested. */
import { backtest, compoundAnnualReturn, cov, mean, portfolioReturns, regression, std, type Stats } from "./analytics";
import type { Obs } from "./consumer";
import type { Bar } from "./transform";

export interface PriceStory { last: number; date: string; changes: { label: string; pct: number }[]; high: Obs; low: Obs; fromHigh: number; average: number | null; swing: number | null }
/** Where a price stands against its own recent history. Periods count trading days: 21 is about a month. */
export function priceStory(bars: Bar[]): PriceStory | null {
  const last = bars.at(-1);
  if (!last) return null;
  const changes = ([["1 week", 5], ["1 month", 21], ["3 months", 63], ["1 year", 252]] as const).flatMap(([label, n]) => {
    const was = bars[bars.length - 1 - n];
    return was && was.close > 0 ? [{ label, pct: (last.close / was.close - 1) * 100 }] : [];
  });
  const year = bars.slice(-252);
  const high = year.reduce((a, b) => (b.high > a.high ? b : a)), low = year.reduce((a, b) => (b.low < a.low ? b : a));
  const recent = bars.slice(-64), moves = recent.slice(1).map((b, i) => b.close / recent[i].close - 1);
  return {
    last: last.close, date: last.time, changes, high: { date: high.time, value: high.high }, low: { date: low.time, value: low.low }, fromHigh: (last.close / high.high - 1) * 100,
    average: bars.length >= 20 ? mean(bars.slice(-20).map((b) => b.close)) : null, swing: moves.length >= 20 ? std(moves) * Math.sqrt(252) * 100 : null,
  };
}

export interface ShortStory { ratio: { now: number; day: number; usual: number | null; date: string } | null; interest: { now: number; change: number | null; pct: number | null; since: string | null; date: string; extreme: "highest" | "lowest" | null } | null; cover: { now: number; was: number | null; date: string } | null }
export function shortStory(ratio: Obs[] | null, interest: Obs[] | null, cover: Obs[] | null): ShortStory {
  const r = ratio?.at(-1), i = interest?.at(-1), before = interest?.at(-2), c = cover?.at(-1);
  // One day swings widely, so the last five trading days are compared with the days before them.
  const avg = (x: Obs[]) => mean(x.map((p) => p.value)) * 100, all = interest?.map((p) => p.value) ?? [], long = all.length >= 20; // about ten months of reports
  return {
    ratio: r ? { now: avg(ratio!.slice(-5)), day: r.value * 100, usual: ratio!.length >= 15 ? avg(ratio!.slice(0, -5)) : null, date: r.date } : null,
    interest: i ? { now: i.value, change: before ? i.value - before.value : null, pct: before && before.value > 0 ? (i.value / before.value - 1) * 100 : null, since: before?.date ?? null, date: i.date, extreme: long && i.value > Math.max(...all.slice(0, -1)) ? "highest" : long && i.value < Math.min(...all.slice(0, -1)) ? "lowest" : null } : null,
    cover: c ? { now: c.value, was: cover!.at(-2)?.value ?? null, date: c.date } : null,
  };
}

/** Everyday words for a correlation. The cut offs are this dashboard's own. */
export function linkWords(r: number): string {
  const size = Math.abs(r);
  if (size < 0.2) return "barely move together";
  const how = size >= 0.7 ? "strongly" : size >= 0.4 ? "moderately" : "weakly";
  return r > 0 ? `${how} move together` : `${how} move in opposite directions`;
}

export interface Book { name: string; w: number[]; s: Stats }
export interface PortfolioStory { biggest: { symbol: string; w: number }; riskiest: { symbol: string; share: number }; closest: { a: string; b: string; r: number } | null; beta: number | null; gap: number | null }
/** What stands out in the first book: its largest holding, which holding brings the most risk, and how it moved with the benchmark. */
export function portfolioStory(symbols: string[], rows: number[][], w: number[], bench: number[] | null, rebalance = 21): PortfolioStory {
  const cols = rows[0].map((_, j) => rows.map((r) => r[j])), fixed = portfolioReturns(rows, w), port = backtest(rows, w, rebalance);
  const total = cov(fixed, fixed), share = cols.map((c, i) => (total > 0 ? (w[i] * cov(c, fixed)) / total : 0));
  const top = w.indexOf(Math.max(...w)), risky = share.indexOf(Math.max(...share));
  let closest: PortfolioStory["closest"] = null;
  for (let i = 0; i < cols.length; i++) for (let j = i + 1; j < cols.length; j++) {
    const r = cov(cols[i], cols[j]) / (std(cols[i]) * std(cols[j]));
    if (Number.isFinite(r) && (!closest || r > closest.r)) closest = { a: symbols[i], b: symbols[j], r };
  }
  const ok = bench && std(bench) > 0;
  return { biggest: { symbol: symbols[top], w: w[top] }, riskiest: { symbol: symbols[risky], share: share[risky] }, closest, beta: ok ? regression(bench, port).beta : null, gap: bench ? compoundAnnualReturn(port) - compoundAnnualReturn(bench) : null };
}
