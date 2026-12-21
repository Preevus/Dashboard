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
}

export class SourceError extends Error {
  constructor(public code: string, message: string, public status = 502, public extra: Record<string, unknown> = {}) {
    super(message);
  }
  toJSON() { return { error: this.code, message: this.message, ...this.extra }; }
}

export const MAX_POINTS = 2000;

/** Build a series, apply the freshness gate to the latest observation and cap the length. Stale series are refused. */
export function finishSeries(s: Omit<Series, "latest" | "freshness" | "retrieved">, now: Date = new Date()): Series {
  const pts = s.points.filter((p) => Number.isFinite(p.value)).sort((a, b) => a.date.localeCompare(b.date));
  const latest = pts.length ? pts[pts.length - 1].date : null;
  const freshness = checkFresh(latest, now);
  if (!freshness.fresh) {
    throw new SourceError("stale_series", `${s.ref} refused: ${freshness.reason}.`, 422, { ref: s.ref, latest });
  }
  return { ...s, points: pts.slice(-MAX_POINTS), latest, freshness, retrieved: nowAEST(now) };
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

export async function upstream(url: string, init: RequestInit = {}, timeoutMs = 20000): Promise<Response> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: ctl.signal, cache: "no-store", headers: { "User-Agent": "finresearch-dashboard", ...(init.headers ?? {}) } });
  } catch (e) {
    throw new SourceError("upstream_unreachable", `Upstream request failed: ${(e as Error).message}`, 502);
  } finally {
    clearTimeout(t);
  }
}
