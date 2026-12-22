import { barsChain, withFailover, type Provenance } from "./router";
import type { Keys } from "./vault";
import { alignReturns, type ReturnsMatrix } from "./returns";
import type { Bar } from "./transform";

export interface PriceSet { matrix: ReturnsMatrix; provenance: Provenance[]; names: string[]; warnings: string[] }

/** A one day move this large usually means an unadjusted split. */
export function splitWarnings(m: ReturnsMatrix): string[] {
  return m.columns.flatMap((c, i) => m.data.flatMap((r, t) => (Math.abs(r[i]) > 0.35 ? [`${c} moved ${(r[i] * 100).toFixed(0)}% on ${m.dates[t]}. Check for an unadjusted split.`] : [])));
}

/** Daily bars for analysis, preferring sources that adjust for splits. */
export async function loadReturns(symbols: string[], keys: Keys, serviceOn: boolean): Promise<PriceSet> {
  const bars: Record<string, Bar[]> = {};
  const provenance: Provenance[] = [];
  for (const s of symbols) {
    const chain = barsChain(s, keys, serviceOn, { adjusted: true });
    if (!chain.length) throw new Error("No price source available. Unlock the Vault with a Massive, EODHD, FinImpulse or Alpha Vantage key.");
    const r = await withFailover(`${s} daily bars (analysis)`, chain);
    provenance.push(r.provenance);
    if (!r.data?.length) throw new Error(`No price data for ${s}.`);
    bars[s] = r.data;
  }
  const matrix = alignReturns(bars);
  if (matrix.data.length < 30) throw new Error(`Only ${matrix.data.length} shared trading days. Need at least 30.`);
  return { matrix, provenance, names: symbols, warnings: splitWarnings(matrix) };
}

export const parseSymbols = (s: string, max = 10) => [...new Set(s.split(/[,\s]+/).map((x) => x.toUpperCase()).filter(Boolean))].slice(0, max);
