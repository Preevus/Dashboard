import { describe, expect, it } from "vitest";
import { backtest, dcf, discountFactors, frontier, maxDrawdown, priceOffCurve, regression, riskParity, stats, varCvar, covMatrix, projectCapped } from "@/lib/analytics";
import { composite, INDICATORS, scoreIndicator } from "@/lib/consumer";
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
    const w = riskParity(rows), c = covMatrix(rows);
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
  const raw = Array.from({ length: 20 }, (_, i) => ({ date: `${2014 + Math.floor(i / 4)}-0${(i % 4) * 3 + 1}-01`, value: i }));
  it("scores direction and clips", () => {
    const good = scoreIndicator({ ...INDICATORS[0], freq: "Q" }, raw);
    const bad = scoreIndicator({ ...INDICATORS[5] }, raw);
    expect(good.score).toBeGreaterThan(50);
    expect(good.score + bad.score).toBeCloseTo(100);
    expect(composite([good, bad]).total).toBeCloseTo(50);
    expect(composite([]).total).toBeNull();
  });
});

describe("prices and refs", () => {
  it("applies the EODHD adjustment only when asked", () => {
    const j = [{ date: "2026-01-02", open: 100, high: 110, low: 90, close: 100, adjusted_close: 50, volume: 1 }];
    expect(eodhdBars(j)[0].close).toBe(100);
    expect(eodhdBars(j, true)[0]).toMatchObject({ close: 50, high: 55 });
  });
  it("reads FinImpulse targets", () => {
    expect(finimpulseTargets({ result: { target_mean_price: 10, target_high_price: 12 } })).toEqual({ mean: 10, median: null, low: null, high: 12 });
    expect(finimpulseTargets({ result: {} })).toBeNull();
  });
  it("maps refs to providers", () => {
    expect(parseRef("ust:nominal/10_yr")).toBe("ust");
    expect(() => parseRef("nope:1")).toThrow();
  });
});
