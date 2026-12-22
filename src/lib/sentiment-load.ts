import { proxyFetch, tracked } from "./client-fetch";
import { HISTORY_START, scoreIndicator, type Obs, type Scored } from "./consumer";
import { fredObservations } from "./fred-client";
import { checkFresh, todayAEST } from "./freshness";
import { CONTEXT, cotQuery, parseVix, positions, sectorStats, SENTIMENT_INDICATORS, spread, type Bar, type CotRow, type Position, type Sector } from "./sentiment";
import type { Series } from "./series";
import { applyMeasure } from "./transform";

const fresh = (name: string, date: string | undefined) => { const f = checkFresh(date); if (!f.fresh) throw new Error(`${name} refused: ${f.reason}.`); };

/** The VIX from its publisher, scored the same way as the FRED measures. */
export async function loadVix(): Promise<{ all: Obs[]; scored: Scored }> {
  const all = parseVix(await proxyFetch<string>("cboe", { path: "/api/global/us_indices/daily_prices/VIX_History.csv" }));
  fresh("VIX", all.at(-1)?.date);
  return { all, scored: scoreIndicator(SENTIMENT_INDICATORS[0], all.filter((p) => p.date >= HISTORY_START)) };
}

export async function loadSlopes(): Promise<{ y2: Obs[]; m3: Obs[] }> {
  const [ten, two, three] = await Promise.all(["10_yr", "2_yr", "3_mo"].map((t) => proxyFetch<Series>("ust", { series: `ust:nominal/${t}` })));
  const out = { y2: spread(ten.points, two.points), m3: spread(ten.points, three.points) };
  if (!out.y2.length || !out.m3.length) throw new Error("The US Treasury sent no matching yields.");
  return out;
}

export async function loadPositions(): Promise<Position[]> {
  const rows = await Promise.all((["financial", "commodity"] as const).map((r) => proxyFetch<CotRow[]>("cftc", cotQuery(r, todayAEST()))));
  const out = positions(rows.flat());
  if (!out.length) throw new Error("The CFTC sent no positions.");
  fresh("Futures positioning", out.map((p) => p.date).sort().at(-1));
  return out;
}

/** The Python function only runs on the deployed site. */
export async function loadSectors(): Promise<Sector[]> {
  const r = await tracked("yfinance", "sector funds", "/api/yf", "/api/yf?sectors=1");
  const j = await r.json().catch(() => null) as { sectors?: Record<string, Bar[]>; message?: string } | null;
  if (!r.ok || !j?.sectors) throw new Error(j?.message ?? `The yfinance function returned HTTP ${r.status}. It only runs on the deployed site.`);
  const out = sectorStats(j.sectors);
  if (!out.length) throw new Error("Yahoo sent too little sector history.");
  fresh("Sector prices", out[0].date);
  return out;
}

export interface Background { id: string; label: string; unit: string; series: Obs[] }
export interface FredLoad { scored: Scored[]; background: Background[]; raw: Record<string, Obs[]>; failed: string[] }

let kept: FredLoad | null = null, running: Promise<FredLoad> | null = null;
export const keptFred = () => kept;
/** One load at a time. A complete result stays for the visit. */
export function loadFred(key: string): Promise<FredLoad> {
  return (running ??= fetchFred(key).finally(() => { running = null; }));
}

async function fetchFred(key: string): Promise<FredLoad> {
  const ids = [...SENTIMENT_INDICATORS.map((i) => i.id), ...CONTEXT.map((c) => c.id), "T10Y2Y", "T10Y3M"];
  const raw: Record<string, Obs[]> = {}, failed: string[] = [], scored: Scored[] = [];
  let next = 0;
  const worker = async () => {
    while (next < ids.length) {
      const id = ids[next++];
      try { raw[id] = await fredObservations(id, key, HISTORY_START); } catch (e) { failed.push(`${id}: ${(e as Error).message}`); }
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  for (const ind of SENTIMENT_INDICATORS) if (raw[ind.id]) try { scored.push(scoreIndicator(ind, raw[ind.id])); } catch (e) { failed.push(`${ind.id}: ${(e as Error).message}`); }
  const background = CONTEXT.flatMap((c) => { const series = raw[c.id] && (c.yoy ? applyMeasure(raw[c.id], "yoy", "M") : raw[c.id]); return series?.length ? [{ id: c.id, label: c.label, unit: c.unit, series }] : []; });
  const out = { scored, background, raw, failed };
  if (!failed.length) kept = out;
  return out;
}
