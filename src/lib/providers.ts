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
  /** A series to ask for in the health test instead of healthPath, for sources that hide a refusal inside a normal reply. */
  healthRef?: string;
  /** Answers without a key, only with less history or lower limits. */
  keyOptional?: boolean;
  /** Where to get the free key. */
  keyUrl?: string;
  enabled: boolean;
  note?: string;
  /** custom adapters (normalised series) live behind ?series=ref */
  adapter?: "fred" | "rba" | "finra" | "sec" | "abs" | "ecb" | "ust" | "boe" | "imf" | "worldbank" | "bis" | "eurostat" | "boc" | "oecd" | "eia" | "bls" | "bea";
  /** Reply format to ask for, where the default gives an awkward one. */
  accept?: string;
  /** Edge cache seconds for keyless responses (blueprint 7.3). Keyed responses are always private, no-store. */
  ttl: number;
  keyHelp?: string;
  /** Exact upstream paths that may be called with POST (JSON body). Everything else is GET only. */
  postPaths?: string[];
}

export const PROVIDERS: Record<string, Provider> = {
  fred: {
    ttl: 86400, id: "fred", label: "FRED", hosts: ["api.stlouisfed.org", "fred.stlouisfed.org"], base: "https://api.stlouisfed.org/fred",
    auth: "query", keyName: "api_key", healthPath: "/series?series_id=DFF", enabled: true, adapter: "fred",
    keyHelp: "Free from FRED. Needed for US series, search and consumer health, because the FRED website now refuses most downloads without a key.",
  },
  rba: {
    ttl: 86400, id: "rba", label: "RBA", hosts: ["www.rba.gov.au"], base: "https://www.rba.gov.au",
    auth: "none", healthPath: "/statistics/tables/csv/f1-data.csv", enabled: true, adapter: "rba",
    note: "Keyless. CC BY 4.0, RBA financial data is not an administered benchmark.",
  },
  finra: {
    ttl: 3600, id: "finra", label: "FINRA", hosts: ["api.finra.org", "ews.fip.finra.org"], base: "https://api.finra.org",
    auth: "custom", healthPath: "/metadata/group/otcMarket/name/regShoDaily", healthRef: "finra:otcMarket/regShoDaily/short_ratio?symbol=AAPL", keyOptional: true, enabled: true, adapter: "finra",
    keyHelp: "Optional. FINRA answers without a login. Key format CLIENT_ID:CLIENT_SECRET from a free Public credential in the FINRA API Console. Non-commercial use, credit FINRA.",
  },
  treasury: {
    ttl: 86400, id: "treasury", label: "US Treasury Fiscal Data", hosts: ["api.fiscaldata.treasury.gov"], base: "https://api.fiscaldata.treasury.gov/services/api/fiscal_service",
    auth: "none", healthPath: "/v2/accounting/od/avg_interest_rates?page[size]=1", enabled: true,
  },
  ecb: {
    ttl: 86400, id: "ecb", label: "ECB Data Portal", hosts: ["data-api.ecb.europa.eu"], base: "https://data-api.ecb.europa.eu/service",
    auth: "none", healthPath: "/data/EXR/D.USD.EUR.SP00.A?lastNObservations=1&format=jsondata", healthRef: "ecb:EXR/D.USD.EUR.SP00.A", enabled: true, adapter: "ecb",
  },
  cboe: {
    ttl: 15, id: "cboe", label: "CBOE (VIX)", hosts: ["cdn.cboe.com", "cdn-api.cboe.com"], base: "https://cdn.cboe.com",
    auth: "none", healthPath: "/api/global/us_indices/daily_prices/VIX_History.csv", enabled: true,
    note: "Keyless. Daily VIX history. CBOE blocks servers from its option quotes, and no page uses them.",
  },
  massive: {
    ttl: 300, id: "massive", label: "Massive", hosts: ["api.massive.com"], base: "https://api.massive.com",
    auth: "query", keyName: "apiKey", healthPath: "/v1/marketstatus/now", enabled: true, keyHelp: "Massive API key.",
  },
  alphavantage: {
    ttl: 300, id: "alphavantage", label: "Alpha Vantage", hosts: ["www.alphavantage.co"], base: "https://www.alphavantage.co",
    auth: "query", keyName: "apikey", healthPath: "/query?function=GLOBAL_QUOTE&symbol=IBM", enabled: true, keyHelp: "Alpha Vantage API key.",
  },
  finnhub: {
    ttl: 15, id: "finnhub", label: "Finnhub", hosts: ["finnhub.io"], base: "https://finnhub.io/api/v1",
    auth: "header", keyName: "X-Finnhub-Token", healthPath: "/quote?symbol=AAPL", enabled: true,
    note: "/stock/candle may need a paid plan. Used as quote failover.",
    keyHelp: "Finnhub API key.",
  },
  sec: {
    ttl: 604800, id: "sec", label: "SEC EDGAR", hosts: ["data.sec.gov", "efts.sec.gov", "www.sec.gov"], base: "https://data.sec.gov",
    auth: "none", healthPath: "/submissions/CIK0000320193.json", enabled: true, adapter: "sec",
    note: "Keyless. Needs SEC_USER_AGENT on the server. 10 requests a second limit.",
  },
  abs: {
    ttl: 86400, id: "abs", label: "ABS Data API", hosts: ["data.api.abs.gov.au"], base: "https://data.api.abs.gov.au/rest",
    auth: "none", healthPath: "/dataflow?detail=allstubs", healthRef: "abs:CPI/1.10001.10.50.Q", enabled: true, adapter: "abs",
    note: "Keyless SDMX. The separate ABS Indicator API needs a key and is not used.",
  },
  ust: {
    ttl: 1800, id: "ust", label: "US Treasury daily rates", hosts: ["home.treasury.gov"], base: "https://home.treasury.gov",
    auth: "none", healthPath: "/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/2026/all?type=daily_treasury_yield_curve&field_tdr_date_value=2026&page=&_format=csv", enabled: true, adapter: "ust",
    note: "Keyless. Daily par yield, real yield, bill, long-term and real long-term curves, straight from home.treasury.gov.",
  },
  boe: {
    ttl: 21600, id: "boe", label: "Bank of England IADB", hosts: ["www.bankofengland.co.uk"], base: "https://www.bankofengland.co.uk",
    auth: "none", healthPath: "/boeapps/database/_iadb-fromshowcolumns.asp?csv.x=yes&Datefrom=01/Jan/2026&Dateto=now&SeriesCodes=IUDBEDR&CSVF=TN&UsingCodes=Y&VPD=Y&VFD=N", enabled: true, adapter: "boe",
    note: "Keyless. Statistical Interactive Database CSV.",
  },
  imf: {
    ttl: 86400, id: "imf", label: "IMF Data", hosts: ["api.imf.org"], base: "https://api.imf.org/external",
    auth: "none", healthPath: "/sdmx/2.1/data/IMF.RES,WEO/AUS.PPPEX.A?startPeriod=2026&endPeriod=2026&detail=dataonly", enabled: true, adapter: "imf", accept: "text/csv",
    note: "Keyless. World Economic Outlook and exchange rates from the International Monetary Fund.",
  },
  worldbank: {
    ttl: 86400, id: "worldbank", label: "World Bank", hosts: ["api.worldbank.org"], base: "https://api.worldbank.org/v2",
    auth: "none", healthPath: "/country/AUS?format=json", healthRef: "worldbank:AUS/NY.GDP.MKTP.KD.ZG", enabled: true, adapter: "worldbank",
    note: "Keyless. Yearly figures for every country.",
  },
  bis: {
    ttl: 86400, id: "bis", label: "BIS", hosts: ["stats.bis.org"], base: "https://stats.bis.org/api/v1",
    auth: "none", healthPath: "/data/WS_CBPOL/D.AU?lastNObservations=1&format=csv", healthRef: "bis:WS_TC/Q.AU.H.A.M.770.A", enabled: true, adapter: "bis",
    note: "Keyless. Debt and house prices from the Bank for International Settlements.",
  },
  eurostat: {
    ttl: 43200, id: "eurostat", label: "Eurostat", hosts: ["ec.europa.eu"], base: "https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0",
    auth: "none", healthPath: "/data/une_rt_m?geo=EA21&s_adj=SA&age=TOTAL&sex=T&unit=PC_ACT&lastTimePeriod=1", healthRef: "eurostat:une_rt_m/geo=EA21&s_adj=SA&age=TOTAL&sex=T&unit=PC_ACT", enabled: true, adapter: "eurostat",
    note: "Keyless. Official statistics of the European Union.",
  },
  boc: {
    ttl: 21600, id: "boc", label: "Bank of Canada", hosts: ["www.bankofcanada.ca"], base: "https://www.bankofcanada.ca/valet",
    auth: "none", healthPath: "/observations/V39079/json?recent=1", healthRef: "boc:V39079", enabled: true, adapter: "boc",
    note: "Keyless. Canadian rates, prices and currencies.",
  },
  oecd: {
    ttl: 86400, id: "oecd", label: "OECD", hosts: ["sdmx.oecd.org"], base: "https://sdmx.oecd.org/public/rest",
    auth: "none", healthPath: "/data/OECD.SDD.STES,DSD_STES@DF_CLI,/AUS.M.LI.IX._Z.AA.IX._Z.H?lastNObservations=1", healthRef: "oecd:OECD.SDD.STES,DSD_STES@DF_CLI/AUS.M.LI.IX._Z.AA.IX._Z.H", enabled: true, adapter: "oecd",
    note: "Keyless. The OECD allows 60 downloads an hour.",
  },
  eia: {
    ttl: 21600, id: "eia", label: "US EIA (energy)", hosts: ["api.eia.gov"], base: "https://api.eia.gov/v2",
    auth: "query", keyName: "api_key", healthPath: "/seriesid/PET.RWTC.D?length=1", healthRef: "eia:PET.RWTC.D", enabled: true, adapter: "eia",
    keyUrl: "https://www.eia.gov/opendata/register.php", keyHelp: "Free EIA key, sent to your email after you register.",
  },
  bls: {
    ttl: 43200, id: "bls", label: "US BLS (prices and jobs)", hosts: ["api.bls.gov"], base: "https://api.bls.gov/publicAPI/v2",
    auth: "query", keyName: "registrationkey", healthPath: "/timeseries/data/LNS14000000", healthRef: "bls:LNS14000000", keyOptional: true, enabled: true, adapter: "bls",
    keyUrl: "https://data.bls.gov/registrationEngine/", keyHelp: "Optional. Works without a key up to a small shared daily limit.",
  },
  bea: {
    ttl: 43200, id: "bea", label: "US BEA (GDP and spending)", hosts: ["apps.bea.gov"], base: "https://apps.bea.gov/api",
    auth: "query", keyName: "UserID", healthPath: "/data?method=GetDatasetList&ResultFormat=JSON", healthRef: "bea:T10106/Q/A191RX", enabled: true, adapter: "bea",
    keyUrl: "https://apps.bea.gov/API/signup/", keyHelp: "Free BEA key, sent to your email after you register.",
  },
  cftc: {
    ttl: 21600, id: "cftc", label: "CFTC futures positioning", hosts: ["publicreporting.cftc.gov"], base: "https://publicreporting.cftc.gov/resource",
    auth: "none", healthPath: "/gpe5-46if.json?$limit=1", enabled: true,
    note: "Keyless. Commitments of Traders reports from the US Commodity Futures Trading Commission.",
  },
  eodhd: {
    ttl: 0, id: "eodhd", label: "EODHD", hosts: ["eodhd.com"], base: "https://eodhd.com/api",
    auth: "query", keyName: "api_token", healthPath: "/eod/IBM.US?fmt=json&order=d", enabled: true,
    note: "Free plan only: 20 calls a day, 1 year of end of day history. The health check spends one call.",
    keyHelp: "EODHD API token from the free plan.",
  },
  openfigi: {
    ttl: 0, id: "openfigi", label: "OpenFIGI", hosts: ["api.openfigi.com"], base: "https://api.openfigi.com",
    auth: "header", keyName: "X-OPENFIGI-APIKEY", healthPath: "/schema", keyOptional: true, enabled: true, postPaths: ["/v3/mapping"],
    note: "Free. Works without a key at a lower rate limit (25 requests a minute, 10 jobs per request). A free key raises it.",
    keyHelp: "Optional OpenFIGI API key.",
  },
  finimpulse: {
    ttl: 0, id: "finimpulse", label: "FinImpulse", hosts: ["api.finimpulse.com"], base: "https://api.finimpulse.com",
    auth: "header", keyName: "Authorization", keyPrefix: "Bearer ", healthPath: "/v1/market-price/IBM", enabled: true,
    postPaths: ["/v1/histories", "/v1/summary"],
    note: "Free plan only: 500 requests a month, daily history limited to 1 year. Used as a verification source, never paid tiers.",
    keyHelp: "FinImpulse API token (Bearer) from the free plan. The sandbox token returns dummy data.",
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
