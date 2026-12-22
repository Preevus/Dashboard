import { describe, expect, it, vi, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { secSeries, selectFacts } from "@/lib/adapters/sec";
import { absSeries } from "@/lib/adapters/abs";
import { ecbSeries } from "@/lib/adapters/ecb";
import { parseRef } from "@/lib/refs";
import { alignReturns } from "@/lib/returns";
import { withFailover } from "@/lib/router";
import { ProxyError } from "@/lib/client-fetch";
import { GET as serviceGET, POST as servicePOST } from "../src/app/api/service/[action]/route";
import { GET as dataGET } from "../src/app/api/data/[provider]/route";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });
const today = new Date().toISOString().slice(0, 10);

describe("SEC EDGAR", () => {
  it("fails clearly without SEC_USER_AGENT", async () => {
    vi.stubEnv("SEC_USER_AGENT", "");
    await expect(secSeries("0000320193", "us-gaap", "Assets")).rejects.toMatchObject({ code: "sec_user_agent_required", status: 503 });
  });
  it("selects 3 month flow periods and prefers the latest filing", () => {
    const f = selectFacts([
      { start: "2026-01-01", end: "2026-03-31", val: 1, filed: "2026-04-30" },
      { start: "2026-01-01", end: "2026-03-31", val: 2, filed: "2026-05-30" },
      { start: "2026-01-01", end: "2026-06-30", val: 9, filed: "2026-07-30" },
    ], "Q");
    expect(f).toHaveLength(1);
    expect(f[0].val).toBe(2);
  });
  it("sends the declared User-Agent and parses companyconcept", async () => {
    vi.stubEnv("SEC_USER_AGENT", "Test Firm test@example.com");
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ label: "Assets", entityName: "ACME", units: { USD: [{ end: today, val: 5, fp: "Q1", form: "10-Q", filed: today }] } })));
    const s = await secSeries("320193", "us-gaap", "Assets", "Q");
    expect(s.points).toEqual([{ date: today, value: 5 }]);
    expect((spy.mock.calls[0][1] as RequestInit).headers).toMatchObject({ "User-Agent": "Test Firm test@example.com" });
  });
});

describe("ABS", () => {
  it("parses SDMX CSV with labels", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(`DATAFLOW,MEASURE: Measure,TIME_PERIOD: Time Period,OBS_VALUE\nABS:CPI,Index,${today.slice(0, 4)}-Q1,130.5\n`));
    const s = await absSeries("CPI", "1.10001.10.50.Q");
    expect(s.points).toHaveLength(1);
    expect(s.points[0].value).toBe(130.5);
  });
  it("refuses a key that matches several series", async () => {
    const y = today.slice(0, 4);
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(`TIME_PERIOD,OBS_VALUE\n${y}-Q1,1\n${y}-Q1,2\n`));
    await expect(absSeries("CPI", "..Q")).rejects.toMatchObject({ code: "ambiguous_key" });
  });
  it("rejects bad refs without calling out", async () => {
    const f = vi.spyOn(globalThis, "fetch");
    await expect(absSeries("CPI", "")).rejects.toMatchObject({ code: "bad_ref" });
    expect(f).not.toHaveBeenCalled();
  });
});

describe("ECB ref", () => {
  it("parses the ECB CSV into a series", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(`KEY,TIME_PERIOD,OBS_VALUE\nEXR.D,${today},1.1\n`));
    expect((await ecbSeries("EXR", "D.USD.EUR.SP00.A")).points).toEqual([{ date: today, value: 1.1 }]);
  });
  it("refuses an ECB key that matches several series", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(`KEY,TIME_PERIOD,OBS_VALUE\nA,${today},1\nB,${today},2\n`));
    await expect(ecbSeries("EXR", "D..EUR.SP00.A")).rejects.toMatchObject({ code: "bad_ref" });
  });
  it("parses refs for sec, abs and ecb", () => {
    expect(parseRef("sec:AAPL/us-gaap/Assets?freq=A")).toMatchObject({ source: "sec", freq: "A", tag: "Assets" });
    expect(parseRef("abs:CPI/1.10001.10.50.Q")).toEqual({ source: "abs", flow: "CPI", key: "1.10001.10.50.Q" });
    expect(parseRef("ecb:EXR/D.USD.EUR.SP00.A")).toMatchObject({ source: "ecb", flow: "EXR" });
  });
});

