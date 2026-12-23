/** US economy measures from FRED, in the groups the Economy page shows, and simple recession signals. */
import type { Obs } from "./consumer";
import { std } from "./analytics";
import { follow, type Progress } from "./progress";
import { basisPoints, num, withUnit } from "./catalog";
import { earlier, type Back, type Move } from "./consumer-story";
import { fredObservations } from "./fred-client";
import { applyMeasure } from "./transform";

type Freq = "D" | "W" | "M" | "Q";
export interface Measure {
  id: string; label: string; unit: string; freq: Freq;
  /** Show year on year growth in place of the level. */
  yoy?: boolean;
  /** Divide the published number by this, for example to turn units into thousands. */
  scale?: number;
  /** Changes are shown in the measure's own unit, because a percentage of a rate or a net flow misleads. */
  points?: boolean;
}

const growth = (id: string, label: string, freq: Freq = "M"): Measure => ({ id, label, unit: "% a year", freq, yoy: true, points: true });
const rate = (id: string, label: string, freq: Freq = "M", unit = "%"): Measure => ({ id, label, unit, freq, points: true });
/** The gap between two rates, turned from % into basis points. */
const gap = (id: string, label: string): Measure => ({ id, label, unit: "basis points", freq: "D", points: true, scale: 0.01 });
const level = (id: string, label: string, unit: string, freq: Freq = "M", scale = 1): Measure => ({ id, label, unit, freq, scale });

export const GROUPS: { name: string; note: string; items: Measure[] }[] = [
  { name: "Inflation", note: "How fast prices are rising. The Federal Reserve's 2% goal is for PCE inflation.", items: [
    growth("CPIAUCSL", "Consumer prices"), growth("CPILFESL", "Consumer prices without food and energy"), growth("PCEPI", "PCE prices"), growth("PCEPILFE", "PCE prices without food and energy"),
    growth("CUSR0000SEHA", "Rent"), growth("CUSR0000SEHC", "Owners' equivalent rent"), growth("PPIACO", "Producer prices, all commodities"),
    rate("T10YIE", "Inflation expected by bond markets, 10 years", "D"), rate("MICH", "Inflation expected by households, next year"),
  ] },
  { name: "Housing", note: "Sales, starts and permits are yearly paces, adjusted for the season.", items: [
    rate("MORTGAGE30US", "30 year mortgage rate", "W"), rate("MORTGAGE15US", "15 year mortgage rate", "W"),
    growth("CSUSHPISA", "Case-Shiller national home prices"), growth("USSTHPI", "FHFA home prices", "Q"),
    level("HOUST", "Homes started", "thousand"), level("HOUST5F", "Homes started in buildings of 5 or more", "thousand"),
    level("PERMIT", "Building permits", "thousand"), level("PERMIT5", "Building permits in buildings of 5 or more", "thousand"),
    level("EXHOSLUSM495S", "Existing homes sold", "thousand", "M", 1000), level("HSN1F", "New homes sold", "thousand"), rate("MSACSR", "Supply of new homes", "M", "months"),
    rate("RRVRUSQ156N", "Rental vacancy rate", "Q"), rate("RHVRUSQ156N", "Homeowner vacancy rate", "Q"), rate("RHORUSQ156N", "Homeownership rate", "Q"),
  ] },
  { name: "Jobs", note: "The labour market.", items: [
    rate("UNRATE", "Unemployment rate"), level("PAYEMS", "Payroll jobs", "million", "M", 1000), level("IC4WSA", "New jobless claims, 4 week average", "thousand", "W", 1000),
    level("JTSJOL", "Job openings", "million", "M", 1000), rate("JTSQUR", "Quits rate"), level("TEMPHELPS", "Temporary help jobs", "thousand"), rate("CIVPART", "Participation rate"), growth("CES0500000003", "Average hourly earnings"),
  ] },
  { name: "Growth and industry", note: "Output, orders and profits.", items: [
    growth("GDPC1", "Real GDP", "Q"), growth("CP", "Company profits after tax", "Q"), growth("INDPRO", "Industrial production"), growth("IPMAN", "Manufacturing production"),
    rate("TCU", "Capacity in use, all industry"), rate("MCUMFN", "Capacity in use, manufacturing"), growth("DGORDER", "Durable goods orders"), level("MANEMP", "Manufacturing jobs", "million", "M", 1000), rate("AWHMAN", "Manufacturing work week", "M", "hours"),
  ] },
  { name: "Rates and the Fed", note: "Interest rates, the Federal Reserve's balance sheet and foreign demand for US government debt.", items: [
    rate("DFF", "Federal funds rate", "D"), rate("DGS3MO", "Treasury 3 month", "D"), rate("DGS2", "Treasury 2 year", "D"), rate("DGS10", "Treasury 10 year", "D"), rate("DGS30", "Treasury 30 year", "D"), rate("DFII10", "Treasury 10 year after inflation", "D"),
    gap("T10Y2Y", "10 year less 2 year"), gap("T10Y3M", "10 year less 3 month"), level("WALCL", "Federal Reserve total assets", "USD trillion", "W", 1e6),
    level("FDHBFIN", "Federal debt held by foreigners", "USD trillion", "Q", 1000), { ...level("FORTREASNET99996", "Foreign net purchases of Treasuries", "USD billion", "M", 1000), points: true },
  ] },
  { name: "Households and debt", note: "Income, saving and late payments. Consumer health scores these and more.", items: [
    growth("RPI", "Real personal income"), growth("RRSFS", "Real retail sales"), rate("PSAVERT", "Personal saving rate"), growth("REVOLSL", "Revolving credit"), rate("TDSP", "Household debt payments, share of income", "Q"),
    rate("DRCCLACBS", "Credit card loans past due", "Q"), rate("DRSFRMACBS", "Home loans past due", "Q"), rate("DRCRELEXFACBS", "Commercial property loans past due", "Q"),
  ] },
];

