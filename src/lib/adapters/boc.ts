import { parseObsDate, todayAEST } from "../freshness";
import { SourceError, finishSeries, inferFrequency, upstream, type Series } from "../series";

const CITATION = "Bank of Canada, Valet API (https://www.bankofcanada.ca/valet/docs). Free public service.";

/** boc:V39079 . No key. */
export async function bocSeries(id: string): Promise<Series> {
  if (!/^[A-Za-z0-9_.-]{2,60}$/.test(id)) throw new SourceError("bad_ref", "Bank of Canada refs look like boc:V39079.", 400);
  const start = Number(todayAEST().slice(0, 4)) - 10;
  const r = await upstream(`https://www.bankofcanada.ca/valet/observations/${id}/json?start_date=${start}-01-01`, {}, 25000);
  if (r.status === 404) throw new SourceError("not_found", `The Bank of Canada has no series called ${id}.`, 404);
  if (!r.ok) throw new SourceError("boc_rejected", `The Bank of Canada returned HTTP ${r.status}. Try again later.`, 502);
  const j = (await r.json().catch(() => null)) as { seriesDetail?: Record<string, { label?: string; description?: string }>; observations?: Record<string, unknown>[] } | null;
  if (!Array.isArray(j?.observations)) throw new SourceError("unexpected_shape", "The Bank of Canada reply was not readable.", 502);
  const points = j.observations.flatMap((o) => { const d = parseObsDate(o.d), v = (o[id] as { v?: string } | undefined)?.v; return d && v?.trim() && Number.isFinite(Number(v)) ? [{ date: d, value: Number(v) }] : []; });
  return finishSeries({ ref: `boc:${id}`, title: `Bank of Canada: ${j.seriesDetail?.[id]?.label ?? id}`, frequency: inferFrequency(points), citation: CITATION, points });
}
