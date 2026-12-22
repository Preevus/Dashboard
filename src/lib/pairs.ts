import { varies } from "./analytics";
import type { Obs } from "./consumer";
import { toMonthly } from "./verify";

const month = (d: string) => Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7));
/** What one step between shared dates is called. */
export const stepWord = (step: number) => (step === 1 ? "month" : step === 3 ? "quarter" : step === 12 ? "year" : `${step} month period`);
export const stepAdjective = (step: number) => (step === 1 ? "Monthly" : step === 3 ? "Quarterly" : step === 12 ? "Yearly" : `${step} month`);

/** Two series on the months both have. Changes are taken only between dates one usual step apart, so a gap is never read as one move. */
export function pair(a: Obs[], b: Obs[], changes: boolean) {
  const monthly = (pts: Obs[]) => toMonthly(pts.map((p) => ({ t: p.date, v: p.value }))), other = new Map(monthly(b).map((p) => [p.t, p.v]));
  const joined = monthly(a).flatMap((p) => { const v = other.get(p.t); return v === undefined ? [] : [{ d: p.t.slice(0, 7), a: p.v, b: v }]; });
  const gaps = new Map<number, number>();
  for (let i = 1; i < joined.length; i++) { const g = month(joined[i].d) - month(joined[i - 1].d); gaps.set(g, (gaps.get(g) ?? 0) + 1); }
  const step = [...gaps].sort((p, q) => q[1] - p[1] || p[0] - q[0])[0]?.[0] ?? 1;
  const used = changes ? joined.flatMap((r, i) => (i && month(r.d) - month(joined[i - 1].d) === step ? [{ d: r.d, a: r.a - joined[i - 1].a, b: r.b - joined[i - 1].b }] : [])) : joined;
  const x = used.map((r) => r.a), y = used.map((r) => r.b);
  return { joined, x, y, dates: used.map((r) => r.d), step, enough: x.length >= 6 && varies(x) && varies(y) };
}
