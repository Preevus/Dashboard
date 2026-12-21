"use client";
import { useState } from "react";
import { Button, FlexLayout, FormField, FormFieldLabel, Input, StackLayout, Text } from "@salt-ds/core";
import { useVault } from "@/components/Providers";
import { ErrorBanner, Section } from "@/components/ui";
import { proxyFetch } from "@/lib/client-fetch";

const FIELDS: [string, string][] = [
  ["Name", "Name"], ["Sector", "Sector"], ["Industry", "Industry"], ["Market cap", "MarketCapitalization"], ["P/E", "PERatio"],
  ["EPS", "EPS"], ["Dividend yield", "DividendYield"], ["Profit margin", "ProfitMargin"], ["52 week high", "52WeekHigh"], ["52 week low", "52WeekLow"],
];

export default function Fundamentals() {
  const { keys } = useVault();
  const [symbol, setSymbol] = useState("IBM");
  const [data, setData] = useState<Record<string, string> | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function load() {
    setErr(null);
    try {
      const j = await proxyFetch<Record<string, string>>("alphavantage", { path: "/query", function: "OVERVIEW", symbol: symbol.trim().toUpperCase() }, keys.alphavantage);
      if (!j.Symbol) throw new Error(j.Note || j.Information || "No overview returned for that symbol.");
      setData(j);
    } catch (e) { setData(null); setErr((e as Error).message); }
  }

  return (
    <StackLayout gap={3}>
      <Text styleAs="h1" as="h1">Fundamentals</Text>
      <FlexLayout gap={1} align="end">
        <FormField><FormFieldLabel>Symbol</FormFieldLabel><Input value={symbol} onChange={(e) => setSymbol((e.target as HTMLInputElement).value)} /></FormField>
        <Button sentiment="accented" onClick={load}>Load overview</Button>
      </FlexLayout>
      <ErrorBanner message={err} />
      {data && (
        <Section title={`${data.Symbol} company overview (Alpha Vantage)`}>
          <table className="data-table"><tbody>
            {FIELDS.map(([label, k]) => <tr key={k}><th>{label}</th><td>{data[k]}</td></tr>)}
          </tbody></table>
        </Section>
      )}
    </StackLayout>
  );
}
