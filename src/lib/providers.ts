// Provider registry and SSRF guard. Every outbound host is allowlisted per provider.
export type AuthStyle = "none" | "query" | "header" | "custom";

export interface Provider {
  id: string;
  label: string;
  hosts: string[];
  base: string;
  auth: AuthStyle;
  /** query param or header name carrying the key */
  keyName?: string;
  keyPrefix?: string;
  /** a path that proves the provider is reachable, used by the health table */
  healthPath: string;
  enabled: boolean;
  note?: string;
  /** custom adapters (normalised series) live behind ?series=ref */
  adapter?: "fred" | "rba" | "finra";
  keyHelp?: string;
}

export const PROVIDERS: Record<string, Provider> = {
  fred: {
    id: "fred", label: "FRED", hosts: ["api.stlouisfed.org", "fred.stlouisfed.org"], base: "https://api.stlouisfed.org/fred",
    auth: "query", keyName: "api_key", healthPath: "/series?series_id=DFF", enabled: true, adapter: "fred",
    keyHelp: "Optional. Series fetches work keyless via the CSV export. Search and metadata need a FRED API key.",
  },
  rba: {
    id: "rba", label: "RBA", hosts: ["www.rba.gov.au"], base: "https://www.rba.gov.au",
    auth: "none", healthPath: "/statistics/tables/csv/f1-data.csv", enabled: true, adapter: "rba",
    note: "Keyless. CC BY 4.0, RBA financial data is not an administered benchmark.",
  },
  finra: {
    id: "finra", label: "FINRA", hosts: ["api.finra.org", "ews.fip.finra.org"], base: "https://api.finra.org",
    auth: "custom", healthPath: "/metadata/group/otcMarket/name/regShoDaily", enabled: true, adapter: "finra",
    keyHelp: "Key format CLIENT_ID:CLIENT_SECRET from a free Public credential in the FINRA API Console. Non-commercial use, credit FINRA.",
  },
  treasury: {
    id: "treasury", label: "US Treasury Fiscal Data", hosts: ["api.fiscaldata.treasury.gov"], base: "https://api.fiscaldata.treasury.gov/services/api/fiscal_service",
    auth: "none", healthPath: "/v2/accounting/od/avg_interest_rates?page[size]=1", enabled: true,
  },
  ecb: {
    id: "ecb", label: "ECB Data Portal", hosts: ["data-api.ecb.europa.eu"], base: "https://data-api.ecb.europa.eu/service",
    auth: "none", healthPath: "/data/EXR/D.USD.EUR.SP00.A?lastNObservations=1&format=jsondata", enabled: true,
  },
  cboe: {
    id: "cboe", label: "CBOE delayed quotes", hosts: ["cdn.cboe.com"], base: "https://cdn.cboe.com",
    auth: "none", healthPath: "/api/global/delayed_quotes/options/SPY.json", enabled: true,
    note: "Host verified only. Confirm the options path live.",
  },
  massive: {
    id: "massive", label: "Massive", hosts: ["api.massive.com"], base: "https://api.massive.com",
    auth: "query", keyName: "apiKey", healthPath: "/v1/marketstatus/now", enabled: true, keyHelp: "Massive API key.",
  },
  alphavantage: {
    id: "alphavantage", label: "Alpha Vantage", hosts: ["www.alphavantage.co"], base: "https://www.alphavantage.co",
    auth: "query", keyName: "apikey", healthPath: "/query?function=GLOBAL_QUOTE&symbol=IBM", enabled: true, keyHelp: "Alpha Vantage API key.",
  },
  finnhub: {
    id: "finnhub", label: "Finnhub", hosts: ["finnhub.io"], base: "https://finnhub.io/api/v1",
    auth: "header", keyName: "X-Finnhub-Token", healthPath: "/quote?symbol=AAPL", enabled: true,
    note: "/stock/candle may need a paid plan. Used as quote failover.",
    keyHelp: "Finnhub API key.",
  },
  finimpulse: {
    id: "finimpulse", label: "FinImpulse", hosts: [], base: "", auth: "none", healthPath: "/", enabled: false,
    note: "No public docs. Disabled.",
  },
};

export function getProvider(id: string): Provider | undefined {
  return Object.prototype.hasOwnProperty.call(PROVIDERS, id) ? PROVIDERS[id] : undefined;
}

/** Reject traversal, encoded traversal, backslashes, control chars, protocol tricks and authority smuggling. */
export function isSafePath(path: string): boolean {
  if (typeof path !== "string" || path.length === 0 || path.length > 2048) return false;
  if (!path.startsWith("/") || path.startsWith("//")) return false;
  let decoded = path;
  for (let i = 0; i < 3; i++) {
    try {
      const next = decodeURIComponent(decoded);
      if (next === decoded) break;
      decoded = next;
    } catch {
      return false;
    }
  }
  if (/[\u0000-\u001f\u007f\\]/.test(decoded)) return false;
  if (decoded.split(/[/?#]/).some((seg) => seg === "..")) return false;
  if (decoded.includes("@") && decoded.indexOf("@") < (decoded.indexOf("?") === -1 ? Infinity : decoded.indexOf("?"))) return false;
  return true;
}

/** Final URL must stay on an allowlisted host over https. */
export function buildUpstream(p: Provider, path: string): URL | null {
  if (!isSafePath(path)) return null;
  let u: URL;
  try {
    u = new URL(p.base + path);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || !p.hosts.includes(u.hostname) || u.username || u.password) return null;
  return u;
}
