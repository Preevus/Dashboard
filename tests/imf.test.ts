import { afterEach, describe, expect, it, vi } from "vitest";
import { startMeasure } from "@/lib/catalog";
import { imfSeries } from "@/lib/adapters/imf";
import { CURRENCIES, EURO_MEMBERS, checkRate, cross, imfBook, currency, gapAverage, imfRows, pairView, pppOf, staffFair, standing } from "@/lib/imf";
import { buildUpstream, getProvider } from "@/lib/providers";
import { euroPath, outlookPath, ratesPath } from "@/lib/imf";
import { parseRef } from "@/lib/refs";
import { EURO, OUTLOOK } from "@/lib/imf-saved";
import { retryImf } from "@/lib/series";
afterEach(() => vi.restoreAllMocks());

const flat = (value: number, from = "2025-01", n = 24) => Array.from({ length: n }, (_, i) => { const m = Number(from.slice(5)) - 1 + i; return { date: `${Number(from.slice(0, 4)) + Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, "0")}-15`, value }; });
const csv = (rows: string[]) => ["DATAFLOW,COUNTRY,INDICATOR,FREQUENCY,TIME_PERIOD,OBS_VALUE,NOTE", ...rows].join("\r\n");
const reply = (body: string) => vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(body, { status: 200 }));

describe("staff fair value", () => {
  const aud = currency("AUD"), usd = currency("USD");
  it("takes both gaps off the assessed year's average, by hand", () => {
    const f = staffFair(aud, usd, flat(1.75), flat(1.13))!;
    expect(f.average).toBeCloseTo(1.13 / 1.75, 10);
    expect(f.mid).toBeCloseTo((1.13 / 1.75) * (1.199 / 1.168), 10);
    expect(f.low).toBeLessThan(f.mid); expect(f.high).toBeGreaterThan(f.mid);
  });
  it("does not move when only this year's rate moves", () => {
    const later = [...flat(1.75, "2025-01", 12), ...flat(1.4, "2026-01", 12)];
    expect(staffFair(aud, usd, later, flat(1.13))!.mid).toBeCloseTo(staffFair(aud, usd, flat(1.75), flat(1.13))!.mid, 10);
  });
  it("gives the reciprocal when the pair is turned round", () => {
    const a = staffFair(aud, usd, flat(1.75), flat(1.13))!, b = staffFair(usd, aud, flat(1.13), flat(1.75))!;
    expect(a.mid * b.mid).toBeCloseTo(1, 10); expect(a.low * b.high).toBeCloseTo(1, 10);
  });
  it("lowers the fair rate of an overvalued currency and raises that of an undervalued one", () => {
    const f = (c: string) => staffFair(currency(c), currency("EUR"), flat(2), null)!;
    expect(f("GBP").mid).toBeLessThan(f("GBP").average); expect(f("CNY").mid).toBeGreaterThan(f("CNY").average);
  });
  it("gives none without a staff gap or a full year of rates", () => {
    expect(staffFair(currency("NZD"), usd, flat(2), flat(1))).toBeNull();
    expect(gapAverage(aud, flat(1.7, "2025-03", 20))).toBeNull();
  });
  it("averages India over its own fiscal year", () => {
    const pts = [...flat(90, "2025-01", 3), ...flat(100, "2025-04", 12), ...flat(200, "2026-04", 3)];
    expect(gapAverage(currency("INR"), pts)).toBe(100);
  });
  it("names the standing", () => { expect([6, 5, -5, -6].map((g) => standing(g))).toEqual(["expensive", "near", "near", "cheap"]); expect(standing(9.9, true)).toBe("near"); });
});

describe("purchasing power and crosses", () => {
  const rows = imfRows(csv(["x,AUS,PPPEX,A,2026,1.421195,", "x,JPN,PPPEX,A,2026,94.142205,", "x,USA,PPPEX,A,2026,1,"]));
  it("prices USD/JPY and AUD/USD", () => {
    const ppp = Object.fromEntries(["AUD", "JPY", "USD"].map((c) => [c, pppOf(currency(c), 2026, rows, [])])), e = { ECB: { AUD: flat(1.6), JPY: flat(180), USD: flat(1.15) } };
    expect(pairView(currency("USD"), currency("JPY"), e, ppp)!.ppp).toBeCloseTo(94.142205, 6);
    expect(pairView(currency("AUD"), currency("USD"), e, ppp)!.ppp).toBeCloseTo(1 / 1.421195, 8);
  });
  it("builds the euro from every member, or not at all", () => {
    const all = EURO_MEMBERS.flatMap((m) => [{ country: m, indicator: "NGDP", period: "2026", value: 66 }, { country: m, indicator: "PPPGDP", period: "2026", value: 100 }]);
    expect(pppOf(currency("EUR"), 2026, [], all)).toBeCloseTo(0.66, 10);
    expect(pppOf(currency("EUR"), 2026, [], all.slice(1))).toBeNull();
  });
  it("crosses through the euro, on shared days", () => {
    const d = (value: number, ...ds: string[]) => ds.map((date) => ({ date, value }));
    expect(cross(d(2, "2026-01-01", "2026-01-02"), d(3, "2026-01-02"))).toEqual(d(1.5, "2026-01-02"));
    expect(cross(null, d(3, "2026-01-02"))[0].value).toBe(3); expect(cross(d(4, "2026-01-02"), null)[0].value).toBe(0.25);
  });
});

