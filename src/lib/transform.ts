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

/** Finnhub /quote to a flat quote. */
export function finnhubQuote(json: unknown): { price: number; change: number; changePct: number; prevClose: number } | null {
  const q = json as Record<string, number> | null;
  if (!q || !Number.isFinite(q.c) || q.c === 0) return null;
  return { price: q.c, change: q.d, changePct: q.dp, prevClose: q.pc };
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
