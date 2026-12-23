import { describe, expect, it } from "vitest";
import { backtest, stats, TRADING_DAYS } from "../src/lib/analytics";
import { CATALOG, findItem, lastMove, macroLink, monthsAgo, nameFor, num, readChange, startMeasure, upDown, withUnit } from "../src/lib/catalog";
import { goodWay, GROUPS, reading, row, SIGNALS, turn, value, type Measure } from "../src/lib/economy";
import { parseRef } from "../src/lib/refs-client";
import { linkWords, portfolioStory, priceStory, shortStory } from "../src/lib/stories";

const months = (n: number, f: (i: number) => number, start = 2010) => Array.from({ length: n }, (_, i) => ({ date: `${start + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}-01`, value: f(i) }));

describe("series catalogue", () => {
  const all = CATALOG.flatMap((g) => g.items);
  it("has one entry per reference and only known sources", () => {
    expect(new Set(all.map((i) => i.ref)).size).toBe(all.length);
    expect(new Set(all.map((i) => i.label)).size).toBe(all.length);
    for (const i of all) expect(() => parseRef(i.ref)).not.toThrow();
  });
  it("names a series, or falls back to the source title and then the reference", () => {
    expect(nameFor("rba:F1/FIRMMCRTD")).toBe("RBA cash rate");
    expect(nameFor("fred:XYZ", "Some title")).toBe("Some title");
    expect(nameFor("fred:XYZ")).toBe("fred:XYZ");
    expect(new URLSearchParams(macroLink("abs:CPI/1.10001.10.50.Q").split("?")[1]).get("ref")).toBe("abs:CPI/1.10001.10.50.Q");
  });
  it("reads prices through yearly change and rates as they are", () => {
    expect(startMeasure("fred:CPIAUCSL")).toBe("yoy"); expect(startMeasure("fred:UNRATE")).toBe("level"); expect(startMeasure("fred:XYZ")).toBe("level");
  });
  it("marks a rate rise as bad news and a stronger currency or economy as good news", () => {
    expect(readChange("rate", 0.25)).toBe("worse"); expect(readChange("rate", -0.25)).toBe("better");
    expect(readChange("fx", 0.02, 4)).toBe("better"); expect(readChange("bad", 0.2)).toBe("worse"); expect(readChange("good", 1)).toBe("better");
    expect(readChange("rate", 0.001)).toBe("steady"); expect(readChange(undefined, 5)).toBe("steady");
    expect(findItem("ust:nominal/10_yr")!.kind).toBe("rate");
  });
  it("never shows minus zero and matches the words to the rounded number", () => {
    expect(num(-0.001)).toBe("0.00"); expect(num(12345.678, 1)).toBe("12,345.7"); expect(withUnit(4.35, "%")).toBe("4.35%"); expect(upDown(-0.001, "x")).toBe("No change"); expect(upDown(-0.3, "x")).toBe("Down x");
  });
});

describe("earlier values", () => {
  it("takes the last value on or before the date, across a year end and a short month", () => {
    const pts = [{ date: "2025-11-28", value: 1 }, { date: "2025-12-31", value: 2 }, { date: "2026-02-27", value: 3 }, { date: "2026-05-31", value: 4 }];
    expect(monthsAgo(pts, 3)).toEqual({ date: "2026-02-27", value: 3 });
    expect(monthsAgo([{ date: "2025-10-31", value: 7 }, { date: "2026-01-31", value: 8 }], 3)?.value).toBe(7);
  });
  it("gives nothing across a gap or before the series starts", () => {
    expect(monthsAgo([{ date: "2020-01-01", value: 1 }, { date: "2026-01-01", value: 2 }], 12)).toBeNull();
    expect(monthsAgo([{ date: "2026-01-01", value: 2 }], 3)).toBeNull(); expect(monthsAgo([], 3)).toBeNull();
  });
  it("finds when a policy rate last moved", () => {
    expect(lastMove([{ date: "a", value: 4 }, { date: "b", value: 4.25 }, { date: "c", value: 4.25 }])).toEqual({ date: "b", by: 0.25 });
    expect(lastMove([{ date: "a", value: 4 }, { date: "b", value: 4 }])).toBeNull();
  });
});

