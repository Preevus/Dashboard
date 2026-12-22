// Single freshness gate, ported from treasury-fred-mcp (tfm/freshness.py).
// A series is blocked when its latest observation is more than MAX_AGE_DAYS before today in AEST (Australia/Brisbane).
export const MAX_AGE_DAYS = 365;
/** Company annual reports come out up to about three months after the year ends, so the last one is over a year old until then. */
export const MAX_AGE_ANNUAL_REPORT = 470;

export function todayAEST(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Brisbane" }).format(now);
}

export function nowAEST(now: Date = new Date()): string {
  const s = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Australia/Brisbane",
    dateStyle: "short",
    timeStyle: "medium",
  }).format(now);
  return `${s} AEST`;
}

/** Parse a source date or SDMX style period. Periods map to their first day (the literal rule). */
export function parseObsDate(value: unknown): string | null {
  if (value == null) return null;
  const s = String(value).trim();
  if (!s) return null;
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (iso) return valid(+iso[1], +iso[2], +iso[3]);
  let m = /^(\d{4})-?M(\d{1,2})$/i.exec(s);
  if (m) return valid(+m[1], +m[2], 1);
  m = /^(\d{4})-?Q([1-4])$/i.exec(s);
  if (m) return valid(+m[1], (+m[2] - 1) * 3 + 1, 1);
  m = /^(\d{4})-(\d{2})$/.exec(s);
  if (m) return valid(+m[1], +m[2], 1);
  m = /^(\d{4})$/.exec(s);
  if (m) return valid(+m[1], 1, 1);
  const d = /^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/.exec(s);
  if (d) {
    const mon = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"].indexOf(
      d[2].toLowerCase(),
    );
    if (mon >= 0) return valid(+d[3], mon + 1, +d[1]);
  }
  return null;
}

function valid(y: number, mo: number, d: number): string | null {
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return dt.toISOString().slice(0, 10);
}

export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
}

export interface Freshness {
  fresh: boolean;
  latest: string | null;
  ageDays: number | null;
  reason?: string;
}

export function checkFresh(latest: unknown, now: Date = new Date(), maxDays = MAX_AGE_DAYS): Freshness {
  const d = parseObsDate(latest);
  if (!d) return { fresh: false, latest: null, ageDays: null, reason: "latest observation date is unreadable" };
  const age = daysBetween(d, todayAEST(now));
  if (age > maxDays) {
    return {
      fresh: false,
      latest: d,
      ageDays: age,
      reason: `latest observation ${d} is ${age} days before today in AEST, over the ${maxDays} day limit`,
    };
  }
  return { fresh: true, latest: d, ageDays: age };
}
