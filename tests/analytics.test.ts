import { impliedGrowth } from "@/lib/analytics";
import { INDICATORS, prepare } from "@/lib/consumer";
import { describe, expect, it } from "vitest";
import { priceFromYield, yieldFromPrice } from "@/lib/bond";
import { applyMeasure } from "@/lib/transform";
import { compareSeries } from "@/lib/verify";
import { backtest, cashRateForDates, compoundAnnualReturn, dcf, discountFactors, equity, frontier, maxDrawdown, mean, portfolioReturns, priceOffCurve, regression, riskParity, stats, TRADING_DAYS, varCvar, covMatrix, projectCapped } from "@/lib/analytics";
import { composite, scoreIndicator } from "@/lib/consumer";
import { eodhdBars, finimpulseTargets } from "@/lib/transform";
import { parseRef } from "@/lib/refs-client";

const rows = Array.from({ length: 200 }, (_, i) => [0.001 + 0.01 * Math.sin(i), 0.0005 + 0.02 * Math.cos(i * 1.7), 0.0002 + 0.005 * Math.sin(i * 0.3)]);
const sum = (w: number[]) => w.reduce((a, b) => a + b, 0);

describe("portfolio maths", () => {
  it("drawdown and tail risk", () => {
    expect(maxDrawdown([0.1, -0.5, 0.1])).toBeCloseTo(-0.5);
    const r = [...Array(95).fill(0.01), ...Array(5).fill(-0.1)];
    expect(varCvar(r).var).toBeCloseTo(0.1);
    expect(varCvar(r).cvar).toBeCloseTo(0.1);
    expect(stats(r).observations).toBe(100);
  });
  it("frontier weights are long only, capped and minimum variance is lowest", () => {
    const f = frontier(rows, 0.5);
    for (const p of f.points) { expect(sum(p.w)).toBeCloseTo(1, 6); expect(Math.max(...p.w)).toBeLessThanOrEqual(0.5 + 1e-6); expect(Math.min(...p.w)).toBeGreaterThanOrEqual(0); }
    expect(Math.min(...f.points.map((p) => p.vol))).toBeCloseTo(f.points[0].vol, 5);
    expect(() => projectCapped([0, 0, 0], 0.2)).toThrow();
  });
  it("two asset minimum variance matches the closed form", () => {
    const two = rows.map((r) => [r[0], r[1]]);
    const c = covMatrix(two);
    const exact = (c[1][1] - c[0][1]) / (c[0][0] + c[1][1] - 2 * c[0][1]);
    expect(frontier(two).minVar[0]).toBeCloseTo(exact, 3);
  });
  it("risk parity equalises risk contributions", () => {
    const w = riskParity(rows)!, c = covMatrix(rows);
    const rc = w.map((x, i) => x * c[i].reduce((s, v, j) => s + v * w[j], 0));
    for (const v of rc) expect(v / rc[0]).toBeCloseTo(1, 4);
  });
  it("buy and hold lets weights drift", () => {
    const r = backtest([[1, 0], [1, 0]], [0.5, 0.5], 0);
    expect(r[0]).toBeCloseTo(0.5);
    expect(r[1]).toBeCloseTo(2 / 3);
    expect(backtest([[1, 0], [1, 0]], [0.5, 0.5], 1)[1]).toBeCloseTo(0.5);
  });
  it("regression recovers a line", () => {
    const g = regression([1, 2, 3], [3, 5, 7]);
    expect([g.alpha, g.beta, g.r2].map((v) => +v.toFixed(6))).toEqual([1, 2, 1]);
  });
  it("compounds returns so +10% then -10% is a loss and matches the growth line", () => {
    const expected = Math.pow(0.99, TRADING_DAYS / 2) - 1;
    expect(compoundAnnualReturn([0.1, -0.1])).toBeCloseTo(expected, 10);
    expect(stats([0.1, -0.1]).annualReturn).toBeCloseTo(expected, 10);
    expect(stats([0.1, -0.1]).annualReturn).toBeLessThan(0);
    expect(compoundAnnualReturn([])).toBe(0);
    expect(stats([])).toEqual({ annualReturn: 0, annualVol: 0, sharpe: null, maxDrawdown: 0, var95: 0, cvar95: 0, observations: 0 });
    expect(compoundAnnualReturn([0.1, -1, 0.2])).toBe(-1);
    expect(compoundAnnualReturn([-1.5])).toBe(-1);
    expect(stats([0.1, -1]).annualReturn).toBe(-1);
    const rets = backtest(rows, [0.5, 0.3, 0.2], 21);
    const end = equity(rets).at(-1)!;
    const s = stats(rets, 0.04);
    expect(Math.pow(1 + s.annualReturn, rets.length / TRADING_DAYS)).toBeCloseTo(end, 10);
    expect(s.sharpe).toBeCloseTo((mean(rets) * TRADING_DAYS - 0.04) / s.annualVol, 10);
  });
  it("uses the cash rate when choosing best Sharpe on the frontier", () => {
    const highRf = frontier(rows, 1, 0.2);
    const zeroRf = frontier(rows, 1, 0);
    expect(highRf.points.length).toBe(zeroRf.points.length);
    const score = (p: { ret: number; vol: number }, rf: number) => (p.ret - rf) / p.vol;
    const bestHigh = highRf.points.reduce((a, b) => (score(b, 0.2) > score(a, 0.2) ? b : a));
    expect(highRf.maxSharpe).toEqual(bestHigh.w);
  });
  it("averages 3 month Treasury yields only when they cover the dates", () => {
    const dates = ["2026-01-05", "2026-01-06", "2026-01-07", "2026-01-08", "2026-01-09"];
    const pts = [
      { date: "2026-01-02", value: 4.0 },
      { date: "2026-01-05", value: 4.2 },
      { date: "2026-01-06", value: 4.4 },
      { date: "2026-01-08", value: 4.6 },
      { date: "2026-01-09", value: 4.8 },
    ];
    expect(cashRateForDates(dates, pts)).toEqual({ rate: 0.045, covered: true, from: "2026-01-05", to: "2026-01-09" });
    expect(cashRateForDates(["2024-12-01", ...dates], pts)).toMatchObject({ rate: 0, covered: false });
    expect(cashRateForDates([...dates, "2026-01-20"], pts)).toMatchObject({ rate: 0, covered: false });
    expect(cashRateForDates(dates, [])).toEqual({ rate: 0, covered: false, from: null, to: null });
    // Four of five dates is exactly 80%. Three of five is under it.
    expect(cashRateForDates(dates, pts.slice(0, 4))).toEqual({ rate: 0, covered: false, from: "2026-01-05", to: "2026-01-08" });
  });
  it("still uses the cash rate in January, when last year's Treasury file misses the first weeks of prices", () => {
    const days = (from: string, to: string) => { const out: string[] = []; for (let t = Date.parse(from); t <= Date.parse(to); t += 86_400_000) if (new Date(t).getUTCDay() % 6) out.push(new Date(t).toISOString().slice(0, 10)); return out; };
    const c = cashRateForDates(days("2025-12-01", "2027-01-05"), days("2026-01-02", "2027-01-04").map((date) => ({ date, value: 4 })));
    expect(c).toMatchObject({ covered: true, from: "2026-01-02", to: "2027-01-04" });
    expect(c.rate).toBeCloseTo(0.04, 12);
  });
  it("keeps a total loss at zero on every later day", () => {
    const r = backtest([[0.01, 0.01], [-1, -1], [0.1, 0.1]], [0.5, 0.5], 21);
    expect(r).toEqual([0.01, -1, 0]);
    expect(equity(r)).toEqual([1, 1.01, 0, 0]);
    expect(stats(r)).toMatchObject({ annualReturn: -1, maxDrawdown: -1 });
    expect(Object.values(stats(r)).every((v) => v === null || Number.isFinite(v))).toBe(true);
    expect(backtest([[-1, 0], [0, 0.1]], [0.5, 0.5], 0)).toEqual([-0.5, 0.1]);
  });
  it("puts portfolios on the frontier's own basis", () => {
    const f = frontier(rows, 1, 0.04);
    for (const p of [f.points[0], f.points.at(-1)!]) { const d = portfolioReturns(rows, p.w); expect(mean(d) * TRADING_DAYS).toBeCloseTo(p.ret, 10); expect(stats(d).annualVol).toBeCloseTo(p.vol, 10); }
  });
});

