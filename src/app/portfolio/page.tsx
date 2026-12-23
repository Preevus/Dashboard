"use client";
import { useMemo, useState } from "react";
import { Button, FormField, FormFieldLabel, Input, Text } from "@salt-ds/core";
import type { EChartsOption } from "echarts";
import { EChart } from "@/components/EChart";
import { fmtDate } from "@/lib/format";
import { useVault } from "@/components/Providers";
import { onEnter, ErrorBanner, ProvenancePill, Section, PageHeader, VerifyPill } from "@/components/ui";
import { backtest, cashRateForDates, columns, corr, equity, frontier, mean, portfolioReturns, projectCapped, riskParity, stats, TRADING_DAYS, type CashRate } from "@/lib/analytics";
import { within } from "@/lib/client-fetch";
import { loadChecked } from "@/lib/verify-client";
import type { Check } from "@/lib/verify";
import { TakeawayGrid } from "@/components/report";
import { Empty, NeedsKey, Verdict } from "@/components/summary";
import { num } from "@/lib/catalog";
import type { Takeaway } from "@/lib/consumer-story";
import { portfolioStory } from "@/lib/stories";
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
  const [set, setSet] = useState<{ p: PriceSet; syms: string[]; mine: number[]; bench: string | null; cap: number; cash: CashRate & { check: Check | null; slow: boolean } } | null>(null);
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
      const rates = loadChecked("ust:nominal/3_mo", keys).catch(() => null);
      const p = await loadReturns(all, keys, serviceOn);
      // Prices are ready, so a slow Treasury or FRED reply may hold them back for 10 seconds at most.
      const reply = await within(rates, 10_000), slow = reply === "slow", treasury = reply === "slow" ? null : reply;
      const cash = { ...cashRateForDates(p.matrix.dates, treasury?.series.points ?? []), check: treasury?.check ?? null, slow };
      setSet({ p, syms, mine: raw.map((x) => x / total), bench, cap: c, cash });
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }

  const model = useMemo(() => {
    if (!set) return null;
    const { p, syms, mine, bench } = set;
    const idx = syms.map((s) => p.matrix.columns.indexOf(s));
    const rows = p.matrix.data.map((r) => idx.map((i) => r[i]));
    const rf = set.cash.rate;
    const f = frontier(rows, set.cap, rf);
    const books = [
      { name: "Your weights", w: mine },
      { name: "Minimum variance", w: f.minVar },
      { name: "Best Sharpe", w: f.maxSharpe },
      ...[riskParity(rows)].flatMap((w) => (w ? [{ name: "Risk parity", w }] : [])),
    ].map((b) => {
      const rets = backtest(rows, b.w, 21), daily = portfolioReturns(rows, b.w);
      // The frontier resets weights daily, so its dots do too. Everything else uses the 21 day returns.
      return { ...b, dot: { vol: stats(daily).annualVol, ret: mean(daily) * TRADING_DAYS }, s: stats(rets, rf), path: equity(rets) };
    });
    const bi = bench ? p.matrix.columns.indexOf(bench) : -1;
    const benchRow = bi >= 0 ? p.matrix.data.map((r) => r[bi]) : null;
    const cols = columns(rows);
    const heat = cols.flatMap((a, i) => cols.map((b, j) => [i, j, Number.isFinite(corr(a, b)) ? Number(corr(a, b).toFixed(2)) : "-"]));
    const benchStats = benchRow ? stats(benchRow, rf) : null;
    return { books, f, heat, benchRow, benchStats, story: portfolioStory(syms, rows, mine, benchRow), syms, dates: [p.matrix.dates[0], ...p.matrix.dates] };
  }, [set]);

  const charts = useMemo(() => model && ({
    frontier: {
      tooltip: { trigger: "item", formatter: (p: unknown) => { const { seriesName, data } = p as { seriesName: string; data: number[] }; return `${seriesName}<br>Swing ${data[0].toFixed(1)}%, average return ${data[1].toFixed(1)}%`; } }, legend: { top: 0 }, grid: { left: 56, right: 24, top: 64, bottom: 48 },
      xAxis: { type: "value", name: "Yearly swing (volatility) %", nameLocation: "middle", nameGap: 28, scale: true }, yAxis: { type: "value", name: "Average yearly return %", scale: true },
      series: [
        { name: "Efficient frontier", type: "line", showSymbol: false, data: model.f.points.map((x) => [+(x.vol * 100).toFixed(2), +(x.ret * 100).toFixed(2)]) },
        ...model.books.map((b) => ({ name: b.name, type: "scatter" as const, symbolSize: 14, data: [[+(b.dot.vol * 100).toFixed(2), +(b.dot.ret * 100).toFixed(2)]] })),
      ],
    } as EChartsOption,
    growth: {
      tooltip: { trigger: "axis", valueFormatter: (v) => `$${(Number(v) * 100).toFixed(2)}` }, legend: { top: 0 }, grid: { left: 48, right: 16, top: 40, bottom: 32 },
      xAxis: { type: "category", data: model.dates.map(fmtDate) }, yAxis: { type: "value", scale: true, axisLabel: { formatter: (v: number) => `$${(v * 100).toFixed(0)}` } },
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

  const me = model?.books[0].s, bs = model?.benchStats, st = model?.story, best = model?.books.find((b) => b.name === "Best Sharpe"), calm = model?.books[1];
  const cards: Takeaway[] = model && me && st && calm && best ? [
    { label: "Where your risk comes from", title: `${st.riskiest.symbol} brings ${pct(st.riskiest.share)} of it`, text: `It is ${pct(model.books[0].w[model.syms.indexOf(st.riskiest.symbol)])} of the money. Your largest holding is ${st.biggest.symbol} at ${pct(st.biggest.w)}.`, tone: st.riskiest.share > 0.5 ? "weak" : "info" },
    ...(st.closest ? [{ label: "Most alike pair", title: `${st.closest.a} and ${st.closest.b}`, text: `Correlation ${num(st.closest.r)}. ${st.closest.r >= 0.7 ? "They mostly rise and fall together, so holding both spreads little risk." : "They still move apart often enough to spread some risk."}`, tone: (st.closest.r >= 0.7 ? "weak" : "good") as Takeaway["tone"] }] : []),
    { label: "The calmest mix", title: `Swings of ${pct(calm.s.annualVol)} a year against your ${pct(me.annualVol)}`, text: calm.w.map((w, i) => ({ w, s: model.syms[i] })).filter((x) => x.w >= 0.005).sort((a, b) => b.w - a.w).map((x) => `${x.s} ${pct(x.w)}`).join(", "), tone: "info" },
    { label: "Best return for the risk, looking back", title: `${pct(best.s.annualReturn)} a year with ${pct(best.s.annualVol)} swings`, text: best.w.map((w, i) => ({ w, s: model.syms[i] })).filter((x) => x.w >= 0.005).sort((a, b) => b.w - a.w).map((x) => `${x.s} ${pct(x.w)}`).join(", "), tone: "info" },
  ] : [];
  const canLoad = serviceOn || ["massive", "alphavantage", "finimpulse", "eodhd"].some((k) => keys[k]);
  const cashNote = !set ? ""
    : set.cash.covered ? `Sharpe is the average yearly return minus a ${num(set.cash.rate * 100, 2)}% cash rate, divided by volatility. The cash rate is the average US 3 month Treasury yield from ${fmtDate(set.cash.from!)} to ${fmtDate(set.cash.to!)}.`
    : set.cash.slow ? "The US 3 month Treasury yield took too long to load, so Sharpe uses a 0% cash rate. Press Analyse to try again."
    : !set.cash.check ? "US 3 month Treasury yields did not load, so Sharpe uses a 0% cash rate."
    : set.cash.from && set.cash.to ? `US 3 month Treasury yields (${fmtDate(set.cash.from)} to ${fmtDate(set.cash.to)}) cover less than 80% of the period, so Sharpe uses a 0% cash rate.`
    : "US 3 month Treasury yields did not cover these dates, so Sharpe uses a 0% cash rate.";
  const even = () => { const n = parseSymbols(symbols, 100).length; if (n) setWeights(Array(n).fill(Number((100 / n).toFixed(2))).join(", ")); };

  return (
    <div className="health">
      <PageHeader title="Portfolio lab">
        How a set of shares would have done, how bumpy the ride was, and how other mixes compare. It describes the past and is not advice.
      </PageHeader>
      <div className="form-row">
        <FormField className="wide"><FormFieldLabel>Symbols (2 to 10)</FormFieldLabel><Input inputProps={onEnter(run, !busy)} value={symbols} onChange={(e) => setSymbols(val(e))} /></FormField>
        <FormField className="wide"><FormFieldLabel>Your weights %, in the same order</FormFieldLabel><Input inputProps={onEnter(run, !busy)} value={weights} onChange={(e) => setWeights(val(e))} /></FormField>
        <FormField><FormFieldLabel>Benchmark</FormFieldLabel><Input inputProps={onEnter(run, !busy)} value={benchmark} onChange={(e) => setBenchmark(val(e))} /></FormField>
        <FormField><FormFieldLabel>Largest weight allowed in suggested mixes %</FormFieldLabel><Input inputProps={onEnter(run, !busy)} value={cap} onChange={(e) => setCap(val(e))} /></FormField>
        <Button sentiment="accented" onClick={run} disabled={busy}>{busy ? "Loading prices" : "Analyse"}</Button>
        <Button onClick={even} disabled={busy}>Split evenly</Button>
      </div>
      <ErrorBanner message={err} />
      {set?.p.warnings.map((w) => <ErrorBanner key={w} message={w} />)}
      {!set && !busy && !err && (canLoad ? <Empty title="Enter your shares and press Analyse"><p>You will see yearly return, how much the value swings, the worst fall, which holding brings the most risk, and how three other mixes compare. Prices load one share at a time and are kept for 15 minutes.</p></Empty> : <NeedsKey names="Massive, Alpha Vantage, EODHD or FinImpulse" what="your portfolio" />)}
      {model && charts && set && me && st && (
        <>
          <Verdict label="Portfolio summary" title={<>
            <span>Your mix {me.annualReturn >= 0 ? "returned" : "lost"} <em className={me.annualReturn >= 0 ? "good" : "weak"}>{pct(Math.abs(me.annualReturn))}</em> a year, with a worst fall of <em className="weak">{pct(Math.abs(me.maxDrawdown))}</em>. </span>
            {bs && st.gap !== null && <span>That is <em className={st.gap >= 0 ? "good" : "weak"}>{num(Math.abs(st.gap * 100), 1)}% a year {st.gap >= 0 ? "ahead of" : "behind"}</em> {set.bench}. </span>}
          </>} stats={[
            { label: "Yearly swing (volatility)", value: pct(me.annualVol), note: bs ? `${set.bench} ${pct(bs.annualVol)}` : undefined },
            { label: "Return for the risk (Sharpe)", value: me.sharpe === null ? "none" : num(me.sharpe), note: bs?.sharpe != null ? `${set.bench} ${num(bs.sharpe)}` : undefined },
            { label: "A bad day (1 in 20)", value: `${pct(me.var95)} loss`, note: `averages ${pct(me.cvar95)} on those days` },
            ...(st.beta !== null ? [{ label: `Move for each 1% in ${set.bench}`, value: `${num(st.beta)}%`, note: "beta" }] : []),
          ]}><p className="verdict-text">From {set.p.matrix.data.length} trading days, {fmtDate(set.p.matrix.dates[0])} to {fmtDate(set.p.matrix.dates.at(-1) ?? "")}.{set.p.matrix.data.length < TRADING_DAYS ? " That is less than a year, so yearly figures are scaled up and can overstate a short run of good or bad days." : ""}{!set.cash.covered ? ` ${cashNote}` : ""}</p></Verdict>
          <Section title="What to take from this"><TakeawayGrid points={cards} /></Section>
          <Section title="Your mix against three others">
            <div className="table-wrap" tabIndex={0}><table className="data-table stack">
              <thead><tr><th>Portfolio</th>{model.syms.map((s) => <th key={s} className="num">{s}</th>)}<th className="num">Return</th><th className="num">Volatility</th><th className="num">Sharpe</th><th className="num">Max drawdown</th><th className="num">1 day VaR 95</th><th className="num">1 day CVaR 95</th></tr></thead>
              <tbody>{model.books.map((b) => (
                <tr key={b.name}><th>{b.name}</th>{b.w.map((w, i) => <td key={i} data-label={model.syms[i]} className="num">{pct(w)}</td>)}
                  <td data-label="Return" className="num">{pct(b.s.annualReturn)}</td><td data-label="Volatility" className="num">{pct(b.s.annualVol)}</td><td data-label="Sharpe" className="num">{b.s.sharpe?.toFixed(2)}</td>
                  <td data-label="Max drawdown" className="num">{pct(b.s.maxDrawdown)}</td><td data-label="1 day VaR 95" className="num">{pct(b.s.var95)}</td><td data-label="1 day CVaR 95" className="num">{pct(b.s.cvar95)}</td></tr>
              ))}</tbody>
            </table></div>
            <Text color="secondary">Returns are compounded yearly, rebalanced every 21 trading days. Volatility is annualised. {cashNote} Risk parity ignores the max weight{model.books.some((b) => b.name === "Risk parity") ? "." : ", and is left out here because one price never moves."} Best Sharpe is picked from the curve below, so another mix can occasionally score slightly higher here.</Text>
            {set.cash.check && <div className="pills"><VerifyPill c={set.cash.check} /></div>}
          </Section>
          <Section title="Return against risk"><EChart option={charts.frontier} /><Text color="secondary">Higher is more return and further left is a smoother ride. The line shows the best average return these shares gave at each level of risk. It uses average yearly returns with weights reset every day, so its figures differ slightly from the compounded returns in the table.</Text></Section>
          <Section title="What $100 would have become"><EChart option={charts.growth} /><Text color="secondary">Weights are reset every 21 trading days. The suggested mixes are fitted on the same period they are tested on, so they look better here than they would going forward.</Text></Section>
          <Section title="Which shares move together"><Text color="secondary">1 means in step, 0 means no link, and below 0 means they move apart.</Text><EChart option={charts.heat} /><div className="pills">{set.p.provenance.map((p, i) => <ProvenancePill key={i} p={p} name={set.p.names[i]} />)}</div></Section>
        </>
      )}
    </div>
  );
}
