import { record } from "./audit";
import { eiaSeries } from "./eia";
import { nowAEST } from "./freshness";

// Client helper: call the proxy with the in-memory key. Keys go in a header, never in the URL.
export class ProxyError extends Error {
  constructor(message: string, public status: number, public body: unknown) { super(message); }
}

/** Fetch and add the attempt to the audit list. */
export async function tracked(source: string, series: string, path: string, url: string, init?: RequestInit): Promise<Response> {
  const t0 = performance.now(), at = nowAEST();
  const log = (ok: boolean, status?: number, error?: string) => record({ at, series, source, path, ok, ms: Math.round(performance.now() - t0), status, error });
  try {
    const r = await fetch(url, init);
    log(r.ok, r.status, r.ok ? undefined : r.status === 429 ? "rate limited (429)" : `HTTP ${r.status}`);
    return r;
  } catch (e) { log(false, undefined, (e as Error).message); throw e; }
}

/** Waits up to ms for something the page can do without. Gives "slow" when time runs out and null when it fails. */
export async function within<T>(work: Promise<T>, ms: number): Promise<T | "slow" | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try { return await Promise.race([work, new Promise<"slow">((r) => { timer = setTimeout(() => r("slow"), ms); })]); }
  catch { return null; }
  finally { clearTimeout(timer); }
}

/** The SEC and Yahoo write BRK.B as BRK-B. Only A and B, because .L, .AX and similar are exchanges. */
export const shareClass = (ticker: string) => ticker.replace(/\.([AB])$/, "-$1");

const seriesName = (p: Record<string, string>) => p.series ?? p.series_id ?? p.search_text ?? ([p.symbol, p.function].filter(Boolean).join(" ") || p.path || "");

async function parse<T>(r: Response): Promise<T> {
  const text = await r.text();
  let body: unknown = text;
  try { body = JSON.parse(text); } catch { /* csv or text */ }
  if (!r.ok) {
    const msg = typeof body === "object" && body && "message" in body ? String((body as { message: unknown }).message) : `HTTP ${r.status}`;
    throw new ProxyError(msg, r.status, body);
  }
  return body as T;
}

/** The EIA is asked straight from the browser. The audit list gets the series name, never the address, which holds the key. */
async function askEia(ref: string, key?: string) {
  const t0 = performance.now(), at = nowAEST(), log = (ok: boolean, error?: string) => record({ at, series: ref, source: "eia", path: "asked from this browser", ok, ms: Math.round(performance.now() - t0), error });
  try { const s = await eiaSeries(ref.slice(ref.indexOf(":") + 1).trim(), key); log(true); return s; }
  catch (e) { log(false, (e as Error).message); throw e; }
}

export async function proxyFetch<T = unknown>(provider: string, params: Record<string, string>, key?: string): Promise<T> {
  if (provider === "eia" && params.series) return (await askEia(params.series, key)) as T;
  const qs = new URLSearchParams(params).toString();
  const out = await parse<T>(await tracked(provider, seriesName(params), params.path ?? "series", `/api/data/${provider}?${qs}`, { headers: key ? { "x-provider-key": key } : {} }));
  if (params.series && !Array.isArray((out as { points?: unknown } | null)?.points)) throw new ProxyError("The reply was not a data series. Try again.", 502, out);
  return out;
}

export async function proxyPost<T = unknown>(provider: string, path: string, body: object, key?: string): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (key) headers["x-provider-key"] = key;
  return parse<T>(await tracked(provider, String((body as { symbol?: string }).symbol ?? path), path, `/api/data/${provider}?${new URLSearchParams({ path })}`, { method: "POST", headers, body: JSON.stringify(body) }));
}

/** Calls the optional Python service (Riskfolio, yfinance) through the Next route. The service token never reaches the browser. */
export async function serviceFetch<T = unknown>(action: "history" | "quote" | "targets" | "optimise", input: Record<string, string> | object): Promise<T> {
  if (action === "optimise") {
    return parse<T>(await tracked("optimiser service", "optimise", "/optimise", "/api/service/optimise", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) }));
  }
  return parse<T>(await tracked("optimiser service", (input as Record<string, string>).symbol ?? action, `/${action}`, `/api/service/${action}?${new URLSearchParams(input as Record<string, string>)}`));
}
