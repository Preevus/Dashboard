import { parseObsDate, todayAEST } from "../freshness";
import { SourceError, finishSeries, retryServerError, upstream, type Series } from "../series";

const CITATION = "US Bureau of Economic Analysis, National Income and Product Accounts (https://www.bea.gov).";
interface Row { SeriesCode?: string; LineDescription?: string; TimePeriod?: string; METRIC_NAME?: string; UNIT_MULT?: string; DataValue?: string }
interface Fault { APIErrorCode?: string; APIErrorDescription?: string }

/** bea:T10106/Q/A191RX . Table, how often (A, Q or M), then the BEA series code. Needs a free key. */
export async function beaSeries(table: string, freq: string, code: string, key?: string): Promise<Series> {
  if (!/^[A-Z]\d{5}[A-Z]?$/.test(table) || !/^[AQM]$/.test(freq) || !/^[A-Z0-9]{4,12}$/.test(code)) throw new SourceError("bad_ref", "BEA refs look like bea:T10106/Q/A191RX (table, A Q or M, series code).", 400);
  if (!key) throw new SourceError("key_needed", "These figures need your free BEA key in the Vault.", 401);
  const year = Number(todayAEST().slice(0, 4)), years = Array.from({ length: 12 }, (_, i) => year - 11 + i).join(",");
  const q = new URLSearchParams({ UserID: key, method: "GetData", DataSetName: "NIPA", TableName: table, Frequency: freq, Year: years, ResultFormat: "JSON" });
  const r = await retryServerError(() => upstream(`https://apps.bea.gov/api/data?${q}`, {}, 12000));
  if (r.status === 429) throw new SourceError("rate_limited", "Your BEA key has reached its limit for this minute. Try again shortly.", 429);
  if (!r.ok) throw new SourceError("bea_rejected", `The US Bureau of Economic Analysis returned HTTP ${r.status}${r.status >= 500 ? " four times in a row" : ""}. Try again shortly.`, 502);
  const api = ((await r.json().catch(() => null)) as { BEAAPI?: { Error?: Fault; Results?: { Error?: Fault; Data?: Row[] } | { Error?: Fault; Data?: Row[] }[] } } | null)?.BEAAPI;
  const res = Array.isArray(api?.Results) ? api.Results[0] : api?.Results, fault = api?.Error ?? res?.Error;
  // Only the BEA's own description is passed on, because its replies repeat the key.
  if (fault) throw /userid/i.test(fault.APIErrorDescription ?? "") ? new SourceError("key_refused", "The US Bureau of Economic Analysis refused your key. Check it in the Vault, and that you opened the activation link in its email.", 401) : new SourceError("bea_rejected", `The US Bureau of Economic Analysis said: ${(fault.APIErrorDescription ?? "request refused").replaceAll(key, "")}`, 502);
  if (!Array.isArray(res?.Data)) throw new SourceError("unexpected_shape", "The BEA reply was not readable.", 502);
  const rows = res.Data.filter((x) => x.SeriesCode === code);
  if (!rows.length) throw new SourceError("not_found", `BEA table ${table} has no series called ${code}.`, 404);
  // Dollar amounts come in millions or billions. They are given here in billions, the way FRED shows them.
  const dollars = /dollar/i.test(rows[0].METRIC_NAME ?? ""), seen = new Set<string>();
  const points = rows.flatMap((x) => {
    const d = parseObsDate(x.TimePeriod), raw = x.DataValue?.replaceAll(",", "").trim(), n = Number(raw);
    if (!d || !raw || !Number.isFinite(n) || seen.has(d)) return [];
    seen.add(d);
    return [{ date: d, value: dollars ? (n * 10 ** Number(x.UNIT_MULT ?? 0)) / 1e9 : n }];
  });
  return finishSeries({ ref: `bea:${table}/${freq}/${code}`, title: `BEA ${rows[0].LineDescription ?? code}`, units: dollars ? "USD billion" : undefined, frequency: freq, citation: CITATION, points });
}
