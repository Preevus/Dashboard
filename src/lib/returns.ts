import type { Bar } from "./transform";

export interface ReturnsMatrix { dates: string[]; columns: string[]; data: number[][] }

/** Simple daily returns on the dates every symbol shares. */
export function alignReturns(bars: Record<string, Bar[]>): ReturnsMatrix {
  const cols = Object.keys(bars);
  if (cols.length < 2) return { dates: [], columns: cols, data: [] };
  const closes = cols.map((c) => new Map(bars[c].map((b) => [b.time, b.close])));
  const common = [...closes[0].keys()].filter((d) => closes.every((m) => m.has(d))).sort();
  const dates: string[] = [];
  const data: number[][] = [];
  for (let i = 1; i < common.length; i++) {
    const row = closes.map((m) => m.get(common[i])! / m.get(common[i - 1])! - 1);
    if (row.every(Number.isFinite)) { dates.push(common[i]); data.push(row); }
  }
  return { dates, columns: cols, data };
}
