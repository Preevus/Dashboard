import { describe, expect, it, vi, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { checkLabel, compareScalar, compareSeries, LABEL, secondFailed, singleSource, toMonthly } from "@/lib/verify";
import { canSpend, periodKey, spend, used, type Store } from "@/lib/quota";
import { finimpulseBars, finimpulseQuote } from "@/lib/transform";
import { checkBars, checkQuotes } from "@/lib/router";
import { findPair, PAIRS } from "@/lib/crosscheck";
import { getProvider } from "@/lib/providers";
import { POST } from "../src/app/api/data/[provider]/route";

afterEach(() => vi.restoreAllMocks());

const series = (n: number, f: (i: number) => number) => Array.from({ length: n }, (_, i) => ({ t: `2026-01-${String(i + 1).padStart(2, "0")}`, v: f(i) }));

describe("compareSeries", () => {
  it("verifies identical series", () => {
    const a = series(20, (i) => 100 + i);
    const c = compareSeries("A", "B", a, a, { rel: 0.005 });
    expect(c.status).toBe("verified");
    expect(c.overlap).toBe(20);
  });
  it("flags a real disagreement", () => {
    const a = series(20, (i) => 100 + i);
    const b = series(20, (i) => (100 + i) * 1.05);
    expect(compareSeries("A", "B", a, b, { rel: 0.005 }).status).toBe("disputed");
  });
  it("calls one small outlier in twenty a minor difference", () => {
    const a = series(20, () => 100);
    const b = series(20, (i) => (i === 3 ? 100.8 : 100));
    expect(compareSeries("A", "B", a, b, { rel: 0.005 }).status).toBe("minor_diff");
  });
  it("accepts an absolute tolerance", () => {
    const a = series(5, () => 4.35);
    const b = series(5, () => 4.5);
    expect(compareSeries("A", "B", a, b, { abs: 0.3 }).status).toBe("verified");
    expect(compareSeries("A", "B", a, b, { abs: 0.1 }).status).toBe("disputed");
  });
  it("reports no overlap instead of agreement", () => {
    const a = [{ t: "2026-01-01", v: 1 }];
    const b = [{ t: "2026-02-01", v: 1 }];
    expect(compareSeries("A", "B", a, b, { rel: 0.01 }).status).toBe("no_overlap");
  });
  it("only compares the last N shared dates", () => {
    const a = series(30, (i) => (i < 20 ? 1 : 100));
    const b = series(30, () => 100);
    expect(compareSeries("A", "B", a, b, { rel: 0.01 }, 10).status).toBe("verified");
  });
});

describe("helpers", () => {
  it("means daily observations into months", () => {
    const m = toMonthly([{ t: "2026-03-01", v: 2 }, { t: "2026-03-31", v: 4 }, { t: "2026-04-15", v: 5 }]);
    expect(m).toEqual([{ t: "2026-03-01", v: 3 }, { t: "2026-04-01", v: 5 }]);
  });
  it("never reports a missing second source as verified", () => {
    expect(singleSource("x", "n").status).toBe("single_source");
    expect(secondFailed("x", "y", "n").status).toBe("second_source_failed");
  });
  it("compares scalars", () => {
    expect(compareScalar("a", "b", 100, 100.5, { rel: 0.01 }).status).toBe("verified");
    expect(compareScalar("a", "b", 100, 103, { rel: 0.01 }).status).toBe("disputed");
  });
  it("labels shared-origin matches honestly and leaves other states alone", () => {
    const a = series(5, () => 100);
    const b = series(5, () => 105);
    expect(checkLabel(compareSeries("A", "B", a, a, { rel: 0.005 }, 60, "n", "shared"))).toBe("Matches, but not an independent check");
    expect(checkLabel(compareSeries("A", "B", a, a, { rel: 0.005 }, 60, "n", "independent"))).toBe("Verified by two sources");
    expect(checkLabel(compareSeries("A", "B", a, a, { rel: 0.005 }))).toBe("Verified by two sources");
    const c = series(20, () => 100);
    const d = series(20, (i) => (i === 3 ? 100.8 : 100));
    expect(checkLabel(compareSeries("A", "B", c, d, { rel: 0.005 }, 60, "n", "shared"))).toBe(LABEL.minor_diff);
    expect(checkLabel(compareSeries("A", "B", a, b, { rel: 0.005 }, 60, "n", "shared"))).toBe(LABEL.disputed);
    expect(checkLabel({ ...secondFailed("A", "B", "n"), origin: "shared" })).toBe(LABEL.second_source_failed);
    expect(checkLabel({ ...singleSource("A", "n"), origin: "shared" })).toBe(LABEL.single_source);
    expect(checkLabel(compareSeries("A", "B", [{ t: "2026-01-01", v: 1 }], [{ t: "2026-02-01", v: 1 }], { rel: 0.01 }, 60, "n", "shared"))).toBe(LABEL.no_overlap);
  });
});

describe("pairs", () => {
  it("finds each pair from either side and never pairs a source with itself", () => {
    expect(findPair("rba:F1/FIRMMCRTD")?.other).toBe("fred:IRSTCI01AUM156N");
    expect(findPair("FRED:IRSTCI01AUM156N")?.other).toBe("rba:F1/FIRMMCRTD");
    expect(findPair("abs:CPI/1.10001.10.50.Q")).toBeNull();
    expect(findPair("ust:nominal/3_mo")).toMatchObject({ other: "fred:DGS3MO", pair: { origin: "shared" } });
    for (const p of PAIRS) {
      expect(p.a.split(":")[0]).not.toBe(p.b.split(":")[0]);
      expect(["independent", "shared"]).toContain(p.origin);
    }
  });
});

describe("router checks", () => {
  const bars = (c: number) => Array.from({ length: 5 }, (_, i) => ({ time: `2026-01-0${i + 1}`, open: c, high: c, low: c, close: c, volume: 1 }));
  it("verifies two agreeing bar sources", () => {
    expect(checkBars([{ source: "Massive", data: bars(100) }, { source: "FinImpulse", data: bars(100.2) }], 3).status).toBe("verified");
  });
  it("states a single key as single source", () => {
    expect(checkBars([{ source: "Massive", data: bars(100) }], 1).status).toBe("single_source");
  });
  it("states exhausted second sources as second_source_failed", () => {
    expect(checkBars([{ source: "Massive", data: bars(100) }], 3).status).toBe("second_source_failed");
    expect(checkQuotes([{ source: "Finnhub", data: { price: 1, change: 0, changePct: 0, prevClose: 1 } }], 2).status).toBe("second_source_failed");
  });
});

describe("FinImpulse parsing", () => {
  it("reads the history envelope oldest first", () => {
    const b = finimpulseBars({ result: { items: [
      { type: "historical_price", date: "2026-12-18", open: 274.45, high: 284.27, low: 273.81, close: 276.58, volume: 17929000 },
      { type: "dividends", date: "2026-12-10", amount: 1.68 },
      { type: "historical_price", date: "2026-12-17", open: 269.66, high: 272.77, low: 264.3, close: 270.82, volume: 6880100 },
    ] } });
    expect(b.map((x) => x.time)).toEqual(["2026-12-17", "2026-12-18"]);
  });
  it("reads the market price envelope", () => {
    const q = finimpulseQuote({ result: { current_price: 278.68, current_price_change: 1.02, current_price_change_percent: 0.367, regular_market_previous_close: 270.82 } });
    expect(q?.price).toBe(278.68);
    expect(finimpulseQuote({ result: {} })).toBeNull();
    expect(finimpulseQuote(null)).toBeNull();
  });
});

describe("quota guard", () => {
  const mem = (): Store => { const m = new Map<string, string>(); return { get: (k) => m.get(k) ?? null, set: (k, v) => void m.set(k, v) }; };
  const t = new Date("2026-12-21T12:00:00Z");
  it("counts in AEST periods", () => {
    expect(periodKey("month", t)).toBe("2026-12");
    expect(periodKey("day", new Date("2026-12-21T15:00:00Z"))).toBe("2026-12-22"); // 01:00 AEST next day
  });
  it("stops before the free allowance runs out", () => {
    const s = mem();
    for (let i = 0; i < 24; i++) spend("alphavantage", s, t);
    expect(used("alphavantage", s, t)).toBe(24);
    expect(canSpend("alphavantage", s, t).ok).toBe(false);
    for (let i = 0; i < 479; i++) spend("finimpulse", s, t);
    expect(canSpend("finimpulse", s, t).ok).toBe(true);
    spend("finimpulse", s, t);
    expect(canSpend("finimpulse", s, t).ok).toBe(false);
  });
  it("does not limit unknown providers", () => expect(canSpend("fred", mem(), t).ok).toBe(true));
});

describe("FinImpulse proxy", () => {
  const post = (path: string, body: string, key?: string) =>
    POST(new NextRequest(`http://localhost/api/data/finimpulse?path=${encodeURIComponent(path)}`, { method: "POST", body, headers: key ? { "x-provider-key": key } : {} }), { params: Promise.resolve({ provider: "finimpulse" }) });

  it("is enabled, free tier, Bearer auth, two POST paths", () => {
    const p = getProvider("finimpulse")!;
    expect(p.enabled).toBe(true);
    expect(p.hosts).toEqual(["api.finimpulse.com"]);
    expect(p.keyPrefix).toBe("Bearer ");
    expect(p.postPaths).toEqual(["/v1/histories", "/v1/summary"]);
  });
  it("refuses POST to any other path", async () => expect((await post("/v1/market-price/IBM", "{}")).status).toBe(405));
  it("refuses a non JSON body", async () => expect((await post("/v1/histories", "nope")).status).toBe(400));
  it("refuses POST on providers without postPaths", async () => {
    const r = await POST(new NextRequest("http://localhost/api/data/finnhub?path=/quote", { method: "POST", body: "{}" }), { params: Promise.resolve({ provider: "finnhub" }) });
    expect(r.status).toBe(405);
  });
  it("sends the key as a Bearer header, marks the response no-store and never echoes the key", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ result: { items: [] } }), { status: 200, headers: { "content-type": "application/json" } }));
    const r = await post("/v1/histories", JSON.stringify({ symbol: "IBM" }), "tok_123");
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("private, no-store");
    const [url, init] = spy.mock.calls[0] as [URL, RequestInit];
    expect(url.hostname).toBe("api.finimpulse.com");
    expect(url.pathname).toBe("/v1/histories");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer tok_123");
    expect(init.method).toBe("POST");
    expect(url.search).not.toContain("tok_123");
    expect(await r.text()).not.toContain("tok_123");
  });
});

