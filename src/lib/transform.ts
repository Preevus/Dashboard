// Normalise provider payloads into chart-ready shapes.
export interface Bar { time: string; open: number; high: number; low: number; close: number; volume?: number }
export interface LinePoint { time: string; value: number }

const num = (v: unknown): number => (typeof v === "string" || typeof v === "number" ? Number(v) : NaN);

/** Alpha Vantage TIME_SERIES_DAILY (and weekly/monthly) to bars, oldest first. */
export function alphaVantageBars(json: unknown): Bar[] {
  const o = json as Record<string, unknown> | null;
  if (!o) return [];
  const key = Object.keys(o).find((k) => k.startsWith("Time Series"));
  const ts = key ? (o[key] as Record<string, Record<string, string>>) : null;
  if (!ts) return [];
  return Object.entries(ts)
    .map(([time, r]) => ({ time, open: num(r["1. open"]), high: num(r["2. high"]), low: num(r["3. low"]), close: num(r["4. close"]), volume: num(r["5. volume"]) }))
    .filter((b) => [b.open, b.high, b.low, b.close].every(Number.isFinite))
    .sort((a, b) => a.time.localeCompare(b.time));
}

/** Massive (aggregates) results[] with t in ms, o h l c v. */
export function massiveBars(json: unknown): Bar[] {
  const rows = ((json as { results?: Record<string, number>[] } | null)?.results ?? []) as Record<string, number>[];
  return rows
    .map((r) => ({ time: new Date(r.t).toISOString().slice(0, 10), open: r.o, high: r.h, low: r.l, close: r.c, volume: r.v }))
    .filter((b) => [b.open, b.high, b.low, b.close].every(Number.isFinite))
    .sort((a, b) => a.time.localeCompare(b.time));
}

/** FinImpulse POST /v1/histories. Envelope is { result: { items: [{ type, date, open, high, low, close, volume }] } }. Oldest first. */
export function finimpulseBars(json: unknown): Bar[] {
  const items = ((json as { result?: { items?: Record<string, unknown>[] } } | null)?.result?.items ?? []) as Record<string, unknown>[];
  return items
    .filter((r) => r.type === "historical_price" && typeof r.date === "string")
    .map((r) => ({ time: r.date as string, open: num(r.open), high: num(r.high), low: num(r.low), close: num(r.close), volume: num(r.volume) }))
    .filter((b) => [b.open, b.high, b.low, b.close].every(Number.isFinite))
    .sort((a, b) => a.time.localeCompare(b.time));
}

/** FinImpulse GET /v1/market-price/{symbol}. current_price follows the active session (pre, regular or post). */
export function finimpulseQuote(json: unknown): { price: number; change: number; changePct: number; prevClose: number } | null {
  const r = (json as { result?: Record<string, unknown> } | null)?.result;
  if (!r) return null;
  const price = num(r.current_price ?? r.regular_market_price);
  if (!Number.isFinite(price) || price === 0) return null;
  return { price, change: num(r.current_price_change), changePct: num(r.current_price_change_percent), prevClose: num(r.regular_market_previous_close) };
}

/** EODHD /eod/{symbol}?fmt=json. A plain array of { date, open, high, low, close, adjusted_close, volume }. Oldest first. */
export function eodhdBars(json: unknown, adjusted = false): Bar[] {
  if (!Array.isArray(json)) return [];
  return (json as Record<string, unknown>[])
    .filter((r) => typeof r.date === "string")
    .map((r) => {
      const k = adjusted && num(r.adjusted_close) > 0 && num(r.close) > 0 ? num(r.adjusted_close) / num(r.close) : 1;
      return { time: r.date as string, open: num(r.open) * k, high: num(r.high) * k, low: num(r.low) * k, close: num(r.close) * k, volume: num(r.volume) };
    })
    .filter((b) => [b.open, b.high, b.low, b.close].every(Number.isFinite))
    .sort((a, b) => a.time.localeCompare(b.time));
}

/** Finnhub /quote to a flat quote. */
export function finnhubQuote(json: unknown): { price: number; change: number; changePct: number; prevClose: number } | null {
  const q = json as Record<string, number> | null;
  if (!q || !Number.isFinite(q.c) || q.c === 0) return null;
  return { price: q.c, change: num(q.d), changePct: num(q.dp), prevClose: num(q.pc) };
}

/** Alpha Vantage GLOBAL_QUOTE to the same flat quote. */
export function alphaVantageQuote(json: unknown): { price: number; change: number; changePct: number; prevClose: number } | null {
  const g = (json as { "Global Quote"?: Record<string, string> } | null)?.["Global Quote"];
  if (!g || !g["05. price"]) return null;
  return { price: num(g["05. price"]), change: num(g["09. change"]), changePct: num(String(g["10. change percent"] ?? "").replace("%", "")), prevClose: num(g["08. previous close"]) };
}

