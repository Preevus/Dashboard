/** Market sentiment: what is measured and how it is worked out. Our own model, from free public sources. */
import type { Indicator, Obs } from "./consumer";

const m = (id: string, label: string, group: string, freq: Indicator["freq"], higherIsBetter = false): Indicator =>
  ({ id, label, panel: "sentiment", group, signal: freq === "Q" ? "Lagging" : "Coincident", higherIsBetter, freq });

/** Scored from FRED. A high score means calm markets, easy credit or a confident public. */
export const SENTIMENT_INDICATORS: Indicator[] = [
  m("VIXCLS", "VIX, expected S&P 500 volatility", "Volatility", "D"),
  m("BAMLH0A0HYM2", "High yield bond spread", "Credit spreads", "D"),
  m("BAA10Y", "Baa corporate yield less 10 year Treasury", "Credit spreads", "D"),
  m("AAA10Y", "Aaa corporate yield less 10 year Treasury", "Credit spreads", "D"),
  m("NFCI", "Chicago Fed financial conditions index", "Financial conditions", "W"),
  m("STLFSI4", "St. Louis Fed financial stress index", "Financial conditions", "W"),
  m("DRTSCILM", "Banks tightening business loan standards (net %)", "Bank lending", "Q"),
  m("SUBLPDRCSC", "Banks tightening construction loan standards (net %)", "Bank lending", "Q"),
  m("SUBLPDRCSM", "Banks tightening apartment loan standards (net %)", "Bank lending", "Q"),
  m("UMCSENT", "Michigan consumer sentiment", "Consumer mood", "M", true),
];

/** Shown without a score, because a rise is neither clearly good nor clearly bad for sentiment. */
export const CONTEXT: { id: string; label: string; unit: string; yoy?: boolean }[] = [
  { id: "DTWEXBGS", label: "US dollar, broad index", unit: "index" },
  { id: "DEXUSEU", label: "US dollars per euro", unit: "USD" },
  { id: "DCOILWTICO", label: "WTI crude oil", unit: "USD a barrel" },
  { id: "M2SL", label: "US money supply (M2), year on year", unit: "%", yoy: true },
  { id: "RRPONTSYD", label: "Fed overnight reverse repo", unit: "USD billion" },
];

export const calm = (s: number) => (s >= 60 ? "Calmer than average" : s >= 40 ? "Near average" : "More stressed than average");

const back = (date: string, years: number) => `${Number(date.slice(0, 4)) - years}${date.slice(4)}`;

/** CBOE history file: DATE,OPEN,HIGH,LOW,CLOSE with US style dates. */
export function parseVix(csv: string): Obs[] {
  const out = csv.split(/\r?\n/).slice(1).flatMap((line) => {
    const [d, , , , close] = line.split(","), p = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(d ?? ""), value = Number(close);
    return p && close && Number.isFinite(value) ? [{ date: `${p[3]}-${p[1]}-${p[2]}`, value }] : [];
  });
  if (!out.length) throw new RangeError("CBOE sent no VIX history.");
  return out;
}

/** Share of values in the years to the last date that are at or below the latest one, 0 to 100. */
export function percentile(s: Obs[], years: number): number {
  const last = s[s.length - 1], w = s.filter((p) => p.date > back(last.date, years));
  return (100 * w.filter((p) => p.value <= last.value).length) / w.length;
}

/** One series less another, on the dates both have. */
export function spread(a: Obs[], b: Obs[]): Obs[] {
  const by = new Map(b.map((p) => [p.date, p.value]));
  return a.flatMap((p) => (by.has(p.date) ? [{ date: p.date, value: p.value - by.get(p.date)! }] : []));
}

export interface Agreement { date: string; a: number; b: number; ok: boolean }
/** Compares two publishers on the latest date both have. Null when they share none. */
export function agree(a: Obs[], b: Obs[], tolerance: number): Agreement | null {
  const by = new Map(b.map((p) => [p.date, p.value])), hit = a.findLast((p) => by.has(p.date));
  if (!hit) return null;
  const other = by.get(hit.date)!;
  return { date: hit.date, a: hit.value, b: other, ok: Math.abs(hit.value - other) <= tolerance + 1e-9 };
}

// Futures positioning

export interface Contract { code: string; name: string; group: string; report: "financial" | "commodity" }
const fin = (code: string, name: string, group: string): Contract => ({ code, name, group, report: "financial" });
const com = (code: string, name: string, group: string): Contract => ({ code, name, group, report: "commodity" });
export const CONTRACTS: Contract[] = [
  fin("13874A", "S&P 500", "Shares"), fin("209742", "Nasdaq 100", "Shares"), fin("239742", "Russell 2000", "Shares"), fin("1170E1", "VIX", "Volatility"),
  fin("042601", "US Treasury 2 year", "Bonds"), fin("043602", "US Treasury 10 year", "Bonds"), fin("020601", "US Treasury bond", "Bonds"),
  fin("232741", "Australian dollar", "Currencies"), fin("099741", "Euro", "Currencies"), fin("097741", "Japanese yen", "Currencies"), fin("098662", "US dollar index", "Currencies"), fin("133741", "Bitcoin", "Crypto"),
  com("088691", "Gold", "Commodities"), com("084691", "Silver", "Commodities"), com("067651", "WTI crude oil", "Commodities"),
];

