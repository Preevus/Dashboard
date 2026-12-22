"use client";
import Link from "next/link";
import type { ReactNode } from "react";
import type { Read } from "@/lib/catalog";

export interface Stat { label: string; value: string; note?: string; move?: Read; arrow?: "up" | "down" | "flat" }
const ARROW = { up: "↑", down: "↓", flat: "→" };

/** The answer first, then the numbers behind it. */
export function Verdict({ label, title, side, stats, children }: { label: string; title: ReactNode; side?: ReactNode; stats?: Stat[]; children?: ReactNode }) {
  return (
    <section className="verdict" aria-label={label}>
      <div className="verdict-top"><h2>{title}</h2>{side}</div>
      {children}
      {stats && stats.length > 0 && (
        <dl className="verdict-stats">{stats.map((s) => (
          <div key={s.label}><dt>{s.label}</dt><dd><b>{s.value}</b>{s.note && <span className={`stat-note ${s.move ?? "steady"}`}>{s.arrow && <span aria-hidden="true">{ARROW[s.arrow]} </span>}{s.note}</span>}</dd></div>
        ))}</dl>
      )}
    </section>
  );
}

/** A row of choices where one is on. */
export function Switch<T extends string | number>({ label, options, value, onPick }: { label: string; options: readonly (readonly [T, string])[]; value: T; onPick: (v: T) => void }) {
  return (
    <div className="switch light" role="group" aria-label={label}><span>{label}</span>
      {options.map(([v, text]) => <button key={v} type="button" aria-pressed={v === value} onClick={() => onPick(v)}>{text}</button>)}
    </div>
  );
}

/** What a page will show, before anything is loaded. */
export function Empty({ title, children }: { title: string; children: ReactNode }) {
  return <div className="empty"><h2>{title}</h2>{children}</div>;
}

export function NeedsKey({ names, what }: { names: string; what: string }) {
  return <div className="empty"><h2>Unlock the Vault to see {what}</h2><p>This uses your {names} key, which stays locked in this browser until you enter your passphrase.</p><p><Link className="button-link" href="/vault">Open the Vault</Link></p></div>;
}
export const arrowOf = (n: number): Stat["arrow"] => (n > 0 ? "up" : n < 0 ? "down" : "flat");
