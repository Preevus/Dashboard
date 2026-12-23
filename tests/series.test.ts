import { describe, expect, it, vi, afterEach } from "vitest";
import { checkFresh, parseObsDate } from "@/lib/freshness";
import { parseRef } from "@/lib/refs";
import { fredSeries } from "@/lib/adapters/fred";
import { rbaSeries } from "@/lib/adapters/rba";
import { finraSeries, finraSymbol } from "@/lib/adapters/finra";

afterEach(() => vi.restoreAllMocks());
const NOW = new Date("2026-12-21T02:00:00Z");

describe("freshness", () => {
  it("parses source dates and periods", () => {
    expect(parseObsDate("2026-Q3")).toBe("2026-07-01");
    expect(parseObsDate("03-Jan-2026")).toBe("2026-01-03");
    expect(parseObsDate("2026-02-30")).toBeNull();
  });
  it("blocks series older than 365 days", () => {
    expect(checkFresh("2025-12-20", NOW).fresh).toBe(false);
    expect(checkFresh("2025-12-21", NOW).fresh).toBe(true);
  });
});

describe("refs", () => {
  it("parses each source", () => {
    expect(parseRef("fred:DFF")).toEqual({ source: "fred", id: "DFF" });
    expect(parseRef("rba:F1/FIRMMCRTD")).toMatchObject({ table: "F1", id: "FIRMMCRTD" });
    expect(parseRef("finra:otcMarket/regShoDaily/short_ratio?symbol=AAPL")).toMatchObject({ symbol: "AAPL", measure: "short_ratio" });
  });
  it("rejects bad refs", () => {
    expect(() => parseRef("nope")).toThrow();
    expect(() => parseRef("sec:AAPL")).toThrow();
  });
});

describe("FRED keyless CSV", () => {
  it("parses observations and skips missing values", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("observation_date,DFF\n2026-12-17,3.64\n2026-12-18,.\n2026-12-19,3.65\n"));
    const s = await fredSeries("DFF");
    expect(s.points).toHaveLength(2);
    expect(s.latest).toBe("2026-12-19");
  });
  it("refuses stale series", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("observation_date,OLD\n2020-01-01,1\n"));
    await expect(fredSeries("OLD")).rejects.toMatchObject({ code: "stale_series" });
  });
});

describe("RBA table CSV", () => {
  const csv = "F1 INTEREST RATES AND YIELDS – MONEY MARKET\nTitle,Cash Rate Target,Other\nFrequency,Daily,Daily\nUnits,Per cent,Per cent\nSeries ID,FIRMMCRTD,FIRMMBAB30D\n17-Dec-2026,3.60,3.80\n18-Dec-2026,3.60,\n";
  it("picks the column by Series ID", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(csv));
    const s = await rbaSeries("F1", "FIRMMCRTD");
    expect(s.points.at(-1)).toEqual({ date: "2026-12-18", value: 3.6 });
    expect(s.units).toBe("Per cent");
  });
  it("404s an unknown series", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(csv));
    await expect(rbaSeries("F1", "NOPE")).rejects.toMatchObject({ code: "unknown_series" });
  });
});

describe("FINRA", () => {
  const row = [{ tradeReportDate: "2026-12-18", shortParQuantity: 30, totalParQuantity: 100 }];
  const reply = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status });
  it("loads without a login, and with one that is malformed or refused", async () => {
    const f = vi.spyOn(globalThis, "fetch");
    for (const key of [undefined, "noColon"]) {
      f.mockReset(); f.mockResolvedValueOnce(reply(row));
      expect((await finraSeries("otcMarket", "regShoDaily", "short_ratio", "AAPL", key, NOW)).points).toHaveLength(1);
      expect(f).toHaveBeenCalledTimes(1); expect(f.mock.calls[0][1]!.headers).not.toHaveProperty("Authorization");
    }
    f.mockReset(); f.mockResolvedValueOnce(reply({}, 401)); f.mockResolvedValueOnce(reply(row));
    expect((await finraSeries("otcMarket", "regShoDaily", "short_ratio", "AAPL", "id:wrong", NOW)).points).toHaveLength(1);
  });
  it("writes share classes the way each dataset does", () => {
    for (const s of ["BRK.B", "brk-b", "BRK/B", "BRK B"]) { expect(finraSymbol(s, "otcMarket/regShoDaily")).toBe("BRK/B"); expect(finraSymbol(s, "otcMarket/consolidatedShortInterest")).toBe("BRKB"); }
    expect(finraSymbol("AAPL", "otcMarket/regShoDaily")).toBe("AAPL");
  });
  it("leaves out share counts from before a split, and says so", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(reply([{ settlementDate: "2026-11-30", currentShortPositionQuantity: 1000, stockSplitFlag: null }, { settlementDate: "2026-12-15", currentShortPositionQuantity: 50, stockSplitFlag: "S" }]));
    const s = await finraSeries("otcMarket", "consolidatedShortInterest", "short_interest", "AEI", undefined, NOW);
    expect(s.points).toEqual([{ date: "2026-12-15", value: 50 }]); expect(s.note).toContain("split");
  });
  it("says plainly when a symbol is not covered", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 204 }));
    await expect(finraSeries("otcMarket", "regShoDaily", "short_ratio", "ZZZZQ", undefined, NOW)).rejects.toMatchObject({ code: "no_data" });
  });
  it("aggregates the short ratio across rows per day", async () => {
    const f = vi.spyOn(globalThis, "fetch");
    f.mockResolvedValueOnce(new Response('{"access_token":"t"}'));
    f.mockResolvedValueOnce(new Response(JSON.stringify([
      { tradeReportDate: "2026-12-18", shortParQuantity: 30, totalParQuantity: 100 },
      { tradeReportDate: "2026-12-18", shortParQuantity: 20, totalParQuantity: 100 },
    ])));
    const s = await finraSeries("otcMarket", "regShoDaily", "short_ratio", "aapl", "id:secret", NOW);
    expect(s.points).toEqual([{ date: "2026-12-18", value: 0.25 }]);
  });
});
