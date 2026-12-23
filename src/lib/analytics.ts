/** Pure portfolio, regression, yield curve and valuation maths. No I/O, so every function is unit tested. */
export const TRADING_DAYS = 252;

export const mean = (x: number[]) => x.reduce((a, b) => a + b, 0) / x.length;
export function cov(a: number[], b: number[]): number {
  const ma = mean(a), mb = mean(b);
  return a.reduce((s, v, i) => s + (v - ma) * (b[i] - mb), 0) / (a.length - 1);
}
export const std = (x: number[]) => Math.sqrt(cov(x, x));
/** False for a flat series. Averaging leaves rounding noise near 1e-16, which would otherwise count as movement. */
export const varies = (x: number[]) => std(x) > 1e-9 * Math.max(1, Math.abs(mean(x)));
/** NaN when either side is flat, because no link can be measured. */
export const corr = (a: number[], b: number[]) => (varies(a) && varies(b) ? cov(a, b) / (std(a) * std(b)) : NaN);

export const columns = (rows: number[][]): number[][] => rows[0].map((_, j) => rows.map((r) => r[j]));
export function covMatrix(rows: number[][]): number[][] {
  const c = columns(rows);
  return c.map((a) => c.map((b) => cov(a, b)));
}

export function equity(returns: number[]): number[] {
  const out = [1];
  for (const r of returns) out.push(out[out.length - 1] * (1 + r));
  return out;
}
export function maxDrawdown(returns: number[]): number {
  let peak = 1, worst = 0;
  for (const v of equity(returns)) { peak = Math.max(peak, v); worst = Math.min(worst, v / peak - 1); }
  return worst;
}
/** Historical one day value at risk and expected shortfall, returned as positive loss fractions. */
export function varCvar(returns: number[], level = 0.95): { var: number; cvar: number } {
  const s = [...returns].sort((a, b) => a - b);
  const k = Math.max(1, Math.floor(s.length * (1 - level) + 1e-9));
  return { var: -s[k - 1], cvar: -mean(s.slice(0, k)) };
}

/** Compounded yearly return: (product of (1 + r))^(252 / n) - 1. Returns 0 for an empty list and -1 for a total loss. */
export function compoundAnnualReturn(returns: number[]): number {
  if (!returns.length) return 0;
  let wealth = 1;
  for (const r of returns) {
    wealth *= 1 + r;
    if (wealth <= 0) return -1;
  }
  return Math.pow(wealth, TRADING_DAYS / returns.length) - 1;
}

export interface CashRate { rate: number; covered: boolean; from: string | null; to: string | null }

/** Average 3 month Treasury yield (converted from % to a fraction) over the given dates. Returns 0% and covered: false if the series does not cover the dates. */
export function cashRateForDates(dates: string[], points: { date: string; value: number }[]): CashRate {
  if (!dates.length || !points.length) return { rate: 0, covered: false, from: points[0]?.date ?? null, to: points.at(-1)?.date ?? null };
  const sorted = [...points].filter((p) => Number.isFinite(p.value)).sort((a, b) => a.date.localeCompare(b.date));
  if (!sorted.length) return { rate: 0, covered: false, from: null, to: null };
  const from = sorted[0].date, to = sorted.at(-1)!.date;
  const start = dates[0], end = dates[dates.length - 1];
  const gapDays = (a: string, b: string) => (Date.parse(a) - Date.parse(b)) / 86_400_000;
  // Allow up to 7 calendar days at either end for weekends, bond market holidays and publication lag.
  if (gapDays(from, start) > 7 || gapDays(end, to) > 7) return { rate: 0, covered: false, from, to };
  const want = new Set(dates);
  const matched = sorted.filter((p) => want.has(p.date)).map((p) => p.value);
  if (!matched.length || matched.length < dates.length * 0.8) return { rate: 0, covered: false, from, to };
  return { rate: mean(matched) / 100, covered: true, from, to };
}

