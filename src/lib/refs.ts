import { SourceError, type Series } from "./series";
import { fredSeries } from "./adapters/fred";
import { rbaSeries } from "./adapters/rba";
import { finraSeries } from "./adapters/finra";

export const REF_EXAMPLES = {
  fred: "fred:DFF",
  rba: "rba:F1/FIRMMCRTD",
  finra: "finra:otcMarket/regShoDaily/short_ratio?symbol=AAPL",
} as const;

export type Parsed =
  | { source: "fred"; id: string }
  | { source: "rba"; table: string; id: string }
  | { source: "finra"; group: string; name: string; measure: string; symbol?: string };

export function parseRef(raw: string): Parsed {
  const i = raw.indexOf(":");
  if (i < 1) throw new SourceError("bad_ref", `Invalid ref '${raw}'. Examples: ${Object.values(REF_EXAMPLES).join(", ")}`, 400);
  const source = raw.slice(0, i).toLowerCase();
  const loc = raw.slice(i + 1).trim();
  if (source === "fred") return { source, id: loc };
  if (source === "rba") {
    const m = /^([A-Za-z]\d+(?:\.\d+)?)\/([A-Za-z0-9_]+)$/.exec(loc);
    if (!m) throw new SourceError("bad_ref", `RBA refs look like ${REF_EXAMPLES.rba}.`, 400);
    return { source, table: m[1], id: m[2] };
  }
  if (source === "finra") {
    const [path, qs = ""] = loc.split("?");
    const m = /^([A-Za-z]+)\/([A-Za-z]+)\/([A-Za-z_]+)$/.exec(path);
    if (!m) throw new SourceError("bad_ref", `FINRA refs look like ${REF_EXAMPLES.finra}.`, 400);
    return { source, group: m[1], name: m[2], measure: m[3], symbol: new URLSearchParams(qs).get("symbol") ?? undefined };
  }
  throw new SourceError("bad_ref", `Unknown source '${source}'. Series refs support fred, rba and finra.`, 400);
}

export async function resolveRef(raw: string, key?: string): Promise<Series> {
  const p = parseRef(raw);
  if (p.source === "fred") return fredSeries(p.id, key);
  if (p.source === "rba") return rbaSeries(p.table, p.id);
  return finraSeries(p.group, p.name, p.measure, p.symbol, key);
}
