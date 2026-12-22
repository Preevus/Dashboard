"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Button, Card, StackLayout, Text } from "@salt-ds/core";
import type { EChartsOption } from "echarts";
import { EChart } from "@/components/EChart";
import { MeasureTable, tone } from "@/components/MeasureTable";
import { useVault } from "@/components/Providers";
import { ErrorBanner, PageHeader, Section } from "@/components/ui";
import { mean } from "@/lib/analytics";
import { proxyFetch, tracked } from "@/lib/client-fetch";
import { groupScores, HISTORY_START, scoreIndicator, type Obs, type Scored } from "@/lib/consumer";
import { fmtDate } from "@/lib/format";
import { fredObservations } from "@/lib/fred-client";
import { checkFresh, todayAEST } from "@/lib/freshness";
import {
  agree, calm, CONTEXT, cotQuery, crowding, flowWord, parseVix, percentile, positions, rotation, sectorStats, SECTORS, SENTIMENT_INDICATORS, spread,
  type Agreement, type Bar, type CotRow, type Position, type Sector,
} from "@/lib/sentiment";
import type { Series } from "@/lib/series";
import { applyMeasure } from "@/lib/transform";

const fresh = (name: string, date: string | undefined) => { const f = checkFresh(date); if (!f.fresh) throw new Error(`${name} refused: ${f.reason}.`); };
const signed = (n: number, digits = 1) => { const r = Number(n.toFixed(digits)) || 0; return `${r > 0 ? "+" : ""}${r.toFixed(digits)}`; };
const whole = (n: number) => `${n > 0 ? "+" : ""}${n.toLocaleString("en-AU")}`;
const move = (n: number) => <span className={`delta ${n > 0 ? "up" : n < 0 ? "down" : ""}`}>{signed(n)}%</span>;

async function loadVix(): Promise<Obs[]> {
  const v = parseVix(await proxyFetch<string>("cboe", { path: "/api/global/us_indices/daily_prices/VIX_History.csv" }));
  fresh("VIX", v.at(-1)?.date);
  return v;
}

async function loadSlopes(): Promise<{ y2: Obs[]; m3: Obs[] }> {
  const [ten, two, three] = await Promise.all(["10_yr", "2_yr", "3_mo"].map((t) => proxyFetch<Series>("ust", { series: `ust:nominal/${t}` })));
  return { y2: spread(ten.points, two.points), m3: spread(ten.points, three.points) };
}

async function loadPositions(): Promise<Position[]> {
  const rows = await Promise.all((["financial", "commodity"] as const).map((r) => proxyFetch<CotRow[]>("cftc", cotQuery(r, todayAEST()))));
  const out = positions(rows.flat());
  if (!out.length) throw new Error("The CFTC sent no positions.");
  fresh("Futures positioning", out.map((p) => p.date).sort().at(-1));
  return out;
}

/** The Python function only runs on the deployed site. */
async function loadSectors(): Promise<Sector[]> {
  const r = await tracked("yfinance", "sector funds", "/api/yf", "/api/yf?sectors=1");
  const j = await r.json().catch(() => null) as { sectors?: Record<string, Bar[]>; message?: string } | null;
  if (!r.ok || !j?.sectors) throw new Error(j?.message ?? `The yfinance function returned HTTP ${r.status}. It only runs on the deployed site.`);
  const out = sectorStats(j.sectors);
  if (!out.length) throw new Error("Yahoo sent too little sector history.");
  fresh("Sector prices", out[0].date);
  return out;
}

/** Loads once when the page opens. */
function useOnce<T>(load: () => Promise<T>): { data: T | null; err: string | null } {
  const [state, set] = useState<{ data: T | null; err: string | null }>({ data: null, err: null });
  useEffect(() => { load().then((data) => set({ data, err: null }), (e: Error) => set({ data: null, err: e.message })); }, [load]);
  return state;
}

const line = (points: Obs[], name: string): EChartsOption => ({
  tooltip: { trigger: "axis", valueFormatter: (v) => Number(v).toFixed(1) }, grid: { left: 48, right: 32, top: 32, bottom: 32 },
  xAxis: { type: "time" }, yAxis: { type: "value", scale: true, name, nameTextStyle: { align: "left" } },
  series: [{ type: "line", showSymbol: false, data: points.map((p) => [p.date, p.value]) }],
});