describe("proxy: keyless cache headers and SEC", () => {
  const call = (p: string, qs: string) => dataGET(new NextRequest(`http://localhost/api/data/${p}?${qs}`), { params: Promise.resolve({ provider: p }) });
  it("applies the blueprint TTL to keyless responses", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { headers: { "content-type": "application/json" } }));
    expect((await call("ecb", "path=/data/EXR/D.USD.EUR.SP00.A")).headers.get("cache-control")).toContain("s-maxage=86400");
  });
  it("503s SEC passthrough without a User-Agent", async () => {
    vi.stubEnv("SEC_USER_AGENT", "");
    expect((await call("sec", "path=/submissions/CIK0000320193.json")).status).toBe(503);
  });
});

describe("failover router", () => {
  it("reroutes on 429 and empty data, and reports provenance", async () => {
    const { data, provenance } = await withFailover<number[]>("t", [
      { source: "A", path: "/a", run: async () => { throw new ProxyError("slow down", 429, {}); } },
      { source: "B", path: "/b", run: async () => [] },
      { source: "C", path: "/c", run: async () => [1] },
    ]);
    expect(data).toEqual([1]);
    expect(provenance).toMatchObject({ used: "C", rerouted: true });
    expect(provenance.attempts.map((a) => a.ok)).toEqual([false, false, true]);
    expect(provenance.attempts[0].error).toBe("rate limited (429)");
  });
  it("returns null with every attempt when all fail", async () => {
    const r = await withFailover("t", [{ source: "A", path: "/a", run: async () => { throw new Error("boom"); } }]);
    expect(r.data).toBeNull();
    expect(r.provenance.used).toBeNull();
  });
});

describe("returns alignment", () => {
  it("uses shared dates only", () => {
    const b = (t: string, c: number) => ({ time: t, open: c, high: c, low: c, close: c });
    const m = alignReturns({ A: [b("1", 100), b("2", 110), b("3", 121)], B: [b("2", 10), b("3", 11), b("4", 12)] });
    expect(m.dates).toEqual(["3"]);
    expect(m.data[0][0]).toBeCloseTo(0.1);
    expect(m.data[0][1]).toBeCloseTo(0.1);
  });
});

describe("service route", () => {
  const ctx = (a: string) => ({ params: Promise.resolve({ action: a }) });
  it("404s unknown actions and 405s wrong methods", async () => {
    expect((await serviceGET(new NextRequest("http://x/api/service/evil"), ctx("evil"))).status).toBe(404);
    expect((await serviceGET(new NextRequest("http://x/api/service/optimise"), ctx("optimise"))).status).toBe(405);
  });
  it("503s when not configured", async () => {
    vi.stubEnv("OPTIMISER_URL", ""); vi.stubEnv("SERVICE_TOKEN", "");
    expect((await serviceGET(new NextRequest("http://x/api/service/quote?symbol=AAPL"), ctx("quote"))).status).toBe(503);
  });
  it("sends the token upstream only and rejects bad symbols", async () => {
    vi.stubEnv("OPTIMISER_URL", "https://svc.example.run.app"); vi.stubEnv("SERVICE_TOKEN", "tok");
    expect((await serviceGET(new NextRequest("http://x/api/service/quote?symbol=../x"), ctx("quote"))).status).toBe(400);
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response('{"quote":null}'));
    const r = await serviceGET(new NextRequest("http://x/api/service/quote?symbol=AAPL"), ctx("quote"));
    expect(await r.text()).not.toContain("tok");
    expect(String(spy.mock.calls[0][0])).toBe("https://svc.example.run.app/quote?symbol=AAPL");
    expect((spy.mock.calls[0][1] as RequestInit).headers).toMatchObject({ "X-Service-Token": "tok" });
  });
  it("rejects oversized optimise bodies", async () => {
    vi.stubEnv("OPTIMISER_URL", "https://svc.example.run.app"); vi.stubEnv("SERVICE_TOKEN", "tok");
    const big = JSON.stringify({ x: "a".repeat(2 * 1024 * 1024 + 10) });
    expect((await servicePOST(new NextRequest("http://x/api/service/optimise", { method: "POST", body: big }), ctx("optimise"))).status).toBe(413);
  });
});
