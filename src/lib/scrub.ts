// Remove anything that could carry a BYOK key before an event leaves the app.
const SECRET = /(x-provider-key|api[_-]?key|apikey|authorization|token|secret)/i;

export function scrubEvent<T extends { request?: { headers?: Record<string, unknown>; query_string?: unknown; cookies?: unknown; data?: unknown } }>(event: T): T {
  const r = event.request;
  if (r) {
    if (r.headers) for (const k of Object.keys(r.headers)) if (SECRET.test(k)) r.headers[k] = "[Filtered]";
    delete r.cookies;
    delete r.data;
    r.query_string = "[Filtered]";
  }
  return event;
}
