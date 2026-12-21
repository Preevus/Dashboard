import { NextResponse, type NextRequest } from "next/server";
import { buildUpstream, getProvider } from "@/lib/providers";
import { SourceError } from "@/lib/series";
import { secUserAgent } from "@/lib/adapters/sec";
import { resolveRef } from "@/lib/refs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BYTES = 5 * 1024 * 1024;

function fail(status: number, error: string, message: string) {
  return NextResponse.json({ error, message }, { status, headers: { "Cache-Control": "no-store" } });
}

// BYOK: the key arrives per request in x-provider-key. It is never stored or logged here.
export async function GET(req: NextRequest, ctx: { params: Promise<{ provider: string }> }) {
  const { provider: id } = await ctx.params;
  const p = getProvider(id);
  if (!p) return fail(404, "unknown_provider", `Unknown provider '${id}'.`);
  if (!p.enabled) return fail(404, "provider_disabled", `${p.label} is disabled. ${p.note ?? ""}`.trim());

  const key = req.headers.get("x-provider-key")?.trim() || undefined;
  const sp = req.nextUrl.searchParams;
  const headers = { "Cache-Control": key ? "private, no-store" : p.ttl > 0 ? `public, s-maxage=${p.ttl}, stale-while-revalidate=${p.ttl * 2}` : "no-store" };

  try {
    const ref = sp.get("series");
    if (ref) {
      if (!p.adapter) return fail(400, "no_adapter", `${p.label} has no series adapter. Use ?path=.`);
      if (!ref.toLowerCase().startsWith(`${p.adapter}:`)) return fail(400, "bad_ref", `Ref must start with ${p.adapter}:.`);
      return NextResponse.json(await resolveRef(ref, key), { headers });
    }

    const path = sp.get("path");
    if (!path) return fail(400, "missing_path", "Pass ?path=/upstream/path or ?series=ref.");
    const url = buildUpstream(p, path);
    if (!url) return fail(400, "unsafe_path", "Path or host rejected by the allowlist.");
    for (const [k, v] of sp) if (k !== "path" && k !== "series") url.searchParams.append(k, v);

    const init: RequestInit = { cache: "no-store", headers: { "User-Agent": p.id === "sec" ? secUserAgent() : "finresearch-dashboard", Accept: "application/json, text/csv;q=0.9, */*;q=0.5" } };
    if (key && p.auth === "query" && p.keyName) url.searchParams.set(p.keyName, key);
    if (key && p.auth === "header" && p.keyName) (init.headers as Record<string, string>)[p.keyName] = `${p.keyPrefix ?? ""}${key}`;

    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 20000);
    let up: Response;
    try {
      up = await fetch(url, { ...init, signal: ctl.signal, redirect: "manual" });
    } finally {
      clearTimeout(timer);
    }
    if (up.status >= 300 && up.status < 400) return fail(502, "redirect_blocked", "Upstream redirect refused.");
    const buf = await up.arrayBuffer();
    if (buf.byteLength > MAX_BYTES) return fail(502, "too_large", "Upstream response too large.");
    return new NextResponse(buf, {
      status: up.status,
      headers: { ...headers, "Content-Type": up.headers.get("content-type") ?? "application/octet-stream", "X-Content-Type-Options": "nosniff" },
    });
  } catch (e) {
    if (e instanceof SourceError) return NextResponse.json(e.toJSON(), { status: e.status, headers: { "Cache-Control": "no-store" } });
    return fail(502, "upstream_unreachable", `Upstream request failed: ${(e as Error).message}`);
  }
}