/** ECB SDMX-JSON (format=jsondata) single series to a line. */
export function ecbLine(json: unknown): LinePoint[] {
  const j = json as { dataSets?: { series?: Record<string, { observations: Record<string, number[]> }> }[]; structure?: { dimensions?: { observation?: { values: { id: string }[] }[] } } } | null;
  const series = j?.dataSets?.[0]?.series;
  const times = j?.structure?.dimensions?.observation?.[0]?.values;
  if (!series || !times) return [];
  const first = Object.values(series)[0];
  if (!first) return [];
  return Object.entries(first.observations)
    .map(([i, v]) => ({ time: times[Number(i)]?.id, value: v[0] }))
    .filter((p): p is LinePoint => !!p.time && Number.isFinite(p.value))
    .sort((a, b) => a.time.localeCompare(b.time));
}

/** Simple moving average over closes. */
export function sma(points: LinePoint[], n: number): LinePoint[] {
  const out: LinePoint[] = [];
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    sum += points[i].value;
    if (i >= n) sum -= points[i - n].value;
    if (i >= n - 1) out.push({ time: points[i].time, value: sum / n });
  }
  return out;
}

export function toLine(bars: Bar[]): LinePoint[] {
  return bars.map((b) => ({ time: b.time, value: b.close }));
}

export type Measure = "level" | "change" | "pct" | "yoy";
const PERIODS: Record<string, number> = { D: 365, W: 52, BW: 26, M: 12, Q: 4, SA: 2, A: 1 };

/** Periods in a year for a FRED style frequency code ("M", "Monthly", "Quarterly, End of Period"). Daily series use calendar days. */
export function periodsPerYear(freq?: string): number | null {
  if (!freq) return null;
  const f = freq.trim().toUpperCase();
  if (PERIODS[f]) return PERIODS[f];
  const word = f.startsWith("DAILY") ? "D" : f.startsWith("WEEKLY") ? "W" : f.startsWith("MONTHLY") ? "M" : f.startsWith("QUARTERLY") ? "Q" : f.startsWith("SEMI") ? "SA" : f.startsWith("ANNUAL") ? "A" : "";
  return word ? PERIODS[word] : null;
}

const monthIndex = (date: string) => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1;
const shiftDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/**
 * Apply a measure. change is the one period difference, pct the one period % change, yoy the % change on the same period
 * a year earlier. Earlier periods are matched by date, so a gap in a series gives no value instead of a wrong one.
 */
export function applyMeasure(points: { date: string; value: number }[], measure: Measure, freq?: string): { date: string; value: number }[] {
  if (measure === "level") return points;
  const n = periodsPerYear(freq);
  if (measure === "yoy" && !n) return [];
  const monthly = !!n && n <= 12; // monthly or slower: compare by calendar month, whatever day the source stamps
  const key = (date: string) => (monthly ? String(monthIndex(date)) : date);
  const by = new Map(points.map((p) => [key(p.date), p.value]));
  const earlier = (date: string, i: number): number | undefined => {
    if (measure !== "yoy") return monthly ? by.get(String(monthIndex(date) - 12 / n!)) : points[i - 1]?.value;
    if (monthly) return by.get(String(monthIndex(date) - 12));
    if (n === 365) {
      // A year earlier can fall on a weekend or holiday, so use the last value in the week up to it.
      const d = new Date(`${date}T00:00:00Z`); d.setUTCFullYear(d.getUTCFullYear() - 1);
      const day = d.toISOString().slice(0, 10);
      for (let off = 0; off >= -6; off--) { const v = by.get(shiftDays(day, off)); if (v !== undefined) return v; }
      return undefined;
    }
    // Weekly and fortnightly: 52 weeks earlier, allowing a few days for holiday shifts.
    for (const off of [0, -1, 1, -2, 2, -3, 3]) { const v = by.get(shiftDays(date, off - 364)); if (v !== undefined) return v; }
    return undefined;
  };
  return points.flatMap((p, i) => {
    const prev = earlier(p.date, i);
    if (prev === undefined || (measure !== "change" && prev === 0)) return [];
    return [{ date: p.date, value: measure === "change" ? p.value - prev : (p.value / prev - 1) * 100 }];
  });
}

export interface Targets { mean: number | null; median: number | null; low: number | null; high: number | null }
const pos = (v: unknown) => (Number(v) > 0 ? Number(v) : null);
/** FinImpulse POST /v1/summary analyst fields. Looks in result and result.items[0]. */
export function finimpulseTargets(json: unknown): Targets | null {
  const res = (json as { result?: Record<string, unknown> & { items?: Record<string, unknown>[] } } | null)?.result;
  const r = res?.items?.[0] ?? res;
  if (!r) return null;
  const t = { mean: pos(r.target_mean_price), median: pos(r.target_median_price), low: pos(r.target_low_price), high: pos(r.target_high_price) };
  return Object.values(t).some((v) => v != null) ? t : null;
}