export interface Row { m: Measure; value: number; date: string; previous: number | null; change: number | null; history: Obs[] }

const back = (date: string) => `${Number(date.slice(0, 4)) - 1}${date.slice(4)}`;

/** The value a year before the last one. Monthly and quarterly data need the exact period, daily and weekly the last value within 10 days. */
function yearAgo(s: Obs[], freq: Freq): number | null {
  const want = back(s[s.length - 1].date), hit = s.findLast((p) => p.date <= want);
  if (!hit) return null;
  const gap = (Date.parse(want) - Date.parse(hit.date)) / 86400000;
  return gap <= (freq === "D" || freq === "W" ? 10 : 0) ? hit.value : null;
}

export function row(m: Measure, raw: Obs[]): Row {
  const s = (m.yoy ? applyMeasure(raw, "yoy", m.freq) : raw).map((p) => ({ date: p.date, value: p.value / (m.scale ?? 1) })), last = s.at(-1);
  if (!last) throw new RangeError("too little history.");
  const year = yearAgo(s, m.freq);
  return { m, value: last.value, date: last.date, previous: s.at(-2)?.value ?? null, change: year === null ? null : m.points ? last.value - year : year > 0 ? 100 * (last.value / year - 1) : null, history: s };
}

export interface Signal { id: string; label: string; line: string; freq: Freq; measure: "level" | "yoy" | "step"; warn: (v: number) => boolean; unit: string }
const below = (id: string, label: string, freq: Freq = "M", measure: Signal["measure"] = "yoy", line = "Lower than a year earlier", unit = "%"): Signal => ({ id, label, line, freq, measure, unit, warn: (v) => v < 0 });

/**
 * The Sahm line is the published one. The recession probability line is where a recession becomes more likely than not.
 * The rest are plain tests chosen for this dashboard.
 */
export const SIGNALS: Signal[] = [
  { id: "SAHMREALTIME", label: "Sahm rule, rise in unemployment", line: "0.50% or more", freq: "M", measure: "level", unit: "%", warn: (v) => v >= 0.5 },
  { id: "RECPROUSM156N", label: "Chauvet and Piger recession probability", line: "50% or more", freq: "M", measure: "level", unit: "%", warn: (v) => v >= 50 },
  below("T10Y3M", "10 year less 3 month Treasury", "D", "level", "Below zero", "basis points"),
  below("T10Y2Y", "10 year less 2 year Treasury", "D", "level", "Below zero", "basis points"),
  { id: "IC4WSA", label: "New jobless claims, 4 week average", line: "Up 10% or more on a year earlier", freq: "W", measure: "yoy", unit: "%", warn: (v) => v >= 10 },
  below("PAYEMS", "Payroll jobs"), below("TEMPHELPS", "Temporary help jobs"), below("PERMIT", "Building permits"), below("INDPRO", "Industrial production"),
  below("W875RX1", "Real income without government benefits"), below("GDPC1", "Real GDP", "Q", "step", "Lower than the quarter before"),
];

export interface Reading { s: Signal; value: number; date: string; warn: boolean; history: Obs[] }
export function reading(s: Signal, raw: Obs[]): Reading {
  const h = s.measure === "yoy" ? applyMeasure(raw, "yoy", s.freq)
    : s.measure === "step" ? raw.slice(1).map((p, i) => ({ date: p.date, value: 100 * (p.value / raw[i].value - 1) })) : s.unit === "basis points" ? raw.map((p) => ({ date: p.date, value: p.value * 100 })) : raw;
  const last = h.at(-1);
  if (!last) throw new RangeError("too little history.");
  return { s, value: last.value, date: last.date, warn: s.warn(last.value), history: h };
}