import { applyMeasure, periodsPerYear } from "@/lib/transform";
describe("measures", () => {
  const m = Array.from({ length: 14 }, (_, i) => ({ date: `${2025 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}-01`, value: 100 + i }));
  it("year on year uses the same month a year earlier", () => {
    const y = applyMeasure(m, "yoy", "M");
    expect(y).toHaveLength(2);
    expect(y[0].value).toBeCloseTo((112 / 100 - 1) * 100, 6);
  });
  it("period change and percent change", () => {
    expect(applyMeasure(m, "change", "M")[0].value).toBe(1);
    expect(applyMeasure(m, "pct", "M")[0].value).toBeCloseTo(1, 6);
  });
  it("returns nothing for year on year without a frequency", () => expect(applyMeasure(m, "yoy")).toEqual([]));
  it("reads FRED and RBA frequency labels", () => {
    expect(periodsPerYear("M")).toBe(12);
    expect(periodsPerYear("Quarterly")).toBe(4);
    expect(periodsPerYear("Daily")).toBe(365);
    expect(periodsPerYear("odd")).toBeNull();
  });
  it("daily year on year matches the date a year earlier", () => {
    const d = [{ date: "2025-03-03", value: 100 }, { date: "2026-03-03", value: 110 }];
    expect(applyMeasure(d, "yoy", "D")[0].value).toBeCloseTo(10, 6);
  });
});

import { inferFrequency } from "@/lib/series";
describe("inferFrequency", () => {
  const mk = (days: number, n = 10) => Array.from({ length: n }, (_, i) => ({ date: new Date(Date.UTC(2020, 0, 1) + i * days * 86_400_000).toISOString().slice(0, 10), value: i }));
  it.each([[1, "D"], [7, "W"], [31, "M"], [91, "Q"], [365, "A"]])("%i day gaps", (d, f) => expect(inferFrequency(mk(d))).toBe(f));
  it("needs three points", () => expect(inferFrequency(mk(1, 2))).toBeUndefined());
});
