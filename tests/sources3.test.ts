import { describe, expect, it, vi, afterEach } from "vitest";
import { priceFromYield, risk, yieldFromPrice } from "@/lib/bond";
import { boeDate, boeSeries } from "@/lib/adapters/boe";
import { parseCurveCsv, ustDate, ustSeries } from "@/lib/adapters/ust";
import { eodhdBars } from "@/lib/transform";
import { figiRows } from "@/lib/figi";
import { findPair } from "@/lib/crosscheck";
import { parseRef } from "@/lib/refs";
import { getProvider } from "@/lib/providers";
import { canSpend } from "@/lib/quota";

afterEach(() => vi.restoreAllMocks());
const today = new Date().toISOString().slice(0, 10);
const us = (d: string) => `${d.slice(5, 7)}/${d.slice(8, 10)}/${d.slice(0, 4)}`;

describe("bond solver", () => {
  const b = { face: 100, couponRate: 0.05, years: 10, freq: 2 };
  it("prices a par bond at 100 when yield equals coupon", () => expect(priceFromYield(b, 0.05)).toBeCloseTo(100, 8));
  it("recovers the yield from a price (round trip)", () => {
    for (const y of [0.001, 0.03, 0.0575, 0.12, 0.4]) expect(yieldFromPrice(b, priceFromYield(b, y))).toBeCloseTo(y, 8);
  });
  it("matches a hand calculation: 5y 6% annual coupon at yield 7% prices at 95.9002", () => {
    const x = { face: 100, couponRate: 0.06, years: 5, freq: 1 };
    expect(priceFromYield(x, 0.07)).toBeCloseTo(95.9002, 3);
    expect(yieldFromPrice(x, 95.9002)).toBeCloseTo(0.07, 5);
  });
  it("handles a zero coupon bond", () => {
    const z = { face: 100, couponRate: 0, years: 5, freq: 1 };
    expect(priceFromYield(z, 0.05)).toBeCloseTo(100 / 1.05 ** 5, 8);
    expect(risk(z, 0.05).macaulay).toBeCloseTo(5, 8);
  });
  it("discounts below par for a higher yield and handles zero yield", () => {
    expect(priceFromYield(b, 0.06)).toBeLessThan(100);
    expect(priceFromYield(b, 0)).toBeCloseTo(150, 8);
  });
  it("duration and convexity are sane", () => {
    const r = risk(b, 0.05);
    expect(r.macaulay).toBeGreaterThan(7); expect(r.macaulay).toBeLessThan(8.5);
    expect(r.modified).toBeCloseTo(r.macaulay / 1.025, 8);
    // Price change estimate from duration and convexity matches a reprice within 1e-4 relative.
    const dy = 0.001;
    const est = r.price * (1 - r.modified * dy + 0.5 * r.convexity * dy * dy);
    expect(Math.abs(est - priceFromYield(b, 0.051)) / est).toBeLessThan(1e-4);
  });
  it("rejects impossible input", () => {
    expect(() => yieldFromPrice(b, -1)).toThrow(RangeError);
    expect(() => priceFromYield({ ...b, face: 0 }, 0.05)).toThrow(RangeError);
    expect(() => priceFromYield({ ...b, freq: 0 }, 0.05)).toThrow(RangeError);
  });
});

describe("Treasury daily rates adapter", () => {
  const csv = (rows: string[]) => `Date,"1 Mo","10 Yr"\n${rows.join("\n")}\n`;
  it("reads MM/DD/YYYY and normalises tenor names", () => {
    expect(ustDate("12/18/2026")).toBe("2026-12-18");
    expect(ustDate("13/40/2026")).toBeNull();
    const r = parseCurveCsv(csv(["12/18/2026,4.40,4.99"]));
    expect(r).toEqual([{ date: "2026-12-18", v: { "1_mo": 4.4, "10_yr": 4.99 } }]);
  });
  it("builds a series from the Treasury URL and refuses an unknown tenor", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(csv([`${us(today)},4.4,4.99`, `${us(today)},4.4,4.99`.replace(today.slice(0, 4), String(Number(today.slice(0, 4))))]), { status: 200 }));
    const s = await ustSeries("nominal", "10_yr");
    expect(s.ref).toBe("ust:nominal/10_yr");
    expect(s.points.at(-1)?.value).toBe(4.99);
    const u = String(spy.mock.calls[0][0]);
    expect(u).toContain("home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/");
    expect(u).toContain("type=daily_treasury_yield_curve");
    await expect(ustSeries("nominal", "99_yr")).rejects.toMatchObject({ code: "not_found" });
    await expect(ustSeries("bogus", "10_yr")).rejects.toMatchObject({ code: "bad_ref" });
  });
});

