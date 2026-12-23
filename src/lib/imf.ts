/** IMF currency valuations: the staff view from the External Sector Report, and purchasing power rates from the World Economic Outlook. */
import { monthsAgo } from "./catalog";
import type { Point } from "./series";
import { parseCsv } from "./series";
import { compareSeries, secondFailed, toMonthly, type Check } from "./verify";

/** The yearly report has no data service, so its table is kept here. Replace it when the next report comes out. */
export const REPORT = {
  title: "2026 External Sector Report", year: 2025, table: "Annex Table 1.1.2",
  url: "https://www.imf.org/-/media/files/publications/esr/2026/english/text.pdf",
};

export interface Currency {
  code: string; name: string; area: string; country: string; digits: number;
  /** IMF staff gap in %: above zero is overvalued. Range is plus or minus this many points. */
  gap?: number; range?: number; view?: string;
  /** Months the gap covers, when it is not the report's calendar year. */
  window?: [string, string];
  /** RBA column holding this currency against the Australian dollar. */
  rba?: string;
}
const cur = (code: string, name: string, area: string, country: string, staff?: [number, number, string], rba?: string, digits = 4, window?: [string, string]): Currency =>
  ({ code, name, area, country, digits, gap: staff?.[0], range: staff?.[1], view: staff?.[2], rba, window });

export const CURRENCIES: Currency[] = [
  cur("AUD", "Australian dollar", "Australia", "AUS", [16.8, 2.8, "Weaker"], "AUD"),
  cur("USD", "US dollar", "United States", "USA", [19.9, 6.3, "Weaker"], "FXRUSD"),
  cur("EUR", "Euro", "Euro area", "G163", [-2.6, 2.3, "Broadly in line"], "FXREUR"),
  cur("GBP", "British pound", "United Kingdom", "GBR", [8.2, 1, "Weaker"], "FXRUKPS"),
  cur("JPY", "Japanese yen", "Japan", "JPN", [-7.2, 5.4, "Moderately stronger"], "FXRJY", 2),
  cur("NZD", "New Zealand dollar", "New Zealand", "NZL", undefined, "FXRNZD"),
  cur("CAD", "Canadian dollar", "Canada", "CAN", [10.9, 1.6, "Weaker"], "FXRCD"),
  cur("CHF", "Swiss franc", "Switzerland", "CHE", [0.3, 1.3, "Broadly in line"], "FXRSF"),
  cur("CNY", "Chinese yuan", "China", "CHN", [-21.3, 4, "Stronger"], "FXRCR"),
  cur("HKD", "Hong Kong dollar", "Hong Kong", "HKG", [0.2, 2.4, "Broadly in line"], "FXRHKD"),
  cur("SGD", "Singapore dollar", "Singapore", "SGP", [-15.2, 4, "Substantially stronger"], "FXRSD"),
  cur("KRW", "Korean won", "Korea", "KOR", [-7.5, 1.7, "Stronger"], "FXRSKW", 1),
  cur("INR", "Indian rupee", "India", "IND", [-8.4, 3.3, "Moderately stronger"], "FXRIRE", 2, ["2025-04", "2026-03"]),
  cur("IDR", "Indonesian rupiah", "Indonesia", "IDN", [-1.2, 3.3, "Broadly in line"], "FXRIR", 0),
  cur("MYR", "Malaysian ringgit", "Malaysia", "MYS", [-2.9, 1, "Moderately stronger"], "FXRMR"),
  cur("THB", "Thai baht", "Thailand", "THA", [-4, 1.2, "Stronger"], "FXRTB", 2),
  cur("SEK", "Swedish krona", "Sweden", "SWE", [-12.4, 6.4, "Stronger"]),
  cur("NOK", "Norwegian krone", "Norway", "NOR"),
  cur("PLN", "Polish zloty", "Poland", "POL", [1.1, 0.9, "Broadly in line"]),
  cur("TRY", "Turkish lira", "Türkiye", "TUR", [12.1, 2.3, "Weaker"], undefined, 2),
  cur("BRL", "Brazilian real", "Brazil", "BRA", [11.2, 3.5, "Moderately weaker"]),
  cur("MXN", "Mexican peso", "Mexico", "MEX", [-0.4, 1.3, "Broadly in line"]),
  cur("ZAR", "South African rand", "South Africa", "ZAF", [1.2, 3.4, "Broadly in line"]),
];
export const currency = (code: string): Currency => { const c = CURRENCIES.find((x) => x.code === code); if (!c) throw new Error(`Unknown currency ${code}.`); return c; };

