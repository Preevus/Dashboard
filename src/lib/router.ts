import { nowAEST } from "./freshness";
import { record, type AuditEntry } from "./audit";
import { ProxyError, proxyFetch, serviceFetch, shareClass } from "./client-fetch";
import { alphaVantageBars, alphaVantageQuote, eodhdBars, finimpulseBars, finimpulseQuote, finnhubQuote, massiveBars, type Bar } from "./transform";
import { guarded, QuotaError } from "./quota";
import { proxyPost } from "./client-fetch";
import { compareScalar, compareSeries, secondFailed, singleSource, type Check } from "./verify";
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
      attempts.push(a); // the fetch itself is already in the audit list
      return { data, provenance: { used: step.source, rerouted: attempts.length > 1, attempts } };
    } catch (e) {
      const ms = Math.round(performance.now() - t0);
      const status = e instanceof ProxyError ? e.status : undefined;
      const a = { source: step.source, path: step.path, ok: false, ms, status, error: status === 429 ? "rate limited (429)" : (e as Error).message };
      attempts.push(a);
      if (e instanceof QuotaError) record({ ...base, ...a }); // stopped before any fetch
    }
  }
  return { data: null, provenance: { used: null, rerouted: attempts.length > 1, attempts } };
}

const iso = (d: Date) => d.toISOString().slice(0, 10);

export function barsChain(symbol: string, keys: Keys, serviceOn: boolean, opts: { adjusted?: boolean } = {}): Step<Bar[]>[] {
  const sym = symbol.toUpperCase();
  const to = iso(new Date());
  const from = iso(new Date(Date.now() - 400 * 86_400_000));
  const chain: Step<Bar[]>[] = [];
  if (keys.massive) {
    const path = `/v2/aggs/ticker/${encodeURIComponent(sym)}/range/1/day/${from}/${to}`;
    chain.push({ source: "Massive", path, run: () => guarded("massive", async () => massiveBars(await proxyFetch("massive", { path, adjusted: "true", sort: "asc" }, keys.massive))) });
  }
  if (keys.alphavantage) {
    chain.push({ source: "Alpha Vantage", path: "/query?function=TIME_SERIES_DAILY", run: () => guarded("alphavantage", async () => alphaVantageBars(await proxyFetch("alphavantage", { path: "/query", function: "TIME_SERIES_DAILY", symbol: sym, outputsize: "compact" }, keys.alphavantage))) });
  }
  if (keys.finimpulse) {
    chain.push({
      source: "FinImpulse", path: "/v1/histories",
      run: () => guarded("finimpulse", async () => finimpulseBars(await proxyPost("finimpulse", "/v1/histories", { symbol: sym, types: ["historical_price"], interval: "1d", start_date: from, end_date: to, sort_by: [{ selector: "date", desc: false }], limit: 1000 }, keys.finimpulse))),
    });
  }
  if (keys.eodhd) {
    const known = shareClass(sym), code = known.includes(".") ? known : `${known}.US`;
    const path = `/eod/${encodeURIComponent(code)}`;
    chain.push({ source: "EODHD", path, run: () => guarded("eodhd", async () => eodhdBars(await proxyFetch("eodhd", { path, fmt: "json", from, to }, keys.eodhd), opts.adjusted)) });
  }
  if (serviceOn) {
    chain.push({ source: "yfinance (service)", path: `/history?symbol=${sym}`, run: async () => (await serviceFetch<{ bars: Bar[] }>("history", { symbol: sym })).bars });
  }
  // For analysis, ask split adjusted sources first. Alpha Vantage free daily prices are unadjusted, so they go last.
  if (opts.adjusted) {
    const rank = ["Massive", "EODHD", "yfinance (service)", "FinImpulse", "Alpha Vantage"];
    chain.sort((a, b) => rank.indexOf(a.source) - rank.indexOf(b.source));
  }
  return chain;
}

export function quoteChain(symbol: string, keys: Keys, serviceOn: boolean): Step<Quote>[] {
  const sym = symbol.toUpperCase();
  const chain: Step<Quote>[] = [];
  if (keys.finnhub) chain.push({ source: "Finnhub", path: "/quote", run: () => guarded("finnhub", async () => finnhubQuote(await proxyFetch("finnhub", { path: "/quote", symbol: sym }, keys.finnhub))) });
  if (keys.alphavantage) chain.push({ source: "Alpha Vantage", path: "/query?function=GLOBAL_QUOTE", run: () => guarded("alphavantage", async () => alphaVantageQuote(await proxyFetch("alphavantage", { path: "/query", function: "GLOBAL_QUOTE", symbol: sym }, keys.alphavantage))) });
  if (keys.finimpulse) chain.push({ source: "FinImpulse", path: "/v1/market-price", run: () => guarded("finimpulse", async () => finimpulseQuote(await proxyFetch("finimpulse", { path: `/v1/market-price/${encodeURIComponent(sym)}` }, keys.finimpulse))) });
  if (serviceOn) chain.push({ source: "yfinance (service)", path: `/quote?symbol=${sym}`, run: async () => (await serviceFetch<{ quote: Quote | null }>("quote", { symbol: sym })).quote });
  return chain;
}

/** Collect results from the chain until two independent sources have answered (blueprint 4.3 plus two source verification). */
export async function collectTwo<T>(label: string, chain: Step<T>[]): Promise<{ results: { source: string; data: T }[]; provenance: Provenance }> {
  const results: { source: string; data: T }[] = [];
  const attempts: Attempt[] = [];
  for (const step of chain) {
    if (results.length >= 2) break;
    const r = await withFailover(label, [step]);
    attempts.push(...r.provenance.attempts);
    if (r.data != null) results.push({ source: step.source, data: r.data });
  }
  return { results, provenance: { used: results[0]?.source ?? null, rerouted: attempts.length > 1 && attempts[0]?.ok === false, attempts } };
}

/** Daily bars from two sources, compared on the closes of the last 60 shared dates. */
export function checkBars(results: { source: string; data: Bar[] }[], chainLength: number): Check {
  if (results.length >= 2) {
    const [a, b] = results;
    return compareSeries(a.source, b.source, a.data.map((x) => ({ t: x.time, v: x.close })), b.data.map((x) => ({ t: x.time, v: x.close })), { rel: 0.005 }, 60, "Closes compared on shared dates. 0.5% allowed for adjustment and vendor rounding differences.");
  }
  if (results.length === 1) {
    return chainLength < 2
      ? singleSource(results[0].source, "Only one price source has a key in the vault. Add a second free key (Massive, Alpha Vantage, FinImpulse or EODHD) to verify.")
      : secondFailed(results[0].source, "second source", "Every other configured source failed or hit its free quota. See the source pill.");
  }
  return singleSource("none", "No source returned data.");
}

export function checkQuotes(results: { source: string; data: Quote }[], chainLength: number): Check {
  if (results.length >= 2) {
    const [a, b] = results;
    return compareScalar(a.source, b.source, a.data.price, b.data.price, { rel: 0.01 }, "Last price compared with 1% allowed. Pre-market, regular and delayed sessions can differ between vendors.");
  }
  if (results.length === 1) {
    return chainLength < 2
      ? singleSource(results[0].source, "Only one quote source has a key in the vault. Add a second free key (Finnhub, Alpha Vantage or FinImpulse) to verify.")
      : secondFailed(results[0].source, "second source", "Every other configured source failed or hit its free quota. See the source pill.");
  }
  return singleSource("none", "No source returned data.");
}