function SlopeTile({ label, s, err }: { label: string; s?: Obs[]; err: string | null }) {
  const last = s?.at(-1);
  return (
    <Card className={`tile ${last ? (last.value < 0 ? "weak" : "") : ""}`}><Text color="secondary">{label}</Text>
      {last ? <><div className="big">{signed(last.value, 2)}</div><Text>{last.value < 0 ? "Inverted: long yields are below short yields" : "Normal slope: long yields are above short yields"}</Text><Text color="secondary">Percentage points, {fmtDate(last.date)}</Text></> : <Text>{err ?? "Loading"}</Text>}
    </Card>
  );
}

interface Context { id: string; label: string; unit: string; value: number; date: string; change: number; since: string }
interface Check { label: string; a: string; b: string; r: Agreement | null }

export default function Sentiment() {
  const { keys } = useVault();
  const vix = useOnce(loadVix), slopes = useOnce(loadSlopes), cot = useOnce(loadPositions), sectors = useOnce(loadSectors);
  const [scored, setScored] = useState<Scored[]>([]);
  const [context, setContext] = useState<Context[]>([]);
  const [checks, setChecks] = useState<Check[]>([]);
  const [failed, setFailed] = useState<string[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pick, setPick] = useState("VIXCLS");
  const [contract, setContract] = useState("13874A");

  async function load() {
    setErr(null); setScored([]); setContext([]); setChecks([]); setFailed([]);
    if (!keys.fred) { setErr("Unlock the Vault with your FRED key first."); return; }
    setBusy(true);
    const ok: Scored[] = [], extra: Context[] = [], bad: string[] = [], raw: Record<string, Obs[]> = {};
    const get = async (id: string) => {
      try { return (raw[id] = await fredObservations(id, keys.fred, HISTORY_START)); }
      catch (e) { bad.push(`${id}: ${(e as Error).message}`); return null; }
    };
    for (const ind of SENTIMENT_INDICATORS) {
      const s = await get(ind.id);
      if (s) try { ok.push(scoreIndicator(ind, s)); } catch (e) { bad.push(`${ind.id}: ${(e as Error).message}`); }
    }
    for (const c of CONTEXT) {
      const s = await get(c.id), v = s && (c.yoy ? applyMeasure(s, "yoy", "M") : s), last = v?.at(-1);
      if (!v || !last) continue;
      const month = new Date(Date.parse(last.date) - 30 * 86400000).toISOString().slice(0, 10);
      const then = v.findLast((p) => p.date <= month);
      if (then) extra.push({ ...c, value: last.value, date: last.date, change: last.value - then.value, since: then.date });
    }
    await get("T10Y2Y"); await get("T10Y3M");
    setChecks([
      { label: "VIX close", a: "CBOE", b: "FRED", r: vix.data && raw.VIXCLS ? agree(vix.data, raw.VIXCLS, 0.01) : null },
      { label: "10 year less 2 year", a: "US Treasury", b: "FRED", r: slopes.data && raw.T10Y2Y ? agree(slopes.data.y2, raw.T10Y2Y, 0.02) : null },
      { label: "10 year less 3 month", a: "US Treasury", b: "FRED", r: slopes.data && raw.T10Y3M ? agree(slopes.data.m3, raw.T10Y3M, 0.02) : null },
    ]);
    setScored(ok); setContext(extra); setFailed(bad); setBusy(false);
  }

  const groups = useMemo(() => groupScores(scored), [scored]);
  const total = groups.length ? mean(groups.map((g) => g.score)) : null;
  const chosen = scored.find((s) => s.ind.id === pick) ?? scored[0];
  const scoreChart = useMemo(() => (chosen ? line(chosen.history.map((p) => ({ date: p.date, value: p.score })), "Score") : null), [chosen]);
  const pos = cot.data?.find((p) => p.contract.code === contract) ?? cot.data?.[0];
  const posChart = useMemo(() => (pos ? line(pos.history, "% of open interest") : null), [pos]);
  const vixChart = useMemo(() => (vix.data ? line(vix.data.slice(-756), "VIX") : null), [vix.data]);
  const rot = sectors.data ? rotation(sectors.data) : null;
  const missing = sectors.data ? Object.keys(SECTORS).filter((s) => !sectors.data!.some((x) => x.symbol === s)) : [];
  const v = vix.data?.at(-1), rank = vix.data ? percentile(vix.data, 10) : null;

  return (
    <StackLayout gap={3}>
      <PageHeader title="Market sentiment">How nervous or confident US markets are, from volatility, credit, sector moves and futures positions.</PageHeader>

      <div className="tiles">
        <Card className={`tile ${rank === null ? "" : rank >= 80 ? "weak" : rank >= 40 ? "mid" : "good"}`}><Text color="secondary">VIX</Text>
          {v && rank !== null ? <><div className="big">{v.value.toFixed(2)}</div><Text>At or above {rank.toFixed(0)}% of days in the last 10 years</Text><Text color="secondary">Close on {fmtDate(v.date)}, CBOE</Text></> : <Text>{vix.err ?? "Loading"}</Text>}
        </Card>
        <Card className={`tile ${rot ? (rot.gap > 1 ? "good" : rot.gap < -1 ? "weak" : "mid") : ""}`}><Text color="secondary">Sector rotation, one month</Text>
          {rot ? <><div className="big">{signed(rot.gap)}</div><Text>{rot.word}</Text><Text color="secondary">Cyclical {signed(rot.cyclical)}%, defensive {signed(rot.defensive)}%</Text></> : <Text>{sectors.err ?? (sectors.data ? "Not enough sectors loaded" : "Loading")}</Text>}
        </Card>
        <SlopeTile label="10 year less 2 year Treasury" s={slopes.data?.y2} err={slopes.err} />
        <SlopeTile label="10 year less 3 month Treasury" s={slopes.data?.m3} err={slopes.err} />
      </div>

      {vixChart && <Section title="VIX, last 3 years"><EChart option={vixChart} /></Section>}

      <Section title="Sentiment score">
        <Text color="secondary">One score from 0 to 100, built by this dashboard from FRED data. 50 is each measure&apos;s average over the 10 years to that date (less where the series is shorter), and higher is calmer. Each group counts equally. It is our own model, and it describes conditions now without forecasting prices.</Text>
        <div><Button sentiment="accented" onClick={load} disabled={busy}>{busy ? "Loading FRED series" : "Calculate score"}</Button></div>
        <ErrorBanner message={err} />
        {failed.length > 0 && <ErrorBanner message={`Some data did not load, so it is left out. ${failed.join("; ")}`} />}
      </Section>
      {total !== null && (
        <>
          <div className="tiles">
            <Card className={`tile ${tone(total)}`}><Text color="secondary">Overall</Text><div className="big">{total.toFixed(0)}</div><Text>{calm(total)}</Text></Card>
            {groups.map((g) => <Card key={g.group} className={`tile ${tone(g.score)}`}><Text color="secondary">{g.group}</Text><div className="big">{g.score.toFixed(0)}</div><Text>{calm(g.score)}</Text></Card>)}
          </div>
          <Section title="Measures">
            <MeasureTable scored={scored} onPick={setPick} />
            <Text color="secondary">Source: FRED, Federal Reserve Bank of St. Louis. FRED carries only 3 years of the high yield spread. For saving, spending and debt measures, open <Link href="/consumer">Consumer health</Link>. For recession, inflation, housing and jobs, open <Link href="/economy">US economy</Link>.</Text>
          </Section>
          {chosen && scoreChart && <Section title={`Score history: ${chosen.ind.label}`}><EChart option={scoreChart} /></Section>}
        </>
      )}
      {checks.length > 0 && (
        <Section title="Second source checks">
          <div className="table-wrap" tabIndex={0}><table className="data-table">
            <thead><tr><th>Figure</th><th>Date</th><th className="num">First source</th><th className="num">Second source</th><th>Result</th></tr></thead>
            <tbody>{checks.map((c) => <tr key={c.label}><td>{c.label}</td><td>{c.r ? fmtDate(c.r.date) : ""}</td><td className="num">{c.r ? `${c.r.a.toFixed(2)} ${c.a}` : c.a}</td><td className="num">{c.r ? `${c.r.b.toFixed(2)} ${c.b}` : c.b}</td><td>{c.r ? (c.r.ok ? "Match" : "Differ") : "Not checked, one source did not load"}</td></tr>)}</tbody>
          </table></div>
        </Section>
      )}
      {context.length > 0 && (
        <Section title="Background measures">
          <Text color="secondary">Left out of the score, because a rise in these is neither clearly good nor clearly bad for sentiment.</Text>
          <div className="table-wrap" tabIndex={0}><table className="data-table">
            <thead><tr><th>Measure</th><th className="num">Latest</th><th>Unit</th><th>Date</th><th className="num">Change</th><th>Since</th></tr></thead>
            <tbody>{context.map((c) => <tr key={c.id}><td>{c.label} <code>{c.id}</code></td><td className="num">{c.value.toFixed(2)}</td><td>{c.unit}</td><td>{fmtDate(c.date)}</td><td className="num">{signed(c.change, 2)}</td><td>{fmtDate(c.since)}</td></tr>)}</tbody>
          </table></div>
        </Section>
      )}

      <Section title="Sectors">
        <Text color="secondary">The 11 S&amp;P 500 sector funds. Price changes are over 5, 21 and 63 trading days, without dividends. Money flow is the 14 day money flow index: 60 or more suggests buying, 40 or less suggests selling. It comes from price and volume, so it does not measure money entering or leaving the funds.</Text>
        {!sectors.data && !sectors.err && <Text>Loading</Text>}
        <ErrorBanner message={sectors.err} />
        {missing.length > 0 && <ErrorBanner message={`Left out because Yahoo sent too little data: ${missing.join(", ")}.`} />}
        {sectors.data && <>
          <div className="table-wrap" tabIndex={0}><table className="data-table">
            <thead><tr><th>Sector</th><th>Type</th><th className="num">Close</th><th className="num">1 week</th><th className="num">1 month</th><th className="num">3 months</th><th className="num">Money flow</th><th>Reading</th></tr></thead>
            <tbody>{sectors.data.map((s) => <tr key={s.symbol}><td>{s.name} <code>{s.symbol}</code></td><td>{s.type}</td><td className="num">{s.close.toFixed(2)}</td><td className="num">{move(s.week)}</td><td className="num">{move(s.month)}</td><td className="num">{move(s.quarter)}</td><td className="num">{s.flow.toFixed(0)}</td><td>{flowWord(s.flow)}</td></tr>)}</tbody>
          </table></div>
          <Text color="secondary">Prices to {fmtDate(sectors.data[0].date)} from Yahoo Finance through yfinance, an unofficial source. One source only.</Text>
        </>}
      </Section>

      <Section title="Futures positioning">
        <Text color="secondary">What hedge funds and other speculators hold. Long positions gain when the price rises, short positions gain when it falls. The 3 year rank compares net position, as a share of all open contracts, with the last 3 years, so a market can be net short and still rank high if speculators were more short before. Large Treasury shorts are often one side of a trade that also owns the bonds, so they are weak evidence of a bearish view.</Text>
        {!cot.data && !cot.err && <Text>Loading</Text>}
        <ErrorBanner message={cot.err} />
        {cot.data && <>
          <div className="table-wrap" tabIndex={0}><table className="data-table">
            <thead><tr><th>Market</th><th>Group</th><th className="num">Net contracts</th><th className="num">Change</th><th className="num">% of open</th><th className="num">3 year rank</th><th>Reading</th><th>Chart</th></tr></thead>
            <tbody>{cot.data.map((p) => <tr key={p.contract.code}><td>{p.contract.name}</td><td>{p.contract.group}</td><td className="num">{whole(p.net)}</td><td className="num">{p.change === null ? "" : whole(p.change)}</td><td className="num">{signed(p.share)}%</td><td className="num">{p.percentile.toFixed(0)}</td><td>{crowding(p.percentile)}</td>
              <td><Button appearance="transparent" onClick={() => setContract(p.contract.code)} aria-label={`History of ${p.contract.name}`}>History</Button></td></tr>)}</tbody>
          </table></div>
          <Text color="secondary">Positions at {fmtDate(cot.data[0].date)}{cot.data[0].previous ? `, change since the report for ${fmtDate(cot.data[0].previous)}` : ""}. Source: US Commodity Futures Trading Commission, the only publisher of these figures.</Text>
          {pos && posChart && <><h3 className="section-title">Net position history: {pos.contract.name}</h3><EChart option={posChart} /></>}
        </>}
      </Section>
    </StackLayout>
  );
}