/** Hedge funds are "leveraged funds" in the financial report and "managed money" in the commodity report. */
export function cotQuery(report: Contract["report"], today: string): Record<string, string> {
  const f = report === "financial";
  const [l, s] = f ? ["lev_money_positions_long", "lev_money_positions_short"] : ["m_money_positions_long_all", "m_money_positions_short_all"];
  const codes = CONTRACTS.filter((c) => c.report === report).map((c) => `'${c.code}'`).join(",");
  return {
    path: f ? "/gpe5-46if.json" : "/72hh-3qpy.json",
    $select: `cftc_contract_market_code as c,report_date_as_yyyy_mm_dd as d,open_interest_all as oi,${l} as l,${s} as s`,
    // The first of the month keeps the address the same for a month, so the shared cache is used.
    $where: `cftc_contract_market_code in(${codes}) AND report_date_as_yyyy_mm_dd >= '${back(`${today.slice(0, 7)}-01`, 3)}'`,
    $order: "report_date_as_yyyy_mm_dd", $limit: "5000",
  };
}

export interface CotRow { c: string; d: string; oi: string; l: string; s: string }
export interface Position { contract: Contract; date: string; previous: string | null; long: number; short: number; net: number; change: number | null; share: number; percentile: number; history: Obs[] }

/** Percentile is of net position as a share of open interest, so growth of the market itself does not count. */
export function positions(rows: CotRow[]): Position[] {
  return CONTRACTS.flatMap((contract) => {
    const r = rows.filter((x) => x.c === contract.code).map((x) => ({ d: x.d.slice(0, 10), l: Number(x.l), s: Number(x.s), oi: Number(x.oi) }))
      .filter((x) => Number.isFinite(x.l) && Number.isFinite(x.s) && x.oi > 0).sort((a, b) => a.d.localeCompare(b.d));
    const last = r.at(-1), prev = r.at(-2);
    if (!last) return [];
    const history = r.map((x) => ({ date: x.d, value: (100 * (x.l - x.s)) / x.oi }));
    return [{
      contract, date: last.d, previous: prev?.d ?? null, long: last.l, short: last.s, net: last.l - last.s,
      change: prev ? last.l - last.s - (prev.l - prev.s) : null, share: history[history.length - 1].value, percentile: percentile(history, 3), history,
    }];
  });
}

export const crowding = (p: number) => (p >= 90 ? "Near 3 year high" : p <= 10 ? "Near 3 year low" : "Within usual range");

// Sectors

/** date, high, low, close, volume */
export type Bar = [string, number, number, number, number];
export const SECTORS: Record<string, { name: string; type: "Cyclical" | "Defensive" }> = {
  XLB: { name: "Materials", type: "Cyclical" }, XLC: { name: "Communication services", type: "Cyclical" }, XLE: { name: "Energy", type: "Cyclical" },
  XLF: { name: "Financials", type: "Cyclical" }, XLI: { name: "Industrials", type: "Cyclical" }, XLK: { name: "Technology", type: "Cyclical" },
  XLY: { name: "Consumer discretionary", type: "Cyclical" }, XLP: { name: "Consumer staples", type: "Defensive" }, XLRE: { name: "Real estate", type: "Defensive" },
  XLU: { name: "Utilities", type: "Defensive" }, XLV: { name: "Health care", type: "Defensive" },
};

/** Money flow index: share of the last n days' price times volume that fell on days the typical price rose. */
export function moneyFlow(bars: Bar[], n = 14): number | null {
  if (bars.length < n + 1) return null;
  const w = bars.slice(-n - 1), typical = w.map(([, h, l, c]) => (h + l + c) / 3);
  let up = 0, down = 0;
  for (let i = 1; i < w.length; i++) {
    const flow = typical[i] * w[i][4];
    if (typical[i] > typical[i - 1]) up += flow; else if (typical[i] < typical[i - 1]) down += flow;
  }
  return up + down > 0 ? (100 * up) / (up + down) : 50;
}

export const flowWord = (f: number) => (f >= 60 ? "Buying" : f <= 40 ? "Selling" : "Balanced");

export interface Sector { symbol: string; name: string; type: "Cyclical" | "Defensive"; date: string; close: number; week: number; month: number; quarter: number; flow: number }
/** Price changes over 5, 21 and 63 trading days, best month first. Sectors with too little history or an older last day are left out. */
export function sectorStats(data: Record<string, Bar[]>): Sector[] {
  const newest = Object.values(data).map((b) => b.at(-1)?.[0] ?? "").sort().at(-1);
  return Object.entries(SECTORS).flatMap(([symbol, info]) => {
    const b = data[symbol] ?? [], flow = moneyFlow(b), last = b.at(-1);
    if (!last || last[0] !== newest || b.length < 64 || flow === null) return [];
    const move = (days: number) => 100 * (last[3] / b[b.length - 1 - days][3] - 1);
    return [{ symbol, ...info, date: last[0], close: last[3], week: move(5), month: move(21), quarter: move(63), flow }];
  }).sort((a, b) => b.month - a.month);
}

/** Average one month move of cyclical sectors less that of defensive ones, in percentage points. */
export function rotation(s: Sector[]) {
  const avg = (t: Sector["type"]) => { const g = s.filter((x) => x.type === t); return g.length ? g.reduce((a, x) => a + x.month, 0) / g.length : null; };
  const cyclical = avg("Cyclical"), defensive = avg("Defensive");
  if (cyclical === null || defensive === null) return null;
  const gap = cyclical - defensive;
  return { cyclical, defensive, gap, word: gap > 1 ? "Risk on: cyclical sectors lead" : gap < -1 ? "Risk off: defensive sectors lead" : "No clear lead" };
}
