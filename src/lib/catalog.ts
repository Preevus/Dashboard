/** Plain names for the series the site offers, shared by Home, Macro and Compare. */
import type { Obs } from "./consumer";
import type { Measure } from "./transform";

/** rate: a rise makes borrowing dearer. fx: a rise is a stronger first currency. price: an index, read through its yearly change. bad and good say how a rise reads. */
export type Kind = "rate" | "fx" | "price" | "good" | "bad";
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
  { title: "IMF yearly estimates", colour: "#0b6b7a", items: [
    item("Australian growth (IMF)", "imf:WEO/AUS.NGDP_RPCH.A", "IMF", "good", "%", 1),
    item("US growth (IMF)", "imf:WEO/USA.NGDP_RPCH.A", "IMF", "good", "%", 1),
    item("Australian inflation (IMF)", "imf:WEO/AUS.PCPIPCH.A", "IMF", "bad", "%", 1),
    item("US inflation (IMF)", "imf:WEO/USA.PCPIPCH.A", "IMF", "bad", "%", 1),
    item("Australian government debt, share of GDP (IMF)", "imf:WEO/AUS.GGXWDG_NGDP.A", "IMF", "bad", "%", 1),
    item("US government debt, share of GDP (IMF)", "imf:WEO/USA.GGXWDG_NGDP.A", "IMF", "bad", "%", 1),
  ] },
  { title: "Currencies", colour: "#7b2cbf", items: [
    item("Australian dollar in US dollars", "rba:F11.1/FXRUSD", "RBA", "fx", "USD", 4),
    item("British pound in US dollars", "boe:XUDLUSS", "Bank of England", "fx", "USD", 4),
    item("Euro in US dollars", "ecb:EXR/D.USD.EUR.SP00.A", "ECB", "fx", "USD", 4),
  ] },
];
const ALL = CATALOG.flatMap((g) => g.items);
export const findItem = (ref: string): Item | undefined => ALL.find((i) => i.ref === ref);
/** The name to show for a series: ours where we have one, otherwise the source's title. */
export const nameFor = (ref: string, title?: string): string => findItem(ref)?.label ?? title ?? ref;
/** Prices and output are read through their yearly change. Rates and currencies are read as they are. */
export const startMeasure = (ref: string): Measure => { const i = findItem(ref); return i && ["price", "good"].includes(i.kind) && i.unit !== "%" ? "yoy" : "level"; };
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
  if (!r || !kind) return "steady";
  return (r > 0) === (kind === "fx" || kind === "good") ? "better" : "worse";
}
export const upDown = (change: number, text: string, digits = 2) => { const r = Number(change.toFixed(digits)); return r > 0 ? `Up ${text}` : r < 0 ? `Down ${text}` : "No change"; };