/** Members whose output makes up the euro area. The IMF gives no purchasing power rate for the euro itself. */
export const EURO_MEMBERS = "AUT BEL BGR HRV CYP EST FIN FRA DEU GRC IRL ITA LVA LTU LUX MLT NLD PRT SVK SVN ESP".split(" ");

export interface Row { country: string; indicator: string; period: string; value: number }
/** Read an IMF CSV reply by column name. An unknown code gives a header and no rows. */
export function imfRows(text: unknown): Row[] {
  const [head, ...rows] = parseCsv(typeof text === "string" ? text.replace(/^\uFEFF/, "") : "");
  const at = (n: string) => head?.indexOf(n) ?? -1, c = at("COUNTRY"), i = at("INDICATOR"), t = at("TIME_PERIOD"), v = at("OBS_VALUE");
  if (Math.min(c, i, t, v) < 0) throw new Error("The IMF reply was not in the expected format.");
  return rows.flatMap((r) => { const n = Number(r[v]); return r[t] && r[v]?.trim() && Number.isFinite(n) ? [{ country: r[c], indicator: r[i], period: r[t], value: n }] : []; });
}

const WEO = "/sdmx/2.1/data/IMF.RES,WEO/";
export const outlookPath = (cs: Currency[], year: number) => `${WEO}${[...new Set(cs.map((c) => c.country))].join("+")}.PPPEX+NGDP_RPCH+PCPIPCH+BCA_NGDPD.A?startPeriod=${year}&endPeriod=${year + 1}&detail=dataonly`;
export const euroPath = (year: number) => `${WEO}${EURO_MEMBERS.join("+")}.NGDP+PPPGDP.A?startPeriod=${year}&endPeriod=${year}&detail=dataonly`;
export const ratesPath = (cs: Currency[], from: string) => `/sdmx/2.1/data/IMF.STA,ER/${[...new Set(cs.map((c) => c.country))].join("+")}.XDC_USD.PA_RT.M?startPeriod=${from}&detail=dataonly`;

/** Units of a currency that buy what one US dollar buys. The euro's is its members' output in euros over their output at purchasing power. */
export function pppOf(c: Currency, year: number, outlook: Row[], euro: Row[]): number | null {
  if (c.code !== "EUR") return outlook.find((r) => r.country === c.country && r.indicator === "PPPEX" && r.period === String(year))?.value ?? null;
  let own = 0, ppp = 0;
  for (const m of EURO_MEMBERS) {
    const get = (i: string) => euro.find((r) => r.country === m && r.indicator === i && r.period === String(year))?.value;
    const a = get("NGDP"), b = get("PPPGDP");
    if (!a || !b) return null; // a missing member would skew the total
    own += a; ppp += b;
  }
  return own / ppp;
}

/** Daily rates against one shared currency: the Australian dollar at the RBA, the euro at the ECB, the US dollar at the IMF. That currency itself is null. */
export type Book = Record<string, Point[] | null>;
export type RateSource = "RBA" | "ECB" | "IMF";
export type Books = Partial<Record<RateSource, Book>>;

/** Quote currency per one base currency, on days both have a rate. */
export function cross(base: Point[] | null, quote: Point[] | null): Point[] {
  if (!base) return quote ?? [];
  if (!quote) return base.map((p) => ({ date: p.date, value: 1 / p.value }));
  const b = new Map(base.map((p) => [p.date, p.value]));
  return quote.flatMap((p) => { const x = b.get(p.date); return x ? [{ date: p.date, value: p.value / x }] : []; });
}

/** IMF monthly averages as a book, each dated the first of its month. */
export function imfBook(rows: Row[]): Book {
  const book: Book = { USD: null };
  for (const c of CURRENCIES) if (c.code !== "USD") { const pts = rows.filter((r) => r.country === c.country).map((r) => ({ date: `${r.period.replace("-M", "-")}-01`, value: r.value })); if (pts.length) book[c.code] = pts.sort((a, b) => a.date.localeCompare(b.date)); }
  return book;
}

