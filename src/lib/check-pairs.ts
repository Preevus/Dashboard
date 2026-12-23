// Cross-check pairs. Each names two publishers of the same quantity. Safe to import in the browser.
// FRED IDs were confirmed to exist and be fresh through the FRED connector on 2026-12-21 and 2026-12-23 AEST.
import { PROVIDERS } from "./providers";
import type { Origin, Tolerance } from "./verify";

/** inverse: the second source quotes the pair the other way up, so its values are turned over first. */
export interface Pair { a: string; b: string; tol: Tolerance; origin: Origin; monthly?: boolean; yoy?: boolean; inverse?: boolean; note: string }

export const PAIRS: Pair[] = [
  {
    a: "rba:F1/FIRMMCRTD", b: "fred:IRSTCI01AUM156N", tol: { abs: 0.3 }, origin: "shared", monthly: true,
    note: "RBA cash rate against the OECD monthly call money rate for Australia (via FRED). Compared as monthly means. Different measures (target versus market rate), so a small gap is expected.",
  },
  {
    a: "rba:F11.1/FXRUSD", b: "fred:DEXUSAL", tol: { rel: 0.005 }, origin: "independent",
    note: "RBA AUD/USD against the Federal Reserve H.10 AUD/USD (via FRED). Fixing times differ, so 0.5% is allowed.",
  },
  {
    a: "ecb:EXR/D.USD.EUR.SP00.A", b: "fred:DEXUSEU", tol: { rel: 0.005 }, origin: "independent",
    note: "ECB EUR/USD reference rate against the Federal Reserve H.10 EUR/USD (via FRED). Fixing times differ, so 0.5% is allowed.",
  },
  {
    a: "ust:nominal/10_yr", b: "fred:DGS10", tol: { abs: 0.02 }, origin: "shared",
    note: "Treasury daily par yield curve (home.treasury.gov) against FRED DGS10 (Federal Reserve H.15). Both trace back to Treasury, so this catches transcription and transport errors, not a revision at the source.",
  },
  {
    a: "ust:nominal/2_yr", b: "fred:DGS2", tol: { abs: 0.02 }, origin: "shared",
    note: "Treasury daily par yield curve against FRED DGS2 (Federal Reserve H.15). Both trace back to Treasury.",
  },
  {
    a: "ust:nominal/3_mo", b: "fred:DGS3MO", tol: { abs: 0.02 }, origin: "shared",
    note: "Treasury daily par yield curve against FRED DGS3MO (Federal Reserve H.15). Both trace back to Treasury.",
  },
  {
    a: "ust:real/10_yr", b: "fred:DFII10", tol: { abs: 0.02 }, origin: "shared",
    note: "Treasury daily real yield curve against FRED DFII10 (Federal Reserve H.15). Both trace back to Treasury.",
  },
  {
    a: "boe:XUDLUSS", b: "fred:DEXUSUK", tol: { rel: 0.005 }, origin: "independent",
    note: "Bank of England spot USD per GBP against the Federal Reserve H.10 rate (via FRED). Fixing times differ, so 0.5% is allowed.",
  },
  {
    a: "ecb:HICP/M.U2.N.000000.4D0.INX", b: "fred:CP0000EZCCM086NEST", tol: { abs: 0.2 }, origin: "shared", yoy: true,
    note: "Euro area HICP from the ECB Data Portal against Eurostat HICP for the changing euro area membership (via FRED), compared as year on year %. Index bases differ and the country set changed over time, so a difference of 0.2% is allowed.",
  },
  {
    a: "bls:CUSR0000SA0", b: "fred:CPIAUCSL", tol: { rel: 0.001 }, origin: "shared",
    note: "Both come from the US Bureau of Labor Statistics, one directly and one through FRED, so this catches copying errors and late updates.",
  },
  {
    a: "bls:CUSR0000SA0L1E", b: "fred:CPILFESL", tol: { rel: 0.001 }, origin: "shared",
    note: "Both come from the US Bureau of Labor Statistics, one directly and one through FRED, so this catches copying errors and late updates.",
  },
  {
    a: "bls:LNS14000000", b: "fred:UNRATE", tol: { abs: 0.05 }, origin: "shared",
    note: "Both come from the US Bureau of Labor Statistics, one directly and one through FRED, so this catches copying errors and late updates.",
  },
  {
    a: "bls:CES0000000001", b: "fred:PAYEMS", tol: { rel: 0.001 }, origin: "shared",
    note: "Both come from the US Bureau of Labor Statistics, one directly and one through FRED, so this catches copying errors and late updates.",
  },
  {
    a: "bls:CES0500000003", b: "fred:CES0500000003", tol: { rel: 0.001 }, origin: "shared",
    note: "Both come from the US Bureau of Labor Statistics, one directly and one through FRED, so this catches copying errors and late updates.",
  },
  {
    a: "bls:JTS000000000000000JOL", b: "fred:JTSJOL", tol: { rel: 0.001 }, origin: "shared",
    note: "Both come from the US Bureau of Labor Statistics, one directly and one through FRED, so this catches copying errors and late updates.",
  },
  {
    a: "bea:T10106/Q/A191RX", b: "fred:GDPC1", tol: { rel: 0.001 }, origin: "shared",
    note: "Both come from the US Bureau of Economic Analysis, one directly and one through FRED, so this catches copying errors and late updates.",
  },
  {
    a: "bea:T10101/Q/A191RL", b: "fred:A191RL1Q225SBEA", tol: { abs: 0.05 }, origin: "shared",
    note: "Both come from the US Bureau of Economic Analysis, one directly and one through FRED, so this catches copying errors and late updates.",
  },
  {
    a: "bea:T20805/M/DPCERC", b: "fred:PCE", tol: { rel: 0.001 }, origin: "shared",
    note: "Both come from the US Bureau of Economic Analysis, one directly and one through FRED, so this catches copying errors and late updates.",
  },
  {
    a: "bea:T20806/M/DPCERX", b: "fred:PCEC96", tol: { rel: 0.001 }, origin: "shared",
    note: "Both come from the US Bureau of Economic Analysis, one directly and one through FRED, so this catches copying errors and late updates.",
  },
  {
    a: "bea:T20804/M/DPCERG", b: "fred:PCEPI", tol: { rel: 0.001 }, origin: "shared",
    note: "Both come from the US Bureau of Economic Analysis, one directly and one through FRED, so this catches copying errors and late updates.",
  },
  {
    a: "bea:T20804/M/DPCCRG", b: "fred:PCEPILFE", tol: { rel: 0.001 }, origin: "shared",
    note: "Both come from the US Bureau of Economic Analysis, one directly and one through FRED, so this catches copying errors and late updates.",
  },
  {
    a: "bea:T20600/M/A072RC", b: "fred:PSAVERT", tol: { abs: 0.05 }, origin: "shared",
    note: "Both come from the US Bureau of Economic Analysis, one directly and one through FRED, so this catches copying errors and late updates.",
  },
  {
    a: "eia:PET.RWTC.D", b: "fred:DCOILWTICO", tol: { rel: 0.001 }, origin: "shared",
    note: "Both come from the US Energy Information Administration, one directly and one through FRED, so this catches copying errors and late updates.",
  },
  {
    a: "eia:PET.RBRTE.D", b: "fred:DCOILBRENTEU", tol: { rel: 0.001 }, origin: "shared",
    note: "Both come from the US Energy Information Administration, one directly and one through FRED, so this catches copying errors and late updates.",
  },
  {
    a: "eia:NG.RNGWHHD.D", b: "fred:DHHNGSP", tol: { rel: 0.001 }, origin: "shared",
    note: "Both come from the US Energy Information Administration, one directly and one through FRED, so this catches copying errors and late updates.",
  },
  {
    a: "eia:PET.EMM_EPMR_PTE_NUS_DPG.W", b: "fred:GASREGW", tol: { rel: 0.001 }, origin: "shared",
    note: "Both come from the US Energy Information Administration, one directly and one through FRED, so this catches copying errors and late updates.",
  },
  {
    a: "bis:WS_TC/Q.AU.H.A.M.770.A", b: "fred:QAUHAM770A", tol: { abs: 0.2 }, origin: "shared",
    note: "Both come from the Bank for International Settlements, one directly and one through FRED, so this catches copying errors and late updates.",
  },
  {
    a: "bis:WS_TC/Q.US.H.A.M.770.A", b: "fred:QUSHAM770A", tol: { abs: 0.2 }, origin: "shared",
    note: "Both come from the Bank for International Settlements, one directly and one through FRED, so this catches copying errors and late updates.",
  },
  {
    a: "bis:WS_SPP/Q.AU.R.628", b: "fred:QAUR628BIS", tol: { rel: 0.002 }, origin: "shared",
    note: "Both come from the Bank for International Settlements, one directly and one through FRED, so this catches copying errors and late updates.",
  },
  {
    a: "bis:WS_SPP/Q.US.R.628", b: "fred:QUSR628BIS", tol: { rel: 0.002 }, origin: "shared",
    note: "Both come from the Bank for International Settlements, one directly and one through FRED, so this catches copying errors and late updates.",
  },
  {
    a: "boc:FXAUDCAD", b: "rba:F11.1/FXRCD", tol: { rel: 0.005 }, origin: "independent",
    note: "Bank of Canada rate against the RBA rate for the same currencies. They are set at different times of day, so 0.5% is allowed.",
  },
  {
    a: "boc:FXCADUSD", b: "fred:DEXCAUS", tol: { rel: 0.005 }, origin: "independent", inverse: true,
    note: "Bank of Canada rate against the Federal Reserve H.10 rate (via FRED), turned over so both read US dollars per Canadian dollar. Fixing times differ, so 0.5% is allowed.",
  },
  {
    a: "boc:V41690973", b: "oecd:OECD.SDD.TPS,DSD_PRICES@DF_PRICES_ALL/CAN.M.N.CPI.IX._T.N._Z", tol: { abs: 0.1 }, origin: "shared", yoy: true,
    note: "Canadian consumer prices from the Bank of Canada against the OECD, compared as yearly change. Both start from Statistics Canada.",
  },
  {
    a: "eurostat:une_rt_m/geo=EA21&s_adj=SA&age=TOTAL&sex=T&unit=PC_ACT", b: "oecd:OECD.SDD.TPS,DSD_LFS@DF_IALFS_INDIC/EA.UNE_LF_M.PT_LF_SUB._Z.Y._T.Y_GE15._Z.M", tol: { abs: 0.15 }, origin: "shared",
    note: "Eurostat against the OECD. The countries counted in the euro area have changed over time, so 0.15 is allowed.",
  },
  {
    a: "oecd:OECD.SDD.TPS,DSD_LFS@DF_IALFS_INDIC/AUS.UNE_LF_M.PT_LF_SUB._Z.Y._T.Y_GE15._Z.M", b: "rba:H5/GLFSURSA", tol: { abs: 0.1 }, origin: "shared", monthly: true,
    note: "OECD against the RBA table of ABS labour force figures. The RBA rounds to one decimal place.",
  },
  {
    a: "worldbank:USA/NY.GDP.MKTP.KD.ZG", b: "imf:WEO/USA.NGDP_RPCH.A", tol: { abs: 0.3 }, origin: "shared",
    note: "World Bank against the IMF. They update at different times of year, so 0.3 is allowed.",
  },
  {
    a: "worldbank:CHN/NY.GDP.MKTP.KD.ZG", b: "imf:WEO/CHN.NGDP_RPCH.A", tol: { abs: 0.3 }, origin: "shared",
    note: "World Bank against the IMF. They update at different times of year, so 0.3 is allowed.",
  },
];

const norm = (r: string) => r.trim().toLowerCase();

export function findPair(ref: string): { pair: Pair; other: string } | null {
  const r = norm(ref);
  for (const p of PAIRS) {
    if (norm(p.a) === r) return { pair: p, other: p.b };
    if (norm(p.b) === r) return { pair: p, other: p.a };
  }
  return null;
}

/** Each source gets only its own key, in its own header, and only the sources this check will ask. */
export function keyHeaders(ref: string, keys: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const r of [ref, findPair(ref)?.other]) {
    const id = r?.split(":")[0].trim().toLowerCase() ?? "";
    if (Object.hasOwn(PROVIDERS, id) && PROVIDERS[id].auth !== "none" && keys[id]) out[`x-key-${id}`] = keys[id];
  }
  return out;
}
/** The source whose key is needed before this series will load, or null when it loads as it is. */
export function missingKey(ref: string, keys: Record<string, string>): string | null {
  const id = ref.split(":")[0].toLowerCase(), p = Object.hasOwn(PROVIDERS, id) ? PROVIDERS[id] : undefined;
  return p && p.auth !== "none" && !p.keyOptional && !keys[id] ? p.label.replace(/ \(.*\)$/, "") : null;
}
