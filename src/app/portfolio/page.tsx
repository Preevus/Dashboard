"use client";
import { useMemo, useState } from "react";
import { Button, FlexLayout, FormField, FormFieldLabel, Input, StackLayout, Text } from "@salt-ds/core";
import type { EChartsOption } from "echarts";
import { EChart } from "@/components/EChart";
import { fmtDate } from "@/lib/format";
import { useVault } from "@/components/Providers";
import { onEnter, ErrorBanner, ProvenancePill, Section, PageHeader } from "@/components/ui";
import { backtest, columns, corr, equity, frontier, portfolioReturns, projectCapped, riskParity, stats } from "@/lib/analytics";
import { loadReturns, parseSymbols, type PriceSet } from "@/lib/prices";

const serviceOn = process.env.NEXT_PUBLIC_SERVICE_ENABLED === "1";
const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
const val = (e: unknown) => (e as { target: HTMLInputElement }).target.value;

export default function PortfolioLab() {
  const { keys } = useVault();
  const [symbols, setSymbols] = useState("AAPL, MSFT, JNJ, XOM");
  const [weights, setWeights] = useState("25, 25, 25, 25");
  const [benchmark, setBenchmark] = useState("SPY");
  const [cap, setCap] = useState("100");
  const [set, setSet] = useState<{ p: PriceSet; syms: string[]; mine: number[]; bench: string | null; cap: number } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run() {
    setBusy(true); setErr(null); setSet(null);
    try {
      const syms = parseSymbols(symbols, 100);
      if (syms.length > 10) throw new Error(`Enter up to 10 symbols. You entered ${syms.length}.`);
      if (syms.length < 2) throw new Error("Enter at least two symbols.");
      const raw = weights.split(/[,\s]+/).filter(Boolean).map(Number);
      if (raw.length !== syms.length || raw.some((x) => !(x >= 0))) throw new Error(`Enter ${syms.length} weights of zero or more, one per symbol.`);
      const total = raw.reduce((a, b) => a + b, 0);
      if (!(total > 0)) throw new Error("Weights must add to more than zero.");
      const c = Number(cap) / 100;
      projectCapped(syms.map(() => 0), c);
      const bench = parseSymbols(benchmark, 1)[0] ?? null;
      const all = bench && !syms.includes(bench) ? [...syms, bench] : syms;
      const p = await loadReturns(all, keys, serviceOn);
      setSet({ p, syms, mine: raw.map((x) => x / total), bench, cap: c });
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }

  const model = useMemo(() => {
    if (!set) return null;
    const { p, syms, mine, bench } = set;
    const idx = syms.map((s) => p.matrix.columns.indexOf(s));
    const rows = p.matrix.data.map((r) => idx.map((i) => r[i]));
    const f = frontier(rows, set.cap);
    const books = [
      { name: "Your weights", w: mine },
      { name: "Minimum variance", w: f.minVar },
      { name: "Best Sharpe", w: f.maxSharpe },
      ...[riskParity(rows)].flatMap((w) => (w ? [{ name: "Risk parity", w }] : [])),
    ].map((b) => ({ ...b, s: stats(portfolioReturns(rows, b.w)), path: equity(backtest(rows, b.w, 21)) }));
    const bi = bench ? p.matrix.columns.indexOf(bench) : -1;
    const benchRow = bi >= 0 ? p.matrix.data.map((r) => r[bi]) : null;
    const cols = columns(rows);
    const heat = cols.flatMap((a, i) => cols.map((b, j) => [i, j, Number.isFinite(corr(a, b)) ? Number(corr(a, b).toFixed(2)) : "-"]));
    return { books, f, heat, benchRow, syms, dates: [p.matrix.dates[0], ...p.matrix.dates] };
  }, [set]);

  const charts = useMemo(() => model && ({
    frontier: {
      tooltip: { trigger: "item" }, legend: { top: 0 }, grid: { left: 56, right: 24, top: 64, bottom: 48 },
      xAxis: { type: "value", name: "Volatility %", nameLocation: "middle", nameGap: 28, scale: true }, yAxis: { type: "value", name: "Return %", scale: true },
      series: [
        { name: "Efficient frontier", type: "line", showSymbol: false, data: model.f.points.map((x) => [+(x.vol * 100).toFixed(2), +(x.ret * 100).toFixed(2)]) },
        ...model.books.map((b) => ({ name: b.name, type: "scatter" as const, symbolSize: 14, data: [[+(b.s.annualVol * 100).toFixed(2), +(b.s.annualReturn * 100).toFixed(2)]] })),
      ],
    } as EChartsOption,
    growth: {
      tooltip: { trigger: "axis", valueFormatter: (v) => Number(v).toFixed(3) }, legend: { top: 0 }, grid: { left: 48, right: 16, top: 40, bottom: 32 },
      xAxis: { type: "category", data: model.dates }, yAxis: { type: "value", scale: true },
      series: [
        ...model.books.map((b) => ({ name: b.name, type: "line" as const, showSymbol: false, data: b.path })),
        ...(model.benchRow ? [{ name: set!.bench!, type: "line" as const, showSymbol: false, lineStyle: { type: "dashed" as const }, data: equity(model.benchRow) }] : []),
      ],
    } as EChartsOption,
    heat: {
      tooltip: {}, grid: { left: 64, right: 16, top: 8, bottom: 96 },
      xAxis: { type: "category", data: model.syms }, yAxis: { type: "category", data: model.syms },
      visualMap: { min: -1, max: 1, calculable: true, orient: "horizontal", left: "center", bottom: 0, inRange: { color: ["#2b6cb0", "#f7f7f7", "#c53030"] } },
      series: [{ type: "heatmap", data: model.heat, label: { show: true } }],
    } as EChartsOption,
  }), [model, set]);

  return (
    <StackLayout gap={3}>
      <PageHeader title="Portfolio lab">
        Risk, efficient frontier, risk parity and backtest, calculated in your browser. Long only. Based on past daily prices, so it describes history and is not advice.
      </PageHeader>
      <FlexLayout gap={1} align="end" wrap>
        <FormField className="wide"><FormFieldLabel>Symbols (2 to 10)</FormFieldLabel><Input inputProps={onEnter(run, !busy)} value={symbols} onChange={(e) => setSymbols(val(e))} /></FormField>
        <FormField><FormFieldLabel>Your weights %</FormFieldLabel><Input inputProps={onEnter(run, !busy)} value={weights} onChange={(e) => setWeights(val(e))} /></FormField>
        <FormField><FormFieldLabel>Benchmark</FormFieldLabel><Input inputProps={onEnter(run, !busy)} value={benchmark} onChange={(e) => setBenchmark(val(e))} /></FormField>
        <FormField><FormFieldLabel>Max weight % (optimised)</FormFieldLabel><Input inputProps={onEnter(run, !busy)} value={cap} onChange={(e) => setCap(val(e))} /></FormField>
        <Button sentiment="accented" onClick={run} disabled={busy}>{busy ? "Loading prices" : "Analyse"}</Button>
      </FlexLayout>
      <ErrorBanner message={err} />
      {set?.p.warnings.map((w) => <ErrorBanner key={w} message={w} />)}
      {model && charts && set && (
        <>
          <Section title={`Risk and return, ${set.p.matrix.data.length} daily observations from ${fmtDate(set.p.matrix.dates[0])} to ${fmtDate(set.p.matrix.dates.at(-1) ?? "")}`}>
            <div className="table-wrap" tabIndex={0}><table className="data-table stack">
              <thead><tr><th>Portfolio</th>{model.syms.map((s) => <th key={s} className="num">{s}</th>)}<th className="num">Return</th><th className="num">Volatility</th><th className="num">Sharpe</th><th className="num">Max drawdown</th><th className="num">1 day VaR 95</th><th className="num">1 day CVaR 95</th></tr></thead>
              <tbody>{model.books.map((b) => (
                <tr key={b.name}><th>{b.name}</th>{b.w.map((w, i) => <td key={i} data-label={model.syms[i]} className="num">{pct(w)}</td>)}
                  <td data-label="Return" className="num">{pct(b.s.annualReturn)}</td><td data-label="Volatility" className="num">{pct(b.s.annualVol)}</td><td data-label="Sharpe" className="num">{b.s.sharpe?.toFixed(2)}</td>
                  <td data-label="Max drawdown" className="num">{pct(b.s.maxDrawdown)}</td><td data-label="1 day VaR 95" className="num">{pct(b.s.var95)}</td><td data-label="1 day CVaR 95" className="num">{pct(b.s.cvar95)}</td></tr>
              ))}</tbody>
            </table></div>
            <Text color="secondary">Return and volatility are annualised. Sharpe uses a zero risk free rate. Risk parity ignores the max weight{model.books.some((b) => b.name === "Risk parity") ? "." : ", and is left out here because one price never moves."}</Text>
          </Section>
          <Section title="Efficient frontier"><EChart option={charts.frontier} /></Section>
          <Section title="Backtest, growth of 1, rebalanced every 21 trading days"><EChart option={charts.growth} /><Text color="secondary">Optimised weights are fitted on the same period they are tested on, so they look better here than they would going forward.</Text></Section>
          <Section title="Correlation"><EChart option={charts.heat} /><div className="pills">{set.p.provenance.map((p, i) => <ProvenancePill key={i} p={p} name={set.p.names[i]} />)}</div></Section>
        </>
      )}
    </StackLayout>
  );
}
