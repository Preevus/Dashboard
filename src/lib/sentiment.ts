/** Market sentiment: what is measured and how it is worked out. Our own model, from free public sources. */
import type { Indicator, Obs, Scored } from "./consumer";
import { BACK_TEXT, earlier, fact, view, type Back, type Takeaway, type Wording } from "./consumer-story";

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

export const MOOD: Wording = {
  level: (s) => (s >= 60 ? "calmer than average" : s >= 40 ? "near average" : "more stressed than average"),
  right: "Further right is calmer", higher: "Higher is better for sentiment.", lower: "Lower is better for sentiment.",
};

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
export function percentile(s: Obs[], years: number, value = s[s.length - 1].value): number {
  const last = s[s.length - 1], w = s.filter((p) => p.date > back(last.date, years));
  return (100 * w.filter((p) => p.value <= value).length) / w.length;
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

// Plain takeaways that need no key

const signed = (n: number, d: number) => { const r = Number(n.toFixed(d)) || 0; return `${r > 0 ? "+" : ""}${r.toFixed(d)}`; };
export const pct = (n: number) => `${signed(n, 1)}%`;
export const RANK_STEP = 10;

export interface Bet { p: Position; rank: number; wasRank: number | null; shift: "more bullish" | "more bearish" | "little changed" | null }
/** Where each net position sits in its own 3 years, now and earlier, most stretched first. */
export function bets(all: Position[], back: Back): Bet[] {
  return all.map((p) => {
    const was = earlier(p.history, back, "W"), wasRank = was ? percentile(p.history, 3, was.value) : null, d = wasRank === null ? 0 : p.percentile - wasRank;
    return { p, rank: p.percentile, wasRank, shift: wasRank === null ? null : d >= RANK_STEP ? "more bullish" as const : d <= -RANK_STEP ? "more bearish" as const : "little changed" as const };
  }).sort((a, b) => Math.abs(b.rank - 50) - Math.abs(a.rank - 50));
}
export const side = (p: Position) => (p.net > 0 ? "Net long" : p.net < 0 ? "Net short" : "Flat");
/** A net short position at the top of its range is only the least bearish it has been, so the wording follows the side held. */
const extreme = (p: Position, rank: number) => (rank >= 90 ? (p.net < 0 ? "least bearish" : "most bullish") : rank <= 10 ? (p.net > 0 ? "least bullish" : "most bearish") : null);
export const stretch = (p: Position, rank: number) => { const e = extreme(p, rank); return e ? `Near its ${e} in 3 years` : "Within its usual range"; };

export function vixCard(s: Scored, all: Obs[], back: Back): Takeaway {
  const v = view(s, back), rank = percentile(all, 10), size = rank >= 80 ? "High" : rank >= 40 ? "Normal" : "Low";
  return { label: "Fear (VIX)", title: `${size} and ${v.move === "better" ? "easing" : v.move === "worse" ? "rising" : v.move ? "steady" : "no earlier figure"}`, tone: rank >= 80 ? "weak" : rank >= 40 ? "mid" : "good",
    facts: [fact(v, back), { name: "At or above this share of days in 10 years", now: `${rank.toFixed(0)}%`, was: "", move: null }] };
}

export function sectorCard(s: Sector[]): Takeaway {
  const r = rotation(s), f = (x: Sector) => ({ name: x.name, now: pct(x.month), was: "", move: null });
  return { label: "Sectors over 1 month", title: r ? r.word : "Not enough sectors loaded", tone: !r ? "info" : r.gap > 1 ? "good" : r.gap < -1 ? "weak" : "mid",
    facts: [{ ...f(s[0]), name: `Best: ${s[0].name}` }, { ...f(s[s.length - 1]), name: `Worst: ${s[s.length - 1].name}` }, ...(r ? [{ name: "Cyclical less defensive", now: `${signed(r.gap, 1)}%`, was: "", move: null }] : [])] };
}

/** A curve that inverts has often come before a recession, so only the inverted state is coloured as a warning. */
export function curveCard(s: { y2: Obs[]; m3: Obs[] }, back: Back): Takeaway {
  const rows = ([["10 year less 2 year", s.y2], ["10 year less 3 month", s.m3]] as const).map(([name, o]) => ({ name, now: o[o.length - 1].value, was: earlier(o, back, "D")?.value ?? null }));
  const under = rows.filter((r) => r.now < 0).length, moves = rows.flatMap((r) => (r.was === null ? [] : [r.now - r.was])), avg = moves.reduce((a, b) => a + b, 0) / (moves.length || 1);
  const way = !moves.length ? "no earlier figure" : avg >= 0.1 ? "steepening" : avg <= -0.1 ? "flattening" : "little changed";
  return { label: "Yield curve", title: `${under === 2 ? "Inverted" : under ? "Partly inverted" : "Normal slope"}, ${way}`, tone: under === 2 ? "weak" : under ? "mid" : "good",
    facts: rows.map((r) => ({ name: r.name, now: `${signed(r.now * 100, 0)} basis points`, was: r.was === null ? "" : `was ${signed(r.was * 100, 0)} ${BACK_TEXT[back]}`, move: null })) };
}

export function betsCard(b: Bet[]): Takeaway {
  const far = b.filter((x) => x.rank >= 90 || x.rank <= 10);
  return { label: "Hedge fund bets", title: far.length ? `${far.length} of ${b.length} markets at a 3 year extreme` : "No market at a 3 year extreme", tone: "info",
    ...(far.length ? { facts: far.slice(0, 3).map((x) => ({ name: x.p.contract.name, now: side(x.p), was: `near its ${extreme(x.p, x.rank)}`, move: null })) } : { text: "Every position is within its usual range." }) };
}
