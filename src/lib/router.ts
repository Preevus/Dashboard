import { nowAEST } from "./freshness";
import { record, type AuditEntry } from "./audit";
import { ProxyError, proxyFetch, serviceFetch } from "./client-fetch";
import { alphaVantageBars, alphaVantageQuote, finnhubQuote, massiveBars, type Bar } from "./transform";
import type { Keys } from "./vault";

export interface Attempt { source: string; path: string; ok: boolean; ms: number; status?: number; error?: string }
export interface Provenance { used: string | null; rerouted: boolean; attempts: Attempt[] }
export interface Step<T> { source: string; path: string; run: () => Promise<T | null | undefined> }
export interface Quote { price: number; change: number; changePct: number; prevClose: number }

/** Try each source in order (blueprint 4.3). Rate limits, empty payloads and errors reroute to the next tier. */
export async function withFailover<T>(label: string, chain: Step<T>[]): Promise<{ data: T | null; provenance: Provenance }> {
  const attempts: Attempt[] = [];
  for (const step of chain) {
    const t0 = performance.now();
    const base: AuditEntry = { at: nowAEST(), series: label, source: step.source, path: step.path, ok: false, ms: 0 };
    try {
      const data = await step.run();
      const ms = Math.round(performance.now() - t0);
      if (data == null || (Array.isArray(data) && data.length === 0)) {
        const a = { source: step.source, path: step.path, ok: false, ms, error: "returned no data (possible quota limit)" };
        attempts.push(a); record({ ...base, ...a });
        continue;
      }
      const a = { source: step.source, path: step.path, ok: true, ms };
      attempts.push(a); record({ ...base, ...a });
      return { data, provenance: { used: step.source, rerouted: attempts.length > 1, attempts } };
    } catch (e) {
      const ms = Math.round(performance.now() - t0);
      const status = e instanceof ProxyError ? e.status : undefined;
      const a = { source: step.source, path: step.path, ok: false, ms, status, error: status === 429 ? "rate limited (429)" : (e as Error).message };
      attempts.push(a); record({ ...base, ...a });
    }
  }
  return { data: null, provenance: { used: null, rerouted: attempts.length > 1, attempts } };
}

const iso = (d: Date) => d.toISOString().slice(0, 10);

export function barsChain(symbol: string, keys: Keys, serviceOn: boolean): Step<Bar[]>[] {
  const sym = symbol.toUpperCase();
  const to = iso(new Date());
  const from = iso(new Date(Date.now() - 400 * 86_400_000));
  const chain: Step<Bar[]>[] = [];
  if (keys.massive) {
    const path = `/v2/aggs/ticker/${encodeURIComponent(sym)}/range/1/day/${from}/${to}`;
    chain.push({ source: "Massive", path, run: async () => massiveBars(await proxyFetch("massive", { path, adjusted: "true", sort: "asc" }, keys.massive)) });
  }
  if (keys.alphavantage) {
    chain.push({ source: "Alpha Vantage", path: "/query?function=TIME_SERIES_DAILY", run: async () => alphaVantageBars(await proxyFetch("alphavantage", { path: "/query", function: "TIME_SERIES_DAILY", symbol: sym, outputsize: "compact" }, keys.alphavantage)) });
  }
  if (serviceOn) {
    chain.push({ source: "yfinance (service)", path: `/history?symbol=${sym}`, run: async () => (await serviceFetch<{ bars: Bar[] }>("history", { symbol: sym })).bars });
  }
  return chain;
}

export function quoteChain(symbol: string, keys: Keys, serviceOn: boolean): Step<Quote>[] {
  const sym = symbol.toUpperCase();
  const chain: Step<Quote>[] = [];
  if (keys.finnhub) chain.push({ source: "Finnhub", path: "/quote", run: async () => finnhubQuote(await proxyFetch("finnhub", { path: "/quote", symbol: sym }, keys.finnhub)) });
  if (keys.alphavantage) chain.push({ source: "Alpha Vantage", path: "/query?function=GLOBAL_QUOTE", run: async () => alphaVantageQuote(await proxyFetch("alphavantage", { path: "/query", function: "GLOBAL_QUOTE", symbol: sym }, keys.alphavantage)) });
  if (serviceOn) chain.push({ source: "yfinance (service)", path: `/quote?symbol=${sym}`, run: async () => (await serviceFetch<{ quote: Quote | null }>("quote", { symbol: sym })).quote });
  return chain;
}
