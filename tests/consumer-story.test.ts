import { describe, expect, it } from "vitest";
import { AU_INDICATORS, INDICATORS, scoreIndicator, type Obs } from "@/lib/consumer";
import { basisPoints } from "@/lib/catalog";
import { ABOUT, area, areas, fact, INFO, movers, scoreAt, show, showChange, takeaways, valueAt, view } from "@/lib/consumer-story";

const by = (id: string) => INDICATORS.find((i) => i.id === id)!;
const au = (id: string) => AU_INDICATORS.find((i) => i.id === id)!;
const months = (n: number, f: (i: number) => number): Obs[] => Array.from({ length: n }, (_, i) => ({ date: `${2015 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}-01`, value: f(i) }));

describe("consumer takeaways", () => {
  it("has a plain name and a description for every measure and area", () => {
    for (const i of [...INDICATORS, ...AU_INDICATORS]) {
      expect(ABOUT[i.group], i.group).toBeTruthy();
      expect(INFO[i.id], i.id).toBeTruthy();
    }
  });
  it("calls the same rise good for savings and bad for unemployment", () => {
    const rising = months(48, (i) => i / 10);
    expect(view(scoreIndicator(by("PSAVERT"), rising), 12).move).toBe("better");
    expect(view(scoreIndicator(by("UNRATE"), rising), 12).move).toBe("worse");
  });
  it("does not report a move when the figure is unchanged, even as its average drifts", () => {
    const s = scoreIndicator(by("UNRATE"), months(130, (i) => (i < 100 ? 4 + i / 50 : 6)));
    expect(view(s, 12)).toMatchObject({ change: 0, move: "steady" });
    expect(view(s, 12).wasScore).toBeCloseTo(s.score);
    expect(fact(view(s, 12), 12)).toEqual({ name: "Unemployment", now: "6.00%", was: "the same a year ago", move: "steady" });
    expect(fact(view(s, 3), 3).was).toMatch(/3 months ago$/);
  });
  it("still shows direction when a score is pinned at the end of the scale", () => {
    const s = scoreIndicator(au("FILRPLRCCS"), months(120, (i) => (i < 108 ? 20 : 25 + (i - 108) / 5)));
    expect(s.score).toBe(0);
    expect(view(s, 3).move).toBe("worse");
  });
  it("finds the earlier figure by month for month end dates and by day for weekly ones", () => {
    const end = ["2026-06-30", "2026-07-31", "2026-08-31", "2026-09-30", "2026-10-31", "2026-11-30"].map((date, value) => ({ date, value }));
    const s = { ...scoreIndicator(au("GLFSURSA"), months(24, (i) => i)), series: end };
    expect(valueAt(s, 3)!.date).toBe("2026-08-31");
    expect(valueAt(s, 12)).toBeNull();
    const w = { ...scoreIndicator(by("NFCI"), months(24, (i) => i)), series: ["2026-09-04", "2026-09-11", "2026-09-18", "2026-12-11"].map((date, value) => ({ date, value })) };
    expect(valueAt(w, 3)!.date).toBe("2026-09-11");
  });
  it("steps over one missed release but not a long gap", () => {
    const s = scoreIndicator(by("CPIAUCSL"), months(36, (i) => i));
    const without = (gone: string[]) => ({ ...s, series: s.series.filter((p) => !gone.includes(p.date)) });
    expect(valueAt(without(["2016-12-01"]), 12)!.date).toBe("2016-11-01");
    expect(valueAt(without(["2016-12-01", "2016-11-01", "2016-10-01"]), 12)).toBeNull();
  });
  it("makes the headline equal the average of its areas, and its change equal now less then", () => {
    const scored = ["UMCSENT", "UNRATE", "U6RATE", "PSAVERT"].map((id, k) => scoreIndicator(by(id), months(60, (i) => Math.sin(i / (3 + k)))));
    const all = areas(scored, 12), a = area("All", scored, 12);
    expect(a.score).toBeCloseTo(all.reduce((n, x) => n + x.score, 0) / all.length);
    expect(a.change).toBeCloseTo(a.score - scoreAt(scored, 12)!);
    expect(a.items[0].score).toBeLessThanOrEqual(a.items[1].score);
  });
  it("names the weakest area and lists no more than one mover from each", () => {
    const scored = [scoreIndicator(by("UNRATE"), months(48, (i) => i)), scoreIndicator(by("U6RATE"), months(48, (i) => i)), scoreIndicator(by("PSAVERT"), months(48, (i) => i))];
    const all = areas(scored, 12), t = takeaways(all, 12);
    expect(movers(all, "worse")).toHaveLength(1);
    expect(t[0].title).toBe("Jobs: weaker than average, worsening");
    expect(t[1].title).toMatch(/^Income and spending: healthier/);
    expect(t[2].facts![0]).toMatchObject({ move: "worse" });
    expect(takeaways([], 12)).toEqual([]);
  });
  it("gives a level in % and its move in basis points", () => {
    const s = scoreIndicator(by("MORTGAGE30US"), months(24, (i) => i));
    expect([show(s, 4.85), showChange(s, 1.25), showChange(s, -0.01), basisPoints(4.85 - 3.6)]).toEqual(["4.85%", "125 basis points", "1 basis point", "125 basis points"]);
  });
  it("formats units plainly", () => {
    const f = (id: string, n: number) => show(scoreIndicator(by(id), months(24, (i) => i)), n);
    expect([f("ICSA", 188000), f("JTSJOL", 7739), f("HNONWPDPI", 810.51), f("UMCSENT", 51.5), f("SAHMREALTIME", -0.001)]).toEqual(["188,000", "7.74m", "811% of income", "51.5", "0.00%"]);
  });
});