describe("curve and valuation", () => {
  const flat = [{ t: 0.5, y: 5 }, { t: 30, y: 5 }];
  it("a par bond prices at 100 on its own curve", () => {
    expect(priceOffCurve(flat, 5, 10)).toBeCloseTo(100, 8);
    expect(priceOffCurve([{ t: 0.5, y: 3 }, { t: 10, y: 4.5 }], 4.5, 10)).toBeCloseTo(100, 8);
    expect(discountFactors(flat, 1)[1]).toBeCloseTo(1 / 1.025 ** 2, 10);
  });
  it("dcf with zero growth is a perpetuity", () => {
    const r = dcf({ fcf: 100, growth: 0, terminalGrowth: 0, rate: 0.1, years: 5, cash: 50, debt: 30, shares: 10 });
    expect(r.equity).toBeCloseTo(1020);
    expect(r.perShare).toBeCloseTo(102);
    expect(() => dcf({ fcf: 1, growth: 0, terminalGrowth: 0.1, rate: 0.1, years: 5, cash: 0, debt: 0, shares: 1 })).toThrow();
    expect(() => dcf({ fcf: 1, growth: 0, terminalGrowth: 0, rate: 0.1, years: 5, cash: NaN, debt: 0, shares: 1 })).toThrow();
  });
});

