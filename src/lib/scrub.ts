// Remove anything that could carry a BYOK key before an event leaves the app.
const SECRET = /(x-provider-key|x-key-|registrationkey|userid|api[_-]?key|apikey|authorization|token|secret)/i;

const IN_TEXT = /((?:^|[?&])(?:api_?key|registrationkey|userid|api_token|token)=)[^&\s"'#]+/gi;
/** Blank out a key inside a web address. */
export const redact = (text: string) => text.replace(IN_TEXT, "$1[Filtered]");
/** The same, for every piece of text inside an object. Used on whatever the error and usage tools are about to send. */
export function redactDeep<T>(x: T, depth = 0): T {
  if (typeof x === "string") return redact(x) as T;
  if (!x || typeof x !== "object" || depth > 8) return x;
  const o = x as Record<string, unknown>;
  for (const k of Object.keys(o)) {
    // Sentry keeps live objects here and never sends them.
    if (k === "sdkProcessingMetadata") continue;
    const v = o[k];
    if (typeof v === "string") { const clean = redact(v); if (clean !== v) try { o[k] = clean; } catch { /* read only */ } }
    else if (v && typeof v === "object") redactDeep(v, depth + 1);
  }
  return x;
}

export function scrubEvent<T extends { request?: { headers?: Record<string, unknown>; query_string?: unknown; cookies?: unknown; data?: unknown } }>(event: T): T {
  const r = event.request;
  if (r) {
    if (r.headers) for (const k of Object.keys(r.headers)) if (SECRET.test(k)) r.headers[k] = "[Filtered]";
    delete r.cookies;
    delete r.data;
    r.query_string = "[Filtered]";
  }
  return redactDeep(event);
}
