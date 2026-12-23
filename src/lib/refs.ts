import { SourceError, type Series } from "./series";
import { fredSeries } from "./adapters/fred";
import { rbaSeries } from "./adapters/rba";
import { finraSeries } from "./adapters/finra";
import { secSeries } from "./adapters/sec";
import { absSeries } from "./adapters/abs";
import { ecbSeries } from "./adapters/ecb";
import { ustSeries } from "./adapters/ust";
import { boeSeries } from "./adapters/boe";
import { imfSeries } from "./adapters/imf";
import { worldbankSeries } from "./adapters/worldbank";
import { bisSeries } from "./adapters/bis";
import { eurostatSeries } from "./adapters/eurostat";
import { bocSeries } from "./adapters/boc";
import { oecdSeries } from "./adapters/oecd";
import { blsSeries } from "./adapters/bls";
import { beaSeries } from "./adapters/bea";

export const REF_EXAMPLES = {
  fred: "fred:DFF",
  rba: "rba:F1/FIRMMCRTD",
  finra: "finra:otcMarket/regShoDaily/short_ratio?symbol=AAPL",
  sec: "sec:AAPL/us-gaap/Assets?freq=Q",
  abs: "abs:CPI/1.10001.10.50.Q",
  ecb: "ecb:EXR/D.USD.EUR.SP00.A",
  ust: "ust:nominal/10_yr",
  boe: "boe:IUDBEDR",
  imf: "imf:WEO/AUS.NGDP_RPCH.A",
  worldbank: "worldbank:AUS/NY.GDP.MKTP.KD.ZG",
  bis: "bis:WS_TC/Q.AU.H.A.M.770.A",
  eurostat: "eurostat:une_rt_m/geo=EA21&s_adj=SA&age=TOTAL&sex=T&unit=PC_ACT",
  boc: "boc:V39079",
  oecd: "oecd:OECD.SDD.STES,DSD_STES@DF_CLI/AUS.M.LI.IX._Z.AA.IX._Z.H",
  eia: "eia:PET.RWTC.D",
  bls: "bls:LNS14000000",
  bea: "bea:T10106/Q/A191RX",
} as const;

export type Parsed =
  | { source: "fred"; id: string }
  | { source: "rba"; table: string; id: string }
  | { source: "finra"; group: string; name: string; measure: string; symbol?: string }
  | { source: "sec"; company: string; taxonomy: string; tag: string; freq: "Q" | "A"; unit?: string }
  | { source: "abs" | "ecb" | "imf" | "worldbank" | "bis" | "eurostat" | "oecd"; flow: string; key: string }
  | { source: "ust"; kind: string; tenor: string }
  | { source: "boe" | "boc" | "eia" | "bls"; code: string }
  | { source: "bea"; table: string; freq: string; code: string };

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
  if (source === "sec") {
    const [path, qs = ""] = loc.split("?");
    const m = /^([^/]+)\/([A-Za-z0-9-]+)\/([A-Za-z0-9_]+)$/.exec(path);
    if (!m) throw new SourceError("bad_ref", `SEC refs look like ${REF_EXAMPLES.sec}.`, 400);
    const q = new URLSearchParams(qs);
    return { source, company: m[1], taxonomy: m[2], tag: m[3], freq: q.get("freq")?.toUpperCase() === "A" ? "A" : "Q", unit: q.get("unit") ?? undefined };
  }
  if (source === "abs" || source === "ecb" || source === "imf" || source === "worldbank" || source === "bis" || source === "eurostat" || source === "oecd") {
    const m = /^([^/]+)\/(.+)$/.exec(loc);
    if (!m) throw new SourceError("bad_ref", `${source.toUpperCase()} refs look like ${REF_EXAMPLES[source]}.`, 400);
    return { source, flow: m[1], key: m[2] };
  }
  if (source === "ust") {
    const m = /^([a-z_]+)\/([a-z0-9_]+)$/.exec(loc.toLowerCase());
    if (!m) throw new SourceError("bad_ref", `Treasury refs look like ${REF_EXAMPLES.ust}.`, 400);
    return { source, kind: m[1], tenor: m[2] };
  }
  if (source === "bea") {
    const m = /^([^/]+)\/([^/]+)\/([^/]+)$/.exec(loc);
    if (!m) throw new SourceError("bad_ref", `BEA refs look like ${REF_EXAMPLES.bea}.`, 400);
    return { source, table: m[1].toUpperCase(), freq: m[2].toUpperCase(), code: m[3].toUpperCase() };
  }
  if (source === "boe" || source === "boc" || source === "eia" || source === "bls") return { source, code: loc };
  throw new SourceError("bad_ref", `Unknown source '${source}'. Series refs support ${Object.keys(REF_EXAMPLES).join(", ")}.`, 400);
}

export async function resolveRef(raw: string, key?: string): Promise<Series> {
  const p = parseRef(raw);
  if (p.source === "fred") return fredSeries(p.id, key);
  if (p.source === "rba") return rbaSeries(p.table, p.id);
  if (p.source === "finra") return finraSeries(p.group, p.name, p.measure, p.symbol, key);
  if (p.source === "sec") return secSeries(p.company, p.taxonomy, p.tag, p.freq, p.unit);
  if (p.source === "abs") return absSeries(p.flow, p.key);
  if (p.source === "ust") return ustSeries(p.kind, p.tenor);
  if (p.source === "boe") return boeSeries(p.code);
  if (p.source === "imf") return imfSeries(p.flow, p.key);
  if (p.source === "worldbank") return worldbankSeries(p.flow, p.key);
  if (p.source === "bis") return bisSeries(p.flow, p.key);
  if (p.source === "eurostat") return eurostatSeries(p.flow, p.key);
  if (p.source === "oecd") return oecdSeries(p.flow, p.key);
  if (p.source === "boc") return bocSeries(p.code);
  if (p.source === "eia") throw new SourceError("browser_only", "The EIA only answers web browsers, so open this series on the Macro or Compare page.", 400);
  if (p.source === "bls") return blsSeries(p.code.toUpperCase(), key);
  if (p.source === "bea") return beaSeries(p.table, p.freq, p.code, key);
  if (p.source === "ecb") return ecbSeries(p.flow, p.key);
  throw new SourceError("bad_ref", `Unknown source in "${raw}".`, 400);
}
