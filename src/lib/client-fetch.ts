// Client helper: call the proxy with the in-memory key. Keys go in a header, never in the URL.
export async function proxyFetch<T = unknown>(provider: string, params: Record<string, string>, key?: string): Promise<T> {
  const qs = new URLSearchParams(params).toString();
  const r = await fetch(`/api/data/${provider}?${qs}`, { headers: key ? { "x-provider-key": key } : {} });
  const text = await r.text();
  let body: unknown = text;
  try { body = JSON.parse(text); } catch { /* csv or text */ }
  if (!r.ok) {
    const msg = typeof body === "object" && body && "message" in body ? String((body as { message: unknown }).message) : `HTTP ${r.status}`;
    throw new Error(msg);
  }
  return body as T;
}
