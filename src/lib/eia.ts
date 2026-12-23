import { parseObsDate } from "./freshness";
import { SourceError, finishSeries, inferFrequency, type Series } from "./series";

const CITATION = "US Energy Information Administration, Open Data (https://www.eia.gov/opendata).";

/**
 * eia:PET.RWTC.D . Needs a free key. Runs in the browser: the EIA refuses requests from servers but lets any web page ask it directly.
 * The key goes only to the EIA, in the address, because it accepts no key header from a web page. scrub.ts keeps it out of error reports.
 */
export async function eiaSeries(id: string, key?: string): Promise<Series> {
  if (!/^[A-Za-z0-9_.-]{3,80}$/.test(id)) throw new SourceError("bad_ref", "EIA refs look like eia:PET.RWTC.D.", 400);
  if (!key) throw new SourceError("key_needed", "US energy figures need your free EIA key in the Vault.", 401);
  let r: Response;
  try { r = await fetch(`https://api.eia.gov/v2/seriesid/${id}?${new URLSearchParams({ "sort[0][column]": "period", "sort[0][direction]": "desc", length: "2600", api_key: key })}`, { signal: AbortSignal.timeout(30000), referrerPolicy: "no-referrer", credentials: "omit", cache: "no-store" }); }
  catch { throw new SourceError("upstream_unreachable", "The EIA could not be reached from this browser. An ad blocker or a work network can cause this. Try again.", 502); }
  if (r.status === 403) throw new SourceError("key_refused", "The EIA refused your key. Check it in the Vault.", 401);
  if (r.status === 429) throw new SourceError("rate_limited", "Your EIA key has reached its limit for now. Try again later.", 429);
  if (r.status === 404) throw new SourceError("not_found", `The EIA has no series called ${id}.`, 404);
  if (!r.ok) throw new SourceError("eia_rejected", `The EIA returned HTTP ${r.status}. Try again later.`, 502);
  const rows = ((await r.json().catch(() => null)) as { response?: { data?: Record<string, unknown>[] } } | null)?.response?.data;
  if (!Array.isArray(rows)) throw new SourceError("unexpected_shape", "The EIA reply was not readable.", 502);
  if (!rows.length) throw new SourceError("not_found", `The EIA has no figures for ${id}.`, 404);
  if (new Set(rows.map((x) => x.period)).size !== rows.length) throw new SourceError("bad_ref", "That EIA reference matches more than one series.", 400);
  const points = rows.flatMap((x) => { const d = parseObsDate(x.period), n = Number(x.value); return d && x.value !== null && x.value !== "" && Number.isFinite(n) ? [{ date: d, value: n }] : []; });
  return finishSeries({ ref: `eia:${id}`, title: String(rows[0]["series-description"] ?? id), units: rows[0].units ? String(rows[0].units) : undefined, frequency: inferFrequency(points), citation: CITATION, points });
}