/** The same rates straight from the US Treasury, for a second source check. */
export const TREASURY_PAIRS: Record<string, string> = { DGS3MO: "ust:nominal/3_mo", DGS2: "ust:nominal/2_yr", DGS10: "ust:nominal/10_yr", DGS30: "ust:nominal/30_yr", DFII10: "ust:real/10_yr" };

/** Which way is good news. Anything not listed is shown as up or down with no judgement, because a rise can be good for some people and bad for others. */
const RISE_GOOD = new Set("HOUST HOUST5F PERMIT PERMIT5 EXHOSLUSM495S HSN1F RHORUSQ156N PAYEMS JTSJOL JTSQUR TEMPHELPS CIVPART CES0500000003 GDPC1 CP INDPRO IPMAN TCU MCUMFN DGORDER MANEMP AWHMAN RPI RRSFS PSAVERT".split(" "));
const RISE_BAD = new Set("CPIAUCSL CPILFESL PCEPI PCEPILFE CUSR0000SEHA CUSR0000SEHC PPIACO T10YIE MICH MORTGAGE30US MORTGAGE15US UNRATE IC4WSA DFF DGS3MO DGS2 DGS10 DGS30 DFII10 TDSP DRCCLACBS DRSFRMACBS DRCRELEXFACBS".split(" "));
export const goodWay = (id: string): 1 | -1 | 0 => (RISE_GOOD.has(id) ? 1 : RISE_BAD.has(id) ? -1 : 0);

export interface Turn { r: Row; was: number | null; diff: number | null; /** Size of the change in standard deviations of the last 10 years, or in twentieths for a level. */ size: number; way: "up" | "down" | "flat"; move: Move | null; text: string }
/**
 * How a measure has moved. Rates and growth count as moving when they shift a quarter of their own 10 year standard deviation.
 * Levels, such as jobs or homes, count when they shift 2%.
 */
export function turn(r: Row, back: Back): Turn {
  const p = earlier(r.history, back, r.m.freq), was = p?.value ?? null, diff = was === null ? null : r.value - was;
  const from = `${Number(r.date.slice(0, 4)) - 10}${r.date.slice(4)}`, sd = std(r.history.filter((x) => x.date > from).map((x) => x.value));
  const relative = !r.m.points && was !== null && was > 0;
  const size = diff === null ? 0 : relative ? (diff / was!) / 0.08 : sd > 0 ? diff / sd : 0;
  const way = Math.abs(size) < 0.25 ? "flat" : size > 0 ? "up" : "down", good = goodWay(r.m.id);
  const amount = diff === null ? "" : relative ? `${num(Math.abs((diff / was!) * 100), 1)}%` : r.m.unit.startsWith("%") ? basisPoints(diff) : r.m.unit === "basis points" ? basisPoints(diff / 100) : withUnit(Math.abs(diff), r.m.unit, 2);
  const text = diff === null ? "No earlier figure" : Number(diff.toFixed(2)) === 0 ? "No change" : `${diff > 0 ? "Up" : "Down"} ${amount}`;
  return { r, was, diff, size, way, move: diff === null ? null : way === "flat" || !good ? "steady" : (way === "up") === (good > 0) ? "better" : "worse", text };
}

export const value = (m: Measure, v: number) => (m.unit === "% a year" ? `${num(v)}%` : withUnit(v, m.unit, m.unit === "thousand" || m.unit === "basis points" ? 0 : 2));

export interface Loaded { data: Record<string, Obs[]>; failed: string[] }
export const START = "2000-01-01";
let kept: Loaded | null = null, running: ReturnType<typeof follow<Loaded>> | null = null;
export const keptEconomy = () => kept;
/** Every series on the page, a few at a time to stay inside FRED's limit of 120 requests a minute. A complete result stays for the visit. */
export function loadEconomy(key: string, onProgress: Progress): Promise<Loaded> {
  running ??= follow((report) => (async () => {
    const ids = [...new Set([...SIGNALS.map((s) => s.id), ...GROUPS.flatMap((g) => g.items.map((m) => m.id))])], out: Loaded = { data: {}, failed: [] };
    let next = 0, done = 0;
    const worker = async () => {
      while (next < ids.length) {
        const id = ids[next++];
        try { out.data[id] = await fredObservations(id, key, START); } catch (e) { out.failed.push(`${id}: ${(e as Error).message}`); }
        report(++done, ids.length);
      }
    };
    await Promise.all([worker(), worker(), worker(), worker(), worker()]);
    if (!out.failed.length) kept = out;
    return out;
  })().finally(() => { running = null; }));
  running.watch(onProgress);
  return running.done;
}
