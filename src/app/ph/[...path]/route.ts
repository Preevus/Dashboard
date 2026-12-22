import type { NextRequest } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** PostHog reverse proxy, so ad blockers stay out of the way. Only these headers go on: a plain rewrite would also send the login cookie. */
const PASS = ["content-type", "content-encoding", "accept", "user-agent", "referer", "origin", "x-forwarded-for"];
const BACK = ["content-type", "cache-control", "etag", "retry-after"];

async function relay(req: NextRequest) {
  const from = new URL(req.url), path = from.pathname.replace(/^\/ph/, "");
  const host = path.startsWith("/static/") ? "us-assets.i.posthog.com" : "us.i.posthog.com";
  const headers = new Headers(), out = new Headers();
  for (const h of PASS) { const v = req.headers.get(h); if (v) headers.set(h, v); }
  try {
    const up = await fetch(`https://${host}${path}${from.search}`, { method: req.method, headers, body: req.method === "POST" ? await req.arrayBuffer() : undefined, cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(20_000) });
    for (const h of BACK) { const v = up.headers.get(h); if (v) out.set(h, v); }
    return new Response(up.body, { status: up.status, headers: out });
  } catch { return new Response(null, { status: 502 }); }
}
export { relay as GET, relay as POST };