export interface Stats { annualReturn: number; annualVol: number; sharpe: number | null; maxDrawdown: number; var95: number; cvar95: number; observations: number }
export function stats(returns: number[], rf = 0): Stats {
  if (!returns.length) return { annualReturn: 0, annualVol: 0, sharpe: null, maxDrawdown: 0, var95: 0, cvar95: 0, observations: 0 };
  const annualReturn = compoundAnnualReturn(returns);
  const meanAnnual = mean(returns) * TRADING_DAYS;
  const annualVol = returns.length > 1 ? std(returns) * Math.sqrt(TRADING_DAYS) : 0;
  const v = varCvar(returns);
  return { annualReturn, annualVol, sharpe: annualVol > 0 ? (meanAnnual - rf) / annualVol : null, maxDrawdown: maxDrawdown(returns), var95: v.var, cvar95: v.cvar, observations: returns.length };
}

export const portfolioReturns = (rows: number[][], w: number[]) => rows.map((r) => r.reduce((s, v, i) => s + v * w[i], 0));

/** Project onto { w : sum w = 1, 0 <= w <= cap } by bisection on the shift. */
export function projectCapped(v: number[], cap = 1): number[] {
  if (!(cap > 0)) throw new RangeError("Max weight must be a number above zero, for example 50.");
  if (cap * v.length < 1 - 1e-12) throw new RangeError("Max weight times the number of assets must be at least 100%.");
  let lo = Math.min(...v) - 1, hi = Math.max(...v);
  for (let i = 0; i < 100; i++) {
    const t = (lo + hi) / 2;
    if (v.reduce((s, x) => s + Math.min(cap, Math.max(0, x - t)), 0) > 1) lo = t; else hi = t;
  }
  return v.map((x) => Math.min(cap, Math.max(0, x - (lo + hi) / 2)));
}

const matVec = (m: number[][], v: number[]) => m.map((r) => r.reduce((s, x, i) => s + x * v[i], 0));
export const dot = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * b[i], 0);

/** Long only mean variance: minimise w'Cw/2 - lambda * mu'w by projected gradient. lambda 0 is minimum variance. */
export function meanVariance(mu: number[], c: number[][], lambda: number, cap = 1, iters = 3000): number[] {
  const step = 1 / Math.max(1e-12, ...c.map((r) => r.reduce((s, x) => s + Math.abs(x), 0)));
  let w = projectCapped(mu.map(() => 1 / mu.length), cap);
  for (let i = 0; i < iters; i++) {
    const g = matVec(c, w);
    w = projectCapped(w.map((x, j) => x - step * (g[j] - lambda * mu[j])), cap);
  }
  return w;
}

export interface Frontier { points: { vol: number; ret: number; w: number[] }[]; minVar: number[]; maxSharpe: number[] }
/** Annualised efficient frontier. The best Sharpe portfolio is the best of the sampled frontier points. */
export function frontier(rows: number[][], cap = 1, rf = 0, n = 30): Frontier {
  const mu = columns(rows).map(mean), c = covMatrix(rows);
  const scale = Math.max(...c.map((r, i) => r[i])) / Math.max(1e-9, Math.max(...mu) - Math.min(...mu));
  const points = Array.from({ length: n }, (_, k) => {
    const lambda = k === 0 ? 0 : scale * 0.02 * Math.pow(1000, (k - 1) / (n - 2));
    const w = meanVariance(mu, c, lambda, cap);
    return { vol: Math.sqrt(Math.max(0, dot(w, matVec(c, w))) * TRADING_DAYS), ret: dot(w, mu) * TRADING_DAYS, w };
  });
  const best = points.reduce((a, b) => ((b.ret - rf) / b.vol > (a.ret - rf) / a.vol ? b : a));
  return { points, minVar: points[0].w, maxSharpe: best.w };
}

/** Weights where every asset contributes the same share of risk. Null when an asset's price never moves, as it carries no risk to share. */
export function riskParity(rows: number[][], iters = 500): number[] | null {
  const c = covMatrix(rows), n = c.length;
  if (c.some((r, i) => !(r[i] > 1e-16))) return null;
  let w = c.map((r, i) => 1 / Math.sqrt(r[i]));
  for (let k = 0; k < iters; k++) {
    for (let i = 0; i < n; i++) {
      const off = c[i].reduce((s, x, j) => (j === i ? s : s + x * w[j]), 0);
      w[i] = (-off + Math.sqrt(off * off + 4 * c[i][i] / n)) / (2 * c[i][i]);
    }
  }
  const total = w.reduce((a, b) => a + b, 0);
  return w.map((x) => x / total);
}

