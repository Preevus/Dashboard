import { NextResponse, type NextRequest } from "next/server";
import { verifyRef } from "@/lib/crosscheck";
import { SourceError } from "@/lib/series";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/verify?ref=rba:F1/FIRMMCRTD returns the series plus a two source check. Keyless: both sources are public.
export async function GET(req: NextRequest) {
  const ref = req.nextUrl.searchParams.get("ref");
  if (!ref || ref.length > 200) return NextResponse.json({ error: "missing_ref", message: "Pass ?ref=source:id." }, { status: 400, headers: { "Cache-Control": "no-store" } });
  // Each source has its own header, so no source ever receives another one's key.
  const keyFor = (source: string) => req.headers.get(`x-key-${source}`)?.trim() || undefined;
  const keyed = [...req.headers.keys()].some((h) => h.startsWith("x-key-"));
  // BLS allows few requests a day without a key and its figures are monthly, so those answers are shared for longer.
  const hold = ref.toLowerCase().startsWith("bls:") ? 21600 : 3600;
  try {
    const out = await verifyRef(ref, keyFor);
    // A failed second source is often brief, so that answer is not kept for other visitors.
    return NextResponse.json(out, { headers: { "Cache-Control": out.check.status === "second_source_failed" || out.needsKey ? "no-store" : keyed ? "private, no-store" : `public, s-maxage=${hold}, stale-while-revalidate=${hold * 2}` } });
  } catch (e) {
    if (e instanceof SourceError) return NextResponse.json(e.toJSON(), { status: e.status, headers: { "Cache-Control": "no-store" } });
    return NextResponse.json({ error: "upstream_unreachable", message: (e as Error).message }, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
