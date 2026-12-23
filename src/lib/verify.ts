// Two source verification. Numbers are compared with a second source where a free one exists, and the label says whether it is independent.
// Pure functions only, so the rules are testable. Statuses are explicit: a second source that is missing or failed
// is reported as such and is never counted as agreement.
export type VerifyStatus = "verified" | "minor_diff" | "disputed" | "single_source" | "second_source_failed" | "no_overlap";
export type Origin = "independent" | "shared";

export interface Tolerance { abs?: number; rel?: number }
export interface Obs { t: string; v: number }

export interface Check {
  status: VerifyStatus;
  origin?: Origin;
  primary: string;
  secondary: string | null;
  overlap: number;
  breaches: number;
  maxAbsDiff: number | null;
  maxRelDiff: number | null;
  worstAt: string | null;
  tolerance: Tolerance;
  note?: string;
  rows: { t: string; a: number; b: number; absDiff: number; relDiff: number; ok: boolean }[];
}

export const LABEL: Record<VerifyStatus, string> = {
  verified: "Verified by two sources",
  minor_diff: "Two sources, minor differences",
  disputed: "Sources disagree",
  single_source: "Single source, not verified",
  second_source_failed: "Second source failed, not verified",
  no_overlap: "No overlapping dates, not verified",
};

/** Label for a check pill. "shared" covers copies of one source and pairs whose independence is not confirmed, so the wording claims neither. */
export function checkLabel(c: Pick<Check, "status" | "origin">): string {
  if (c.status === "verified" && c.origin === "shared") return "Matches, but not an independent check";
  return LABEL[c.status];
}

const passes = (absDiff: number, relDiff: number, tol: Tolerance): boolean =>
  // The small allowance stops 1.02 against 1.00 failing a 0.02 limit through floating point rounding.
  (tol.abs !== undefined && absDiff <= tol.abs + 1e-9) || (tol.rel !== undefined && relDiff <= tol.rel + 1e-9);

/** Mean per calendar month, keyed YYYY-MM-01. Used when one source is monthly and the other is finer. */
export function toMonthly(obs: Obs[]): Obs[] {
  const m = new Map<string, { sum: number; n: number }>();
  for (const o of obs) {
    const k = `${o.t.slice(0, 7)}-01`;
    const e = m.get(k) ?? { sum: 0, n: 0 };
    e.sum += o.v; e.n += 1; m.set(k, e);
  }
  return [...m.entries()].map(([t, e]) => ({ t, v: e.sum / e.n })).sort((a, b) => a.t.localeCompare(b.t));
}

/** Compare the last `lastN` dates two series share. Tolerance passes on either an absolute or a relative bound. */
export function compareSeries(primary: string, secondary: string, a: Obs[], b: Obs[], tol: Tolerance, lastN = 60, note?: string, origin?: Origin): Check {
  const bm = new Map(b.map((o) => [o.t, o.v]));
  const common = a.filter((o) => bm.has(o.t)).slice(-lastN);
  const base = { primary, secondary, tolerance: tol, note, ...(origin ? { origin } : {}) };
  if (!common.length) return { ...base, status: "no_overlap", overlap: 0, breaches: 0, maxAbsDiff: null, maxRelDiff: null, worstAt: null, rows: [] };
  const rows = common.map((o) => {
    const other = bm.get(o.t)!;
    const absDiff = Math.abs(o.v - other);
    const relDiff = o.v === 0 && other === 0 ? 0 : absDiff / Math.max(Math.abs(o.v), Math.abs(other));
    return { t: o.t, a: o.v, b: other, absDiff, relDiff, ok: passes(absDiff, relDiff, tol) };
  });
  const breaches = rows.filter((r) => !r.ok).length;
  const worst = rows.reduce((w, r) => (r.relDiff > w.relDiff ? r : w), rows[0]);
  const maxAbs = Math.max(...rows.map((r) => r.absDiff));
  const maxRel = Math.max(...rows.map((r) => r.relDiff));
  // Minor: at most one in ten dates outside tolerance and none beyond three times it.
  const within3x = rows.every((r) => passes(r.absDiff, r.relDiff, { abs: tol.abs !== undefined ? tol.abs * 3 : undefined, rel: tol.rel !== undefined ? tol.rel * 3 : undefined }));
  const status: VerifyStatus = breaches === 0 ? "verified" : breaches <= rows.length / 10 && within3x ? "minor_diff" : "disputed";
  return { ...base, status, overlap: rows.length, breaches, maxAbsDiff: maxAbs, maxRelDiff: maxRel, worstAt: worst.t, rows };
}

/** Compare two single numbers (quotes). */
export function compareScalar(primary: string, secondary: string, a: number, b: number, tol: Tolerance, note?: string): Check {
  return compareSeries(primary, secondary, [{ t: "now", v: a }], [{ t: "now", v: b }], tol, 1, note);
}

export const singleSource = (primary: string, note: string): Check => ({
  status: "single_source", primary, secondary: null, overlap: 0, breaches: 0, maxAbsDiff: null, maxRelDiff: null, worstAt: null, tolerance: {}, note, rows: [],
});

export const secondFailed = (primary: string, secondary: string, note: string): Check => ({
  status: "second_source_failed", primary, secondary, overlap: 0, breaches: 0, maxAbsDiff: null, maxRelDiff: null, worstAt: null, tolerance: {}, note, rows: [],
});