describe("price story", () => {
  const bars = Array.from({ length: 300 }, (_, i) => ({ time: `d${i}`, open: 100 + i, high: 101 + i, low: 99 + i, close: 100 + i }));
  it("works out changes, range and average", () => {
    const s = priceStory(bars)!;
    expect(s.last).toBe(399); expect(s.changes.map((c) => c.label)).toEqual(["1 week", "1 month", "3 months", "1 year"]);
    expect(s.changes[1].pct).toBeCloseTo((399 / 378 - 1) * 100, 9); expect(s.high.value).toBe(400); expect(s.low.value).toBe(99 + 48); expect(s.average).toBeCloseTo(389.5, 9);
  });
  it("leaves out periods it has no history for", () => {
    const s = priceStory(bars.slice(0, 10))!;
    expect(s.changes.map((c) => c.label)).toEqual(["1 week"]); expect(s.average).toBeNull(); expect(s.swing).toBeNull(); expect(priceStory([])).toBeNull();
  });
});

describe("short selling, links and portfolios", () => {
  it("compares short interest with the report before", () => {
    const s = shortStory([{ date: "a", value: 0.4 }, { date: "b", value: 0.6 }], [{ date: "a", value: 100 }, { date: "b", value: 110 }], null);
    expect(s.ratio).toMatchObject({ day: 60, usual: null, date: "b" }); expect(s.interest!.extreme).toBeNull();
    const day = (v: number, i: number) => ({ date: `d${100 + i}`, value: v });
    const long = shortStory([...Array(15).fill(0.5), 0.3, 0.3, 0.4, 0.4, 0.6].map(day), [...Array(20).fill(100), 101].map(day), null);
    expect(long.ratio!.now).toBeCloseTo(40, 9); expect(long.ratio!.usual).toBeCloseTo(50, 9); expect(long.ratio!.day).toBeCloseTo(60, 9); expect(long.interest!.extreme).toBe("highest"); expect(s.interest!.pct).toBeCloseTo(10, 9); expect(s.cover).toBeNull();
    expect(shortStory(null, [{ date: "a", value: 5 }], []).interest).toMatchObject({ now: 5, pct: null, since: null });
  });
  it("words a correlation by size and direction", () => {
    expect(linkWords(0.1)).toBe("barely move together"); expect(linkWords(0.8)).toBe("strongly move together"); expect(linkWords(-0.5)).toBe("moderately move in opposite directions"); expect(linkWords(0.25)).toBe("weakly move together");
  });
  it("shares out risk so that it adds to the whole", () => {
    const rows = Array.from({ length: 60 }, (_, i) => [Math.sin(i) / 50, Math.cos(i * 1.7) / 100, Math.sin(i) / 60 + Math.cos(i * 3) / 400]), w = [0.5, 0.3, 0.2], bench = rows.map((r) => (r[0] + r[1]) / 2);
    const s = portfolioStory(["A", "B", "C"], rows, w, bench);
    expect(s.biggest).toEqual({ symbol: "A", w: 0.5 }); expect(s.riskiest.symbol).toBe("A"); expect(s.riskiest.share).toBeGreaterThan(0.5); expect(s.riskiest.share).toBeLessThan(1);
    expect(s.closest).toMatchObject({ a: "A", b: "C" }); expect(s.beta).toBeGreaterThan(1);
    const only = portfolioStory(["A", "B"], rows.map((r) => r.slice(0, 2)), [1, 0], rows.map((r) => r[0]));
    expect(only.riskiest.share).toBeCloseTo(1, 9); expect(only.beta).toBeCloseTo(1, 9); expect(only.gap).toBeCloseTo(0, 12);
    expect(portfolioStory(["A", "B"], [[0, 0], [0, 0], [0, 0]], [0.5, 0.5], null)).toMatchObject({ closest: null, beta: null, gap: null });
    const swing = [[0.1, 0.1], [-0.1, -0.1]], benchFlat = [0, 0];
    const swingStory = portfolioStory(["A", "B"], swing, [0.5, 0.5], benchFlat);
    expect(swingStory.gap).toBeCloseTo(stats(backtest(swing, [0.5, 0.5], 21)).annualReturn - stats(benchFlat).annualReturn, 10);
    expect(swingStory.gap!).toBeLessThan(0);
    // One share rises and the other is flat, so the weights drift between rebalances.
    const drift = [[0.1, 0], [0.1, 0]], year = (end: number) => Math.pow(end, TRADING_DAYS / 2) - 1;
    expect(portfolioStory(["A", "B"], drift, [0.5, 0.5], benchFlat).gap! / year(1.105)).toBeCloseTo(1, 9);
    expect(portfolioStory(["A", "B"], drift, [0.5, 0.5], benchFlat, 1).gap! / year(1.1025)).toBeCloseTo(1, 9);
  });
});

