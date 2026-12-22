const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** 250000000000 becomes "250.0bn". Text that is not a number is returned unchanged. */
export function fmtBig(raw: string | undefined): string {
  const n = Number(raw);
  if (!raw || !Number.isFinite(n)) return raw ?? "";
  for (const [size, unit] of [[1e12, "tn"], [1e9, "bn"], [1e6, "m"]] as const) if (Math.abs(n) >= size) return `${(n / size).toFixed(1)}${unit}`;
  return raw;
}

/** A fraction such as "0.031" shown as "3.1%". */
export function fmtFraction(raw: string | undefined): string {
  const n = Number(raw);
  return raw && Number.isFinite(n) ? `${(n * 100).toFixed(1)}%` : raw ?? "";
}

/** Turns an observation date (yyyy-mm-dd) into "21 Dec 2026". A label only, so no clock or timezone is involved. */
export function fmtDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  const month = m && MONTHS[Number(m[2]) - 1];
  return m && month ? `${Number(m[3])} ${month} ${m[1]}` : iso;
}