describe("Bank of England adapter", () => {
  it("reads IADB dates", () => {
    expect(boeDate("02 Jan 2026")).toBe("2026-01-02");
    expect(boeDate("31 Feb 2026")).toBeNull();
    expect(boeDate("junk")).toBeNull();
  });
  it("builds the IADB URL and parses the CSV", async () => {
    const d = new Date(); const label = `${String(d.getUTCDate()).padStart(2, "0")} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getUTCMonth()]} ${d.getUTCFullYear()}`;
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(`DATE,IUDBEDR\n${label},4.75\n`, { status: 200 }));
    const s = await boeSeries("iudbedr");
    expect(s.ref).toBe("boe:IUDBEDR");
    expect(s.points[0].value).toBe(4.75);
    const u = String(spy.mock.calls[0][0]);
    expect(u).toContain("www.bankofengland.co.uk/boeapps/database/_iadb-fromshowcolumns.asp");
    expect(u).toContain("SeriesCodes=IUDBEDR");
    expect(u).toContain("CSVF=TN");
  });
  it("refuses an HTML page and a bad code", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("<html>Request Rejected</html>", { status: 200 }));
    await expect(boeSeries("IUDBEDR")).rejects.toMatchObject({ code: "unexpected_shape" });
    await expect(boeSeries("../x")).rejects.toMatchObject({ code: "bad_ref" });
  });
});

describe("EODHD, OpenFIGI and refs", () => {
  it("parses the verified EODHD end of day shape", () => {
    const b = eodhdBars([
      { date: "2026-12-18", open: 274.45, high: 284.27, low: 273.81, close: 276.58, adjusted_close: 276.58, volume: 17929000 },
      { date: "2026-12-17", open: 269.66, high: 272.77, low: 264.3, close: 270.82, adjusted_close: 270.82, volume: 6880100 },
    ]);
    expect(b.map((x) => x.time)).toEqual(["2026-12-17", "2026-12-18"]);
    expect(eodhdBars({ error: "x" })).toEqual([]);
  });
  it("reads OpenFIGI answers, warnings and errors", () => {
    const ok = figiRows([{ data: [{ figi: "BBG000BLNNH6", name: "INTL BUSINESS MACHINES CORP", ticker: "IBM", exchCode: "US", securityType: "Common Stock", marketSector: "Equity", compositeFIGI: "BBG000BLNNH6" }] }]);
    expect(ok.rows[0].figi).toBe("BBG000BLNNH6");
    expect(figiRows([{ warning: "No identifier found." }])).toEqual({ rows: [], note: "OpenFIGI: No identifier found." });
    expect(figiRows([{ error: "Invalid idType" }]).note).toContain("Invalid idType");
    expect(figiRows([]).rows).toEqual([]);
  });
  it("registers the new providers with the right hosts and POST allowlist", () => {
    expect(getProvider("ust")!.hosts).toEqual(["home.treasury.gov"]);
    expect(getProvider("boe")!.hosts).toEqual(["www.bankofengland.co.uk"]);
    expect(getProvider("eodhd")!.hosts).toEqual(["eodhd.com"]);
    expect(getProvider("openfigi")!.postPaths).toEqual(["/v3/mapping"]);
    expect(getProvider("openfigi")!.keyName).toBe("X-OPENFIGI-APIKEY");
  });
  it("parses the new refs", () => {
    expect(parseRef("ust:nominal/10_yr")).toEqual({ source: "ust", kind: "nominal", tenor: "10_yr" });
    expect(parseRef("boe:IUDBEDR")).toEqual({ source: "boe", code: "IUDBEDR" });
  });
  it("pairs the new series with independent checks", () => {
    expect(findPair("ust:nominal/10_yr")?.other).toBe("fred:DGS10");
    expect(findPair("boe:XUDLUSS")?.other).toBe("fred:DEXUSUK");
    expect(findPair("fred:CP0000EZCCM086NEST")?.other).toBe("ecb:HICP/M.U2.N.000000.4D0.INX");
  });
  it("guards the EODHD free allowance", () => expect(canSpend("eodhd", { get: () => "18", set: () => {} }).ok).toBe(false));
});
