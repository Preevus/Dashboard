// Client helper: call the proxy with the in-memory key. Keys go in a header, never in the URL.
export class ProxyError extends Error {
  constructor(message: string, public status: number, public body: unknown) { super(message); }
}

async function parse<T>(r: Response): Promise<T> {
  const text = await r.text();
  let body: unknown = text;
  try { body = JSON.parse(text); } catch { /* csv or text */ }
  if (!r.ok) {
    const msg = typeof body === "object" && body && "message" in body ? String((body as { message: unknown }).message) : `HTTP ${r.status}`;
    throw new ProxyError(msg, r.status, body);
  }
  return body as T;
}

export async function proxyFetch<T = unknown>(provider: string, params: Record<string, string>, key?: string): Promise<T> {
  const qs = new URLSearchParams(params).toString();
  return parse<T>(await fetch(`/api/data/${provider}?${qs}`, { headers: key ? { "x-provider-key": key } : {} }));
}

export async function proxyPost<T = unknown>(provider: string, path: string, body: object, key?: string): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (key) headers["x-provider-key"] = key;
  return parse<T>(await fetch(`/api/data/${provider}?${new URLSearchParams({ path })}`, { method: "POST", headers, body: JSON.stringify(body) }));
}

/** Calls the optional Python service (Riskfolio, yfinance) through the Next route. The service token never reaches the browser. */
export async function serviceFetch<T = unknown>(action: "history" | "quote" | "targets" | "optimise", input: Record<string, string> | object): Promise<T> {
  if (action === "optimise") {
    return parse<T>(await fetch("/api/service/optimise", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) }));
  }
  return parse<T>(await fetch(`/api/service/${action}?${new URLSearchParams(input as Record<string, string>)}`));
}
