import { describe, expect, it } from "vitest";
import { backtest, dcf, discountFactors, frontier, maxDrawdown, priceOffCurve, regression, riskParity, stats, varCvar, covMatrix, projectCapped } from "@/lib/analytics";
import { composite, INDICATORS, prepare, scoreIndicator } from "@/lib/consumer";
import { taylorRule } from "@/lib/taylor";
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

describe("Taylor rule", () => {
  it("applies the formula to quarters with published GDP only", () => {
    const price = Array.from({ length: 24 }, (_, i) => ({ date: `${2025 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}-01`, value: i < 12 ? 100 : 103 }));
    const rows = taylorRule([{ date: "2026-01-01", value: 101 }], [{ date: "2026-01-01", value: 100 }, { date: "2030-01-01", value: 120 }], price, [{ date: "2026-02-01", value: 4 }]);
    expect(rows).toHaveLength(1);
    expect(rows[0].gap).toBeCloseTo(1);
    expect(rows[0].rule).toBeCloseTo(2 + 3 + 0.5 + 0.5);
    expect(rows[0].actual).toBe(4);
  });
});
