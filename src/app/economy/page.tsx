"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { Button, Card, FlexLayout, StackLayout, Text } from "@salt-ds/core";
import type { EChartsOption } from "echarts";
import { EChart } from "@/components/EChart";
import { useVault } from "@/components/Providers";
import { ErrorBanner, PageHeader, Section } from "@/components/ui";
import { proxyFetch } from "@/lib/client-fetch";
import type { Obs } from "@/lib/consumer";
import { GROUPS, reading, row, SIGNALS, TREASURY_PAIRS, type Reading, type Row } from "@/lib/economy";
import { fmtDate } from "@/lib/format";
import { fredObservations } from "@/lib/fred-client";
import { agree, type Agreement } from "@/lib/sentiment";
import type { Series } from "@/lib/series";

const RECESSION = "Recession signals";
const START = "2000-01-01";
const num = (n: number) => n.toLocaleString("en-AU", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const signed = (n: number) => `${n > 0 ? "+" : ""}${num(n)}`;

export default function Economy() {
  const { keys } = useVault();
  const [tab, setTab] = useState<string | null>(null);
  const [data, setData] = useState<Record<string, Obs[]>>({});
  const [checks, setChecks] = useState<Record<string, Agreement | null>>({});
  const [failed, setFailed] = useState<string[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pick, setPick] = useState<string | null>(null);

  async function open(name: string) {
    setErr(null); setFailed([]); setPick(null);
    if (!keys.fred) { setErr("Unlock the Vault with your FRED key first."); return; }
    setTab(name); setBusy(true);
    const got = { ...data }, bad: string[] = [], seen: Record<string, Agreement | null> = {};
    const ids = name === RECESSION ? SIGNALS.map((s) => s.id) : GROUPS.find((g) => g.name === name)!.items.map((m) => m.id);
    for (const id of ids) {
      if (!got[id]) try { got[id] = await fredObservations(id, keys.fred, START); } catch (e) { bad.push(`${id}: ${(e as Error).message}`); }
      const ref = name === RECESSION ? undefined : TREASURY_PAIRS[id];
      if (ref && got[id]) try { seen[id] = agree(got[id], (await proxyFetch<Series>("ust", { series: ref })).points, 0.02); } catch { seen[id] = null; }
    }
    setData(got); setChecks(seen); setFailed(bad); setBusy(false);
  }

  const group = GROUPS.find((g) => g.name === tab);
  const { rows, readings, broken } = useMemo(() => {
    const rows: Row[] = [], readings: Reading[] = [], broken: string[] = [];
    const add = (id: string, f: () => void) => { if (data[id]) try { f(); } catch (e) { broken.push(`${id}: ${(e as Error).message}`); } };
    if (tab === RECESSION) for (const s of SIGNALS) add(s.id, () => readings.push(reading(s, data[s.id])));
    for (const m of group?.items ?? []) add(m.id, () => rows.push(row(m, data[m.id])));
    return { rows, readings, broken };
  }, [tab, group, data]);

  const warned = readings.filter((r) => r.warn).length;
  const list = tab === RECESSION ? readings.map((r) => ({ id: r.s.id, label: r.s.label, unit: r.s.unit, history: r.history })) : rows.map((r) => ({ id: r.m.id, label: r.m.label, unit: r.m.unit, history: r.history }));
  const chosen = list.find((x) => x.id === pick) ?? list[0];
  const chart = useMemo<EChartsOption | null>(() => (chosen ? {
    tooltip: { trigger: "axis", valueFormatter: (v) => num(Number(v)) }, grid: { left: 64, right: 32, top: 32, bottom: 32 },
    xAxis: { type: "time" }, yAxis: { type: "value", scale: true, name: chosen.unit, nameTextStyle: { align: "left" } },
    series: [{ type: "line", showSymbol: false, data: chosen.history.map((p) => [p.date, p.value]) }],
  } : null), [chosen]);
  const problems = [...failed, ...broken];
  const button = (id: string, label: string) => <Button appearance="transparent" onClick={() => setPick(id)} aria-label={`History of ${label}`}>History</Button>;

  return (
    <StackLayout gap={3}>
      <PageHeader title="US economy">Recession signals, inflation, housing, jobs, growth, rates and debt. For household scores and Australia, open <Link href="/consumer">Consumer health</Link>.</PageHeader>
      <Section title="Choose a group">
        <FlexLayout wrap gap={1}>
          {[RECESSION, ...GROUPS.map((g) => g.name)].map((n) => <Button key={n} appearance="bordered" aria-pressed={tab === n} disabled={busy} onClick={() => open(n)}>{n}</Button>)}
        </FlexLayout>
        {busy && <Text role="status">Loading FRED series</Text>}
        <ErrorBanner message={err} />
        {!busy && problems.length > 0 && <ErrorBanner message={`Some data did not load, so it is left out. ${problems.join("; ")}`} />}
      </Section>

      {!busy && readings.length > 0 && (
        <>
          <div className="tiles">
            <Card className={`tile ${warned === 0 ? "good" : warned * 2 < readings.length ? "mid" : "weak"}`}><Text color="secondary">Signals warning now</Text><div className="big">{warned} of {readings.length}</div><Text>{warned ? readings.filter((r) => r.warn).map((r) => r.s.label).join(", ") : "None has crossed its line"}</Text></Card>
          </div>
          <Section title={RECESSION}>
            <Text color="secondary">Each signal is tested against one line. The Sahm rule line is its published one. The others are plain tests chosen for this dashboard, so the count is a guide and it is not a probability.</Text>
            <div className="table-wrap" tabIndex={0}><table className="data-table">
              <thead><tr><th>Signal</th><th className="num">Latest</th><th>Unit</th><th>Period</th><th>Warns when</th><th>Reading</th><th>Chart</th></tr></thead>
              <tbody>{readings.map((r) => <tr key={r.s.id}><td>{r.s.label} <code>{r.s.id}</code></td><td className="num">{num(r.value)}</td><td>{r.s.unit}</td><td>{fmtDate(r.date)}</td><td>{r.s.line}</td><td><span className={`delta ${r.warn ? "down" : "up"}`}>{r.warn ? "Warning" : "Clear"}</span></td><td>{button(r.s.id, r.s.label)}</td></tr>)}</tbody>
            </table></div>
          </Section>
        </>
      )}

      {!busy && group && rows.length > 0 && (
        <Section title={group.name}>
          <Text color="secondary">{group.note}</Text>
          <div className="table-wrap" tabIndex={0}><table className="data-table">
            <thead><tr><th>Measure</th><th className="num">Latest</th><th>Unit</th><th>Period</th><th className="num">Previous</th><th className="num">Change on year</th>{Object.keys(checks).length > 0 && <th>US Treasury check</th>}<th>Chart</th></tr></thead>
            <tbody>{rows.map((r) => {
              const c = checks[r.m.id];
              return <tr key={r.m.id}><td>{r.m.label} <code>{r.m.id}</code></td><td className="num">{num(r.value)}</td><td>{r.m.unit}</td><td>{fmtDate(r.date)}</td><td className="num">{r.previous === null ? "" : num(r.previous)}</td><td className="num">{r.change === null ? "" : `${signed(r.change)}${r.m.points ? (r.m.unit.startsWith("%") ? " points" : ` ${r.m.unit}`) : "%"}`}</td>
                {Object.keys(checks).length > 0 && <td>{c ? `${c.ok ? "Match" : `Differ, ${num(c.b)}`} on ${fmtDate(c.date)}` : TREASURY_PAIRS[r.m.id] ? "Not checked, no answer" : "One source"}</td>}<td>{button(r.m.id, r.m.label)}</td></tr>;
            })}</tbody>
          </table></div>
        </Section>
      )}
      {!busy && chosen && chart && (
        <Section title={`History: ${chosen.label}`}>
          <EChart option={chart} />
          <Text color="secondary">Source: FRED, Federal Reserve Bank of St. Louis. Monthly and quarterly dates show the start of the period.</Text>
        </Section>
      )}
    </StackLayout>
  );
}