/** Average units per shared currency over the months the staff gap covers. Null unless every month is there. */
export function gapAverage(c: Currency, rates: Point[] | null): number | null {
  if (!rates) return 1;
  const [from, to] = c.window ?? [`${REPORT.year}-01`, `${REPORT.year}-12`];
  const inside = rates.filter((p) => p.date.slice(0, 7) >= from && p.date.slice(0, 7) <= to);
  return new Set(inside.map((p) => p.date.slice(0, 7))).size === 12 ? inside.reduce((s, p) => s + p.value, 0) / inside.length : null;
}

export interface Fair { average: number; mid: number; low: number; high: number }
/**
 * The rate at which neither currency would be over or undervalued in the staff view. A gap says how far the real rate stood
 * from its fair level on average over the year, so it is taken off that year's average rate, never off today's.
 */
export function staffFair(b: Currency, q: Currency, base: Point[] | null, quote: Point[] | null): Fair | null {
  const lb = gapAverage(b, base), lq = gapAverage(q, quote);
  if (b.gap === undefined || q.gap === undefined || b.range === undefined || q.range === undefined || !lb || !lq) return null;
  const at = (gb: number, gq: number) => (lq / lb) * ((1 + gq / 100) / (1 + gb / 100));
  return { average: lq / lb, mid: at(b.gap, q.gap), low: at(b.gap + b.range, q.gap - q.range), high: at(b.gap - b.range, q.gap + q.range) };
}

/** How far the rate stands above (+) or below (-) a fair value, in %. */
export const above = (rate: number, fair: number) => (rate / fair - 1) * 100;
export type Stand = "expensive" | "cheap" | "near";
/** Within 5%, or inside the IMF's own range, counts as close, because these estimates are rough. */
export const standing = (gap: number, inside = false): Stand => (inside ? "near" : gap > 5 ? "expensive" : gap < -5 ? "cheap" : "near");

export interface PairView { base: Currency; quote: Currency; source: RateSource; points: Point[]; rate: Point; yearAgo: Point | null; staff: Fair | null; ppp: number | null }
const ORDER: RateSource[] = ["RBA", "ECB", "IMF"];
const pointsIn = (book: Book | undefined, b: Currency, q: Currency) => (book && b.code in book && q.code in book ? cross(book[b.code], book[q.code]) : []);

/** The pair from the first source that has both currencies. */
export function pairView(base: Currency, quote: Currency, books: Books, ppp: Record<string, number | null>): PairView | null {
  for (const source of ORDER) {
    const points = pointsIn(books[source], base, quote), rate = points.at(-1);
    if (!rate) continue;
    const pb = ppp[base.code], pq = ppp[quote.code], book = books[source]!;
    return { base, quote, source, points, rate, yearAgo: monthsAgo(points, 12, 20), staff: staffFair(base, quote, book[base.code], book[quote.code]), ppp: pb && pq ? pq / pb : null };
  }
  return null;
}

/** Compare the shown rate with the next source that has the pair: daily where both are daily, otherwise by monthly average. */
export function checkRate(v: PairView, books: Books): Check {
  const obs = (pts: Point[]) => pts.map((p) => ({ t: p.date, v: p.value })), mine = obs(v.points);
  for (const other of ORDER.filter((s) => s !== v.source)) {
    const theirs = obs(pointsIn(books[other], v.base, v.quote));
    if (!theirs.length) continue;
    if (v.source !== "IMF" && other !== "IMF") return compareSeries(v.source, other, mine, theirs, { rel: 0.015 }, 60, "Daily rates. The RBA sets its rates at 4 pm in Sydney, hours before the ECB, so 1.5% is allowed.");
    return compareSeries(v.source, other, toMonthly(mine), toMonthly(theirs), { rel: 0.01 }, 12, "Monthly averages, because the IMF publishes no daily rate. 1% is allowed. The IMF may take a rate from the same central bank, so this is a weaker check.");
  }
  return secondFailed(v.source, "second source", "No other source answered for this pair.");
}
