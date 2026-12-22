/** Taylor (1993) rule: rate = r* + inflation + a(inflation - target) + b(output gap). Output gap is 100 * (y - y*) / y*. */
import { mean } from "./analytics";
import type { Obs } from "./consumer";
import { applyMeasure } from "./transform";

export interface TaylorParams { rStar: number; target: number; inflationWeight: number; gapWeight: number }
export const TAYLOR_DEFAULTS: TaylorParams = { rStar: 2, target: 2, inflationWeight: 0.5, gapWeight: 0.5 };
export interface TaylorRow { date: string; gap: number; inflation: number; rule: number; actual: number | null }

const quarterOf = (d: string) => `${d.slice(0, 4)}-${String(Math.floor((Number(d.slice(5, 7)) - 1) / 3) * 3 + 1).padStart(2, "0")}-01`;

function quarterly(s: Obs[]): Map<string, number> {
  const by = new Map<string, number[]>();
  for (const p of s) by.set(quarterOf(p.date), [...(by.get(quarterOf(p.date)) ?? []), p.value]);
  return new Map([...by].map(([k, v]) => [k, mean(v)]));
}

/** Only quarters with published real GDP appear, so projected potential GDP is never shown as data. */
export function taylorRule(gdp: Obs[], potential: Obs[], priceIndex: Obs[], fedFunds: Obs[], p: TaylorParams = TAYLOR_DEFAULTS): TaylorRow[] {
  const pot = new Map(potential.map((o) => [o.date, o.value]));
  const infl = quarterly(applyMeasure(priceIndex, "yoy", "M"));
  const ff = quarterly(fedFunds);
  return gdp.flatMap((y) => {
    const star = pot.get(y.date), inflation = infl.get(y.date);
    if (!star || inflation === undefined) return [];
    const gap = (100 * (y.value - star)) / star;
    return [{ date: y.date, gap, inflation, rule: p.rStar + inflation + p.inflationWeight * (inflation - p.target) + p.gapWeight * gap, actual: ff.get(y.date) ?? null }];
  });
}
