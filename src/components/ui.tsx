"use client";
import { useState, type ReactNode } from "react";
import { Banner, BannerContent, Button, Card, StackLayout, Text } from "@salt-ds/core";
import type { Provenance } from "@/lib/router";
import type { Series } from "@/lib/series";
import { LABEL, type Check } from "@/lib/verify";

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card>
      <StackLayout gap={2}>
        <Text styleAs="h3" as="h2">{title}</Text>
        {children}
      </StackLayout>
    </Card>
  );
}

export function ErrorBanner({ message }: { message: string | null }) {
  if (!message) return null;
  return <Banner status="error"><BannerContent>{message}</BannerContent></Banner>;
}

export function SeriesMeta({ s }: { s: Series }) {
  return (
    <Text color="secondary">
      {s.title}{s.units ? `, ${s.units}` : ""}{s.frequency ? `, ${s.frequency}` : ""}. Latest observation {s.latest}: {s.points.at(-1)?.value ?? "no value"} ({s.freshness.ageDays} {s.freshness.ageDays === 1 ? "day" : "days"} old). Retrieved {s.retrieved}. {s.citation}
    </Text>
  );
}

export function ProvenancePill({ p, name }: { p: Provenance | null; name?: string }) {
  const [open, setOpen] = useState(false);
  if (!p) return null;
  const label = p.used ? (p.rerouted ? `${p.attempts[0].source} → rerouted to ${p.used}` : p.used) : "No source returned data";
  return (
    <StackLayout gap={1}>
      <div>
        <Button appearance="bordered" sentiment={p.used ? (p.rerouted ? "caution" : "neutral") : "negative"} onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          {name ? `${name} source` : "Source"}: {label}
        </Button>
      </div>
      {open && (
        <table className="data-table">
          <thead><tr><th>Source</th><th>HTTP path</th><th>Result</th><th className="num">ms</th></tr></thead>
          <tbody>
            {p.attempts.map((a, i) => (
              <tr key={i}><td>{a.source}</td><td><code>{a.path}</code></td><td>{a.ok ? "ok" : a.error}</td><td className="num">{a.ms}</td></tr>
            ))}
          </tbody>
        </table>
      )}
    </StackLayout>
  );
}

const SENTIMENT = { verified: "positive", minor_diff: "caution", disputed: "negative", single_source: "caution", second_source_failed: "caution", no_overlap: "caution" } as const;

/** Shows whether a number was confirmed by a second, independent source. Never hidden: unverified is stated plainly. */
export function VerifyPill({ c }: { c: Check | null }) {
  const [open, setOpen] = useState(false);
  if (!c) return null;
  const pair = c.secondary ? `${c.primary} against ${c.secondary}` : c.primary;
  return (
    <StackLayout gap={1}>
      <div>
        <Button appearance="bordered" sentiment={SENTIMENT[c.status]} onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          {LABEL[c.status]}: {pair}
        </Button>
      </div>
      {open && (
        <StackLayout gap={1}>
          {c.note && <Text color="secondary">{c.note}</Text>}
          {c.overlap > 0 && (
            <Text color="secondary">
              {c.overlap} shared dates, {c.breaches} outside tolerance. Largest gap {c.maxAbsDiff?.toPrecision(4)} ({((c.maxRelDiff ?? 0) * 100).toFixed(3)}%){c.worstAt ? `, on ${c.worstAt}` : ""}.
            </Text>
          )}
          {c.rows.length > 1 && (
            <table className="data-table">
              <thead><tr><th>Date</th><th className="num">{c.primary}</th><th className="num">{c.secondary}</th><th className="num">Gap</th><th>Within tolerance</th></tr></thead>
              <tbody>
                {c.rows.slice(-12).reverse().map((r) => (
                  <tr key={r.t}><td>{r.t}</td><td className="num">{r.a.toPrecision(6)}</td><td className="num">{r.b.toPrecision(6)}</td><td className="num">{r.absDiff.toPrecision(3)}</td><td>{r.ok ? "yes" : "no"}</td></tr>
                ))}
              </tbody>
            </table>
          )}
        </StackLayout>
      )}
    </StackLayout>
  );
}
