"use client";
import { useMemo, useState } from "react";
import { Button, Card, StackLayout, Text } from "@salt-ds/core";
import type { EChartsOption } from "echarts";
import { EChart } from "@/components/EChart";
import { useVault } from "@/components/Providers";
import { ErrorBanner, Section } from "@/components/ui";
import { composite, INDICATORS, scoreIndicator, type Scored } from "@/lib/consumer";
import { fredObservations } from "@/lib/fred-client";

const word = (s: number) => (s >= 60 ? "Healthier than average" : s >= 40 ? "Near average" : "Weaker than average");

export default function ConsumerHealth() {
  const { keys } = useVault();
  const [scored, setScored] = useState<Scored[]>([]);
  const [failed, setFailed] = useState<string[]>([]);
  const [pick, setPick] = useState("PSAVERT");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    setBusy(true); setErr(null); setScored([]); setFailed([]);
    if (!keys.fred) { setErr("Unlock the Vault with your free FRED key first."); setBusy(false); return; }
    const ok: Scored[] = [], bad: string[] = [];
    for (const ind of INDICATORS) {
      try { ok.push(scoreIndicator(ind, await fredObservations(ind.id, keys.fred))); }
      catch (e) { bad.push(`${ind.id}: ${(e as Error).message}`); }
    }
    setScored(ok); setFailed(bad); setBusy(false);
  }

  const c = useMemo(() => composite(scored), [scored]);
  const chosen = scored.find((s) => s.ind.id === pick) ?? scored[0];
  const chart = useMemo<EChartsOption | null>(() => chosen ? ({
    tooltip: { trigger: "axis", valueFormatter: (v) => Number(v).toFixed(0) }, grid: { left: 40, right: 32, top: 16, bottom: 32 },
    xAxis: { type: "time" }, yAxis: { type: "value", min: 0, max: 100 },
    series: [{ type: "line", showSymbol: false, data: chosen.history.map((p) => [p.date, p.score]), markLine: { symbol: "none", data: [{ yAxis: 50 }] } }],
  }) : null, [chosen]);

  return (
    <StackLayout gap={3}>
      <Text styleAs="h1" as="h1">US consumer health</Text>
      <Text color="secondary">A score from 0 to 100 built by this dashboard from FRED data. 50 is each measure&apos;s own average since mid 2012, and higher is healthier. It is our own model and is not an official index.</Text>
      <div><Button sentiment="accented" onClick={load} disabled={busy}>{busy ? "Loading FRED series" : "Calculate score"}</Button></div>
      <ErrorBanner message={err} />
      {failed.length > 0 && <ErrorBanner message={`${failed.length} of ${INDICATORS.length} measures did not load, so the score leaves them out. ${failed.join("; ")}`} />}
      {c.total != null && (
        <>
          <div className="tiles">
            <Card><Text color="secondary">Composite</Text><div className="big">{c.total.toFixed(0)}</div><Text>{word(c.total)}</Text></Card>
            {c.groups.map((g) => <Card key={g.group}><Text color="secondary">{g.group}</Text><div className="big">{g.score.toFixed(0)}</div><Text>{word(g.score)}</Text></Card>)}
          </div>
          <Section title="Measures">
            <table className="data-table">
              <thead><tr><th>Measure</th><th>Group</th><th className="num">Latest</th><th>Period</th><th className="num">Score</th><th /></tr></thead>
              <tbody>{scored.map((s) => (
                <tr key={s.ind.id}><td>{s.ind.label} <code>{s.ind.id}</code></td><td>{s.ind.group}</td><td className="num">{s.value.toFixed(2)}</td><td>{s.date}</td><td className="num">{s.score.toFixed(0)}</td>
                  <td><Button appearance="transparent" onClick={() => setPick(s.ind.id)}>History</Button></td></tr>
              ))}</tbody>
            </table>
            <Text color="secondary">Source: FRED, Federal Reserve Bank of St. Louis. Large bank card measures are from the Federal Reserve Bank of Philadelphia and are published with a longer lag. Quarterly dates show the start of the quarter.</Text>
          </Section>
          {chosen && chart && <Section title={`Score history: ${chosen.ind.label}`}><EChart option={chart} /></Section>}
        </>
      )}
    </StackLayout>
  );
}
