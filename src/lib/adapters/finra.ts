import { SourceError, finishSeries, upstream, type Series } from "../series";
import { fmtDate } from "../format";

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
    dateField: "settlementDate", frequency: "twice monthly", lookbackDays: 370, symbolField: "symbolCode",
    measures: {
      short_interest: { field: "currentShortPositionQuantity", label: "Short interest", units: "shares", agg: "one" },
      days_to_cover: { field: "daysToCoverQuantity", label: "Days to cover", units: "days", agg: "one" },
    },
  },
};

/** Share classes are written BRK/B in the volume data and BRKB in short interest. People type BRK.B, BRK-B or BRK B. */
export function finraSymbol(raw: string, dataset: string): string {
  const s = raw.trim().toUpperCase(), m = /^([A-Z]+)[./\- ]([A-Z])$/.exec(s);
  return m ? (dataset === "otcMarket/regShoDaily" ? `${m[1]}/${m[2]}` : m[1] + m[2]) : s;
}

/** FINRA answers without a login, so a login is only used when one is saved in the right shape. */
function creds(key?: string): [string, string] | null {
  const [id, ...rest] = (key ?? "").split(":");
  const secret = rest.join(":");
  return id && secret ? [id, secret] : null;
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
  if (!symbol || !/^[A-Za-z0-9./\- ]{1,12}$/.test(symbol)) throw new SourceError("bad_ref", `${dsKey} is per security. Add ?symbol=AAPL.`, 400);
  const asked = finraSymbol(symbol, dsKey), login = creds(key);
  // A wrong or expired login must not hide data that is open to everyone.
  const tok = login ? await token(...login).catch(() => null) : null;
  const end = new Date(now);
  const start = new Date(now.getTime() - ds.lookbackDays * 86_400_000);
  const body = {
    limit: 5000, offset: 0,
    compareFilters: [{ compareType: "EQUAL", fieldName: ds.symbolField, fieldValue: asked }],
    dateRangeFilters: [{ fieldName: ds.dateField, startDate: start.toISOString().slice(0, 10), endDate: end.toISOString().slice(0, 10) }],
  };
  const ask = (bearer: string | null) => upstream(`https://api.finra.org/data/group/${group}/name/${name}`, {
    method: "POST",
    headers: { ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}), Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }, 30000);
  let r = await ask(tok);
  if (tok && (r.status === 401 || r.status === 403)) r = await ask(null);
  if (r.status === 401 || r.status === 403) throw new SourceError("finra_auth_failed", "FINRA now wants a login for this data. Create a free Public credential in the FINRA API Console and save it in the Vault as CLIENT_ID:CLIENT_SECRET.", 401);
  if (!r.ok && r.status !== 204) throw new SourceError("finra_rejected", `FINRA returned HTTP ${r.status}.`, 502);
  const rows = r.status === 204 ? [] : ((await r.json()) as Record<string, unknown>[]);
  if (!rows.length) throw new SourceError("no_data", `FINRA has no recent short selling figures for ${symbol.trim().toUpperCase()}. Check the symbol. Only shares traded in the US are covered.`, 404);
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
  // Share counts from before a split are on another scale. FINRA flags the first report after one with S.
  const split = measure === "short_interest" ? rows.filter((x) => x.stockSplitFlag).map((x) => String(x[ds.dateField]).slice(0, 10)).sort().at(-1) : undefined;
  const points = [...byDate].filter(([date]) => !split || date >= split).map(([date, v]) => ({ date, value: m.ratio ? (v.b ? v.a / v.b : NaN) : measure === "days_to_cover" && v.a >= 999 ? NaN : v.a })); // 999.99 means no trading to divide by
  return finishSeries({
    ref: `finra:${dsKey}/${measure}?symbol=${symbol.trim().toUpperCase()}`,
    title: `${m.label} (${symbol.toUpperCase()})`, units: m.units, frequency: ds.frequency, citation: CITATION, points, ...(split ? { note: `The share count changed in a split or consolidation before the ${fmtDate(split)} report, so earlier reports are left out.` } : {}),
  }, now);
}
