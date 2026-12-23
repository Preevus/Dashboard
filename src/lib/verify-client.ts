import { findPair, keyHeaders } from "./check-pairs";
import { ProxyError, proxyFetch, tracked } from "./client-fetch";
import { crossCheck, type Checked } from "./compare-sources";
import { parseRef } from "./refs-client";
import type { Series } from "./series";

const viaBrowser = (ref?: string) => !!ref && /^eia:/i.test(ref.trim());

/** A series with its two source check. Our server does it, except where a source only answers browsers. */
export async function loadChecked(ref: string, keys: Record<string, string>): Promise<Checked> {
  if (viaBrowser(ref) || viaBrowser(findPair(ref)?.other)) return crossCheck(ref, (r) => { const id = parseRef(r); return proxyFetch<Series>(id, { series: r }, keys[id]); });
  const r = await tracked("two source check", ref, "/api/verify", `/api/verify?${new URLSearchParams({ ref })}`, { headers: keyHeaders(ref, keys) });
  const body = (await r.json().catch(() => ({}))) as Partial<Checked> & { message?: string };
  if (!r.ok || !body.series || !body.check) throw new ProxyError(body.message ?? `HTTP ${r.status}`, r.status, body);
  return { series: body.series, secondary: body.secondary ?? null, check: body.check };
}
