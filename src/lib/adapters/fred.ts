import { SourceError, finishSeries, inferFrequency, parseCsv, upstream, type Point, type Series } from "../series";

const CITATION = "Federal Reserve Bank of St. Louis, FRED (https://fred.stlouisfed.org). Underlying data owners are named in each series' notes.";
const ID_RE = /^[A-Za-z0-9_.-]{1,40}$/;

/** fred:DFF. With a key, uses the JSON API for metadata. Without one, tries the website CSV export, which FRED mostly refuses. */
export async function fredSeries(seriesId: string, key?: string): Promise<Series> {
  if (!ID_RE.test(seriesId)) throw new SourceError("bad_ref", `Invalid FRED id '${seriesId}'.`, 400);
  const id = seriesId.toUpperCase();
  if (key) {
    const q = (path: string, extra = "") =>
      `https://api.stlouisfed.org/fred/${path}?series_id=${encodeURIComponent(id)}&api_key=${encodeURIComponent(key)}&file_type=json${extra}`;
    const [meta, obs] = await Promise.all([upstream(q("series")), upstream(q("series/observations"))]);
    if (!meta.ok || !obs.ok) throw new SourceError("fred_rejected", `FRED returned HTTP ${!meta.ok ? meta.status : obs.status} for ${id}.`, 502);
    const m = ((await meta.json()) as { seriess?: { title: string; units_short?: string; frequency_short?: string }[] }).seriess?.[0];
    const o = (await obs.json()) as { observations?: { date: string; value: string }[] };
    const points: Point[] = (o.observations ?? []).filter((r) => r.value !== ".").map((r) => ({ date: r.date, value: Number(r.value) }));
    return finishSeries({ ref: `fred:${id}`, title: m?.title ?? id, units: m?.units_short, frequency: m?.frequency_short, citation: CITATION, points });
  }
  // The FRED website refuses some automated downloads. The keyed API is the supported route, so point there.
  const r = await upstream(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${encodeURIComponent(id)}`).catch(() => null);
  if (!r || (!r.ok && r.status !== 404)) throw new SourceError("fred_key_needed", `FRED refused to send ${id} without a key${r ? ` (HTTP ${r.status})` : ""}. Unlock your Vault with your FRED key and load it again.`, 502);
  if (!r.ok) throw new SourceError("fred_rejected", `FRED has no series called ${id}.`, 404);
  const rows = parseCsv(await r.text());
  const col = rows[0]?.findIndex((h) => h.trim().toUpperCase() === id) ?? -1;
  if (col < 1) throw new SourceError("unexpected_shape", `FRED CSV for ${id} had no column named ${id}.`, 502);
  const points: Point[] = rows.slice(1).filter((x) => x[col] && x[col] !== ".").map((x) => ({ date: x[0], value: Number(x[col]) }));
  return finishSeries({ ref: `fred:${id}`, title: id, frequency: inferFrequency(points), citation: CITATION, points });
}
