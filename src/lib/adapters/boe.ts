import { SourceError, finishSeries, inferFrequency, parseCsv, upstream, type Point, type Series } from "../series";

const CITATION = "Bank of England, Statistical Interactive Database (https://www.bankofengland.co.uk/boeapps/database/). Contains public sector information licensed under the Open Government Licence v3.0.";
const CODE_RE = /^[A-Za-z0-9]{3,12}$/;
const MON = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
export const BOE_TITLES: Record<string, string> = { IUDBEDR: "Official Bank Rate", XUDLUSS: "Spot exchange rate, US dollar into Sterling" };

/** IADB dates look like "02 Jan 2026". */
export function boeDate(s: string): string | null {
  const m = /^(\d{1,2})[ -]([A-Za-z]{3})[ -](\d{4})$/.exec(s.trim());
  if (!m) return null;
  const mo = MON.indexOf(m[2].toLowerCase());
  if (mo < 0) return null;
  const d = new Date(Date.UTC(+m[3], mo, +m[1]));
  return d.getUTCMonth() === mo && d.getUTCDate() === +m[1] ? d.toISOString().slice(0, 10) : null;
}

/** boe:IUDBEDR . Any IADB series code works. Needs no key. */
export async function boeSeries(code: string): Promise<Series> {
  if (!CODE_RE.test(code)) throw new SourceError("bad_ref", "BoE refs look like boe:IUDBEDR (an IADB series code).", 400);
  const c = code.toUpperCase();
  const from = `01/Jan/${new Date().getUTCFullYear() - 2}`;
  const q = new URLSearchParams({ "csv.x": "yes", Datefrom: from, Dateto: "now", SeriesCodes: c, CSVF: "TN", UsingCodes: "Y", VPD: "Y", VFD: "N" });
  const r = await upstream(`https://www.bankofengland.co.uk/boeapps/database/_iadb-fromshowcolumns.asp?${q}`, { headers: { Accept: "text/csv" } }, 30000);
  if (!r.ok) throw new SourceError("boe_rejected", `Bank of England returned HTTP ${r.status} for ${c}.`, 502);
  const text = (await r.text()).replace(/^\uFEFF/, "");
  if (/^\s*</.test(text)) throw new SourceError("unexpected_shape", `Bank of England returned a web page, not CSV, for ${c}. The code may be wrong.`, 502);
  const rows = parseCsv(text).filter((x) => x.length > 1);
  const head = rows[0]?.map((h) => h.trim().toUpperCase());
  const col = head?.indexOf(c) ?? -1;
  if (!head || head[0] !== "DATE" || col < 1) throw new SourceError("unexpected_shape", `Bank of England CSV for ${c} had no DATE and ${c} columns.`, 502);
  const points: Point[] = rows.slice(1).flatMap((x) => {
    const d = boeDate(x[0] ?? "");
    const v = Number(x[col]);
    return d && x[col]?.trim() && Number.isFinite(v) ? [{ date: d, value: v }] : [];
  });
  if (!points.length) throw new SourceError("not_found", `Bank of England has no observations for ${c}.`, 404);
  return finishSeries({ ref: `boe:${c}`, title: BOE_TITLES[c] ? `${BOE_TITLES[c]} (${c})` : `Bank of England ${c}`, frequency: inferFrequency(points), citation: CITATION, points });
}