/** Daily portfolio returns with weights drifting between rebalances. rebalance = trading days, 0 = buy and hold. */
export function backtest(rows: number[][], target: number[], rebalance = 21): number[] {
  let w = [...target];
  return rows.map((r, t) => {
    if (rebalance > 0 && t > 0 && t % rebalance === 0) w = [...target];
    const port = dot(w, r);
    w = w.map((x, i) => (x * (1 + r[i])) / (1 + port));
    return port;
  });
}

export function regression(x: number[], y: number[]): { alpha: number; beta: number; r2: number } {
  const beta = cov(x, y) / cov(x, x);
  return { alpha: mean(y) - beta * mean(x), beta, r2: corr(x, y) ** 2 };
}
export function rollingCorr(x: number[], y: number[], n: number): number[] {
  return x.slice(n - 1).map((_, i) => corr(x.slice(i, i + n), y.slice(i, i + n)));
}

export interface CurvePoint { t: number; y: number }
export function interp(curve: CurvePoint[], t: number): number {
  if (t <= curve[0].t) return curve[0].y;
  for (let i = 1; i < curve.length; i++) {
    const a = curve[i - 1], b = curve[i];
    if (t <= b.t) return a.y + ((b.y - a.y) * (t - a.t)) / (b.t - a.t);
  }
  return curve[curve.length - 1].y;
}
/** Bootstrap semi annual discount factors from a par curve given in percent. */
export function discountFactors(par: CurvePoint[], years: number): number[] {
  const df: number[] = [];
  let annuity = 0;
  for (let k = 1; k <= Math.round(years * 2); k++) {
    const c = interp(par, k / 2) / 200;
    const d = (1 - c * annuity) / (1 + c);
    df.push(d); annuity += d;
  }
  return df;
}
/** Price of a semi annual coupon bond on a coupon date, off the bootstrapped curve. */
export function priceOffCurve(par: CurvePoint[], couponPct: number, years: number, face = 100): number {
  if (Math.abs(years * 2 - Math.round(years * 2)) > 1e-6) throw new RangeError("Maturity must be in steps of half a year.");
  const df = discountFactors(par, years);
  if (!df.length) throw new RangeError("Maturity must be at least half a year.");
  return df.reduce((s, d) => s + (face * couponPct / 200) * d, 0) + face * df[df.length - 1];
}

export interface DcfInput { fcf: number; growth: number; terminalGrowth: number; rate: number; years: number; cash: number; debt: number; shares: number }
export function dcf(i: DcfInput): { pvFlows: number; pvTerminal: number; equity: number; perShare: number } {
  if (![i.fcf, i.growth, i.terminalGrowth, i.rate, i.years, i.cash, i.debt, i.shares].every(Number.isFinite)) throw new RangeError("Fill in every input with a number.");
  if (i.rate <= 0) throw new RangeError("Discount rate must be above zero.");
  if (i.growth <= -1 || i.terminalGrowth <= -1 || i.growth > 10) throw new RangeError("Growth must be above -100% and no more than 1000% a year.");
  if (i.rate <= i.terminalGrowth) throw new RangeError("Discount rate must be above terminal growth.");
  if (!Number.isInteger(i.years) || i.years < 1 || i.years > 100) throw new RangeError("Forecast years must be a whole number from 1 to 100.");
  if (i.shares <= 0) throw new RangeError("Shares must be above zero.");
  let f = i.fcf, pvFlows = 0;
  for (let y = 1; y <= i.years; y++) { f *= 1 + i.growth; pvFlows += f / (1 + i.rate) ** y; }
  const pvTerminal = (f * (1 + i.terminalGrowth)) / (i.rate - i.terminalGrowth) / (1 + i.rate) ** i.years;
  const eq = pvFlows + pvTerminal + i.cash - i.debt;
  return { pvFlows, pvTerminal, equity: eq, perShare: eq / i.shares };
}

/** The yearly free cash flow growth at which the model's value per share equals the price. Null if outside -50% to 100%. */
export function impliedGrowth(i: DcfInput, price: number): number | null {
  if (!(price > 0) || !(i.fcf > 0)) return null;
  let lo = -0.5, hi = 1;
  const at = (growth: number) => dcf({ ...i, growth }).perShare;
  if (price < at(lo) || price > at(hi)) return null;
  for (let k = 0; k < 60; k++) { const mid = (lo + hi) / 2; if (at(mid) < price) lo = mid; else hi = mid; }
  return (lo + hi) / 2;
}
