import { afterEach, describe, expect, it, vi } from "vitest";
import { secSeries } from "@/lib/adapters/sec";
import { newYearGap, ustSeries } from "@/lib/adapters/ust";
import { dcf } from "@/lib/analytics";
import { snapshot, clearAudit } from "@/lib/audit";
import { priceFromYield, yieldFromPrice } from "@/lib/bond";
import { proxyFetch, shareClass } from "@/lib/client-fetch";
import { testProvider } from "@/lib/health";
import { forgetPrices, loadReturns } from "@/lib/prices";
import { fredSeries } from "@/lib/adapters/fred";
import { applyMeasure, finnhubQuote } from "@/lib/transform";
import { decryptKeys, saveBlob, type VaultBlob } from "@/lib/vault";
import { GET as verifyGET } from "../src/app/api/verify/route";
import { GET } from "../src/app/api/data/[provider]/route";

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); vi.unstubAllEnvs(); clearAudit(); });
const reply = (body: string, status = 200) => vi.stubGlobal("fetch", vi.fn(async () => new Response(body, { status })));
const call = (id: string, path: string) =>
  GET(new (class extends Request { nextUrl = new URL(this.url); })(`http://x/api/data/${id}?path=${encodeURIComponent(path)}`) as never, { params: Promise.resolve({ provider: id }) } as never);

describe("shared cache", () => {
  it("never shares errors, or answers to a keyed source asked without a key", async () => {
    reply("{}", 404);
    expect((await call("sec", "/submissions/CIK0000320193.json")).headers.get("cache-control")).toBe("no-store");
    reply("{}");
    expect((await call("alphavantage", "/query?function=OVERVIEW")).headers.get("cache-control")).toBe("no-store");
    expect((await call("ecb", "/data/x")).headers.get("cache-control")).toContain("s-maxage");
  });
});

describe("dates", () => {
  const annual = (end: string) => JSON.stringify({ units: { USD: [{ start: `${Number(end.slice(0, 4)) - 1}${end.slice(4)}`, end, val: 1, fp: "FY", form: "10-K", filed: end }] } });
  it("accepts last year's annual report until the next one is due, and no later", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-22T00:00:00Z"), toFake: ["Date"] });
    vi.stubEnv("SEC_USER_AGENT", "Test test@example.com");
    reply(annual("2025-11-28"));
    expect((await secSeries("796343", "us-gaap", "X", "A")).points).toHaveLength(1);
    reply(annual("2025-06-30"));
    await expect(secSeries("796343", "us-gaap", "X", "A")).rejects.toMatchObject({ code: "stale_series" });
  });
  it("loads Treasury curves in early January before the new file exists, but not later", async () => {
    const stub = () => vi.stubGlobal("fetch", vi.fn(async (u: string | URL) => String(u).includes("/2027/") ? new Response("", { status: 404 }) : new Response("Date,10 Yr\n12/31/2026,4.1")));
    vi.useFakeTimers({ now: new Date("2027-01-02T00:00:00Z"), toFake: ["Date"] }); stub();
    expect((await ustSeries("nominal", "10_yr")).latest).toBe("2026-12-31");
    vi.setSystemTime(new Date("2027-02-02T00:00:00Z")); stub();
    await expect(ustSeries("nominal", "10_yr")).rejects.toMatchObject({ code: "ust_rejected" });
    expect(newYearGap("2027-01-10")).toBe(true); expect(newYearGap("2027-01-11")).toBe(false);
  });
});

describe("limits", () => {
  it("refuses sizes that would freeze the page and rates with no meaning", () => {
    const d = { fcf: 1, growth: 0.05, terminalGrowth: 0.02, rate: 0.09, years: 5, cash: 0, debt: 0, shares: 1 };
    for (const bad of [{ years: 1e8 }, { rate: -2, terminalGrowth: -3 }, { growth: -2 }, { growth: 1e9 }]) expect(() => dcf({ ...d, ...bad })).toThrow(RangeError);
    const b = { face: 100, couponRate: 0.05, years: 10, freq: 2 };
    expect(() => yieldFromPrice({ ...b, years: 1e9 }, 95)).toThrow(/5,000/);
    expect(() => priceFromYield(b, -2)).toThrow(/above -200%/);
    expect(yieldFromPrice({ ...b, years: 100 }, 95)).toBeGreaterThan(0.05);
  });
});

