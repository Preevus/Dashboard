import { SourceError, finishSeries, inferFrequency, parseCsv, upstream, type Series } from "../series";
import { parseObsDate, todayAEST } from "../freshness";

const CITATION = "European Central Bank, ECB Data Portal (https://data.ecb.europa.eu). Free public SDMX 2.1 REST service.";
const FLOW_RE = /^[A-Za-z0-9_]{1,20}$/;
const KEY_RE = /^[A-Za-z0-9_.+]{1,200}$/;

/** ecb:EXR/D.USD.EUR.SP00.A . No key required. */
export async function ecbSeries(flow: string, key: string): Promise<Series> {
  if (!FLOW_RE.test(flow) || !KEY_RE.test(key)) throw new SourceError("bad_ref", "ECB refs look like ecb:EXR/D.USD.EUR.SP00.A (flow/key).", 400);
  // Asking by start date in CSV is far quicker than lastNObservations in JSON, which took over 60 seconds for HICP.
  const start = `${Number(todayAEST().slice(0, 4)) - 10}-01`;
  const r = await upstream(`https://data-api.ecb.europa.eu/service/data/${flow}/${key}?startPeriod=${start}&format=csvdata&detail=dataonly`, {}, 45000);
  if (r.status === 404) throw new SourceError("not_found", `ECB has no data for ${flow}/${key}.`, 404);
  if (!r.ok) throw new SourceError("ecb_rejected", `ECB returned HTTP ${r.status}.`, 502);
  const [head, ...rows] = parseCsv(await r.text());
  const t = head?.indexOf("TIME_PERIOD") ?? -1, v = head?.indexOf("OBS_VALUE") ?? -1;
  if (t < 0 || v < 0) throw new SourceError("unexpected_shape", "ECB response has no TIME_PERIOD and OBS_VALUE columns.", 502);
  if (new Set(rows.flatMap((row) => (row[0] ? [row[0]] : []))).size > 1) throw new SourceError("bad_ref", "That ECB key matches more than one series. Name every dimension.", 400);
  const points = rows.flatMap((row) => { const d = parseObsDate(row[t]); const n = Number(row[v]); return d && row[v]?.trim() && Number.isFinite(n) ? [{ date: d, value: n }] : []; });
  return finishSeries({ ref: `ecb:${flow}/${key}`, title: `ECB ${flow} ${key}`, frequency: inferFrequency(points), citation: CITATION, points });
}
