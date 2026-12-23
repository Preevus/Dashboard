import { parseObsDate, todayAEST } from "../freshness";
import { imfRows } from "../imf";
import { SourceError, finishSeries, inferFrequency, retryImf, upstream, type Series } from "../series";

const CITATION = "International Monetary Fund, World Economic Outlook and IMF Data (https://data.imf.org). Free public SDMX service.";
const FLOWS: Record<string, string> = { WEO: "IMF.RES,WEO", ER: "IMF.STA,ER", EER: "IMF.STA,EER" };
const KEY_RE = /^[A-Za-z0-9_.]{3,120}$/;
const NAMES: Record<string, string> = { NGDP_RPCH: "real GDP growth", PCPIPCH: "consumer price inflation", LUR: "unemployment rate", BCA_NGDPD: "current account, % of GDP", GGXWDG_NGDP: "government debt, % of GDP", PPPEX: "purchasing power rate per US dollar" };

/** imf:WEO/AUS.NGDP_RPCH.A . Needs no key. Forecast years are left out, so the latest point is never a year that has not started. */
export async function imfSeries(flow: string, key: string): Promise<Series> {
  const id = FLOWS[flow.toUpperCase()];
  if (!id || !KEY_RE.test(key)) throw new SourceError("bad_ref", "IMF refs look like imf:WEO/AUS.NGDP_RPCH.A (WEO, ER or EER, then country, indicator and frequency).", 400);
  const r = await retryImf(() => upstream(`https://api.imf.org/external/sdmx/2.1/data/${id}/${key}?detail=dataonly`, { headers: { Accept: "text/csv" } }, 15000));
  if (!r.ok) throw new SourceError("imf_rejected", `The IMF data service is not answering properly (HTTP ${r.status}). Try again in a few minutes.`, 502);
  let rows;
  try { rows = imfRows(await r.text()); } catch (e) { throw new SourceError("unexpected_shape", (e as Error).message, 502); }
  if (!rows.length) throw new SourceError("not_found", `The IMF has no data for ${flow}/${key}.`, 404);
  if (new Set(rows.map((x) => x.period)).size !== rows.length) throw new SourceError("bad_ref", "That IMF key matches more than one series. Name every part.", 400);
  const today = todayAEST(), points = rows.flatMap((x) => { const d = parseObsDate(x.period); return d && d <= today ? [{ date: d, value: x.value }] : []; });
  const { country, indicator } = rows[0];
  return finishSeries({ ref: `imf:${flow.toUpperCase()}/${key}`, title: `IMF ${country} ${NAMES[indicator] ?? indicator}`, frequency: inferFrequency(points), citation: CITATION, points });
}
