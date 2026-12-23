import { todayAEST } from "../freshness";
import { SourceError, finishSeries, inferFrequency, upstream, type Series } from "../series";
import { sdmxPoints } from "./sdmx-csv";

const CITATION = "OECD Data Explorer (https://data-explorer.oecd.org). CC BY 4.0.";

/** oecd:OECD.SDD.STES,DSD_STES@DF_CLI/AUS.M.LI.IX._Z.AA.IX._Z.H . No key. The OECD allows 60 downloads an hour. */
export async function oecdSeries(flow: string, key: string): Promise<Series> {
  if (!/^[A-Z0-9_.]{3,30},[A-Z0-9_]{2,40}@[A-Z0-9_]{2,60}$/.test(flow) || !/^[A-Z0-9_.]{2,120}$/.test(key)) throw new SourceError("bad_ref", "OECD refs look like oecd:OECD.SDD.STES,DSD_STES@DF_CLI/AUS.M.LI.IX._Z.AA.IX._Z.H (dataset, then key).", 400);
  const start = Number(todayAEST().slice(0, 4)) - 20;
  // Without a plain language header the OECD answers this request with a server error.
  const r = await upstream(`https://sdmx.oecd.org/public/rest/data/${flow},/${key}?startPeriod=${start}`, { headers: { Accept: "application/vnd.sdmx.data+csv; charset=utf-8", "Accept-Language": "en" } }, 30000);
  if (r.status === 404) throw new SourceError("not_found", "The OECD has no data for that reference.", 404);
  if (r.status === 429) throw new SourceError("rate_limited", "The OECD's limit of 60 downloads an hour is used up. Try again in an hour.", 429);
  if (!r.ok) throw new SourceError("oecd_rejected", `The OECD data service refused the request (HTTP ${r.status}). Try again later.`, 502);
  const points = sdmxPoints(await r.text(), "OECD");
  return finishSeries({ ref: `oecd:${flow}/${key}`, title: `OECD ${key}`, frequency: inferFrequency(points), citation: CITATION, points });
}
