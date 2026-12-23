import { checkFresh, nowAEST, type Freshness } from "./freshness";

export interface Point { date: string; value: number }
export interface Series {
  ref: string;
  title: string;
  units?: string;
  frequency?: string;
  citation: string;
  points: Point[];
  latest: string | null;
  freshness: Freshness;
  retrieved: string;
  /** Something a reader must know about these figures. */
  note?: string;
}

export class SourceError extends Error {
  constructor(public code: string, message: string, public status = 502, public extra: Record<string, unknown> = {}) {
    super(message);
  }
  toJSON() { return { error: this.code, message: this.message, ...this.extra }; }
}

export const MAX_POINTS = 2000;

/** Build a series, apply the freshness gate to the latest observation and cap the length. Stale series are refused. */
export function finishSeries(s: Omit<Series, "latest" | "freshness" | "retrieved">, now: Date = new Date(), maxDays?: number): Series {
  const pts = s.points.filter((p) => Number.isFinite(p.value)).sort((a, b) => a.date.localeCompare(b.date));
  const latest = pts.length ? pts[pts.length - 1].date : null;
  const freshness = checkFresh(latest, now, maxDays);
  if (!freshness.fresh) {
    throw new SourceError("stale_series", `${s.ref} refused: ${freshness.reason}.`, 422, { ref: s.ref, latest });
  }
  return { ...s, points: pts.slice(-MAX_POINTS), latest, freshness, retrieved: nowAEST(now) };
}

/** Frequency code from the median gap between observations. Used where a source gives no frequency (FRED CSV export). */
export function inferFrequency(points: Point[]): string | undefined {
  if (points.length < 3) return undefined;
  // Some sources list the newest first.
  const t = points.map((p) => Date.parse(p.date)).sort((a, b) => a - b).slice(-60);
  const gaps = t.slice(1).map((x, i) => (x - t[i]) / 86_400_000).sort((a, b) => a - b);
  const g = gaps[Math.floor(gaps.length / 2)];
  return g <= 4 ? "D" : g <= 10 ? "W" : g <= 35 ? "M" : g <= 100 ? "Q" : g <= 200 ? "SA" : "A";
}

/** Minimal RFC 4180 CSV parser. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      rows.push(row); row = [];
    } else cell += c;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

export function decodeBytes(buf: ArrayBuffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buf).replace(/^\uFEFF/, "");
  } catch {
    return new TextDecoder("windows-1252").decode(buf);
  }
}

/** The IMF needs no key, yet at times it answers 401 or a server error for a few seconds or minutes. Ask up to twice more before giving up. */
export async function retryImf(ask: () => Promise<Response>, waitMs = 1500): Promise<Response> {
  let r = await ask();
  for (let i = 0; i < 2 && (r.status === 401 || r.status === 429 || r.status >= 500); i++) { await new Promise((f) => setTimeout(f, waitMs)); r = await ask(); }
  return r;
}

/** Ask again when a source answers with a server error. The BEA refuses about one request in three this way and answers the next. */
export async function retryServerError(ask: () => Promise<Response>, tries = 4, waitMs = 700): Promise<Response> {
  let r = await ask();
  for (let i = 1; i < tries && r.status >= 500; i++) { await new Promise((f) => setTimeout(f, waitMs * i)); r = await ask(); }
  return r;
}

export async function upstream(url: string, init: RequestInit = {}, timeoutMs = 20000): Promise<Response> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { ...init, signal: ctl.signal, cache: "no-store", headers: { "User-Agent": "finresearch-dashboard", ...(init.headers ?? {}) } });
    // Read here, inside the time limit, because a source can stall after its headers.
    const body = await r.arrayBuffer();
    return new Response(body.byteLength ? body : null, { status: r.status, headers: r.headers });
  } catch (e) {
    if (ctl.signal.aborted) throw new SourceError("upstream_timeout", `The source did not answer within ${Math.round(timeoutMs / 1000)} seconds. Try again shortly.`, 504);
    const cause = (e as { cause?: { code?: string; message?: string } }).cause;
    const why = cause?.code ?? cause?.message;
    throw new SourceError("upstream_unreachable", `Upstream request failed: ${(e as Error).message}${why ? ` (${why})` : ""}`, 502);
  } finally {
    clearTimeout(t);
  }
}
