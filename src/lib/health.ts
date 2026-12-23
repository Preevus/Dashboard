import { PROVIDERS } from "./providers";
import { proxyFetch } from "./client-fetch";
import { spend } from "./quota";

export interface Health { id: string; label: string; ok: boolean; ms: number; detail: string }

export async function testProvider(id: string, key?: string): Promise<Health> {
  const p = PROVIDERS[id];
  const t0 = performance.now();
  if (!p?.enabled) return { id, label: p?.label ?? id, ok: false, ms: 0, detail: p?.note ?? "disabled" };
  try {
    if (key) spend(id);
    // The marker makes each address new, so a stored copy cannot answer for the source. Sources with a healthRef are asked for real figures, so a refusal inside a normal reply is caught.
    const ask: Record<string, string> = p.healthRef ? { series: p.healthRef, healthcheck: String(Date.now()) } : { path: p.healthPath, healthcheck: String(Date.now()) };
    const body = await proxyFetch<Record<string, unknown> | null>(id, ask, key);
    // Alpha Vantage reports a bad key or a used up limit inside a successful reply.
    if (id === "alphavantage" && !(body && typeof body === "object" && "Global Quote" in body)) throw new Error(key ? "Key refused, or today's free limit is used up." : "Needs your key in the Vault.");
    return { id, label: p.label, ok: true, ms: Math.round(performance.now() - t0), detail: "reachable" };
  } catch (e) {
    return { id, label: p.label, ok: false, ms: Math.round(performance.now() - t0), detail: (e as Error).message };
  }
}
