import { parseObsDate } from "../freshness";
import { SourceError, parseCsv, type Point } from "../series";

/** Points from an SDMX CSV reply. Refuses a reply that holds more than one series, because mixing them would give wrong figures. */
export function sdmxPoints(text: string, who: string): Point[] {
  const [head, ...rows] = parseCsv(text.replace(/^\uFEFF/, ""));
  const t = head?.indexOf("TIME_PERIOD") ?? -1, v = head?.indexOf("OBS_VALUE") ?? -1;
  if (t < 0 || v < 0) throw new SourceError("unexpected_shape", `The ${who} reply has no TIME_PERIOD and OBS_VALUE columns.`, 502);
  const seen = new Set<string>();
  return rows.flatMap((row) => {
    const d = parseObsDate(row[t]), n = Number(row[v]);
    if (!d) return [];
    if (seen.has(d)) throw new SourceError("bad_ref", `That ${who} key matches more than one series. Name every part.`, 400);
    seen.add(d);
    return row[v]?.trim() && Number.isFinite(n) ? [{ date: d, value: n }] : [];
  });
}
