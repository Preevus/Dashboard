import { MAX_AGE_ANNUAL_REPORT } from "../freshness";
import { SourceError, finishSeries, upstream, type Point, type Series } from "../series";

const CITATION = "US Securities and Exchange Commission, EDGAR (data.sec.gov). Values are as reported by the filer in XBRL and are not adjusted by the SEC.";

/** The SEC blocks generic clients and asks for a contact in the User-Agent. Set SEC_USER_AGENT="Firm Name admin@example.com". */
export function secUserAgent(): string {
  const ua = process.env.SEC_USER_AGENT?.trim();
  if (!ua) throw new SourceError("sec_user_agent_required", "SEC_USER_AGENT is not set on the server. The SEC requires a User-Agent with a contact, for example 'Firm Name admin@example.com'.", 503);
  return ua;
}

interface Hit { cik: string; name: string; tickers: string[] }

// Same lookup endpoint treasury-fred-mcp uses (undocumented but public).
async function lookup(q: string): Promise<Hit[]> {
  const r = await upstream(`https://efts.sec.gov/LATEST/search-index?keysTyped=${encodeURIComponent(q)}`, { headers: { "User-Agent": secUserAgent(), Accept: "application/json" } });
  if (!r.ok) throw new SourceError("sec_rejected", `SEC lookup returned HTTP ${r.status}.`, 502);
  const j = (await r.json()) as { hits?: { hits?: { _id: string; _source?: { entity?: string; tickers?: string } }[] } };
  return (j.hits?.hits ?? []).flatMap((h) => {
    const cik = Number(h._id);
    if (!Number.isFinite(cik)) return [];
    const entity = h._source?.entity ?? "";
    return [{ cik: String(cik).padStart(10, "0"), name: entity.replace(/\s*\([^)]*\)\s*$/, "").trim() || entity, tickers: (h._source?.tickers ?? "").split(",").map((t) => t.trim()).filter(Boolean) }];
  });
}

export async function resolveCompany(company: string): Promise<Hit> {
  const q = company.trim().replace(/\./g, "-"); // the SEC writes BRK.B as BRK-B
  const m = /^(?:CIK)?0*(\d{1,10})$/i.exec(q);
  if (m) return { cik: m[1].padStart(10, "0"), name: `CIK ${m[1]}`, tickers: [] };
  if (!/^[A-Za-z][A-Za-z0-9.\-]{0,9}$/.test(q)) throw new SourceError("bad_ref", "SEC refs take a ticker or CIK, for example sec:AAPL/us-gaap/Assets?freq=Q.", 400);
  const hit = (await lookup(q)).find((h) => h.tickers.some((t) => t.toUpperCase() === q.toUpperCase()));
  if (!hit) throw new SourceError("not_found", `No SEC registrant has the ticker '${q}'. Use the CIK.`, 404);
  return hit;
}

interface Fact { end?: string; start?: string; val?: number; fp?: string; form?: string; filed?: string }

/** One fact per period end. Flow concepts keep 3 month (Q) or 12 month (A) periods; the latest filing wins. Ported from tfm/sec.py. */
export function selectFacts(points: Fact[], freq: "Q" | "A"): Fact[] {
  const best = new Map<string, Fact>();
  for (const p of points) {
    if (!p.end || p.val == null) continue;
    if (p.start) {
      const days = Math.round((Date.parse(p.end) - Date.parse(p.start)) / 86_400_000);
      if (!(freq === "Q" ? days >= 80 && days <= 100 : days >= 350 && days <= 380)) continue;
    } else if (freq === "A" && !(p.fp === "FY" || String(p.form ?? "").toUpperCase().startsWith("10-K"))) continue;
    const cur = best.get(p.end);
    if (!cur || (p.filed ?? "") >= (cur.filed ?? "")) best.set(p.end, p);
  }
  return [...best.values()].sort((a, b) => a.end!.localeCompare(b.end!));
}

/** sec:AAPL/us-gaap/Assets?freq=Q */
export async function secSeries(company: string, taxonomy: string, tag: string, freq: "Q" | "A" = "Q", unit?: string): Promise<Series> {
  if (!/^[A-Za-z0-9-]{1,30}$/.test(taxonomy) || !/^[A-Za-z0-9_]{1,120}$/.test(tag)) throw new SourceError("bad_ref", "Invalid taxonomy or tag.", 400);
  const c = await resolveCompany(company);
  const r = await upstream(`https://data.sec.gov/api/xbrl/companyconcept/CIK${c.cik}/${taxonomy}/${tag}.json`, { headers: { "User-Agent": secUserAgent(), Accept: "application/json" } }, 60000);
  if (r.status === 404) throw new SourceError("not_found", `${c.name} has no values for ${taxonomy}/${tag}.`, 404);
  if (!r.ok) throw new SourceError("sec_rejected", `SEC returned HTTP ${r.status}.`, 502);
  const d = (await r.json()) as { label?: string; units?: Record<string, Fact[]>; entityName?: string };
  const units = d.units ?? {};
  const u = unit ?? ("USD" in units ? "USD" : Object.keys(units)[0]);
  if (!u || !units[u]) throw new SourceError("bad_unit", `${taxonomy}/${tag} is reported in ${Object.keys(units).join(", ") || "no units"}.`, 400);
  const pts: Point[] = selectFacts(units[u], freq).map((p) => ({ date: p.end!, value: Number(p.val) }));
  if (!pts.length) throw new SourceError("not_found", `No ${freq === "Q" ? "quarterly" : "annual"} values for ${taxonomy}/${tag}. Try freq=${freq === "Q" ? "A" : "Q"}.`, 404);
  return finishSeries({ ref: `sec:${company.toUpperCase()}/${taxonomy}/${tag}?freq=${freq}`, title: `${d.entityName ?? c.name}: ${d.label ?? tag}`, units: u, frequency: freq === "Q" ? "quarterly" : "annual", citation: CITATION, points: pts }, undefined, freq === "A" ? MAX_AGE_ANNUAL_REPORT : undefined);
}
