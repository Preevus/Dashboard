/** Plain names for the series the site offers, shared by Home, Macro and Compare. */
import type { Obs } from "./consumer";
import type { Measure } from "./transform";

/** rate: a rise makes borrowing dearer. fx: a rise is a stronger first currency. price: an index, read through its yearly change. plain: neither good nor bad news. bad and good say how a rise reads. */
export type Kind = "rate" | "fx" | "price" | "good" | "bad" | "plain";
export interface Item { label: string; ref: string; source: string; unit: string; digits: number; kind: Kind }
const item = (label: string, ref: string, source: string, kind: Kind, unit = "%", digits = 2): Item => ({ label, ref, source, unit, digits, kind });

export const CATALOG: { title: string; colour: string; items: Item[] }[] = [
  { title: "Rates", colour: "#0050c8", items: [
    item("RBA cash rate", "rba:F1/FIRMMCRTD", "RBA", "rate"),
    item("US federal funds rate", "fred:DFF", "FRED", "rate"),
    item("Bank of England Bank Rate", "boe:IUDBEDR", "Bank of England", "rate"),
    item("US 10 year yield", "ust:nominal/10_yr", "US Treasury", "rate"),
    item("US 2 year yield", "ust:nominal/2_yr", "US Treasury", "rate"),
    item("US 10 year yield after inflation", "ust:real/10_yr", "US Treasury", "rate"),
    item("US 10 year yield (FRED copy)", "fred:DGS10", "FRED", "rate"),
    item("US 2 year yield (FRED copy)", "fred:DGS2", "FRED", "rate"),
  ] },
  { title: "Inflation", colour: "#b83c08", items: [
    item("US consumer prices (CPI)", "fred:CPIAUCSL", "FRED", "price", "index", 1),
    item("US PCE prices", "fred:PCEPI", "FRED", "price", "index", 1),
    item("US PCE prices without food and energy", "fred:PCEPILFE", "FRED", "price", "index", 1),
    item("Euro area consumer prices", "ecb:HICP/M.U2.N.000000.4D0.INX", "ECB", "price", "index", 1),
    item("Australian consumer prices", "abs:CPI/1.10001.10.50.Q", "ABS", "price", "index", 1),
  ] },
  { title: "Growth and jobs", colour: "#04703f", items: [
    item("US real GDP", "fred:GDPC1", "FRED", "good", "USD billion", 0),
    item("US household spending", "fred:PCE", "FRED", "good", "USD billion", 0),
    item("US household spending after inflation", "fred:PCEC96", "FRED", "good", "USD billion", 0),
    item("US unemployment rate", "fred:UNRATE", "FRED", "bad", "%", 1),
  ] },
  { title: "US figures straight from the source", colour: "#8a1c4a", items: [
    item("US consumer prices (BLS)", "bls:CUSR0000SA0", "BLS", "price", "index", 1),
    item("US consumer prices without food and energy (BLS)", "bls:CUSR0000SA0L1E", "BLS", "price", "index", 1),
    item("US unemployment rate (BLS)", "bls:LNS14000000", "BLS", "bad", "%", 1),
    item("US jobs (BLS)", "bls:CES0000000001", "BLS", "good", "thousand", 0),
    item("US average hourly pay (BLS)", "bls:CES0500000003", "BLS", "good", "USD"),
    item("US job openings (BLS)", "bls:JTS000000000000000JOL", "BLS", "good", "thousand", 0),
    item("US real GDP (BEA)", "bea:T10106/Q/A191RX", "BEA", "good", "USD billion", 0),
    item("US GDP growth, yearly pace (BEA)", "bea:T10101/Q/A191RL", "BEA", "good", "%", 1),
    item("US household spending (BEA)", "bea:T20805/M/DPCERC", "BEA", "good", "USD billion", 0),
    item("US PCE prices (BEA)", "bea:T20804/M/DPCERG", "BEA", "price", "index", 1),
    item("US PCE prices without food and energy (BEA)", "bea:T20804/M/DPCCRG", "BEA", "price", "index", 1),
    item("US household saving rate (BEA)", "bea:T20600/M/A072RC", "BEA", "good", "%", 1),
  ] },
  { title: "Energy prices", colour: "#7a4b00", items: [
    item("US oil price (WTI)", "eia:PET.RWTC.D", "EIA", "plain", "USD a barrel"),
    item("World oil price (Brent)", "eia:PET.RBRTE.D", "EIA", "plain", "USD a barrel"),
    item("US petrol price", "eia:PET.EMM_EPMR_PTE_NUS_DPG.W", "EIA", "plain", "USD a gallon"),
    item("US natural gas price", "eia:NG.RNGWHHD.D", "EIA", "plain", "USD per million BTU"),
  ] },
  { title: "Early signs and jobs (OECD)", colour: "#1d6a5b", items: [
    item("Australian leading indicator (100 is normal)", "oecd:OECD.SDD.STES,DSD_STES@DF_CLI/AUS.M.LI.IX._Z.AA.IX._Z.H", "OECD", "good", "", 1),
    item("US leading indicator (100 is normal)", "oecd:OECD.SDD.STES,DSD_STES@DF_CLI/USA.M.LI.IX._Z.AA.IX._Z.H", "OECD", "good", "", 1),
    item("Chinese leading indicator (100 is normal)", "oecd:OECD.SDD.STES,DSD_STES@DF_CLI/CHN.M.LI.IX._Z.AA.IX._Z.H", "OECD", "good", "", 1),
    item("Australian consumer confidence (100 is normal)", "oecd:OECD.SDD.STES,DSD_STES@DF_CLI/AUS.M.CCICP.IX._Z.AA.IX._Z.H", "OECD", "good", "", 1),
    item("US consumer confidence (100 is normal)", "oecd:OECD.SDD.STES,DSD_STES@DF_CLI/USA.M.CCICP.IX._Z.AA.IX._Z.H", "OECD", "good", "", 1),
    item("Australian inflation, monthly (OECD)", "oecd:OECD.SDD.TPS,DSD_PRICES@DF_PRICES_ALL/AUS.M.N.CPI.PA._T.N.GY", "OECD", "bad", "%", 1),
    item("Australian unemployment rate (OECD)", "oecd:OECD.SDD.TPS,DSD_LFS@DF_IALFS_INDIC/AUS.UNE_LF_M.PT_LF_SUB._Z.Y._T.Y_GE15._Z.M", "OECD", "bad", "%", 1),
  ] },
  { title: "Homes and household debt", colour: "#5a3d9a", items: [
    item("Australian house prices (OECD)", "oecd:OECD.ECO.MPD,DSD_AN_HOUSE_PRICES@DF_HOUSE_PRICES/AUS.Q.HPI.IX", "OECD", "plain", "index", 1),
    item("Australian household debt, share of GDP (BIS)", "bis:WS_TC/Q.AU.H.A.M.770.A", "BIS", "bad", "%", 1),
    item("US household debt, share of GDP (BIS)", "bis:WS_TC/Q.US.H.A.M.770.A", "BIS", "bad", "%", 1),
    item("Australian house prices after inflation (BIS)", "bis:WS_SPP/Q.AU.R.628", "BIS", "plain", "index", 1),
    item("US house prices after inflation (BIS)", "bis:WS_SPP/Q.US.R.628", "BIS", "plain", "index", 1),
  ] },
  { title: "Europe and Canada", colour: "#0a5f8f", items: [
    item("Euro area unemployment rate", "eurostat:une_rt_m/geo=EA21&s_adj=SA&age=TOTAL&sex=T&unit=PC_ACT", "Eurostat", "bad", "%", 1),
    item("Euro area growth over the year", "eurostat:namq_10_gdp/geo=EA21&s_adj=SCA&unit=CLV_PCH_SM&na_item=B1GQ", "Eurostat", "good", "%", 1),
    item("Euro area consumer confidence (0 is balanced)", "eurostat:ei_bsco_m/geo=EA21&indic=BS-CSMCI&s_adj=SA&unit=BAL", "Eurostat", "good", "", 1),
    item("Euro area house prices", "eurostat:prc_hpi_q/geo=EA21&purchase=TOTAL&unit=I15_Q", "Eurostat", "plain", "index", 1),
    item("Bank of Canada policy rate", "boc:V39079", "Bank of Canada", "rate"),
    item("Canadian 10 year yield", "boc:BD.CDN.10YR.DQ.YLD", "Bank of Canada", "rate"),
    item("Canadian consumer prices", "boc:V41690973", "Bank of Canada", "price", "index", 1),
  ] },
  { title: "World yearly figures (World Bank)", colour: "#2f5d1e", items: [
    item("World growth", "worldbank:WLD/NY.GDP.MKTP.KD.ZG", "World Bank", "good", "%"),
    item("Chinese growth", "worldbank:CHN/NY.GDP.MKTP.KD.ZG", "World Bank", "good", "%"),
    item("US growth (World Bank)", "worldbank:USA/NY.GDP.MKTP.KD.ZG", "World Bank", "good", "%"),
    item("Australian growth, years to June", "worldbank:AUS/NY.GDP.MKTP.KD.ZG", "World Bank", "good", "%"),
    item("World inflation", "worldbank:WLD/FP.CPI.TOTL.ZG", "World Bank", "bad", "%"),
    item("Australian population growth", "worldbank:AUS/SP.POP.GROW", "World Bank", "plain", "%"),
  ] },
  { title: "IMF yearly estimates", colour: "#0b6b7a", items: [
    item("Australian growth (IMF)", "imf:WEO/AUS.NGDP_RPCH.A", "IMF", "good", "%"),
    item("US growth (IMF)", "imf:WEO/USA.NGDP_RPCH.A", "IMF", "good", "%"),
    item("Australian inflation (IMF)", "imf:WEO/AUS.PCPIPCH.A", "IMF", "bad", "%"),
    item("US inflation (IMF)", "imf:WEO/USA.PCPIPCH.A", "IMF", "bad", "%"),
    item("Australian government debt, share of GDP (IMF)", "imf:WEO/AUS.GGXWDG_NGDP.A", "IMF", "bad", "%"),
    item("US government debt, share of GDP (IMF)", "imf:WEO/USA.GGXWDG_NGDP.A", "IMF", "bad", "%"),
  ] },
  { title: "Currencies", colour: "#7b2cbf", items: [
    item("Australian dollar in US dollars", "rba:F11.1/FXRUSD", "RBA", "fx", "USD", 4),
    item("British pound in US dollars", "boe:XUDLUSS", "Bank of England", "fx", "USD", 4),
    item("Euro in US dollars", "ecb:EXR/D.USD.EUR.SP00.A", "ECB", "fx", "USD", 4),
    item("Australian dollar in Canadian dollars", "boc:FXAUDCAD", "Bank of Canada", "fx", "CAD", 4),
    item("Canadian dollar in US dollars", "boc:FXCADUSD", "Bank of Canada", "fx", "USD", 4),
  ] },
];
const ALL = CATALOG.flatMap((g) => g.items);
export const findItem = (ref: string): Item | undefined => ALL.find((i) => i.ref === ref);
/** The name to show for a series: ours where we have one, otherwise the source's title. */
export const nameFor = (ref: string, title?: string): string => findItem(ref)?.label ?? title ?? ref;
/** Prices and output are read through their yearly change. Rates and currencies are read as they are. */
export const startMeasure = (ref: string): Measure => { const i = findItem(ref); return i && i.unit && i.unit !== "%" && (["price", "good"].includes(i.kind) || i.unit === "index") ? "yoy" : "level"; };
export const macroLink = (ref: string) => `/macro?ref=${encodeURIComponent(ref)}`;

