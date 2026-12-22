import { proxyFetch } from "./client-fetch";
import { AU_INDICATORS, fredIds, HISTORY_START, INDICATORS, prepare, scoreIndicator, type Obs, type Scored } from "./consumer";
import { fredObservations } from "./fred-client";
import { follow, type Progress } from "./progress";
import type { Series } from "./series";

export type Country = "us" | "au";
export interface Loaded { scored: Scored[]; failed: string[] }

/** Complete results stay for the visit, so moving between pages does not fetch 40 or more series again. */
const kept = new Map<Country, Loaded>();
export const keptResult = (c: Country) => kept.get(c) ?? null;
const running = new Map<Country, ReturnType<typeof follow<Loaded>>>();

/** One load per country at a time, so switching country and back joins the load already under way. */
export function loadHealth(country: Country, key: string, onProgress: Progress): Promise<Loaded> {
  const now = running.get(country) ?? follow((report) => fetchAll(country, key, report).finally(() => running.delete(country)));
  running.set(country, now);
  now.watch(onProgress);
  return now.done;
}

/** Fetches every series, four at a time, then scores the measures. A series that fails is named and left out. */
async function fetchAll(country: Country, key: string, onProgress: Progress): Promise<Loaded> {
  const list = country === "us" ? INDICATORS : AU_INDICATORS;
  const ids = country === "us" ? fredIds() : [...new Set(list.flatMap((i) => i.needs ?? []))];
  const data: Record<string, Obs[]> = {}, scored: Scored[] = [], failed: string[] = [];
  let next = 0, done = 0;
  const worker = async () => {
    while (next < ids.length) {
      const id = ids[next++];
      try { data[id] = country === "us" ? await fredObservations(id, key, HISTORY_START) : (await proxyFetch<Series>("rba", { series: id })).points.filter((p) => p.date >= HISTORY_START); }
      catch (e) { failed.push(`${id}: ${(e as Error).message}`); }
      onProgress(++done, ids.length);
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  for (const ind of list) {
    try { scored.push(scoreIndicator(ind, prepare(ind, data))); }
    catch (e) { failed.push(`${ind.label}: ${(e as Error).message}`); }
  }
  const out = { scored, failed };
  if (!failed.length) kept.set(country, out);
  return out;
}
