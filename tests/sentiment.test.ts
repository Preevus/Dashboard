import { describe, expect, it } from "vitest";
import { buildUpstream, PROVIDERS } from "../src/lib/providers";
import { scoreIndicator, type Obs } from "../src/lib/consumer";
import { agree, CONTRACTS, cotQuery, moneyFlow, parseVix, percentile, positions, rotation, sectorStats, SECTORS, SENTIMENT_INDICATORS, spread, type Bar } from "../src/lib/sentiment";

const day = (i: number) => new Date(Date.UTC(2020, 0, 1 + i)).toISOString().slice(0, 10);

describe("sentiment", () => {
  it("reads the CBOE file and refuses an empty one", () => {
    expect(parseVix("DATE,OPEN,HIGH,LOW,CLOSE\r\n12/17/2026,22,22,20,20.38\r\n12/18/2026,21,21,17,17.39\r\n12/21/2026,,,,\r\n")).toEqual([{ date: "2026-12-17", value: 20.38 }, { date: "2026-12-18", value: 17.39 }]);
    expect(() => parseVix("<html>blocked</html>")).toThrow("no VIX history");
  });
  it("ranks only inside the window", () => {
    expect(percentile([{ date: "2010-01-01", value: 99 }, { date: "2025-01-01", value: 1 }, { date: "2025-06-01", value: 3 }, { date: "2026-01-01", value: 2 }], 3)).toBeCloseTo(66.67, 1);
  });
  it("takes spreads on shared dates and compares two publishers", () => {
    expect(spread([{ date: "a", value: 4.5 }, { date: "b", value: 1 }], [{ date: "a", value: 4 }])).toEqual([{ date: "a", value: 0.5 }]);
    expect(agree([{ date: "1", value: 1 }, { date: "2", value: 9 }], [{ date: "1", value: 1.01 }], 0.01)).toMatchObject({ date: "1", ok: true });
    expect(agree([{ date: "1", value: 1 }], [{ date: "1", value: 1.2 }], 0.01)?.ok).toBe(false);
    expect(agree([{ date: "1", value: 1 }], [{ date: "2", value: 1 }], 1)).toBeNull();
  });
  it("matches the CFTC report of 16 December 2026 for the S&P 500", () => {
    const [p] = positions([
      { c: "13874A", d: "2026-12-16T00:00:00.000", oi: "2648405", l: "285988", s: "462272" },
      { c: "13874A", d: "2026-12-14T00:00:00.000", oi: "2520349", l: "284137", s: "442514" },
    ]);
    expect(p).toMatchObject({ date: "2026-12-16", previous: "2026-12-14", net: -176284, change: 1851 - 19758, percentile: 50 });
    expect(p.share).toBeCloseTo(-6.656, 3);
    expect(positions([])).toEqual([]);
  });
  it("only asks the CFTC host, for every contract", () => {
    for (const r of ["financial", "commodity"] as const) {
      const q = cotQuery(r, "2026-12-22");
      expect(buildUpstream(PROVIDERS.cftc, q.path)?.hostname).toBe("publicreporting.cftc.gov");
      for (const c of CONTRACTS.filter((x) => x.report === r)) expect(q.$where).toContain(c.code);
      expect(q.$where).toContain(">= '2023-12-01'");
    }
  });
  it("money flow counts up days against all days", () => {
    const flat = (n: number, f: (i: number) => number): Bar[] => Array.from({ length: n }, (_, i) => [day(i), f(i), f(i), f(i), 100]);
    expect(moneyFlow(flat(15, (i) => 10 + i))).toBe(100);
    expect(moneyFlow(flat(15, (i) => 50 - i))).toBe(0);
    expect(moneyFlow(flat(15, () => 10))).toBe(50);
    expect(moneyFlow(flat(14, (i) => i + 1))).toBeNull();
  });
  it("measures sector moves and rotation, and leaves out short or late sectors", () => {
    const up = (g: number, n = 70, from = 0): Bar[] => Array.from({ length: n }, (_, i) => { const p = 100 * g ** i; return [day(from + i), p, p, p, 10]; });
    const data = Object.fromEntries(Object.entries(SECTORS).map(([s, x]) => [s, up(x.type === "Cyclical" ? 1.001 : 0.999)]));
    const s = sectorStats({ ...data, XLK: up(1.001, 40, 30), XLU: up(1, 70, -1) });
    expect(s).toHaveLength(9);
    expect(s[0].week).toBeCloseTo(100 * (1.001 ** 5 - 1), 8);
    expect(s[0].quarter).toBeCloseTo(100 * (1.001 ** 63 - 1), 8);
    expect(rotation(s)?.word).toContain("Risk on");
    expect(rotation([])).toBeNull();
    expect(sectorStats({})).toEqual([]);
  });
  it("scores a calm VIX high, and waits for a year of daily values", () => {
    const vix = SENTIMENT_INDICATORS[0], s: Obs[] = Array.from({ length: 300 }, (_, i) => ({ date: day(i), value: 20 + (i % 2) }));
    s[299].value = 10;
    const r = scoreIndicator(vix, s);
    expect(r.score).toBe(100);
    expect(r.history).toHaveLength(51);
    expect(() => scoreIndicator(vix, s.slice(0, 200))).toThrow("too little history");
  });
});
