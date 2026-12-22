"use client";
import { useMemo, useState } from "react";
import { Button, Card, Text } from "@salt-ds/core";
import type { EChartsOption } from "echarts";
import { EChart } from "@/components/EChart";
import { MeasureTable, tone, word } from "@/components/MeasureTable";
import { ErrorBanner, Section } from "@/components/ui";
import { proxyFetch } from "@/lib/client-fetch";
import { AU_INDICATORS, composite, HISTORY_START, prepare, scoreIndicator, type Obs, type Scored } from "@/lib/consumer";
import type { Series } from "@/lib/series";

export function AustraliaSection() {
  const [scored, setScored] = useState<Scored[]>([]);
  const [failed, setFailed] = useState<string[]>([]);
  const [pick, setPick] = useState("GGDPICHDISR");
  const [busy, setBusy] = useState(false);

  async function load() {
    setBusy(true); setScored([]); setFailed([]);
    const data: Record<string, Obs[]> = {}, ok: Scored[] = [], bad: string[] = [];
    for (const ref of [...new Set(AU_INDICATORS.flatMap((i) => i.needs ?? []))]) {
      try { data[ref] = (await proxyFetch<Series>("rba", { series: ref })).points.filter((p) => p.date >= HISTORY_START); }
      catch (e) { bad.push(`${ref}: ${(e as Error).message}`); }
    }
    for (const ind of AU_INDICATORS) {
      try { ok.push(scoreIndicator(ind, prepare(ind, data))); }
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
    <>
      <Section title="Australia">
        <Text color="secondary">The same 0 to 100 method on RBA statistical tables, mostly quarterly. Consumer sentiment is the Westpac-Melbourne Institute index, as published by the RBA. No key needed. Arrears rates are published by APRA and are not included.</Text>
        <div><Button sentiment="accented" onClick={load} disabled={busy}>{busy ? "Loading RBA tables" : "Calculate Australian score"}</Button></div>
        <ErrorBanner message={failed.length ? `Some data did not load, so the score leaves those measures out. ${failed.join("; ")}` : null} />
      </Section>
      {c.credit != null && (
        <>
          <div className="tiles">
            <Card className={`tile ${tone(c.credit)}`}><Text color="secondary">Australia</Text><div className="big">{c.credit.toFixed(0)}</div><Text>{word(c.credit)}</Text></Card>
            {c.groups.map((g) => <Card key={g.group} className={`tile ${tone(g.score)}`}><Text color="secondary">{g.group}</Text><div className="big">{g.score.toFixed(0)}</div><Text>{word(g.score)}</Text></Card>)}
          </div>
          <Section title="Australian measures">
            <MeasureTable scored={scored} onPick={setPick} />
            <Text color="secondary">Dates are the last day of each period, while the US table uses the first day. Source: Reserve Bank of Australia statistical tables, CC BY 4.0. Several series originate with others, including the ABS, APRA, Westpac and the Melbourne Institute, whose own terms apply.</Text>
          </Section>
          {chosen && chart && <Section title={`Score history: ${chosen.ind.label}`}><EChart option={chart} /></Section>}
        </>
      )}
    </>
  );
}
