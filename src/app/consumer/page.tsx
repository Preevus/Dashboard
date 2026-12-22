"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Button, Card, Text } from "@salt-ds/core";
import { HealthReport } from "@/components/HealthReport";
import type { Panel } from "@/components/report";
import { useVault } from "@/components/Providers";
import { ErrorBanner, PageHeader } from "@/components/ui";
import { keptResult, loadHealth, type Country, type Loaded } from "@/lib/consumer-load";

const NAME: Record<Country, string> = { us: "United States", au: "Australia" };

export default function ConsumerHealth() {
  const { keys } = useVault();
  const [country, setCountry] = useState<Country>("us");
  const [results, setResults] = useState<Partial<Record<Country, Loaded>>>(() => ({ us: keptResult("us") ?? undefined, au: keptResult("au") ?? undefined }));
  const [progress, setProgress] = useState<Partial<Record<Country, [number, number]>>>({});
  const [again, setAgain] = useState(0);
  const key = keys.fred ?? "", locked = country === "us" && !key, result = results[country], step = progress[country];

  useEffect(() => {
    if (result || locked) return;
    let live = true;
    loadHealth(country, key, (d, t) => { if (live) setProgress((p) => ({ ...p, [country]: [d, t] })); })
      .then((r) => { if (live) setResults((x) => ({ ...x, [country]: r })); });
    return () => { live = false; };
  }, [country, key, locked, result, again]);

  const panels = useMemo<Panel[]>(() => {
    const s = result?.scored ?? [];
    return country === "au" ? [{ name: "Household finances", note: "", scored: s, colour: "#0050c8" }] : [
      { name: "Everyday finances", note: "Mood, jobs, income and prices. Mostly monthly.", scored: s.filter((x) => x.ind.panel === "pulse"), colour: "#0050c8" },
      { name: "Debt and credit", note: "Late payments, debt costs and lending. Mostly quarterly.", scored: s.filter((x) => x.ind.panel === "credit"), colour: "#c77700" },
    ];
  }, [country, result]);
  const reload = () => { setProgress((p) => ({ ...p, [country]: undefined })); setResults((x) => ({ ...x, [country]: undefined })); setAgain((n) => n + 1); };

  return (
    <div className="health">
      <PageHeader title="Consumer health">How households are doing, which way it is moving and what is driving it.</PageHeader>
      <div className="health-bar">
        <div role="group" aria-label="Country">{(["us", "au"] as Country[]).map((c) => <Button key={c} appearance="bordered" aria-pressed={country === c} onClick={() => setCountry(c)}>{NAME[c]}</Button>)}</div>
        {result && <Button appearance="bordered" onClick={reload}>Refresh figures</Button>}
      </div>
      {locked && !result && <div className="empty">US figures come from FRED. <Link href="/vault">Unlock the Vault</Link> to load them. Australia needs no key.</div>}
      {!result && !locked && <Card><div role="status"><Text>Loading {NAME[country]} figures{step ? `, ${step[0]} of ${step[1]}` : ""}</Text></div><progress className="load" aria-label="Loading figures" value={step?.[0] ?? 0} max={step?.[1] ?? 1} /></Card>}
      {result && result.failed.length > 0 && <ErrorBanner message={`Some data did not load, so it is left out. ${result.failed.join("; ")}`} />}
      {result && <HealthReport key={country} who={country === "us" ? "US households" : "Australian households"} panels={panels} />}
      {result && result.scored.length > 0 && (
        <details className="source"><summary>How the scores work, and sources</summary>
          <p>These are this dashboard&apos;s own scores, not an official index. A score of 50 is a measure&apos;s average over its latest 10 years, or less where the series is shorter. Each standard deviation in the healthy direction adds 20 points, limited to 0 to 100. Each area averages its measures, and each headline score averages its areas.</p>
          <p>Earlier figures are placed on today&apos;s scale, so a score moves only when the figures move. Each measure is compared with its own figure from 3 or 12 months before its latest date. A measure counts as improving or worsening when it moves 5 points or more, and an area or headline score when it moves 3 or more. An area with a single measure needs 5.</p>
          {country === "us"
            ? <p>Source: FRED, Federal Reserve Bank of St. Louis. Large bank card measures come from the Federal Reserve Bank of Philadelphia and are published later than the rest. Dates show the start of the period.</p>
            : <p>Source: Reserve Bank of Australia statistical tables, CC BY 4.0. Several series originate with others, including the ABS, APRA, Westpac and the Melbourne Institute, whose own terms apply. Arrears rates are published by APRA and are not included. Dates show the last day of the period.</p>}
        </details>
      )}
    </div>
  );
}