describe("client", () => {
  it("rejects a reply that is not a series, and records each fetch once", async () => {
    reply("{}");
    await expect(proxyFetch("rba", { series: "rba:F1/FIRMMCRTD" })).rejects.toThrow(/not a data series/);
    expect(snapshot()).toHaveLength(1);
    expect(snapshot()[0]).toMatchObject({ source: "rba", series: "rba:F1/FIRMMCRTD" });
  });
  it("does not call Alpha Vantage healthy when it refuses the key", async () => {
    reply(JSON.stringify({ "Error Message": "apikey is invalid" }));
    expect((await testProvider("alphavantage")).ok).toBe(false);
    reply(JSON.stringify({ "Global Quote": {} }));
    expect((await testProvider("alphavantage", "k")).ok).toBe(true);
  });
  it("reads share classes without breaking exchange suffixes", () => {
    expect(["BRK.B", "BHP.AX", "VOD.L", "AAPL"].map(shareClass)).toEqual(["BRK-B", "BHP.AX", "VOD.L", "AAPL"]);
  });
  it("keeps a quote whose change is missing from becoming null", () => {
    expect(finnhubQuote({ c: 10, d: null, dp: null, pc: 9 } as never)?.changePct).toBeNaN();
  });
});

describe("portfolio prices", () => {
  it("finishes a 7 symbol list on the second try with only a 5 a minute source", async () => {
    forgetPrices();
    vi.useFakeTimers({ now: new Date("2026-12-22T01:00:00Z"), toFake: ["Date"] });
    const f = vi.fn(async (..._a: unknown[]) => new Response(JSON.stringify({ results: Array.from({ length: 40 }, (_, i) => ({ t: Date.UTC(2026, 9, 1 + i), o: 10, h: 11, l: 9, c: 10 + i / 10, v: 1 })) })));
    vi.stubGlobal("fetch", f);
    const syms = ["A", "B", "C", "D", "E", "F", "G"];
    await expect(loadReturns(syms, { massive: "k" }, false)).rejects.toThrow(/No price data for F\..*Wait a minute/);
    vi.setSystemTime(new Date("2026-12-22T01:01:00Z"));
    expect((await loadReturns(syms, { massive: "k" }, false)).matrix.columns).toHaveLength(7);
    expect(f).toHaveBeenCalledTimes(7);
    forgetPrices();
  });
});

describe("second bug check", () => {
  it("does not share an answer whose second source failed", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-22T00:00:00Z"), toFake: ["Date"] });
    let fredUp = false;
    vi.stubGlobal("fetch", vi.fn(async (u: string | URL) => String(u).includes("stlouisfed")
      ? (fredUp ? new Response("observation_date,DGS10\n2026-12-18,4.1") : new Response("", { status: 503 }))
      : new Response("Date,10 Yr\n12/18/2026,4.1")));
    const ask = async () => { const r = await verifyGET(new (class extends Request { nextUrl = new URL(this.url); })("http://x/api/verify?ref=ust:nominal/10_yr") as never); return [(await r.json()).check.status, r.headers.get("cache-control")]; };
    expect(await ask()).toEqual(["second_source_failed", "no-store"]);
    fredUp = true;
    expect(await ask()).toEqual(["verified", expect.stringContaining("s-maxage")]);
  });
  it("points to the Vault when FRED refuses a download without a key", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("fetch failed"); }));
    await expect(fredSeries("UNRATE")).rejects.toMatchObject({ code: "fred_key_needed", message: expect.stringContaining("Vault") });
  });
  it("gives daily year on year values when the date a year earlier was not a trading day", () => {
    const p = [{ date: "2025-12-19", value: 100 }, { date: "2025-12-22", value: 200 }, { date: "2026-12-21", value: 110 }];
    expect(applyMeasure(p, "yoy", "D")).toEqual([{ date: "2026-12-21", value: expect.closeTo(10, 9) }]);
    expect(applyMeasure([{ date: "2025-12-10", value: 100 }, { date: "2026-12-21", value: 110 }], "yoy", "D")).toEqual([]);
  });
  it("explains a damaged vault and blocked storage in plain words", async () => {
    for (const b of [{}, [], { salt: "%%", iv: "a", data: "b", iterations: 1 }]) await expect(decryptKeys(b as VaultBlob, "longpassphrase")).rejects.toThrow("Wrong passphrase or corrupted vault.");
    vi.stubGlobal("localStorage", { setItem() { throw new Error("denied"); } });
    expect(() => saveBlob({} as VaultBlob)).toThrow(/nothing was saved/);
  });
});
