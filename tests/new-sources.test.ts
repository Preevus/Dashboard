import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CATALOG, readChange, startMeasure } from "@/lib/catalog";
import { findPair, keyHeaders, missingKey, PAIRS } from "@/lib/check-pairs";
import { verifyRef } from "@/lib/crosscheck";
import { parseRef, REF_EXAMPLES, resolveRef } from "@/lib/refs";
import { parseRef as clientRef } from "@/lib/refs-client";
import { PROVIDERS } from "@/lib/providers";
import { GET } from "../src/app/api/verify/route";
import { NextRequest } from "next/server";
import { snapshot } from "@/lib/audit";
import { proxyFetch } from "@/lib/client-fetch";
import { eiaSeries } from "@/lib/eia";
import { redact, redactDeep } from "@/lib/scrub";
import { inferFrequency, retryServerError, upstream, type Series } from "@/lib/series";
import { loadChecked } from "@/lib/verify-client";

let calls: { url: string; headers: Record<string, string> }[] = [];
const reply = (make: (url: string) => [string | object, number?]) => vi.stubGlobal("fetch", vi.fn(async (u: string | URL, init?: RequestInit) => {
  calls.push({ url: String(u), headers: init?.headers as Record<string, string> });
  const [b, status = 200] = make(String(u));
  return new Response(typeof b === "string" ? b : JSON.stringify(b), { status });
}));
beforeEach(() => { calls = []; vi.useFakeTimers({ now: new Date("2026-12-23T12:00:00Z"), toFake: ["Date"] }); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("eight new sources", () => {
  it("knows every example, on the server and in the browser", () => {
    for (const [id, ref] of Object.entries(REF_EXAMPLES)) { expect(parseRef(ref).source).toBe(id); expect(clientRef(ref)).toBe(id); expect(PROVIDERS[id]?.adapter).toBe(id); }
    for (const i of CATALOG.flatMap((g) => g.items)) expect(parseRef(i.ref).source).toBe(i.ref.split(":")[0]);
    for (const p of PAIRS) { parseRef(p.a); parseRef(p.b); }
  });
  it("reads World Bank yearly figures, skips gaps and explains Australia's June years", async () => {
    reply(() => [[{}, [{ indicator: { value: "GDP growth" }, country: { value: "Australia" }, date: "2026", value: null }, { indicator: { value: "GDP growth" }, country: { value: "Australia" }, date: "2025", value: 1.58 }, { date: "2024", value: 1.26 }]]]);
    const s = await resolveRef("worldbank:AUS/NY.GDP.MKTP.KD.ZG");
    expect(s.points).toEqual([{ date: "2024-01-01", value: 1.26 }, { date: "2025-01-01", value: 1.58 }]);
    expect(s).toMatchObject({ frequency: "A", title: "Australia: GDP growth", note: expect.stringContaining("30 June") });
    reply(() => [[{ message: [{ id: "120" }] }]]);
    await expect(resolveRef("worldbank:AUS/NO.SUCH")).rejects.toMatchObject({ code: "not_found" });
    reply(() => [[{}, [{ date: "2023", value: 1 }]]]);
    await expect(resolveRef("worldbank:AUS/OLD.ONE")).rejects.toMatchObject({ code: "stale_series" });
  });
  it("puts Eurostat figures on their own dates and refuses a reference that matches several series", async () => {
    const stat = (geo: number, value: object) => ({ label: "Unemployment", id: ["geo", "time"], size: [geo, 3], value, dimension: { geo: { category: { label: { EA21: "Euro area" } } }, time: { category: { index: { "2026-09": 0, "2026-10": 1, "2026-11": 2 } } } } });
    reply(() => [stat(1, { 0: 6.5, 1: 6.6 })]);
    expect((await resolveRef("eurostat:une_rt_m/geo=EA21")).points).toEqual([{ date: "2026-09-01", value: 6.5 }, { date: "2026-10-01", value: 6.6 }]);
    reply(() => [stat(2, { 0: 6.5 })]);
    await expect(resolveRef("eurostat:une_rt_m/unit=PC")).rejects.toThrow(/more than one series.*geo/);
    reply(() => [stat(0, {})]);
    await expect(resolveRef("eurostat:une_rt_m/geo=XX")).rejects.toMatchObject({ code: "not_found" });
    await expect(resolveRef("eurostat:une_rt_m/geo=EA&x=../y")).rejects.toMatchObject({ code: "bad_ref" });
  });
  it("reads OECD and BIS files, sorts them and refuses mixed series", async () => {
    reply(() => ["REF_AREA,TIME_PERIOD,OBS_VALUE\nAUS,2026-11,99.9\nAUS,2026-10,99.8\n"]);
    expect((await resolveRef(REF_EXAMPLES.oecd)).points.map((p) => p.value)).toEqual([99.8, 99.9]);
    reply(() => ["REF_AREA,TIME_PERIOD,OBS_VALUE\nAU,2026-Q2,115.2\nUS,2026-Q2,67\n"]);
    await expect(resolveRef(REF_EXAMPLES.bis)).rejects.toThrow(/more than one series/);
    reply(() => ["down", 404]);
    await expect(resolveRef(REF_EXAMPLES.bis)).rejects.toMatchObject({ code: "not_found" });
  });
  it("reads the Bank of Canada and skips blank days", async () => {
    reply(() => [{ seriesDetail: { V39079: { label: "Target" } }, observations: [{ d: "2026-12-21", V39079: { v: "2.75" } }, { d: "2026-12-22", V39079: { v: "" } }, { d: "2026-12-18" }] }]);
    expect((await resolveRef("boc:V39079")).points).toEqual([{ date: "2026-12-21", value: 2.75 }]);
  });
  it("asks the EIA from the browser, and never from the server", async () => {
    await expect(resolveRef("eia:PET.RWTC.D", "k")).rejects.toMatchObject({ code: "browser_only" });
    await expect(eiaSeries("PET.RWTC.D")).rejects.toMatchObject({ code: "key_needed" });
    reply(() => [{ response: { data: [{ period: "2026-12-15", value: 77.73, units: "$/BBL", "series-description": "WTI" }, { period: "2026-12-14", value: "79.19" }, { period: "2026-12-11", value: null }] } }]);
    expect((await proxyFetch<Series>("eia", { series: "eia:PET.RWTC.D" }, "SECRETKEY")).points).toEqual([{ date: "2026-12-14", value: 79.19 }, { date: "2026-12-15", value: 77.73 }]);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toMatch(/^https:\/\/api\.eia\.gov\/.*api_key=SECRETKEY/);
    expect(calls[0].headers).toBeUndefined();
    reply(() => [{ error: {} }, 403]);
    await expect(eiaSeries("PET.RWTC.D", "SECRETKEY")).rejects.toMatchObject({ code: "key_refused", message: expect.not.stringContaining("SECRETKEY") });
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("fetch failed for api_key=SECRETKEY"); }));
    await expect(proxyFetch("eia", { series: "eia:PET.RWTC.D" }, "SECRETKEY")).rejects.toMatchObject({ message: expect.not.stringContaining("SECRETKEY") });
    expect(JSON.stringify(snapshot())).not.toContain("SECRETKEY");
  });
  it("compares EIA figures with FRED in the browser, sending FRED's key only to our server", async () => {
    reply((u) => [u.includes("eia.gov") ? { response: { data: [{ period: "2026-12-15", value: 77.73 }] } } : { ref: "fred:DCOILWTICO", title: "WTI", points: [{ date: "2026-12-15", value: 77.73 }] }]);
    const out = await loadChecked("eia:PET.RWTC.D", { eia: "EKEY", fred: "FKEY" });
    expect(out.check.status).toBe("verified");
    expect(calls.map((c) => c.url.includes("EKEY"))).toEqual([true, false]);
    expect(calls[1]).toMatchObject({ url: expect.stringMatching(/^\/api\/data\/fred/), headers: { "x-provider-key": "FKEY" } });
    expect((await loadChecked("fred:DCOILWTICO", { fred: "FKEY" })).check).toMatchObject({ status: "single_source", note: "A second source is ready once you add your free EIA key in the Vault." });
  });
  it("blanks keys in web addresses before error and usage tools send them", () => {
    const e = { breadcrumbs: [{ data: { url: "https://api.eia.gov/v2/x?length=1&api_key=ABC123&y=2" } }], spans: [{ description: "GET https://apps.bea.gov/api/data?UserID=ABC123&a=1 registrationkey", data: { "http.query": "?registrationkey=ABC123" } }] };
    expect(JSON.stringify(redactDeep(e))).not.toContain("ABC123");
    // Performance records keep the part after the question mark on its own.
    expect(JSON.stringify(redactDeep({ name: "GET", attributes: { "url.query": "UserID=ABC123&method=GetData", "url.full": "https://a.b/c?x=1&api_key=ABC123" } }))).not.toContain("ABC123");
    expect(redact("https://x.y/z?ref=eia:PET&n=1")).toBe("https://x.y/z?ref=eia:PET&n=1");
  });
  it("sees monthly data as monthly even when the newest comes first", () => {
    expect(inferFrequency(["2026-11-01", "2026-10-01", "2026-09-01", "2026-08-01"].map((date) => ({ date, value: 1 })))).toBe("M");
  });
  it("reads BLS months, skips yearly averages and missing months, and names a limit or a bad key", async () => {
    const data = [["2026", "M13", "4.1"], ["2026", "M11", "4.0"], ["2026", "M10", "-"], ["2026", "M09", "4.2"]].map(([year, period, value]) => ({ year, period, value }));
    reply(() => [{ status: "REQUEST_SUCCEEDED", message: [], Results: { series: [{ data }] } }]);
    expect((await resolveRef("bls:lns14000000")).points).toEqual([{ date: "2026-09-01", value: 4.2 }, { date: "2026-11-01", value: 4 }]);
    expect(calls[0].url).toContain("startyear=2017");
    reply(() => [{ status: "REQUEST_NOT_PROCESSED", message: ["the daily threshold for total number of requests has been reached."] }]);
    await expect(resolveRef("bls:LNS14000000")).rejects.toMatchObject({ code: "rate_limited", message: expect.stringContaining("Vault") });
    reply(() => [{ status: "REQUEST_NOT_PROCESSED", message: ["The key:abc provided by the User is invalid."] }]);
    await expect(resolveRef("bls:LNS14000000", "abc")).rejects.toMatchObject({ code: "key_refused", message: expect.not.stringContaining("abc") });
  });
  it("reads BEA tables in billions and never repeats the key", async () => {
    const row = (TimePeriod: string, DataValue: string, SeriesCode = "A191RX", METRIC_NAME = "Chained Dollars") => ({ SeriesCode, LineDescription: "Gross domestic product", TimePeriod, METRIC_NAME, UNIT_MULT: "6", DataValue });
    reply(() => [{ BEAAPI: { Results: { Data: [row("2026Q2", "24,000,500"), row("2026Q3", "24,200,000"), row("2026Q3", "5", "OTHER")] } } }]);
    const s = await resolveRef("bea:T10106/Q/A191RX", "k");
    expect(s.points).toEqual([{ date: "2026-04-01", value: 24000.5 }, { date: "2026-07-01", value: 24200 }]);
    reply(() => [{ BEAAPI: { Results: { Data: [{ ...row("2026M10", "4.4", "A072RC", "Level"), UNIT_MULT: "0" }] } } }]);
    expect((await resolveRef("bea:T20600/M/A072RC", "k")).points).toEqual([{ date: "2026-10-01", value: 4.4 }]);
    reply(() => [{ BEAAPI: { Results: { Error: { APIErrorDescription: "Invalid API UserId MYKEY99" } } } }]);
    await expect(resolveRef("bea:T10106/Q/A191RX", "MYKEY99")).rejects.toMatchObject({ code: "key_refused", message: expect.not.stringContaining("MYKEY99") });
    reply(() => [{ BEAAPI: { Results: { Error: { APIErrorDescription: "Bad table for MYKEY99" } } } }]);
    await expect(resolveRef("bea:T10106/Q/A191RX", "MYKEY99")).rejects.toMatchObject({ message: expect.not.stringContaining("MYKEY99") });
  });
});

