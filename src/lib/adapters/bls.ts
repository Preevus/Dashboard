import { parseObsDate, todayAEST } from "../freshness";
import { SourceError, finishSeries, inferFrequency, upstream, type Series } from "../series";

const CITATION = "US Bureau of Labor Statistics, Public Data API (https://www.bls.gov/developers). BLS.gov cannot vouch for the data or analyses derived from these data after the data have been retrieved from BLS.gov.";
interface Reply { status?: string; message?: string[]; Results?: { series?: { data?: { year: string; period: string; value: string }[] }[] } }

/** bls:LNS14000000 . Works without a key for 10 years and 25 requests a day. A free key gives 20 years and 500 a day. */
export async function blsSeries(id: string, key?: string): Promise<Series> {
  if (!/^[A-Z0-9_#-]{5,40}$/.test(id)) throw new SourceError("bad_ref", "BLS refs look like bls:LNS14000000.", 400);
  const year = Number(todayAEST().slice(0, 4));
  const q = new URLSearchParams({ startyear: String(year - (key ? 19 : 9)), endyear: String(year), ...(key ? { registrationkey: key } : {}) });
  const r = await upstream(`https://api.bls.gov/publicAPI/v2/timeseries/data/${encodeURIComponent(id)}?${q}`, {}, 25000);
  if (!r.ok) throw new SourceError("bls_rejected", `The US Bureau of Labor Statistics returned HTTP ${r.status}. Try again later.`, 502);
  const j = (await r.json().catch(() => null)) as Reply | null, said = (j?.message ?? []).join(" ");
  // A bad key and a used up limit both arrive inside a successful reply.
  if (j?.status !== "REQUEST_SUCCEEDED") {
    if (/threshold/i.test(said)) throw new SourceError("rate_limited", key ? "Your BLS key has used its 500 requests for today." : "Today's free requests to the US Bureau of Labor Statistics are used up. A free BLS key in the Vault gives you your own 500 a day.", 429);
    if (/key.*invalid/i.test(said)) throw new SourceError("key_refused", "The US Bureau of Labor Statistics refused your key. Check it in the Vault.", 401);
    throw new SourceError("bls_rejected", "The US Bureau of Labor Statistics did not process the request. Try again later.", 502);
  }
  const rows = j.Results?.series?.[0]?.data ?? [];
  // M13 and Q05 are yearly averages, and a dash means the figure was never collected.
  const points = rows.flatMap((x) => {
    const m = /^([MQ])(\d{2})$/.exec(x.period), n = Number(x.value);
    const d = x.period === "A01" ? parseObsDate(x.year) : m && Number(m[2]) <= (m[1] === "M" ? 12 : 4) ? parseObsDate(m[1] === "M" ? `${x.year}-${m[2]}` : `${x.year}-Q${Number(m[2])}`) : null;
    return d && x.value?.trim() && Number.isFinite(n) ? [{ date: d, value: n }] : [];
  });
  if (!points.length) throw new SourceError("not_found", `The US Bureau of Labor Statistics has no recent figures for ${id}.`, 404);
  return finishSeries({ ref: `bls:${id}`, title: `BLS ${id}`, frequency: inferFrequency(points), citation: CITATION, points });
}
