"use client";
import { useMemo, useState } from "react";
import { FormField, FormFieldLabel, Input, Text } from "@salt-ds/core";
import type { EChartsOption } from "echarts";
import { EChart } from "@/components/EChart";
import { Switch, Verdict } from "@/components/summary";
import { ErrorBanner, PageHeader, Section } from "@/components/ui";
import { priceFromYield, risk, yieldFromPrice, type Bond } from "@/lib/bond";
import { basisPoints, num } from "@/lib/catalog";

const read = (s: string) => (s.trim() === "" ? NaN : Number(s));
type Known = "price" | "yield";

function solve(f: Record<"face" | "coupon" | "years" | "freq" | "price" | "yld", string>, known: Known) {
  const b: Bond = { face: read(f.face), couponRate: read(f.coupon) / 100, years: read(f.years), freq: read(f.freq) };
  if (!Object.values(b).every(Number.isFinite)) throw new RangeError("Fill in face value, coupon, years and payments a year with numbers.");
  const given = known === "price" ? read(f.price) : read(f.yld);
  if (!Number.isFinite(given)) throw new RangeError(`Enter the ${known} as a number.`);
  const y = known === "price" ? yieldFromPrice(b, given) : given / 100;
  return { b, y, p: priceFromYield(b, y), r: risk(b, y) };
}

export default function Bonds() {
  const [f, setF] = useState({ face: "100", coupon: "5", years: "10", freq: "2", price: "95", yld: "5" });
  const [known, setKnown] = useState<Known>("price");
  const set = (k: keyof typeof f) => (e: unknown) => setF((x) => ({ ...x, [k]: (e as { target: HTMLInputElement }).target.value }));
  const { out, err } = useMemo(() => { try { return { out: solve(f, known), err: null }; } catch (e) { return { out: null, err: (e as Error).message }; } }, [f, known]);

  const chart = useMemo<EChartsOption | null>(() => {
    if (!out) return null;
    const { b, y, p } = out, low = Math.max(y * 100 - 4, -b.freq * 50), pts = Array.from({ length: 41 }, (_, i) => { const at = low + i * 0.2; return [Number(at.toFixed(3)), Number(priceFromYield(b, at / 100).toFixed(3))]; });
    return {
      tooltip: { trigger: "axis", valueFormatter: (v) => num(Number(v)) }, grid: { left: 64, right: 24, top: 32, bottom: 48 },
      xAxis: { type: "value", scale: true, name: "Yield %", nameLocation: "middle", nameGap: 28, axisPointer: { label: { formatter: (x) => `Yield ${num(Number(x.value))}%` } } }, yAxis: { type: "value", scale: true, name: "Price" },
      series: [{ name: "Price", type: "line", showSymbol: false, smooth: true, data: pts, markPoint: { symbol: "circle", symbolSize: 14, itemStyle: { color: "#b83c08" }, label: { show: true, position: "right", formatter: "This bond", color: "#0b1526" }, data: [{ name: "This bond", coord: [y * 100, p] }] } }],
    };
  }, [out]);

  const field = (k: keyof typeof f, label: string) => <FormField><FormFieldLabel>{label}</FormFieldLabel><Input value={f[k]} onChange={set(k)} /></FormField>;
  const shocks = out ? [-2, -1, -0.5, 0.5, 1, 2].flatMap((d) => { try { const p = priceFromYield(out.b, out.y + d / 100); return [{ d, p, pct: (p / out.p - 1) * 100 }]; } catch { return []; } }) : [], plus = shocks.find((s) => s.d === 1);
  const gap = out ? out.p - out.b.face : 0, par = out ? Math.abs(gap) < out.b.face * 1e-6 : false;
  return (
    <div className="health">
      <PageHeader title="Bond calculator">What a bond yields at a given price, or is worth at a given yield, and how much it would move if rates change. Answers update as you type.</PageHeader>
      <Section title="The bond">
        <Switch label="I know the" options={[["price", "Price"], ["yield", "Yield"]] as const} value={known} onPick={setKnown} />
        <div className="form-row">{known === "price" ? field("price", "Price") : field("yld", "Yield %")}{field("coupon", "Coupon % a year")}{field("years", "Years to maturity")}{field("freq", "Payments a year")}{field("face", "Face value")}</div>
      </Section>
      <ErrorBanner message={err} />
      {out && chart && (
        <>
          <Verdict label="Bond summary" title={<>
            <span>{known === "price" ? <>At {num(out.p)} this bond yields <em>{num(out.y * 100)}%</em> a year. </> : <>At a yield of {num(out.y * 100)}% this bond is worth <em>{num(out.p)}</em>. </>}</span>
            {plus && <span>If yields rise 100 basis points, its price falls <em className="weak">{num(Math.abs(plus.pct), 1)}%</em> to {num(plus.p)}. </span>}
          </>} stats={[
            { label: "Price against face value", value: par ? "At par" : gap < 0 ? "Discount" : "Premium", note: par ? "Coupon and yield are equal" : `${num(Math.abs(gap))} ${gap < 0 ? "below" : "above"} face value` },
            { label: "Average time to be repaid", value: `${num(out.r.macaulay, 1)} years`, note: "Macaulay duration" },
            { label: "Rate sensitivity", value: num(out.r.modified, 2), note: "modified duration, % price move when yields move 100 basis points" },
          ]} />
          <div className="split">
            <Section title="Price at each yield"><div className="chart-mid"><EChart option={chart} label="Chart of the bond price at each yield" /></div><Text color="secondary">Price falls as yield rises. The line bends, so a fall in yields adds a little more than the same rise takes away.</Text></Section>
            <Section title="If yields move">
              <div className="table-wrap" tabIndex={0}><table className="data-table">
                <thead><tr><th>Yields</th><th className="num">New price</th><th>Change</th></tr></thead>
                <tbody>{shocks.map((s) => <tr key={s.d}><th scope="row">{s.d > 0 ? "Up" : "Down"} {basisPoints(s.d)}</th><td className="num">{num(s.p)}</td><td><span className={`move ${s.pct > 0 ? "better" : "worse"}`}>{s.pct > 0 ? "Up" : "Down"} {num(Math.abs(s.pct), 1)}%</span></td></tr>)}</tbody>
              </table></div>
            </Section>
          </div>
          <details className="source"><summary>All figures and assumptions</summary>
            <div className="table-wrap" tabIndex={0}><table className="data-table"><tbody>
              <tr><th scope="row">Yield to maturity</th><td className="num">{(out.y * 100).toFixed(4)}%</td></tr><tr><th scope="row">Price</th><td className="num">{out.p.toFixed(4)}</td></tr>
              <tr><th scope="row">Macaulay duration</th><td className="num">{out.r.macaulay.toFixed(4)} years</td></tr><tr><th scope="row">Modified duration</th><td className="num">{out.r.modified.toFixed(4)}</td></tr>
              <tr><th scope="row">Convexity</th><td className="num">{out.r.convexity.toFixed(4)}</td></tr><tr><th scope="row">DV01, price move when the yield moves 1 basis point</th><td className="num">{out.r.dv01.toFixed(5)}</td></tr>
            </tbody></table></div>
            <p>Fixed coupons, priced on a coupon date with no accrued interest. Yields are yearly rates compounded at the payment frequency. Worked out in your browser.</p>
          </details>
        </>
      )}
    </div>
  );
}
