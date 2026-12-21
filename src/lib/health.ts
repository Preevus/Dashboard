import { PROVIDERS } from "./providers";
import { proxyFetch } from "./client-fetch";

export interface Health { id: string; label: string; ok: boolean; ms: number; detail: string }

export async function testProvider(id: string, key?: string): Promise<Health> {
  const p = PROVIDERS[id];
  const t0 = performance.now();
  if (!p?.enabled) return { id, label: p?.label ?? id, ok: false, ms: 0, detail: p?.note ?? "disabled" };
  try {
    await proxyFetch(id, { path: p.healthPath }, key);
    return { id, label: p.label, ok: true, ms: Math.round(performance.now() - t0), detail: "reachable" };
  } catch (e) {
    return { id, label: p.label, ok: false, ms: Math.round(performance.now() - t0), detail: (e as Error).message };
  }
}