describe("keys and checks", () => {
  it("gives each source only its own key", async () => {
    const keys = { fred: "F", eia: "E", bea: "B", massive: "M" };
    expect(keyHeaders("eia:PET.RWTC.D", keys)).toEqual({ "x-key-eia": "E", "x-key-fred": "F" });
    expect(keyHeaders("rba:F1/FIRMMCRTD", keys)).toEqual({ "x-key-fred": "F" });
    expect(keyHeaders("abs:CPI/1", keys)).toEqual({});
    reply((u) => [u.includes("bls.gov") ? { status: "REQUEST_SUCCEEDED", Results: { series: [{ data: [{ year: "2026", period: "M11", value: "4.0" }] }] } } : { observations: [{ date: "2026-11-01", value: "4" }], seriess: [{ title: "U", frequency_short: "M", units_short: "%" }] }]);
    const r = await GET(new NextRequest("http://x/api/verify?ref=bls:LNS14000000", { headers: { "x-key-bls": "EKEY", "x-key-fred": "FKEY" } }));
    expect((await r.json()).check.status).toBe("verified");
    expect(r.headers.get("cache-control")).toBe("private, no-store");
    for (const c of calls) { const all = c.url + JSON.stringify(c.headers); expect(all.includes("EKEY")).toBe(c.url.includes("bls.gov")); expect(all.includes("FKEY")).toBe(c.url.includes("stlouisfed")); }
  });
  it("says which key is missing", () => {
    expect(missingKey("eia:PET.RWTC.D", {})).toBe("US EIA");
    expect(missingKey("fred:DFF", { fred: "x" })).toBeNull();
    for (const r of ["bls:LNS14000000", "boc:V39079", "nope:x"]) expect(missingKey(r, {})).toBeNull();
  });
  it("offers the second source when only its key is missing, and does not store that answer", async () => {
    reply(() => [{ observations: [{ date: "2026-07-01", value: "24200" }], seriess: [{ title: "GDP", frequency_short: "Q" }] }]);
    const r = await GET(new NextRequest("http://x/api/verify?ref=fred:GDPC1", { headers: { "x-key-fred": "F" } })), j = await r.json();
    expect(j.check).toMatchObject({ status: "single_source", note: "A second source is ready once you add your free BEA key in the Vault." });
    expect(r.headers.get("cache-control")).toBe("no-store");
  });
  it("turns over a currency quoted the other way up", async () => {
    reply((u) => [u.includes("bankofcanada") ? { observations: [{ d: "2026-12-18", FXCADUSD: { v: "0.6936" } }] } : { observations: [{ date: "2026-12-18", value: "1.4418" }], seriess: [{ title: "CAD", frequency_short: "D" }] }]);
    const out = await verifyRef("boc:FXCADUSD", (s) => (s === "fred" ? "k" : undefined));
    expect(out.check.status).toBe("verified");
    expect(out.secondary?.points[0].value).toBeCloseTo(0.6936, 4);
  });
  it("has one check at most for each series, and no pair with itself", () => {
    for (const p of PAIRS) { expect(p.a).not.toBe(p.b); expect(findPair(p.a)?.other).toBe(p.b); }
  });
  it("reads oil and house prices as neither good nor bad, and 100 is normal gauges as they are", () => {
    expect(readChange("plain", 5)).toBe("steady");
    expect(startMeasure("eia:PET.RWTC.D")).toBe("level");
    expect(startMeasure("bls:CUSR0000SA0")).toBe("yoy");
    expect(startMeasure(CATALOG.flatMap((g) => g.items).find((i) => i.label.startsWith("Australian leading"))!.ref)).toBe("level");
    expect(startMeasure(CATALOG.flatMap((g) => g.items).find((i) => i.label === "Euro area house prices")!.ref)).toBe("yoy");
  });
  it("wires the key blanking into the hook that Sentry really calls", () => {
    for (const f of ["src/instrumentation-client.ts", "src/sentry.server.config.ts", "src/sentry.edge.config.ts"]) {
      const text = readFileSync(f, "utf8");
      expect(text).toContain("beforeSendSpan: (s) => redactDeep(s)");
      expect(text).not.toContain("beforeSendTransaction");
    }
  });
  it("tests each source with something a page really uses", () => {
    expect(PROVIDERS.cboe.healthPath).toContain("VIX_History.csv");
    expect(readFileSync("src/lib/sentiment-load.ts", "utf8")).toContain(PROVIDERS.cboe.healthPath);
    for (const id of ["ecb", "abs"]) expect(readFileSync("src/lib/catalog.ts", "utf8")).toContain(PROVIDERS[id].healthRef);
  });
  it("says when the ABS expects to be back, in AEST, and names a slow source plainly", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("back online from 9am 4 January 2027 AEDT.", { status: 503 })));
    await expect(resolveRef("abs:CPI/1.10001.10.50.Q")).rejects.toMatchObject({ code: "abs_offline", message: expect.stringContaining("8am AEST on 4 January 2027") });
    vi.stubGlobal("fetch", vi.fn((_u: unknown, o: RequestInit) => new Promise((_r, no) => o.signal!.addEventListener("abort", () => no(new DOMException("aborted", "AbortError"))))));
    await expect(upstream("https://a.b/c", {}, 20)).rejects.toMatchObject({ code: "upstream_timeout" });
  });
  it("asks the BEA again after a server error, and stops after four tries", async () => {
    let n = 0;
    const ask = (bad: number) => async () => new Response(null, { status: ++n <= bad ? 503 : 200 });
    expect([(await retryServerError(ask(2), 4, 1)).status, n]).toEqual([200, 3]);
    n = 0; expect([(await retryServerError(ask(9), 4, 1)).status, n]).toEqual([503, 4]);
    n = 0; expect((await retryServerError(async () => { n++; return new Response(null, { status: 429 }); }, 4, 1)).status).toBe(429); expect(n).toBe(1);
  });
});
