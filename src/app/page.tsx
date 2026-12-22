"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Card, StackLayout, Text } from "@salt-ds/core";
import { PageHeader } from "@/components/ui";
import { proxyFetch } from "@/lib/client-fetch";
import { fmtDate } from "@/lib/format";
import type { Series } from "@/lib/series";

const TILES = [
  { label: "RBA cash rate", provider: "rba", ref: "rba:F1/FIRMMCRTD", move: "rate", unit: "%", colour: "#0050c8" },
  { label: "US Treasury 2 year", provider: "ust", ref: "ust:nominal/2_yr", move: "yield", unit: "%", colour: "#7b2cbf" },
  { label: "US Treasury 10 year", provider: "ust", ref: "ust:nominal/10_yr", move: "yield", unit: "%", colour: "#7b2cbf" },
  { label: "Bank of England Bank Rate", provider: "boe", ref: "boe:IUDBEDR", move: "rate", unit: "%", colour: "#b4232a" },
  { label: "AUD/USD", provider: "rba", ref: "rba:F11.1/FXRUSD", move: "fx", unit: "", colour: "#04703f" },
  { label: "GBP/USD", provider: "boe", ref: "boe:XUDLUSS", move: "fx", unit: "", colour: "#b83c08" },
];

/** A small line of the recent values, enough to see the direction at a glance. */
function Spark({ values, colour }: { values: number[]; colour: string }) {
  if (values.length < 2) return null;
  const lo = Math.min(...values), span = Math.max(...values) - lo;
  const pts = values.map((v, i) => `${((i / (values.length - 1)) * 200).toFixed(1)},${(span ? 44 - ((v - lo) / span) * 40 : 24).toFixed(1)}`).join(" ");
  return (
    <svg className="spark" viewBox="0 0 200 48" preserveAspectRatio="none" role="img" aria-label={`Last ${values.length} values`}>
      <polyline points={pts} fill="none" stroke={colour} strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function Tile({ t }: { t: (typeof TILES)[number] }) {
  const [s, setS] = useState<Series | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    proxyFetch<Series>(t.provider, { series: t.ref }).then(setS, (e: Error) => setErr(e.message));
  }, [t]);
  const last = s?.points.at(-1), prev = s?.points.at(-2);
  const diff = last && prev ? Number((last.value - prev.value).toFixed(4)) : null;
  return (
    <Card className="tile" style={{ "--tile": t.colour } as React.CSSProperties}>
      <div className="tile-label">{t.label}</div>
      {last ? (
        <>
          <div className="big">{last.value}{t.unit}</div>
          {diff !== null && <span className={`delta ${diff === 0 ? "" : (diff > 0) === (t.move === "fx") ? "up" : "down"}`}>{diff > 0 ? "▲ +" : diff < 0 ? "▼ " : "No change "}{diff !== 0 ? diff : ""}</span>}
          {t.move === "yield" && diff !== null && diff !== 0 && <div className="muted">Yield {diff > 0 ? "up" : "down"}, so existing bond prices {diff > 0 ? "down" : "up"}</div>}
          <Spark values={s!.points.slice(-60).map((p) => p.value)} colour={t.colour} />
          <div className="muted">As at {fmtDate(last.date)}</div>
        </>
      ) : <Text>{err ?? "Loading"}</Text>}
    </Card>
  );
}

export default function Home() {
  return (
    <StackLayout gap={3}>
      <PageHeader title="Markets">
        Latest published values, each from one source. For a second source check, open <Link href="/macro">Macro</Link>.
      </PageHeader>
      <div className="tiles">{TILES.map((t) => <Tile key={t.ref} t={t} />)}</div>
    </StackLayout>
  );
}
