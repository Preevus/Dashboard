// Server side cross-check pairs. Each pair names two independent publishers of the same quantity.
// IDs were confirmed to exist and be fresh through the FRED connector on 2026-12-21 AEST.
import { compareSeries, secondFailed, singleSource, toMonthly, type Check, type Obs, type Tolerance } from "./verify";
import { resolveRef } from "./refs";
import { SourceError, type Series } from "./series";
import { applyMeasure } from "./transform";

interface Pair { a: string; b: string; tol: Tolerance; monthly?: boolean; yoy?: boolean; note: string }

export const PAIRS: Pair[] = [
  {
    a: "rba:F1/FIRMMCRTD", b: "fred:IRSTCI01AUM156N", tol: { abs: 0.3 }, monthly: true,
    note: "RBA cash rate against the OECD monthly call money rate for Australia (via FRED). Compared as monthly means. Different measures (target versus market rate), so a small gap is expected.",
  },
  {
    a: "rba:F11.1/FXRUSD", b: "fred:DEXUSAL", tol: { rel: 0.005 },
    note: "RBA AUD/USD against the Federal Reserve H.10 AUD/USD (via FRED). Fixing times differ, so 0.5% is allowed.",
  },
  {
    a: "ecb:EXR/D.USD.EUR.SP00.A", b: "fred:DEXUSEU", tol: { rel: 0.005 },
    note: "ECB EUR/USD reference rate against the Federal Reserve H.10 EUR/USD (via FRED). Fixing times differ, so 0.5% is allowed.",
  },
  {
    a: "ust:nominal/10_yr", b: "fred:DGS10", tol: { abs: 0.02 },
    note: "Treasury daily par yield curve (home.treasury.gov) against FRED DGS10 (Federal Reserve H.15). Both trace back to Treasury, so this catches transcription and transport errors, not a revision at the source.",
  },
  {
    a: "ust:nominal/2_yr", b: "fred:DGS2", tol: { abs: 0.02 },
    note: "Treasury daily par yield curve against FRED DGS2 (Federal Reserve H.15). Both trace back to Treasury.",
  },
  {
    a: "ust:real/10_yr", b: "fred:DFII10", tol: { abs: 0.02 },
    note: "Treasury daily real yield curve against FRED DFII10 (Federal Reserve H.15). Both trace back to Treasury.",
  },
  {
    a: "boe:XUDLUSS", b: "fred:DEXUSUK", tol: { rel: 0.005 },
    note: "Bank of England spot USD per GBP against the Federal Reserve H.10 rate (via FRED). Fixing times differ, so 0.5% is allowed.",
  },
  {
    a: "ecb:HICP/M.U2.N.000000.4D0.INX", b: "fred:CP0000EZCCM086NEST", tol: { abs: 0.2 }, yoy: true,
    note: "Euro area HICP from the ECB Data Portal against Eurostat HICP for the changing euro area membership (via FRED), compared as year on year %. Index bases differ and the country set changed over time, so 0.2 percentage points is allowed.",
  },
];

const norm = (r: string) => r.trim().toLowerCase();

export function findPair(ref: string): { pair: Pair; other: string } | null {
  const r = norm(ref);
  for (const p of PAIRS) {
    if (norm(p.a) === r) return { pair: p, other: p.b };
    if (norm(p.b) === r) return { pair: p, other: p.a };
  }
  return null;
}

const obs = (s: Series): Obs[] => s.points.map((p) => ({ t: p.date, v: p.value }));

/** Resolve the requested series and check it against its pair. Always returns a check, never silently skips. */
export async function verifyRef(ref: string, key?: string): Promise<{ series: Series; secondary: Series | null; check: Check }> {
  const series = await resolveRef(ref, key);
  const hit = findPair(ref);
  if (!hit) {
    return { series, secondary: null, check: singleSource(series.ref, "No independent free second source is configured for this series. Treat the figures as unverified.") };
  }
  let secondary: Series;
  try {
    secondary = await resolveRef(hit.other, key);
  } catch (e) {
    const msg = e instanceof SourceError ? e.message : (e as Error).message;
    return { series, secondary: null, check: secondFailed(series.ref, hit.other, `Second source ${hit.other} failed: ${msg}`) };
  }
  let a = obs(series);
  let b = obs(secondary);
  if (hit.pair.monthly) { a = toMonthly(a); b = toMonthly(b); }
  if (hit.pair.yoy) {
    const f = (x: Series) => applyMeasure(x.points, "yoy", x.frequency).map((p) => ({ t: p.date, v: p.value }));
    a = f(series); b = f(secondary);
  }
  return { series, secondary, check: compareSeries(series.ref, secondary.ref, a, b, hit.pair.tol, hit.pair.monthly ? 24 : 60, hit.pair.note) };
}
