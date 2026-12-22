"use client";
import { useState } from "react";
import { Button, FlexLayout, FormField, FormFieldLabel, Input, StackLayout } from "@salt-ds/core";
import { onEnter, ErrorBanner, Section, PageHeader } from "@/components/ui";
import { priceFromYield, risk, yieldFromPrice, type Bond } from "@/lib/bond";

const num = (s: string) => (s.trim() === "" ? NaN : Number(s));

export default function Bonds() {
  const [f, setF] = useState({ face: "100", coupon: "5", years: "10", freq: "2", price: "95", yld: "" });
  const [out, setOut] = useState<{ y: number; p: number; r: ReturnType<typeof risk> } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: unknown) => setF((x) => ({ ...x, [k]: (e as { target: HTMLInputElement }).target.value }));

  function solve(mode: "price" | "yield") {
    setErr(null);
    try {
      const b: Bond = { face: num(f.face), couponRate: num(f.coupon) / 100, years: num(f.years), freq: num(f.freq) };
      const y = mode === "price" ? yieldFromPrice(b, num(f.price)) : num(f.yld) / 100;
      if (!Number.isFinite(y)) throw new RangeError("Enter a number for the field you are solving from.");
      setOut({ y, p: priceFromYield(b, y), r: risk(b, y) });
    } catch (e) { setOut(null); setErr((e as Error).message); }
  }

  return (
    <StackLayout gap={3}>
      <PageHeader title="Bond yield solver">
        Fixed coupon bond on a coupon date. Yields are nominal annual rates compounded at the payment frequency. Runs in your browser, no source or key needed.
      </PageHeader>
      <div className="split">
      <Section title="Inputs">
        <FlexLayout gap={1} wrap align="end">
          <FormField><FormFieldLabel>Face value</FormFieldLabel><Input value={f.face} onChange={set("face")} /></FormField>
          <FormField><FormFieldLabel>Coupon % a year</FormFieldLabel><Input value={f.coupon} onChange={set("coupon")} /></FormField>
          <FormField><FormFieldLabel>Years to maturity</FormFieldLabel><Input value={f.years} onChange={set("years")} /></FormField>
          <FormField><FormFieldLabel>Payments a year</FormFieldLabel><Input value={f.freq} onChange={set("freq")} /></FormField>
        </FlexLayout>
        <FlexLayout gap={1} wrap align="end">
          <FormField><FormFieldLabel>Price</FormFieldLabel><Input inputProps={onEnter(() => solve("price"))} value={f.price} onChange={set("price")} /></FormField>
          <Button sentiment="accented" onClick={() => solve("price")}>Solve yield from price</Button>
          <FormField><FormFieldLabel>Yield %</FormFieldLabel><Input inputProps={onEnter(() => solve("yield"))} value={f.yld} onChange={set("yld")} /></FormField>
          <Button onClick={() => solve("yield")}>Price from yield</Button>
        </FlexLayout>
      </Section>
      <ErrorBanner message={err} />
      {out && (
        <Section title="Result">
          <div className="table-wrap" tabIndex={0}><table className="data-table"><tbody>
            <tr><th>Yield to maturity</th><td className="num">{(out.y * 100).toFixed(4)}%</td></tr>
            <tr><th>Price</th><td className="num">{out.p.toFixed(4)}</td></tr>
            <tr><th>Macaulay duration</th><td className="num">{out.r.macaulay.toFixed(4)} years</td></tr>
            <tr><th>Modified duration</th><td className="num">{out.r.modified.toFixed(4)}</td></tr>
            <tr><th>Convexity</th><td className="num">{out.r.convexity.toFixed(4)}</td></tr>
            <tr><th>DV01 per face amount</th><td className="num">{out.r.dv01.toFixed(5)}</td></tr>
          </tbody></table></div>
        </Section>
      )}
      </div>
    </StackLayout>
  );
}