/** A number with thousands separators. A tiny negative rounds to 0, never to -0. */
export function num(n: number, digits = 2): string {
  const r = Number(n.toFixed(digits)) || 0;
  return r.toLocaleString("en-AU", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}
/** The size of a move in a percentage, in basis points. Levels stay in %: 3.60% to 4.85% is up 125 basis points. */
export const basisPoints = (change: number) => { const n = num(Math.abs(change) * 100, 0); return `${n} basis point${n === "1" ? "" : "s"}`; };
export const withUnit = (n: number, unit: string, digits = 2) => (unit === "%" ? `${num(n, digits)}%` : unit ? `${num(n, digits)} ${unit}` : num(n, digits));

const DAY = 86_400_000;
/** The value `months` before the last one: the latest observation on or before that date, within `slack` days of it. Null when the series has a gap there. */
export function monthsAgo(points: Obs[], months: number, slack = 45): Obs | null {
  const end = points.at(-1);
  if (!end) return null;
  const [y, m, d] = end.date.split("-").map(Number), at = y * 12 + (m - 1) - months;
  const last = new Date(Date.UTC(Math.floor(at / 12), (at % 12) + 1, 0)).getUTCDate();
  const want = `${Math.floor(at / 12)}-${String((at % 12) + 1).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
  const hit = points.findLast((p) => p.date <= want);
  return hit && (Date.parse(want) - Date.parse(hit.date)) / DAY <= slack ? hit : null;
}

/** When a policy rate last moved, and by how much. Null when it never moved in the history held. */
export function lastMove(points: Obs[]): { date: string; by: number } | null {
  for (let i = points.length - 1; i > 0; i--) if (Math.abs(points[i].value - points[i - 1].value) >= 0.005) return { date: points[i].date, by: points[i].value - points[i - 1].value };
  return null;
}

export type Read = "better" | "worse" | "steady";
/** Whether a change is good or bad news. A rise in a rate is red because borrowing costs more and existing bonds lose value. */
export function readChange(kind: Kind | undefined, change: number, digits = 2): Read {
  const r = Number(change.toFixed(digits));
  if (!r || !kind || kind === "plain") return "steady";
  return (r > 0) === (kind === "fx" || kind === "good") ? "better" : "worse";
}
export const upDown = (change: number, text: string, digits = 2) => { const r = Number(change.toFixed(digits)); return r > 0 ? `Up ${text}` : r < 0 ? `Down ${text}` : "No change"; };
