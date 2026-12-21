import { SourceError, finishSeries, upstream, type Series } from "../series";

const CITATION = "FINRA Query API (api.finra.org). Source and owner of the data: FINRA. Use is subject to the FINRA API Terms of Service and the Specific Terms for Equity Data or Fixed Income Data: non-commercial personal or professional use, FINRA credited on anything passed on.";
const TOKEN_URL = "https://ews.fip.finra.org/fip/rest/ews/oauth2/access_token?grant_type=client_credentials";

interface Measure { field?: string; ratio?: [string, string]; label: string; units: string; agg: "sum" | "one" }
interface Dataset { dateField: string; frequency: string; lookbackDays: number; symbolField: string; measures: Record<string, Measure> }

// Dataset names and fields come from treasury-fred-mcp (tfm/finra.py), where they were checked against FINRA metadata.
export const FINRA_DATASETS: Record<string, Dataset> = {
  "otcMarket/regShoDaily": {
    dateField: "tradeReportDate", frequency: "daily (trading days)", lookbackDays: 45,
    symbolField: "securitiesInformationProcessorSymbolIdentifier",
    measures: {
      short_volume: { field: "shortParQuantity", label: "Short sale volume", units: "shares", agg: "sum" },
      total_volume: { field: "totalParQuantity", label: "Total reported volume", units: "shares", agg: "sum" },
      short_ratio: { ratio: ["shortParQuantity", "totalParQuantity"], label: "Short sale volume share of reported volume", units: "ratio (0 to 1)", agg: "sum" },
    },
  },
  "otcMarket/consolidatedShortInterest": {
    dateField: "settlementDate", frequency: "twice monthly", lookbackDays: 120, symbolField: "symbolCode",
    measures: {
      short_interest: { field: "currentShortPositionQuantity", label: "Short interest", units: "shares", agg: "one" },
      days_to_cover: { field: "daysToCoverQuantity", label: "Days to cover", units: "days", agg: "one" },
    },
  },
};

function creds(key?: string): [string, string] {
  const [id, ...rest] = (key ?? "").split(":");
  const secret = rest.join(":");
  if (!id || !secret) {
    throw new SourceError("finra_credentials_required", "FINRA needs CLIENT_ID:CLIENT_SECRET as the provider key. Create a free Public credential in the FINRA API Console.", 401);
  }
  return [id, secret];
}

async function token(id: string, secret: string): Promise<string> {
  const r = await upstream(TOKEN_URL, { method: "POST", headers: { Authorization: `Basic ${btoa(`${id}:${secret}`)}` } }, 30000);
  if (!r.ok) throw new SourceError("finra_auth_failed", "FINRA's token service refused the credential. Check CLIENT_ID and CLIENT_SECRET.", 401);
  const t = ((await r.json()) as { access_token?: string }).access_token;
  if (!t) throw new SourceError("finra_auth_failed", "FINRA's token service replied without an access token.", 502);
  return t;
}

/** finra:otcMarket/regShoDaily/short_ratio?symbol=AAPL */
export async function finraSeries(group: string, name: string, measure: string, symbol: string | undefined, key?: string, now: Date = new Date()): Promise<Series> {
  const dsKey = `${group}/${name}`;
  const ds = FINRA_DATASETS[dsKey];
  if (!ds) throw new SourceError("unknown_dataset", `'${dsKey}' is not covered.`, 404, { available: Object.keys(FINRA_DATASETS) });
  const m = ds.measures[measure];
  if (!m) throw new SourceError("unknown_measure", `'${measure}' is not a measure of ${dsKey}.`, 404, { available: Object.keys(ds.measures) });
  if (!symbol || !/^[A-Za-z0-9.\-]{1,12}$/.test(symbol)) throw new SourceError("bad_ref", `${dsKey} is per security. Add ?symbol=AAPL.`, 400);
  const [id, secret] = creds(key);
  const tok = await token(id, secret);
  const end = new Date(now);
  const start = new Date(now.getTime() - ds.lookbackDays * 86_400_000);
  const body = {
    limit: 5000, offset: 0,
    compareFilters: [{ compareType: "EQUAL", fieldName: ds.symbolField, fieldValue: symbol.toUpperCase() }],
    dateRangeFilters: [{ fieldName: ds.dateField, startDate: start.toISOString().slice(0, 10), endDate: end.toISOString().slice(0, 10) }],
  };
  const r = await upstream(`https://api.finra.org/data/group/${group}/name/${name}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${tok}`, Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }, 30000);
  if (r.status === 401 || r.status === 403) throw new SourceError("finra_auth_failed", "FINRA rejected the credential for this dataset.", 401);
  if (!r.ok && r.status !== 204) throw new SourceError("finra_rejected", `FINRA returned HTTP ${r.status}.`, 502);
  const rows = r.status === 204 ? [] : ((await r.json()) as Record<string, unknown>[]);
  const byDate = new Map<string, { a: number; b: number }>();
  for (const row of rows) {
    const d = String(row[ds.dateField] ?? "").slice(0, 10);
    if (!d) continue;
    const acc = byDate.get(d) ?? { a: 0, b: 0 };
    if (m.ratio) { acc.a += Number(row[m.ratio[0]] ?? 0); acc.b += Number(row[m.ratio[1]] ?? 0); }
    else if (m.agg === "sum") acc.a += Number(row[m.field!] ?? 0);
    else acc.a = Number(row[m.field!] ?? NaN);
    byDate.set(d, acc);
  }
  const points = [...byDate].map(([date, v]) => ({ date, value: m.ratio ? (v.b ? v.a / v.b : NaN) : v.a }));
  return finishSeries({
    ref: `finra:${dsKey}/${measure}?symbol=${symbol.toUpperCase()}`,
    title: `${m.label} (${symbol.toUpperCase()})`, units: m.units, frequency: ds.frequency, citation: CITATION, points,
  }, now);
}
