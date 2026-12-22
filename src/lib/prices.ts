import { fmtDate } from "./format";
import { barsChain, withFailover, type Provenance } from "./router";
import type { Keys } from "./vault";
import { alignReturns, type ReturnsMatrix } from "./returns";
import type { Bar } from "./transform";

export interface PriceSet { matrix: ReturnsMatrix; provenance: Provenance[]; names: string[]; warnings: string[] }

/** A one day move this large usually means an unadjusted split. */
export function splitWarnings(m: ReturnsMatrix): string[] {
  return m.columns.flatMap((c, i) => m.data.flatMap((r, t) => (Math.abs(r[i]) > 0.3 ? [`${c} moved ${(r[i] * 100).toFixed(0)}% on ${fmtDate(m.dates[t])}. Check for an unadjusted split.`] : [])));
}

const WITH_DIVIDENDS = new Set(["EODHD", "yfinance (service)"]);
/** Some adjusted prices add dividends back and the rest do not, so a mix flatters the shares that have them. */
export function basisWarning(names: string[], provenance: Provenance[]): string[] {
  const has = names.filter((_, i) => WITH_DIVIDENDS.has(provenance[i]?.used ?? ""));
  return has.length && has.length < names.length ? [`${has.join(", ")} came from a source that counts dividends. The others leave dividends out, so returns are not fully comparable. Wait a minute and analyse again to load them all from one source.`] : [];
}

/** Prices loaded in the last 15 minutes. Massive allows 5 free calls a minute, so a longer list finishes on a second try. */
const recent = new Map<string, { at: number; bars: Bar[]; provenance: Provenance }>();
const KEEP_MS = 15 * 60_000;
export const forgetPrices = () => recent.clear();

/** Daily bars for analysis, preferring sources that adjust for splits. */
export async function loadReturns(symbols: string[], keys: Keys, serviceOn: boolean): Promise<PriceSet> {
  const bars: Record<string, Bar[]> = {};
  const provenance: Provenance[] = [];
  for (const s of symbols) {
    const kept = recent.get(s);
    if (kept && Date.now() - kept.at < KEEP_MS) { bars[s] = kept.bars; provenance.push(kept.provenance); continue; }
    const chain = barsChain(s, keys, serviceOn, { adjusted: true });
    if (!chain.length) throw new Error("No price source available. Unlock the Vault with a Massive, EODHD, FinImpulse or Alpha Vantage key.");
    const r = await withFailover(`${s} daily bars (analysis)`, chain);
    provenance.push(r.provenance);
    if (!r.data?.length) {
      const tried = r.provenance.attempts.map((a) => `${a.source}: ${a.error}`).join("; ");
      const wait = /this minute|\(429\)/.test(tried) ? " Wait a minute and try again. Prices already loaded are kept." : "";
      throw new Error(`No price data for ${s}. ${tried}.${wait}`);
    }
    bars[s] = r.data;
    recent.set(s, { at: Date.now(), bars: r.data, provenance: r.provenance });
  }
  const matrix = alignReturns(bars);
  if (matrix.data.length < 30) throw new Error(`Only ${matrix.data.length} shared trading days. Need at least 30.`);
  const mixed = basisWarning(symbols, provenance);
  // Forget the odd ones out, so the next try can load every share from one source.
  if (mixed.length) symbols.forEach((s, i) => { if (WITH_DIVIDENDS.has(provenance[i].used ?? "")) recent.delete(s); });
  return { matrix, provenance, names: symbols, warnings: [...splitWarnings(matrix), ...mixed] };
}

export const parseSymbols = (s: string, max = 10) => [...new Set(s.split(/[,\s]+/).map((x) => x.toUpperCase()).filter(Boolean))].slice(0, max);
