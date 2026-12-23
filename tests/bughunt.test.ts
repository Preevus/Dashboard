import { afterEach, describe, expect, it, vi } from "vitest";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { NextRequest } from "next/server";
import { GET } from "../src/app/api/data/[provider]/route";
import { GET as phGet, POST as phPost } from "../src/app/ph/[...path]/route";
import { ustSeries } from "../src/lib/adapters/ust";
import { corr, mean, rollingCorr, std } from "../src/lib/analytics";
import { INDICATORS, scoreIndicator, type Obs } from "../src/lib/consumer";
import { area, scoreAt } from "../src/lib/consumer-story";
import { fredTurn } from "../src/lib/fred-client";
import { pair, stepWord } from "../src/lib/pairs";
import { basisWarning, splitWarnings } from "../src/lib/prices";
import { follow } from "../src/lib/progress";
import { barsChain, type Provenance } from "../src/lib/router";
import { upstream } from "../src/lib/series";
import { applyMeasure } from "../src/lib/transform";

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
const months = (n: number, f: (i: number) => number, step = 1): Obs[] => Array.from({ length: n }, (_, i) => ({ date: new Date(Date.UTC(2015, i * step, 1)).toISOString().slice(0, 10), value: f(i) }));
const by = (id: string) => INDICATORS.find((i) => i.id === id)!;
const data = (path: string, headers = {}) => GET(new NextRequest(`https://x.test/api/data/${path}`, { headers }), { params: Promise.resolve({ provider: path.split("?")[0] }) });

describe("comparing two series", () => {
  const daily = (f: (i: number) => number) => Array.from({ length: 730 }, (_, i) => ({ date: new Date(Date.UTC(2023, 0, 1 + i)).toISOString().slice(0, 10), value: f(i) }));
  it("finds no link with a series that never changes", () => {
    const p = pair(daily((i) => Math.sin(i / 20)), daily(() => 4.35), true);
    expect(p.enough).toBe(false); expect(corr(p.x, p.y)).toBeNaN(); expect(rollingCorr(p.x, p.y, 12).every(Number.isNaN)).toBe(true);
  });
  it("still measures small but real moves", () => { expect(pair(daily((i) => i), daily((i) => 0.00006 + Math.sin(i / 30) * 1e-6), true).enough).toBe(true); });
  it("names the true step and never reads a gap as one move", () => {
    const q = pair(months(40, (i) => i * i, 3), months(120, (i) => i), true);
    expect(q.step).toBe(3); expect(stepWord(q.step)).toBe("quarter"); expect(q.x).toHaveLength(39);
    const gap = months(24, (i) => i * i).filter((_, i) => i !== 10), g = pair(gap, months(24, (i) => i), true);
    expect(g.step).toBe(1); expect(g.x).toHaveLength(21);
  });
});

describe("data proxy", () => {
  it("never serves a source's page as this site's own", async () => {
    vi.stubGlobal("fetch", async () => new Response("<script>1</script>", { headers: { "content-type": "text/html; charset=utf-8" } }));
    const r = await data("rba?path=/statistics/");
    expect(r.headers.get("content-type")).toBe("text/plain; charset=utf-8"); expect(r.headers.get("content-security-policy")).toContain("sandbox"); expect(await r.text()).toBe("<script>1</script>");
  });
  it("does not store a health check, or pass its marker on", async () => {
    let asked = "";
    vi.stubGlobal("fetch", async (u: URL) => { asked = String(u); return new Response("a", { headers: { "content-type": "text/csv" } }); });
    expect((await data("rba?path=/statistics/tables/csv/f1-data.csv&healthcheck=123")).headers.get("cache-control")).toContain("no-store"); expect(asked).not.toContain("healthcheck");
    expect((await data("rba?path=/statistics/tables/csv/f1-data.csv")).headers.get("cache-control")).toContain("s-maxage");
  });
});

describe("analytics relay", () => {
  it("sends the event on without the login cookie or token", async () => {
    const seen: { url: string; h: Headers; body?: string }[] = [];
    vi.stubGlobal("fetch", async (url: string, i: RequestInit) => { seen.push({ url, h: new Headers(i.headers), body: i.body ? new TextDecoder().decode(i.body as ArrayBuffer) : undefined }); return new Response("ok", { headers: { "set-cookie": "a=b", "content-type": "text/plain" } }); });
    const headers = { cookie: "__session=FAKEJWT", authorization: "Bearer FAKE", "content-type": "text/plain" };
    const r = await phPost(new NextRequest("https://x.test/ph/i/v0/e/?ip=1", { method: "POST", headers, body: "event" }));
    await phGet(new NextRequest("https://x.test/ph/static/array.js", { headers }));
    expect(seen.map((s) => s.url)).toEqual(["https://us.i.posthog.com/i/v0/e/?ip=1", "https://us-assets.i.posthog.com/static/array.js"]);
    for (const s of seen) { expect(s.h.get("cookie")).toBeNull(); expect(s.h.get("authorization")).toBeNull(); }
    expect(seen[0].body).toBe("event"); expect(seen[0].h.get("content-type")).toBe("text/plain"); expect(r.headers.get("set-cookie")).toBeNull(); expect(await r.text()).toBe("ok");
  });
});