describe("rate sources", () => {
  const ECB = { AUD: flat(1.6), USD: flat(1.2), SEK: flat(11), EUR: null }, RBA = { AUD: null, USD: flat(0.75), EUR: flat(0.625) };
  const view = (b: string, q: string, books: object) => pairView(currency(b), currency(q), books, {})!;
  const months = (n: number) => imfBook(imfRows(csv(["2026-M01", "2026-M02"].flatMap((p) => [`x,USA,XDC_USD,M,${p},1,`, `x,SWE,XDC_USD,M,${p},${n},`]))));
  it("takes the RBA first and checks it with the ECB, whichever way the pair runs", () => {
    for (const [b, q] of [["AUD", "USD"], ["USD", "AUD"], ["EUR", "USD"]]) { const v = view(b, q, { RBA, ECB }), c = checkRate(v, { RBA, ECB }); expect([v.source, c.secondary, c.status]).toEqual(["RBA", "ECB", "verified"]); }
    expect(view("AUD", "USD", { RBA, ECB }).rate.value).toBe(0.75);
  });
  it("moves to the next source when one lacks the pair", () => {
    expect(view("USD", "SEK", { RBA, ECB }).source).toBe("ECB");
    expect(view("USD", "SEK", { RBA, ECB: { EUR: null }, IMF: months(9) }).source).toBe("IMF");
    expect(view("USD", "SEK", { RBA })).toBeNull();
  });
  it("gives the same fair rate from either source", () => expect(view("AUD", "USD", { RBA }).staff!.mid).toBeCloseTo(view("AUD", "USD", { ECB }).staff!.mid, 10));
  it("falls back to IMF months for the check, and says when nothing answered", () => {
    const v = view("USD", "SEK", { ECB });
    expect(checkRate(v, { ECB, IMF: months(11 / 1.2) }).status).toBe("verified"); expect(checkRate(v, { ECB, IMF: months(12) }).status).toBe("disputed");
    expect(checkRate(v, { ECB }).status).toBe("second_source_failed");
  });
});

describe("IMF source", () => {
  it("leaves out forecast years", async () => {
    const y = Number(new Date().toISOString().slice(0, 4));
    reply(csv([y - 1, y, y + 2, y + 5].map((p) => `x,AUS,NGDP_RPCH,A,${p},2.1,`)));
    expect((await imfSeries("WEO", "AUS.NGDP_RPCH.A")).points.map((p) => p.date)).toEqual([`${y - 1}-01-01`, `${y}-01-01`]);
  });
  it("names an unknown code and a loose key", async () => {
    reply(csv([])); await expect(imfSeries("WEO", "ZZZ.PPPEX.A")).rejects.toMatchObject({ code: "not_found" });
    vi.restoreAllMocks(); reply(csv(["x,AUS,A,A,2025,1,", "x,USA,A,A,2025,1,"])); await expect(imfSeries("WEO", ".A.A")).rejects.toMatchObject({ code: "bad_ref" });
    await expect(imfSeries("WEO", "../x")).rejects.toMatchObject({ code: "bad_ref" }); await expect(imfSeries("toString", "AUS.A.A")).rejects.toMatchObject({ code: "bad_ref" });
  });
  it("refuses a web page in place of data", () => expect(() => imfRows("<html>busy</html>")).toThrow(/expected format/));
  it("builds addresses the proxy accepts, plus signs intact", () => {
    for (const p of [outlookPath(CURRENCIES, 2026), euroPath(2026), ratesPath(CURRENCIES, "2025-01")]) expect(buildUpstream(getProvider("imf")!, p)!.href).toContain("+");
    expect(parseRef("imf:WEO/AUS.NGDP_RPCH.A")).toEqual({ source: "imf", flow: "WEO", key: "AUS.NGDP_RPCH.A" });
  });
  it("does not take a yearly change of a growth rate", () => { expect(startMeasure("imf:WEO/AUS.NGDP_RPCH.A")).toBe("level"); expect(startMeasure("fred:GDPC1")).toBe("yoy"); });
});

describe("when the IMF stumbles", () => {
  const asks = (...codes: number[]) => { let n = 0; return { ask: async () => new Response(null, { status: codes[Math.min(n++, codes.length - 1)] }), count: () => n }; };
  it("asks again after a passing refusal, at most three times", async () => {
    const a = asks(401, 503, 200); expect((await retryImf(a.ask, 0)).status).toBe(200); expect(a.count()).toBe(3);
    const b = asks(401); expect((await retryImf(b.ask, 0)).status).toBe(401); expect(b.count()).toBe(3);
  });
  it("does not repeat a request that is simply wrong", async () => { const a = asks(404); expect((await retryImf(a.ask, 0)).status).toBe(404); expect(a.count()).toBe(1); });
});

describe("the built in copy", () => {
  it("covers every currency", () => {
    const rows = (x: typeof OUTLOOK) => x.map(([country, indicator, period, value]) => ({ country, indicator, period, value }));
    for (const c of CURRENCIES) { expect(pppOf(c, 2026, rows(OUTLOOK), rows(EURO)), c.code).toBeGreaterThan(0); for (const i of ["NGDP_RPCH", "PCPIPCH", "BCA_NGDPD"]) for (const y of ["2026", "2027"]) expect(OUTLOOK.some((r) => r[0] === c.country && r[1] === i && r[2] === y), `${c.code} ${i}`).toBe(true); }
    expect(pppOf(currency("EUR"), 2026, rows(OUTLOOK), rows(EURO))).toBeCloseTo(0.6576, 3);
  });
});
