"use client";
import { useEffect, useState } from "react";
import { Card, StackLayout, Text } from "@salt-ds/core";
import { proxyFetch } from "@/lib/client-fetch";
import type { Series } from "@/lib/series";

const TILES = [
  { label: "RBA cash rate", provider: "rba", ref: "rba:F1/FIRMMCRTD", unit: "%" },
  { label: "US Treasury 2 year", provider: "ust", ref: "ust:nominal/2_yr", unit: "%" },
  { label: "US Treasury 10 year", provider: "ust", ref: "ust:nominal/10_yr", unit: "%" },
  { label: "Bank of England Bank Rate", provider: "boe", ref: "boe:IUDBEDR", unit: "%" },
  { label: "AUD/USD", provider: "rba", ref: "rba:F11.1/FXRUSD", unit: "" },
  { label: "GBP/USD", provider: "boe", ref: "boe:XUDLUSS", unit: "" },
];

function Tile({ t }: { t: (typeof TILES)[number] }) {
  const [s, setS] = useState<Series | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    proxyFetch<Series>(t.provider, { series: t.ref }).then(setS, (e: Error) => setErr(e.message));
  }, [t]);
  const last = s?.points.at(-1), prev = s?.points.at(-2);
  return (
    <Card>
      <Text color="secondary">{t.label}</Text>
      {last ? (
        <>
          <div className="big">{last.value}{t.unit}</div>
          <Text color="secondary">{prev ? `${last.value >= prev.value ? "+" : ""}${(last.value - prev.value).toFixed(4).replace(/\.?0+$/, "")} on prior, ` : ""}{last.date}</Text>
        </>
      ) : <Text>{err ?? "Loading"}</Text>}
    </Card>
  );
}

export default function Home() {
  return (
    <StackLayout gap={3}>
      <Text styleAs="h1" as="h1">Markets</Text>
      <Text color="secondary">Latest published values, each from its own source. These tiles are single source. Use Macro for the two source check.</Text>
      <div className="tiles">{TILES.map((t) => <Tile key={t.ref} t={t} />)}</div>
    </StackLayout>
  );
}