describe("US economy direction", () => {
  const rate: Measure = { id: "UNRATE", label: "Unemployment rate", unit: "%", freq: "M", points: true };
  it("judges a rate by its own spread and by which way is good", () => {
    const up = turn(row(rate, months(180, (i) => 4 + Math.sin(i / 9) * 0.5 + (i === 179 ? 1 : 0))), 12);
    expect(up.way).toBe("up"); expect(up.move).toBe("worse"); expect(up.text).toMatch(/^Up \d+ basis points$/);
    expect(turn(row({ ...rate, id: "GDPC1" }, months(180, (i) => 2 + (i === 179 ? 1 : 0) + Math.sin(i / 9) * 0.5)), 12).move).toBe("better");
  });
  it("needs 2% before a level counts", () => {
    const m: Measure = { id: "PAYEMS", label: "Payroll jobs", unit: "million", freq: "M" };
    expect(turn(row(m, months(24, (i) => (i < 23 ? 100 : 101.9))), 12).move).toBe("steady");
    expect(turn(row(m, months(24, (i) => (i < 23 ? 100 : 102.1))), 12)).toMatchObject({ move: "better", text: "Up 2.1%" });
  });
  it("gives no judgement where a rise is neither good nor bad, and copes with a flat or short series", () => {
    expect(goodWay("CSUSHPISA")).toBe(0);
    expect(turn(row({ ...rate, id: "CSUSHPISA" }, months(180, (i) => i / 10)), 12)).toMatchObject({ way: "up", move: "steady" });
    expect(turn(row(rate, months(60, () => 4)), 12)).toMatchObject({ way: "flat", text: "No change", move: "steady" });
    expect(turn(row(rate, months(2, () => 4)), 12)).toMatchObject({ was: null, move: null, text: "No earlier figure" });
  });
  it("knows a direction only for measures on the page", () => {
    const ids = new Set(GROUPS.flatMap((g) => g.items.map((m) => m.id)));
    expect([...ids].filter((id) => goodWay(id) === 0).sort()).toEqual(["CSUSHPISA", "FDHBFIN", "FORTREASNET99996", "MSACSR", "REVOLSL", "RRVRUSQ156N", "RHVRUSQ156N", "T10Y2Y", "T10Y3M", "USSTHPI", "WALCL"].sort());
    expect(value({ ...rate, unit: "% a year" }, 2.345)).toBe("2.35%"); expect(value({ ...rate, unit: "thousand" }, 1420.4)).toBe("1,420 thousand");
  });
});

describe("gaps between two rates", () => {
  it("are in basis points, level and move", () => {
    const m = GROUPS.flatMap((g) => g.items).find((x) => x.id === "T10Y2Y")!, t = turn(row(m, [{ date: "2025-12-18", value: 0.6 }, { date: "2026-12-18", value: 0.37 }]), 12);
    expect([value(m, t.r.value), t.text]).toEqual(["37 basis points", "Down 23 basis points"]);
    const r = reading(SIGNALS.find((s) => s.id === "T10Y3M")!, [{ date: "2026-12-18", value: -0.12 }]);
    expect([Math.round(r.value), r.warn]).toEqual([-12, true]);
  });
});
