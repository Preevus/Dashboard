"use client";
import { useState, type ReactNode } from "react";
import { Banner, BannerContent, Button, Card, StackLayout, Text } from "@salt-ds/core";
import { nameFor } from "@/lib/catalog";
import { fmtDate } from "@/lib/format";
import type { Provenance } from "@/lib/router";
import type { Series } from "@/lib/series";
import { checkLabel, type Check } from "@/lib/verify";

/** Input props that run an action on Enter, as its button would. */
export const onEnter = (fn: () => void, ready = true) => ({ onKeyDown: (e: { key: string }) => { if (e.key === "Enter" && ready) fn(); } });

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card>
      <StackLayout gap={2}>
        <h2 className="section-title">{title}</h2>
        {children}
      </StackLayout>
    </Card>
  );
}

export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="page-head">
      <Text styleAs="h1" as="h1">{title}</Text>
      {children && <p>{children}</p>}
    </div>
  );
}

export function ErrorBanner({ message }: { message: string | null }) {
  if (!message) return null;
  return <div role="alert"><Banner status="error"><BannerContent>{message}</BannerContent></Banner></div>;
}

export function SeriesMeta({ s, name, show }: { s: Series; name?: string; show?: (v: number) => string }) {
  const last = s.points.at(-1)?.value;
  return (
    <div>
      <Text>
        <strong>{name ?? nameFor(s.ref, s.title)}</strong>{s.units && !show ? `, ${s.units}` : ""}. Latest {last === undefined ? "no value" : show ? show(last) : Number(last.toFixed(4)).toLocaleString("en-AU", { maximumFractionDigits: 4 })} {s.frequency === "A" && s.latest?.endsWith("-01-01") ? <>for the year {s.latest.slice(0, 4)}.</> : <>on {fmtDate(s.latest ?? "")} ({(s.freshness.ageDays ?? 0) < 0 ? "current period" : `${s.freshness.ageDays} ${s.freshness.ageDays === 1 ? "day" : "days"} old`}).</>}
      </Text>
      <details className="source">
        <summary>Source details</summary>
        <p>Reference {s.ref}. {s.frequency ? `Frequency ${s.frequency}. ` : ""}Retrieved {s.retrieved}. {s.citation}</p>
      </details>
    </div>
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
        <div className="table-wrap" tabIndex={0}><table className="data-table">
          <thead><tr><th>Source</th><th>HTTP path</th><th>Result</th><th className="num">ms</th></tr></thead>
          <tbody>
            {p.attempts.map((a, i) => (
              <tr key={i}><td>{a.source}</td><td><code>{a.path}</code></td><td>{a.ok ? "ok" : a.error}</td><td className="num">{a.ms}</td></tr>
            ))}
          </tbody>
        </table></div>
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
        <Button appearance="bordered" sentiment={SENTIMENT[c.status]} onClick={() => setOpen((o) => !o)} aria-expanded={open} style={{ maxWidth: "100%", height: "auto", whiteSpace: "normal", overflowWrap: "anywhere", textAlign: "left" }}>
          {checkLabel(c)}: {pair}
        </Button>
      </div>
      {open && (
        <StackLayout gap={1}>
          {c.note && <Text color="secondary">{c.note}</Text>}
          {c.overlap > 0 && (
            <Text color="secondary">
              {c.overlap} shared dates, {c.breaches} outside tolerance. Largest gap {c.maxAbsDiff?.toPrecision(4)} ({((c.maxRelDiff ?? 0) * 100).toFixed(3)}%){c.worstAt ? `, on ${fmtDate(c.worstAt)}` : ""}.
            </Text>
          )}
          {c.rows.length > 1 && (
            <div className="table-wrap" tabIndex={0}><table className="data-table">
              <thead><tr><th>Date</th><th className="num">{c.primary}</th><th className="num">{c.secondary}</th><th className="num">Gap</th><th>Within tolerance</th></tr></thead>
              <tbody>
                {c.rows.slice(-12).reverse().map((r) => (
                  <tr key={r.t}><td>{fmtDate(r.t)}</td><td className="num">{r.a.toPrecision(6)}</td><td className="num">{r.b.toPrecision(6)}</td><td className="num">{r.absDiff.toPrecision(3)}</td><td>{r.ok ? "yes" : "no"}</td></tr>
                ))}
              </tbody>
            </table></div>
          )}
        </StackLayout>
      )}
    </StackLayout>
  );
}
