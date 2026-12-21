import { describe, expect, it, vi, afterEach } from "vitest";
import { checkFresh, parseObsDate } from "@/lib/freshness";
import { parseRef } from "@/lib/refs";
import { fredSeries } from "@/lib/adapters/fred";
import { rbaSeries } from "@/lib/adapters/rba";
import { finraSeries } from "@/lib/adapters/finra";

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
  it("requires a CLIENT_ID:CLIENT_SECRET key", async () => {
    await expect(finraSeries("otcMarket", "regShoDaily", "short_ratio", "AAPL", undefined)).rejects.toMatchObject({ code: "finra_credentials_required" });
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
