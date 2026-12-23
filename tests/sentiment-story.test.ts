import { describe, expect, it } from "vitest";
import { scoreIndicator, type Obs } from "@/lib/consumer";
import { ABOUT, areas, INFO, moverCards } from "@/lib/consumer-story";
import { bets, betsCard, CONTRACTS, curveCard, MOOD, percentile, sectorCard, stretch, SENTIMENT_INDICATORS, vixCard, type Position, type Sector } from "@/lib/sentiment";

const days = (n: number, step: number, f: (i: number) => number): Obs[] => Array.from({ length: n }, (_, i) => ({ date: new Date(Date.UTC(2026, 11, 21) - (n - 1 - i) * step * 864e5).toISOString().slice(0, 10), value: f(i) }));
const position = (k: number, history: Obs[]): Position => ({ contract: CONTRACTS[k], date: "2026-12-16", previous: null, long: 1, short: 5, net: -4, change: null, share: -1, percentile: percentile(history, 3), history });
const sector = (symbol: string, type: Sector["type"], month: number): Sector => ({ symbol, name: symbol, type, date: "2026-12-21", close: 1, week: 0, month, quarter: 0, flow: 50 });

describe("sentiment takeaways", () => {
  it("has a plain name and a description for every scored measure", () => {
    for (const i of SENTIMENT_INDICATORS) { expect(INFO[i.id], i.id).toBeTruthy(); expect(ABOUT[i.group], i.group).toBeTruthy(); }
  });
  it("calls a rising VIX fear rising, and a falling one easing", () => {
    const up = days(1000, 1, (i) => (i < 950 ? 15 + (i % 5) : 35)), down = days(1000, 1, (i) => (i < 950 ? 30 + (i % 5) : 12));
    expect(vixCard(scoreIndicator(SENTIMENT_INDICATORS[0], up), up, 3)).toMatchObject({ title: "High and rising", tone: "weak" });
    expect(vixCard(scoreIndicator(SENTIMENT_INDICATORS[0], down), down, 3)).toMatchObject({ title: "Low and easing", tone: "good" });
    expect(MOOD.level(30)).toBe("more stressed than average");
  });
  it("describes the curve from both spreads", () => {
    const s = (a: number, b: number) => days(200, 1, (i) => (i < 150 ? a : b));
    expect(curveCard({ y2: s(0.5, 0.16), m3: s(0.9, 0.57) }, 3)).toMatchObject({ title: "Normal slope, flattening", tone: "good" });
    expect(curveCard({ y2: s(0.5, 0.16), m3: s(0.9, 0.57) }, 3).facts!.every((f) => /^was .* 3 months ago$/.test(f.was))).toBe(true);
    expect(curveCard({ y2: s(-0.5, 0.1), m3: s(-0.9, -0.2) }, 3)).toMatchObject({ title: "Partly inverted, steepening", tone: "mid" });
    expect(curveCard({ y2: s(-1, -1), m3: s(-1, -1) }, 12)).toMatchObject({ title: "Inverted, no earlier figure", tone: "weak" });
  });
  it("ranks bets by how stretched they are and says which way they moved", () => {
    const rising = position(0, days(156, 7, (i) => i)), flat = position(1, days(156, 7, (i) => (i % 2 ? 1 : i % 4 ? 2 : 0))), falling = position(2, days(156, 7, (i) => -i));
    const b = bets([flat, rising, falling], 3);
    expect(b.at(-1)!.p).toBe(flat);
    expect(b.find((x) => x.p === rising)).toMatchObject({ rank: 100, shift: "little changed" });
    expect(bets([rising], 12)[0].shift).toBe("more bullish");
    expect(bets([falling], 12)[0].shift).toBe("more bearish");
    expect(betsCard(b).title).toBe("2 of 3 markets at a 3 year extreme");
    // Both are net short, so the one at the top of its range is only the least bearish.
    expect(Object.fromEntries(betsCard(b).facts!.map((f) => [f.name, `${f.now}, ${f.was}`]))).toEqual({ "S&P 500": "Net short, near its least bearish", "Russell 2000": "Net short, near its most bearish" });
    expect(stretch({ ...rising, net: 4 }, 95)).toBe("Near its most bullish in 3 years");
    expect(stretch({ ...rising, net: 4 }, 5)).toBe("Near its least bullish in 3 years");
  });
  it("reads sector leadership", () => {
    expect(sectorCard([sector("XLK", "Cyclical", 4.92), sector("XLP", "Defensive", -2.89)])).toMatchObject({ title: "Risk on: cyclical sectors lead", tone: "good" });
    expect(sectorCard([sector("XLK", "Cyclical", 4)]).title).toBe("Not enough sectors loaded");
  });
  it("lists what moved in the scored measures", () => {
    const s = scoreIndicator(SENTIMENT_INDICATORS.find((i) => i.id === "NFCI")!, days(300, 7, (i) => i));
    expect(moverCards(areas([s], 12), 12).map((c) => c.title)).toEqual(["Financial conditions index", "Nothing clearly better"]);
  });
});
