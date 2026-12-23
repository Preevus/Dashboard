import { parseObsDate } from "../freshness";
import { SourceError, finishSeries, inferFrequency, parseCsv, upstream, type Point, type Series } from "../series";

const CITATION = "Australian Bureau of Statistics, Data API (https://data.api.abs.gov.au), SDMX. Licensed CC BY 4.0 by the ABS.";
const FLOW_RE = /^[A-Za-z0-9_@.\-]{1,60}$/;
const KEY_RE = /^[A-Za-z0-9_.+*\-]{0,200}$/;

/** abs:CPI/1.10001.10.50.Q . The key must narrow to a single series. SDMX-CSV via format=csvfilewithlabels (the ABS user guide documents this). */
export async function absSeries(flow: string, key: string): Promise<Series> {
  if (!FLOW_RE.test(flow) || !KEY_RE.test(key) || !key) throw new SourceError("bad_ref", "ABS refs look like abs:CPI/1.10001.10.50.Q (dataflow/key).", 400);
  const r = await upstream(`https://data.api.abs.gov.au/rest/data/${encodeURIComponent(flow)}/${key}?format=csvfilewithlabels&lastNObservations=400`, { headers: { Accept: "text/csv" } }, 40000);
  if (r.status === 404) throw new SourceError("not_found", `ABS has no data for ${flow}/${key}.`, 404);
  if (r.status === 503) {
    // The ABS puts up a notice when it takes its services offline. 9am AEDT is 8am AEST.
    const back = /9am 4 January 2027 AEDT/.test(await r.text()) ? "It expects to be back at 8am AEST on 4 January 2027." : "Try again later.";
    throw new SourceError("abs_offline", `The ABS has taken its data service offline (HTTP 503). ${back}`, 502);
  }
  if (!r.ok) throw new SourceError("abs_rejected", `ABS returned HTTP ${r.status}.`, 502);
  const rows = parseCsv(await r.text());
  const head = rows[0] ?? [];
  const ti = head.findIndex((h) => h.trim().toUpperCase().startsWith("TIME_PERIOD"));
  const vi = head.findIndex((h) => h.trim().toUpperCase().startsWith("OBS_VALUE"));
  if (ti < 0 || vi < 0) throw new SourceError("unexpected_shape", "ABS CSV had no TIME_PERIOD or OBS_VALUE column.", 502);
  const seen = new Set<string>();
  const points: Point[] = [];
  for (const row of rows.slice(1)) {
    const d = parseObsDate(row[ti]);
    const v = Number(row[vi]);
    if (!d || row[vi] === "" || !Number.isFinite(v)) continue;
    if (seen.has(d)) throw new SourceError("ambiguous_key", `The key ${key} matches more than one series. Fix every dimension so one series remains.`, 400);
    seen.add(d);
    points.push({ date: d, value: v });
  }
  return finishSeries({ ref: `abs:${flow}/${key}`, title: `ABS ${flow} ${key}`, frequency: inferFrequency(points), citation: CITATION, points });
}
