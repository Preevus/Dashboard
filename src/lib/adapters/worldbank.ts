import { parseObsDate } from "../freshness";
import { SourceError, finishSeries, retryImf, upstream, type Series } from "../series";

const CITATION = "World Bank, World Development Indicators (https://data.worldbank.org). CC BY 4.0.";
/** A year's figure is dated 1 January and stays the latest until the next one comes out, up to a year and a half after the year ends. */
export const MAX_AGE_WORLD_BANK = 920;

/** worldbank:AUS/NY.GDP.MKTP.KD.ZG . No key. One country or group, yearly figures. */
export async function worldbankSeries(country: string, indicator: string): Promise<Series> {
  if (!/^[A-Za-z0-9]{2,3}$/.test(country) || !/^[A-Za-z0-9_.]{3,40}$/.test(indicator)) throw new SourceError("bad_ref", "World Bank refs look like worldbank:AUS/NY.GDP.MKTP.KD.ZG (country, then indicator).", 400);
  const r = await retryImf(() => upstream(`https://api.worldbank.org/v2/country/${country}/indicator/${indicator}?format=json&per_page=200`, {}, 25000));
  if (!r.ok) throw new SourceError("worldbank_rejected", `The World Bank data service is not answering properly (HTTP ${r.status}). Try again in a few minutes.`, 502);
  const body = (await r.json().catch(() => null)) as [unknown, { indicator?: { value?: string }; country?: { value?: string }; date?: string; value?: number | null }[] | null] | null;
  if (!Array.isArray(body)) throw new SourceError("unexpected_shape", "The World Bank reply was not readable.", 502);
  const rows = Array.isArray(body[1]) ? body[1] : [];
  if (!rows.length) throw new SourceError("not_found", `The World Bank has no data for ${country}/${indicator}.`, 404);
  const points = rows.flatMap((x) => { const d = parseObsDate(x.date); return d && typeof x.value === "number" ? [{ date: d, value: x.value }] : []; });
  return finishSeries({ ref: `worldbank:${country.toUpperCase()}/${indicator.toUpperCase()}`, title: `${rows[0].country?.value ?? country}: ${rows[0].indicator?.value ?? indicator}`, frequency: "A", citation: CITATION, points, ...(/^(AUS|AU)$/i.test(country) && /^(NY|NE)\./i.test(indicator) ? { note: "The World Bank counts Australian output in years ending 30 June, so this can differ from calendar year figures." } : {}) }, undefined, MAX_AGE_WORLD_BANK);
}
