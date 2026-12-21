"use client";
import { useState, type ReactNode } from "react";
import { Banner, BannerContent, Button, Card, StackLayout, Text } from "@salt-ds/core";
import type { Provenance } from "@/lib/router";
import type { Series } from "@/lib/series";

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
      {s.title}{s.units ? `, ${s.units}` : ""}{s.frequency ? `, ${s.frequency}` : ""}. Latest observation {s.latest} ({s.freshness.ageDays} days old). Retrieved {s.retrieved}. {s.citation}
    </Text>
  );
}

export function ProvenancePill({ p }: { p: Provenance | null }) {
  const [open, setOpen] = useState(false);
  if (!p) return null;
  const label = p.used ? (p.rerouted ? `${p.attempts[0].source} → rerouted to ${p.used}` : p.used) : "No source returned data";
  return (
    <StackLayout gap={1}>
      <div>
        <Button appearance="bordered" sentiment={p.used ? (p.rerouted ? "caution" : "neutral") : "negative"} onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          Source: {label}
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
