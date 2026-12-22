import { NextResponse, type NextRequest } from "next/server";
import { verifyRef } from "@/lib/crosscheck";
import { SourceError } from "@/lib/series";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/verify?ref=rba:F1/FIRMMCRTD returns the series plus a two source check. Keyless: both sources are public.
export async function GET(req: NextRequest) {
  const ref = req.nextUrl.searchParams.get("ref");
  if (!ref || ref.length > 200) return NextResponse.json({ error: "missing_ref", message: "Pass ?ref=source:id." }, { status: 400, headers: { "Cache-Control": "no-store" } });
  const key = req.headers.get("x-provider-key")?.trim() || undefined;
  try {
    const out = await verifyRef(ref, key);
    // A failed second source is often brief, so that answer is not kept for other visitors.
    return NextResponse.json(out, { headers: { "Cache-Control": out.check.status === "second_source_failed" ? "no-store" : key ? "private, no-store" : "public, s-maxage=3600, stale-while-revalidate=7200" } });
  } catch (e) {
    if (e instanceof SourceError) return NextResponse.json(e.toJSON(), { status: e.status, headers: { "Cache-Control": "no-store" } });
    return NextResponse.json({ error: "upstream_unreachable", message: (e as Error).message }, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
