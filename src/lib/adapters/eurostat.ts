import { parseObsDate, todayAEST } from "../freshness";
import { SourceError, finishSeries, inferFrequency, upstream, type Series } from "../series";

const CITATION = "Eurostat (https://ec.europa.eu/eurostat). CC BY 4.0.";
interface Stat { label?: string; id?: string[]; size?: number[]; value?: Record<string, number | null>; dimension?: Record<string, { category?: { index?: Record<string, number>; label?: Record<string, string> } }> }

/** eurostat:une_rt_m/geo=EA21&s_adj=SA&age=TOTAL&sex=T&unit=PC_ACT . No key. Every part except time must name one value. */
export async function eurostatSeries(set: string, filter: string): Promise<Series> {
  if (!/^[a-z0-9_]{3,40}$/i.test(set) || !/^[A-Za-z0-9_]+=[A-Za-z0-9_-]+(&[A-Za-z0-9_]+=[A-Za-z0-9_-]+)*$/.test(filter)) throw new SourceError("bad_ref", "Eurostat refs look like eurostat:une_rt_m/geo=EA21&s_adj=SA&age=TOTAL&sex=T&unit=PC_ACT.", 400);
  const start = Number(todayAEST().slice(0, 4)) - 20;
  const r = await upstream(`https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/${set}?${filter}&sinceTimePeriod=${start}`, {}, 25000);
  if (r.status === 404 || r.status === 400) throw new SourceError("not_found", `Eurostat has no data for ${set} with those choices.`, 404);
  if (!r.ok) throw new SourceError("eurostat_rejected", `Eurostat returned HTTP ${r.status}. Try again later.`, 502);
  const j = (await r.json().catch(() => null)) as Stat | null, time = j?.dimension?.time?.category?.index;
  if (!j?.id || !j.size || !j.value || !time) throw new SourceError("unexpected_shape", "The Eurostat reply was not readable.", 502);
  const others = j.id.flatMap((d, i) => (d === "time" ? [] : [{ d, n: j.size![i] }]));
  if (others.some((x) => x.n === 0)) throw new SourceError("not_found", `Eurostat has no data for ${set} with those choices.`, 404);
  const wide = others.filter((x) => x.n > 1).map((x) => x.d);
  if (wide.length) throw new SourceError("bad_ref", `That Eurostat reference matches more than one series. Also choose: ${wide.join(", ")}.`, 400);
  // With one value for every other part, a figure's position is its place in time.
  const points = Object.entries(time).flatMap(([p, i]) => { const d = parseObsDate(p), v = j.value![String(i)]; return d && typeof v === "number" ? [{ date: d, value: v }] : []; });
  const place = Object.values(j.dimension?.geo?.category?.label ?? {})[0];
  return finishSeries({ ref: `eurostat:${set}/${filter}`, title: `${place ? `${place}: ` : ""}${j.label ?? set}`, frequency: inferFrequency(points), citation: CITATION, points });
}
