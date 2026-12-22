import { parseObsDate } from "../freshness";
import { SourceError, decodeBytes, finishSeries, parseCsv, upstream, type Point, type Series } from "../series";

const CITATION = "Reserve Bank of Australia, Statistical Tables (https://www.rba.gov.au/statistics/tables/), CC BY 4.0. RBA financial data is provided as is and is not an administered financial benchmark.";
const TABLE_RE = /^[A-Za-z]\d+(?:\.\d+)?$/;
const SERIES_RE = /^[A-Za-z0-9_]+$/;

/** rba:F1/FIRMMCRTD. Reads the table CSV and picks the column whose Series ID row matches. */
export async function rbaSeries(table: string, seriesId: string): Promise<Series> {
  if (!TABLE_RE.test(table) || !SERIES_RE.test(seriesId)) throw new SourceError("bad_ref", "RBA refs look like rba:F1/FIRMMCRTD.", 400);
  const code = table.toUpperCase();
  const r = await upstream(`https://www.rba.gov.au/statistics/tables/csv/${code.toLowerCase()}-data.csv`, {}, 30000);
  if (!r.ok) throw new SourceError("rba_rejected", `RBA returned HTTP ${r.status} for table ${code}.`, 502);
  const rows = parseCsv(decodeBytes(await r.arrayBuffer()));
  const labels: Record<string, string[]> = {};
  let dataStart = -1;
  for (let i = 1; i < Math.min(rows.length, 60); i++) {
    const key = rows[i][0]?.trim().toLowerCase();
    if (!key) continue;
    if (!(key in labels)) labels[key] = rows[i].slice(1).map((c) => c.trim());
    if (key === "series id") { dataStart = i + 1; break; }
  }
  if (dataStart < 0) throw new SourceError("unexpected_shape", `RBA table ${code} has no Series ID row.`, 502);
  const j = labels["series id"].findIndex((s) => s.toUpperCase() === seriesId.toUpperCase());
  if (j < 0) throw new SourceError("unknown_series", `Series ${seriesId} is not in RBA table ${code}.`, 404);
  const points: Point[] = [];
  for (const row of rows.slice(dataStart)) {
    const d = parseObsDate(row[0]) ?? parseMonYear(row[0]) ?? parseSlashDate(row[0]);
    const v = Number(row[j + 1]);
    if (d && row[j + 1] !== undefined && row[j + 1].trim() !== "" && Number.isFinite(v)) points.push({ date: d, value: v });
  }
  const t = rows[0]?.[0]?.trim() ?? code;
  return finishSeries({
    ref: `rba:${code}/${seriesId.toUpperCase()}`,
    title: labels["title"]?.[j] ? `${labels["title"][j]} (${t})` : t,
    units: labels["units"]?.[j],
    frequency: labels["frequency"]?.[j],
    citation: CITATION,
    points,
  });
}

/** Some RBA tables write day/month/year. Australian order, so this stays out of the shared date parser. */
function parseSlashDate(s: string | undefined): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec((s ?? "").trim());
  return m ? parseObsDate(`${m[3]}-${m[2]}-${m[1]}`) : null;
}

function parseMonYear(s: string | undefined): string | null {
  const m = /^([A-Za-z]{3})-(\d{4})$/.exec((s ?? "").trim());
  return m ? parseObsDate(`01-${m[1]}-${m[2]}`) : null;
}
