import { describe, expect, it } from "vitest";
import { alphaVantageBars, alphaVantageQuote, ecbLine, finnhubQuote, massiveBars, sma } from "@/lib/transform";

describe("transform", () => {
  it("parses Alpha Vantage daily bars oldest first", () => {
    const j = { "Time Series (Daily)": {
      "2026-12-18": { "1. open": "2", "2. high": "3", "3. low": "1", "4. close": "2.5", "5. volume": "10" },
      "2026-12-17": { "1. open": "1", "2. high": "2", "3. low": "0.5", "4. close": "1.5", "5. volume": "9" } } };
    const b = alphaVantageBars(j);
    expect(b.map((x) => x.time)).toEqual(["2026-12-17", "2026-12-18"]);
    expect(b[1].close).toBe(2.5);
  });
  it("returns empty for rate limit notes", () => expect(alphaVantageBars({ Note: "limit" })).toEqual([]));
  it("parses Massive aggregates", () => {
    const b = massiveBars({ results: [{ t: Date.UTC(2026, 11, 18), o: 1, h: 2, l: 0.5, c: 1.5, v: 5 }] });
    expect(b[0]).toMatchObject({ time: "2026-12-18", close: 1.5 });
  });
  it("normalises quotes and rejects empty Finnhub quotes", () => {
    expect(finnhubQuote({ c: 10, d: 1, dp: 11, pc: 9 })).toEqual({ price: 10, change: 1, changePct: 11, prevClose: 9 });
    expect(finnhubQuote({ c: 0, d: 0, dp: 0, pc: 0 })).toBeNull();
    expect(alphaVantageQuote({ "Global Quote": { "05. price": "10", "09. change": "1", "10. change percent": "11%", "08. previous close": "9" } })?.changePct).toBe(11);
  });
  it("parses ECB SDMX", () => {
    const j = { dataSets: [{ series: { "0:0": { observations: { "0": [1.1], "1": [1.2] } } } }], structure: { dimensions: { observation: [{ values: [{ id: "2026-12-17" }, { id: "2026-12-18" }] }] } } };
    expect(ecbLine(j)).toEqual([{ time: "2026-12-17", value: 1.1 }, { time: "2026-12-18", value: 1.2 }]);
  });
  it("computes SMA", () => {
    const pts = [1, 2, 3, 4].map((v, i) => ({ time: String(i), value: v }));
    expect(sma(pts, 2).map((p) => p.value)).toEqual([1.5, 2.5, 3.5]);
  });
});
