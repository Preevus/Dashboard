import { describe, expect, it, vi, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { buildUpstream, getProvider, isSafePath } from "@/lib/providers";
import { GET } from "../src/app/api/data/[provider]/route";

const call = (provider: string, qs: string, headers: Record<string, string> = {}) =>
  GET(new NextRequest(`http://localhost/api/data/${provider}?${qs}`, { headers }), { params: Promise.resolve({ provider }) });

afterEach(() => vi.restoreAllMocks());

describe("isSafePath", () => {
  it.each(["/a/../b", "/%2e%2e/x", "/%252e%252e/x", "//evil.com", "/a\\b", "/a%00b", "http://evil.com", "/x@evil.com/y", ""])("rejects %s", (p) => expect(isSafePath(p)).toBe(false));
  it.each(["/query?function=GLOBAL_QUOTE", "/v2/aggs/ticker/IBM/range/1/day/2026-01-01/2026-12-01", "/quote?symbol=AAPL"])("accepts %s", (p) => expect(isSafePath(p)).toBe(true));
});

describe("buildUpstream", () => {
  it("stays on the provider host", () => {
    expect(buildUpstream(getProvider("finnhub")!, "/quote")?.hostname).toBe("finnhub.io");
    expect(buildUpstream(getProvider("finnhub")!, "/../x")).toBeNull();
  });
});

describe("proxy route", () => {
  it("404s unknown providers", async () => expect((await call("nope", "path=/x")).status).toBe(404));
  it("rejects GET traversal on FinImpulse", async () => expect((await call("finimpulse", "path=/v1/../x")).status).toBe(400));
  it("400s traversal paths", async () => expect((await call("finnhub", "path=/a/../b")).status).toBe(400));
  it("400s authority smuggling", async () => expect((await call("finnhub", "path=//evil.com/x")).status).toBe(400));
  it("400s a missing path", async () => expect((await call("finnhub", "")).status).toBe(400));
  it("rejects a ref for the wrong source", async () => expect((await call("fred", "series=rba:F1/X")).status).toBe(400));
  it("sends the BYOK key upstream by header, marks keyed responses no-store, and never echoes the key", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response('{"c":1}', { headers: { "content-type": "application/json" } }));
    const r = await call("finnhub", "path=/quote&symbol=AAPL", { "x-provider-key": "SECRET123" });
    expect(r.headers.get("cache-control")).toBe("private, no-store");
    expect(await r.text()).not.toContain("SECRET123");
    const [url, init] = spy.mock.calls[0] as [URL, RequestInit];
    expect(url.toString()).not.toContain("SECRET123");
    expect((init.headers as Record<string, string>)["X-Finnhub-Token"]).toBe("SECRET123");
  });
  it("blocks upstream redirects", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 302, headers: { location: "http://169.254.169.254/" } }));
    const r = await call("ecb", "path=/data/x");
    expect(r.status).toBe(502);
    expect(JSON.stringify(await r.json())).toContain("169.254.169.254");
  });
  it("blocks redirects to another host and names it", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 301, headers: { location: "https://www.cboe.com/x" } }));
    const r = await call("cboe", "path=/api/global/delayed_quotes/options/SPY.json");
    expect(r.status).toBe(502);
    expect(JSON.stringify(await r.json())).toContain("www.cboe.com");
  });
  it("follows the live CBOE redirect to cdn-api.cboe.com", async () => {
    const spy = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(null, { status: 301, headers: { location: "https://cdn-api.cboe.com/api/global/delayed_quotes/options/SPY.json" } }))
      .mockResolvedValueOnce(new Response('{"data":1}', { status: 200, headers: { "content-type": "application/json" } }));
    const r = await call("cboe", "path=/api/global/delayed_quotes/options/SPY.json");
    expect(r.status).toBe(200);
    expect(new URL(String(spy.mock.calls[1][0])).hostname).toBe("cdn-api.cboe.com");
  });
  it("follows a same host redirect once and returns the final body", async () => {
    const spy = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(null, { status: 301, headers: { location: "/api/global/delayed_quotes/options/_SPY.json" } }))
      .mockResolvedValueOnce(new Response('{"ok":1}', { status: 200, headers: { "content-type": "application/json" } }));
    const r = await call("cboe", "path=/api/global/delayed_quotes/options/SPY.json");
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: 1 });
    expect(String((spy.mock.calls[1][0] as URL))).toBe("https://cdn.cboe.com/api/global/delayed_quotes/options/_SPY.json");
  });
  it("stops after three redirects", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(null, { status: 302, headers: { location: "/a" } }));
    expect((await call("cboe", "path=/a")).status).toBe(502);
  });
});
