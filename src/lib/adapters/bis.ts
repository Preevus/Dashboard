import { todayAEST } from "../freshness";
import { SourceError, finishSeries, inferFrequency, retryImf, upstream, type Series } from "../series";
import { sdmxPoints } from "./sdmx-csv";

const CITATION = "Bank for International Settlements, BIS Data Portal (https://data.bis.org). Free public service.";

/** bis:WS_TC/Q.AU.H.A.M.770.A . No key. */
export async function bisSeries(flow: string, key: string): Promise<Series> {
  if (!/^[A-Za-z0-9_]{3,30}$/.test(flow) || !/^[A-Za-z0-9_.]{2,120}$/.test(key)) throw new SourceError("bad_ref", "BIS refs look like bis:WS_TC/Q.AU.H.A.M.770.A (dataset, then key).", 400);
  const start = Number(todayAEST().slice(0, 4)) - (/^D\./i.test(key) ? 7 : 20);
  const r = await retryImf(() => upstream(`https://stats.bis.org/api/v1/data/${flow}/${key}?startPeriod=${start}&format=csv`, {}, 20000));
  if (r.status === 404) throw new SourceError("not_found", `The BIS has no data for ${flow}/${key}.`, 404);
  if (!r.ok) throw new SourceError("bis_rejected", `The BIS data service is down at its end (HTTP ${r.status}). Try again later.`, 502);
  const points = sdmxPoints(await r.text(), "BIS");
  return finishSeries({ ref: `bis:${flow}/${key}`, title: `BIS ${flow} ${key}`, frequency: inferFrequency(points), citation: CITATION, points });
}