describe("consumer score", () => {
  const months = (n: number, f: (i: number) => number) => Array.from({ length: n }, (_, i) => ({ date: `${2015 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}-01`, value: f(i) }));
  const by = (id: string) => INDICATORS.find((i) => i.id === id)!;
  it("flips the sign when lower is healthier", () => {
    const rising = months(24, (i) => i);
    const good = scoreIndicator(by("PSAVERT"), rising), bad = scoreIndicator(by("UNRATE"), rising);
    expect(good.score).toBeGreaterThan(50);
    expect(good.score + bad.score).toBeCloseTo(100);
  });
  it("only compares against the 10 years to each date", () => {
    const s = months(240, (i) => (i < 120 ? 1000 : i % 2));
    expect(Math.abs(scoreIndicator(by("PSAVERT"), s).z)).toBeLessThan(1.5);
  });
  it("keeps the two panels apart", () => {
    const s = months(24, (i) => i);
    const c = composite([scoreIndicator(by("PSAVERT"), s), scoreIndicator(by("DRCCLACBS"), s)]);
    expect(c.pulse! + c.credit!).toBeCloseTo(100);
    expect(composite([]).pulse).toBeNull();
  });
  it("builds the revolving credit gap from two series", () => {
    const data = { REVOLSL: months(13, (i) => (i === 12 ? 110 : 100)), DSPIC96: months(13, (i) => (i === 12 ? 102 : 100)) };
    expect(prepare(by("REVGAP"), data).at(-1)!.value).toBeCloseTo(8);
  });
});

describe("audit regressions", () => {
  const row = (date: string, value: number) => ({ date, value });
  it("solves a deeply discounted long bond", () => {
    const b = { face: 100, couponRate: 0.047974885580118226, years: 40, freq: 2 };
    expect(yieldFromPrice(b, 18.63672047712993)).toBeCloseTo(0.2574909755575894, 8);
    for (const freq of [1, 2, 4, 12]) for (const couponRate of [0, 0.01, 0.15]) for (const y of [-0.02, 0.05, 0.28]) {
      const x = { face: 100, couponRate, years: 40, freq };
      expect(yieldFromPrice(x, priceFromYield(x, y))).toBeCloseTo(y, 8);
    }
  });
  it("leaves a gap rather than comparing the wrong month", () => {
    const months = ["2025-08", "2025-09", "2025-11", "2025-12", "2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10"];
    const s = months.map((m, i) => row(`${m}-01`, 100 + i));
    const yoy = new Map(applyMeasure(s, "yoy", "M").map((p) => [p.date, p.value]));
    expect(yoy.get("2026-09-01")).toBeCloseTo((112 / 101 - 1) * 100, 10);
    expect(yoy.has("2026-10-01")).toBe(false);
    expect(applyMeasure(s, "change", "M").some((p) => p.date === "2025-11-01")).toBe(false);
  });
  it("matches month end stamps and keeps dates aligned around a zero", () => {
    expect(applyMeasure([row("2025-02-28", 10), row("2025-03-31", 11)], "pct", "M")[0].value).toBeCloseTo(10, 10);
    expect(applyMeasure([row("a", 10), row("b", 0), row("c", 20), row("d", 30)], "pct")).toEqual([row("b", -100), row("d", 50)]);
  });
  it("rejects inputs that used to be accepted silently", () => {
    expect(() => projectCapped([0, 0], Number("50%") / 100)).toThrow();
    expect(riskParity(Array.from({ length: 40 }, (_, i) => [0, Math.sin(i) / 100]))).toBeNull();
    expect(() => priceFromYield({ face: 100, couponRate: 0.05, years: 10.3, freq: 2 }, 0.06)).toThrow();
    expect(() => priceOffCurve([{ t: 1, y: 4 }], 4, 10.3)).toThrow();
    for (const years of [0, -3, 5.9]) expect(() => dcf({ fcf: 100, growth: 0, terminalGrowth: 0, rate: 0.1, years, cash: 0, debt: 0, shares: 1 })).toThrow();
  });
  it("accepts a gap exactly at the limit", () => {
    expect(compareSeries("a", "b", [{ t: "1", v: 1.02 }], [{ t: "1", v: 1 }], { abs: 0.02 }).status).toBe("verified");
  });
});

describe("implied growth and late payment bands", () => {
  const base = { fcf: 100, growth: 0.05, terminalGrowth: 0.025, rate: 0.09, years: 5, cash: 0, debt: 0, shares: 10 };
  it("recovers the growth rate that produced a price", () => {
    expect(impliedGrowth(base, dcf({ ...base, growth: 0.12 }).perShare)).toBeCloseTo(0.12, 6);
    expect(impliedGrowth(base, 1e9)).toBeNull();
  });
  it("takes 30 to 59 days as the gap between the two published bands", () => {
    const ind = INDICATORS.find((i) => i.id === "CARDS3059A")!;
    const out = prepare(ind, { RCCCBACTDPD30P: [{ date: "2026-04-01", value: 3 }], RCCCBACTDPD60P: [{ date: "2026-04-01", value: 2 }] });
    expect(out).toEqual([{ date: "2026-04-01", value: 1 }]);
  });
});
