import { todayAEST } from "../freshness";
import { SourceError, finishSeries, parseCsv, upstream, type Point, type Series } from "../series";

const BASE = "https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv";
const CITATION = "U.S. Department of the Treasury, Daily Treasury Rates (https://home.treasury.gov/policy-issues/financing-the-government/interest-rate-statistics).";

export const CURVES: Record<string, string> = {
  nominal: "daily_treasury_yield_curve",
  real: "daily_treasury_real_yield_curve",
  bill: "daily_treasury_bill_rates",
  long_term: "daily_treasury_long_term_rate",
  real_long_term: "daily_treasury_real_long_term",
};

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");

/** Treasury CSV dates are MM/DD/YYYY. */
export function ustDate(s: string): string | null {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s.trim());
  if (!m) return /^\d{4}-\d{2}-\d{2}$/.test(s.trim()) ? s.trim() : null;
  const d = new Date(Date.UTC(+m[3], +m[1] - 1, +m[2]));
  return d.getUTCMonth() === +m[1] - 1 && d.getUTCDate() === +m[2] ? d.toISOString().slice(0, 10) : null;
}

/** Parse one year's CSV into rows of { date, tenor: percent }. Tenor keys are normalised: "10 Yr" becomes 10_yr. */
export function parseCurveCsv(text: string): { date: string; v: Record<string, number> }[] {
  const rows = parseCsv(text);
  const head = rows[0]?.map((h) => h.trim());
  const di = head?.findIndex((h) => h.toLowerCase() === "date") ?? -1;
  if (!head || di < 0) throw new SourceError("unexpected_shape", "Treasury CSV had no Date column.", 502);
  const out: { date: string; v: Record<string, number> }[] = [];
  for (const r of rows.slice(1)) {
    const date = ustDate(r[di] ?? "");
    if (!date) continue;
    const v: Record<string, number> = {};
    head.forEach((h, i) => { if (i !== di && r[i]?.trim() && Number.isFinite(Number(r[i]))) v[norm(h)] = Number(r[i]); });
    out.push({ date, v });
  }
  return out;
}

/** Treasury has no file for the new year until its first trading day, so a missing one is expected in early January only. */
export const newYearGap = (today: string) => today.slice(5) <= "01-10";

async function year(kind: string, y: number): Promise<{ date: string; v: Record<string, number> }[]> {
  const url = `${BASE}/${y}/all?${new URLSearchParams({ type: CURVES[kind], field_tdr_date_value: String(y), page: "", _format: "csv" })}`;
  const r = await upstream(url, {}, 30000);
  if (!r.ok) throw new SourceError("ust_rejected", `Treasury returned HTTP ${r.status} for ${kind} ${y}.`, 502);
  return parseCurveCsv(await r.text());
}

/** ust:nominal/10_yr. Kinds: nominal, real, bill, long_term, real_long_term. Reads this year and last, straight from home.treasury.gov. */
export async function ustSeries(kind: string, tenor: string): Promise<Series> {
  if (!Object.hasOwn(CURVES, kind) || !/^[a-z0-9_]{1,20}$/.test(tenor)) throw new SourceError("bad_ref", "Treasury refs look like ust:nominal/10_yr. Kinds: " + Object.keys(CURVES).join(", "), 400);
  const y = Number(todayAEST().slice(0, 4));
  const [cur, prev] = await Promise.all([year(kind, y).catch((e) => { if (newYearGap(todayAEST())) return []; throw e; }), year(kind, y - 1).catch(() => [])]);
  const rows = [...prev, ...cur];
  const points: Point[] = rows.filter((r) => tenor in r.v).map((r) => ({ date: r.date, value: r.v[tenor] }));
  if (!points.length) {
    const tenors = Object.keys(rows.at(-1)?.v ?? {});
    throw new SourceError("not_found", `Curve ${kind} has no tenor '${tenor}'.`, 404, { tenors });
  }
  return finishSeries({ ref: `ust:${kind}/${tenor}`, title: `US Treasury ${kind.replace(/_/g, " ")} curve, ${tenor.replace("_", " ")}`, units: "percent", frequency: "D", citation: CITATION, points });
}
