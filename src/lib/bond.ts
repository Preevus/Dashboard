// Fixed coupon bond maths on a coupon date (no accrued interest). Yield is a nominal annual rate compounded `freq` times a year.
export interface Bond { face: number; couponRate: number; years: number; freq: number }

const periods = (b: Bond) => Math.round(b.years * b.freq);
const wholePeriods = (b: Bond) => Math.abs(b.years * b.freq - periods(b)) < 1e-6;

function check(b: Bond) {
  if (!(b.face > 0) || !(b.freq >= 1) || !Number.isInteger(b.freq) || !(periods(b) >= 1) || b.couponRate < 0) throw new RangeError("Invalid bond: need face above 0, whole payments per year, at least one period and a coupon of 0 or more.");
  if (periods(b) > 5000) throw new RangeError("That is over 5,000 payments. Use a shorter maturity or fewer payments a year.");
  if (!wholePeriods(b)) throw new RangeError(`Years to maturity must be a whole number of payment periods. With ${b.freq} payments a year, use steps of ${+(1 / b.freq).toFixed(4)}.`);
}

/** Present value of the cash flows at a given yield. */
export function priceFromYield(b: Bond, y: number): number {
  check(b);
  const n = periods(b);
  const c = (b.face * b.couponRate) / b.freq;
  const r = y / b.freq;
  if (!(r > -1)) throw new RangeError(`Yield must be above -${b.freq * 100}%.`);
  if (Math.abs(r) < 1e-12) return c * n + b.face;
  const d = Math.pow(1 + r, -n);
  // A zero coupon bond skips the annuity so that 0 times infinity never appears.
  return (c === 0 ? 0 : c * ((1 - d) / r)) + b.face * d;
}

/**
 * Yield to maturity from a price, by bisection. Price always falls as yield rises, so halving the bracket cannot
 * stall or leave it. Throws when the price is outside what any yield above -99% a period can give.
 */
export function yieldFromPrice(b: Bond, price: number): number {
  check(b);
  if (!(price > 0)) throw new RangeError("Price must be above 0.");
  let lo = -0.99 * b.freq;
  let hi = 10;
  while (priceFromYield(b, hi) > price && hi < 1e4) hi *= 2;
  if (priceFromYield(b, lo) < price || priceFromYield(b, hi) > price) throw new RangeError("No yield reproduces that price.");
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    if (mid === lo || mid === hi) break;
    if (priceFromYield(b, mid) > price) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

export interface Risk { price: number; macaulay: number; modified: number; convexity: number; dv01: number }

/** Duration (years), modified duration, convexity (years squared) and DV01 per face amount at a yield. */
export function risk(b: Bond, y: number): Risk {
  check(b);
  const n = periods(b);
  const c = (b.face * b.couponRate) / b.freq;
  const r = y / b.freq;
  const price = priceFromYield(b, y);
  let wt = 0;
  let cx = 0;
  for (let t = 1; t <= n; t++) {
    const cf = t === n ? c + b.face : c;
    const pv = cf / Math.pow(1 + r, t);
    wt += (t / b.freq) * pv;
    cx += (t * (t + 1) * pv) / Math.pow(1 + r, 2) / (b.freq * b.freq);
  }
  const macaulay = wt / price;
  const modified = macaulay / (1 + r);
  return { price, macaulay, modified, convexity: cx / price, dv01: (modified * price) / 10_000 };
}