describe("slow and missing sources", () => {
  it("gives up when a source stalls after its headers", async () => {
    const server: Server = createServer((_, res) => { res.writeHead(200); res.write("a"); });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    try { await expect(upstream(`http://127.0.0.1:${(server.address() as AddressInfo).port}`, {}, 200)).rejects.toMatchObject({ code: "upstream_timeout" }); }
    finally { server.closeAllConnections(); server.close(); }
  });
  it("reports a missing Treasury year instead of a cut short series", async () => {
    const last = new Date().getUTCFullYear() - 1;
    vi.stubGlobal("fetch", async (u: string) => (u.includes(`/${last}/`) ? new Response("no", { status: 503 }) : new Response(`Date,10 Yr\n12/18/${last + 1},4.2`)));
    await expect(ustSeries("nominal", "10_yr")).rejects.toThrow("HTTP 503");
  });
  it("holds FRED requests to 100 a minute", async () => {
    vi.useFakeTimers();
    let n = 0;
    for (let i = 0; i < 130; i++) void fredTurn().then(() => n++);
    await vi.advanceTimersByTimeAsync(1000); expect(n).toBe(100);
    await vi.advanceTimersByTimeAsync(60_000); expect(n).toBe(130);
  });
  it("shows a returning visitor the count so far", async () => {
    let report = (_a: number, _b: number) => {}; const seen: number[] = [];
    const run = follow<string>((r) => { report = r; return Promise.resolve("done"); });
    report(8, 22); run.watch((a) => seen.push(a)); report(9, 22);
    expect(seen).toEqual([8, 9]); expect(await run.done).toBe("done");
  });
});

describe("prices", () => {
  const used = (u: string) => ({ used: u, rerouted: false, attempts: [] }) as Provenance;
  it("warns only when dividends are counted for some shares and not others", () => {
    expect(basisWarning(["A", "SPY"], [used("Massive"), used("EODHD")])[0]).toMatch(/^SPY came from/);
    expect(basisWarning(["A", "B"], [used("EODHD"), used("EODHD")])).toEqual([]); expect(basisWarning(["A", "B"], [used("Massive"), used("FinImpulse")])).toEqual([]);
  });
  it("flags a 3 for 2 split", () => { expect(splitWarnings({ dates: ["2026-01-02"], columns: ["A", "B"], data: [[-1 / 3, -0.2]] })).toHaveLength(1); });
  it("asks EODHD for share classes the way it writes them", () => {
    const path = (s: string) => barsChain(s, { eodhd: "k" }, false)[0].path;
    expect([path("BRK.B"), path("AAPL"), path("BHP.AU")]).toEqual(["/eod/BRK-B.US", "/eod/AAPL.US", "/eod/BHP.AU"]);
  });
  it("gives no percentage change from zero or below", () => {
    const pts = months(14, (i) => [-1, -1, 2][i] ?? 1);
    expect(applyMeasure(pts, "yoy", "M")).toEqual([]);
    expect(applyMeasure(pts.slice(0, 3), "pct", "M")).toEqual([]); expect(applyMeasure(pts.slice(0, 3), "change", "M").map((p) => p.value)).toEqual([0, 3]);
  });
});

describe("scores", () => {
  it("gives a series that never changes exactly 50", () => { const s = scoreIndicator(by("UNRATE"), months(120, () => 4.35)); expect(s.score).toBe(50); expect(s.sd).toBe(0); });
  it("matches the long way of working out each window", () => {
    for (const offset of [0, 1e6]) {
      const pts = months(200, (i) => offset + Math.sin(i / 7) * 3 + ((i * 7919) % 13) / 5), s = scoreIndicator(by("UNRATE"), pts);
      s.history.forEach((h) => {
        const i = pts.findIndex((p) => p.date === h.date), cut = `${Number(h.date.slice(0, 4)) - 10}${h.date.slice(4)}`, v = pts.slice(0, i + 1).filter((p) => p.date > cut).map((p) => p.value);
        expect(h.score).toBeCloseTo(Math.min(100, Math.max(0, 50 - (20 * (pts[i].value - mean(v))) / std(v))), 4);
      });
    }
  });
  it("does not move an area when only a measure without an earlier figure joins", () => {
    const flat = scoreIndicator(by("UNRATE"), months(60, (i) => (i % 12 === 11 ? 3 : 4 + (i % 12) / 10))), full = scoreIndicator(by("U6RATE"), months(60, (i) => i));
    const gap = { ...full, series: full.series.slice(-3) }, a = area("Jobs", [flat, gap], 12);
    expect(a.items.filter((v) => v.was)).toHaveLength(1); expect(a.change).toBeCloseTo(0, 9); expect(a.move).toBe("steady"); expect(scoreAt([gap], 12)).toBeNull();
  });
});
