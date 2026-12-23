// Loads a series and its second source, then compares them. Runs on the server, or in the browser when a source only answers browsers.
import { findPair } from "./check-pairs";
import { compareSeries, secondFailed, singleSource, toMonthly, type Check, type Obs } from "./verify";
import type { Series } from "./series";
import { applyMeasure } from "./transform";

export interface Checked { series: Series; secondary: Series | null; check: Check; needsKey?: boolean }

/** The error code, whether it was thrown here or came back in a reply from our server. */
const codeOf = (e: unknown) => { const x = e as { code?: string; body?: { error?: string } } | null; return x?.code ?? x?.body?.error; };
const obs = (s: Series): Obs[] => s.points.map((p) => ({ t: p.date, v: p.value }));

/** Resolve the requested series and check it against its pair. Always returns a check, never silently skips. */
export async function crossCheck(ref: string, get: (ref: string) => Promise<Series>): Promise<Checked> {
  const series = await get(ref);
  const hit = findPair(ref);
  if (!hit) {
    return { series, secondary: null, check: singleSource(series.ref, "No independent free second source is configured for this series. Treat the figures as unverified.") };
  }
  let secondary: Series;
  try {
    secondary = await get(hit.other);
  } catch (e) {
    // A key that has not been added is a choice, not a fault.
    if (codeOf(e) === "key_needed") return { series, secondary: null, check: singleSource(series.ref, `${(e as Error).message.replace(/^[^.]* need /, "A second source is ready once you add ")}`), needsKey: true };
    return { series, secondary: null, check: secondFailed(series.ref, hit.other, `Second source ${hit.other} failed: ${(e as Error).message}`) };
  }
  if (hit.pair.inverse) secondary = { ...secondary, title: `${secondary.title}, turned over`, units: undefined, points: secondary.points.flatMap((p) => (p.value ? [{ date: p.date, value: 1 / p.value }] : [])) };
  let a = obs(series);
  let b = obs(secondary);
  if (hit.pair.monthly) { a = toMonthly(a); b = toMonthly(b); }
  if (hit.pair.yoy) {
    const f = (x: Series) => applyMeasure(x.points, "yoy", x.frequency).map((p) => ({ t: p.date, v: p.value }));
    a = f(series); b = f(secondary);
  }
  return { series, secondary, check: compareSeries(series.ref, secondary.ref, a, b, hit.pair.tol, hit.pair.monthly ? 24 : 60, hit.pair.note, hit.pair.origin) };
}
