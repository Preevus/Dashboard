// Local guard that keeps verification inside free tiers. The provider's own counter is authoritative;
// this only stops the dashboard from burning a small free allowance. Periods are counted in AEST.
export interface Limit { per: "month" | "day" | "minute"; max: number; reserve: number }

export const FREE_LIMITS: Record<string, Limit> = {
  finimpulse: { per: "month", max: 500, reserve: 20 },
  alphavantage: { per: "day", max: 25, reserve: 1 },
  eodhd: { per: "day", max: 20, reserve: 2 },
  massive: { per: "minute", max: 5, reserve: 0 },
  finnhub: { per: "minute", max: 60, reserve: 5 },
};

export interface Store { get(k: string): string | null; set(k: string, v: string): void }

const memory = new Map<string, string>();
export const defaultStore: Store = {
  get: (k) => { try { return localStorage.getItem(k) ?? memory.get(k) ?? null; } catch { return memory.get(k) ?? null; } },
  set: (k, v) => { memory.set(k, v); try { localStorage.setItem(k, v); } catch { /* private mode */ } },
};

export function periodKey(per: Limit["per"], now: Date = new Date()): string {
  const s = new Intl.DateTimeFormat("sv-SE", { timeZone: "Australia/Brisbane", dateStyle: "short", timeStyle: "short" }).format(now); // 2026-12-21 22:23
  return per === "month" ? s.slice(0, 7) : per === "day" ? s.slice(0, 10) : s.slice(0, 16);
}

export function used(provider: string, store: Store = defaultStore, now: Date = new Date()): number {
  const lim = FREE_LIMITS[provider];
  if (!lim) return 0;
  return Number(store.get(`frd.quota.${provider}.${periodKey(lim.per, now)}`) ?? 0);
}

export function canSpend(provider: string, store: Store = defaultStore, now: Date = new Date()): { ok: boolean; used: number; max: number } {
  const lim = FREE_LIMITS[provider];
  if (!lim) return { ok: true, used: 0, max: Infinity };
  const u = used(provider, store, now);
  return { ok: u < lim.max - lim.reserve, used: u, max: lim.max };
}

export function spend(provider: string, store: Store = defaultStore, now: Date = new Date()): void {
  const lim = FREE_LIMITS[provider];
  if (!lim) return;
  store.set(`frd.quota.${provider}.${periodKey(lim.per, now)}`, String(used(provider, store, now) + 1));
}

export class QuotaError extends Error {}
/** Run fn only when the free allowance has room. Counts the call before it runs, since failed calls usually count too. */
export async function guarded<T>(provider: string, fn: () => Promise<T>): Promise<T> {
  const c = canSpend(provider);
  if (!c.ok) throw new QuotaError(`free quota guard: ${c.used} of ${c.max} used this ${FREE_LIMITS[provider].per}`);
  spend(provider);
  return fn();
}
