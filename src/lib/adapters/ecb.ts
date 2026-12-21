import { SourceError, finishSeries, inferFrequency, upstream, type Series } from "../series";
import { ecbLine } from "../transform";
import { parseObsDate } from "../freshness";

const CITATION = "European Central Bank, ECB Data Portal (https://data.ecb.europa.eu). Free public SDMX 2.1 REST service.";
const FLOW_RE = /^[A-Za-z0-9_]{1,20}$/;
const KEY_RE = /^[A-Za-z0-9_.+]{1,200}$/;

/** ecb:EXR/D.USD.EUR.SP00.A . No key required. */
export async function ecbSeries(flow: string, key: string): Promise<Series> {
  if (!FLOW_RE.test(flow) || !KEY_RE.test(key)) throw new SourceError("bad_ref", "ECB refs look like ecb:EXR/D.USD.EUR.SP00.A (flow/key).", 400);
  const r = await upstream(`https://data-api.ecb.europa.eu/service/data/${flow}/${key}?format=jsondata&lastNObservations=500`, { headers: { Accept: "application/json" } }, 30000);
  if (r.status === 404) throw new SourceError("not_found", `ECB has no data for ${flow}/${key}.`, 404);
  if (!r.ok) throw new SourceError("ecb_rejected", `ECB returned HTTP ${r.status}.`, 502);
  const j = await r.json();
  const line = ecbLine(j);
  const points = line.flatMap((p) => { const d = parseObsDate(p.time); return d ? [{ date: d, value: p.value }] : []; });
  return finishSeries({ ref: `ecb:${flow}/${key}`, title: `ECB ${flow} ${key}`, frequency: inferFrequency(points), citation: CITATION, points });
}
