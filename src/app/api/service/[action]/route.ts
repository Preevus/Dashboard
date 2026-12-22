import { NextResponse, type NextRequest } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Optional Python service (Riskfolio, yfinance) on Cloud Run. It never receives provider keys.
const ACTIONS: Record<string, "GET" | "POST"> = { history: "GET", quote: "GET", targets: "GET", optimise: "POST" };
const MAX_BODY = 2 * 1024 * 1024;

const fail = (status: number, error: string, message: string) => NextResponse.json({ error, message }, { status, headers: { "Cache-Control": "no-store" } });

async function handle(req: NextRequest, ctx: { params: Promise<{ action: string }> }) {
  const { action } = await ctx.params;
  if (!Object.hasOwn(ACTIONS, action)) return fail(404, "unknown_action", `Unknown action '${action}'.`);
  if (ACTIONS[action] !== req.method) return fail(405, "method_not_allowed", `${action} takes ${ACTIONS[action]}.`);
  const base = process.env.OPTIMISER_URL;
  const token = process.env.SERVICE_TOKEN;
  if (!base || !token) return fail(503, "service_not_configured", "OPTIMISER_URL and SERVICE_TOKEN are not set.");
  let url: URL;
  try { url = new URL(`/${action}`, base); } catch { return fail(503, "service_not_configured", "OPTIMISER_URL is not a valid URL."); }
  if (url.protocol !== "https:" && url.hostname !== "localhost") return fail(503, "service_not_configured", "OPTIMISER_URL must be https.");

  const init: RequestInit = { method: req.method, headers: { "X-Service-Token": token, "Content-Type": "application/json" }, cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(90_000) };
  if (req.method === "POST") {
    const text = await req.text();
    if (text.length > MAX_BODY) return fail(413, "too_large", "Request body too large.");
    init.body = text;
  } else {
    const sym = req.nextUrl.searchParams.get("symbol") ?? "";
    if (!/^[A-Za-z0-9.\-^=]{1,15}$/.test(sym)) return fail(400, "bad_symbol", "Invalid symbol.");
    url.searchParams.set("symbol", sym);
  }
  try {
    const up = await fetch(url, init);
    return new NextResponse(await up.text(), { status: up.status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
  } catch (e) {
    return fail(502, "service_unreachable", `Service request failed: ${(e as Error).message}`);
  }
}

export const GET = handle;
export const POST = handle;
