"use client";
import { useSyncExternalStore } from "react";
import { Button, StackLayout, Text } from "@salt-ds/core";
import { Section } from "@/components/ui";
import { clearAudit, snapshot, subscribe } from "@/lib/audit";

let cache = snapshot();
const sub = (l: () => void) => subscribe(() => { cache = snapshot(); l(); });

export default function Audit() {
  const rows = useSyncExternalStore(sub, () => cache, () => []);
  return (
    <StackLayout gap={3}>
      <Text styleAs="h1" as="h1">Data audit</Text>
      <Text color="secondary">Every fetch attempt in this browser session, in AEST. Held in memory only and cleared on reload. Keys are never recorded.</Text>
      <div><Button appearance="bordered" onClick={clearAudit}>Clear</Button></div>
      <Section title={`${rows.length} attempts`}>
        <table className="data-table">
          <thead><tr><th>Time (AEST)</th><th>Series</th><th>Source</th><th>Path</th><th>Result</th><th className="num">ms</th></tr></thead>
          <tbody>
            {rows.map((r, i) => <tr key={i}><td>{r.at}</td><td>{r.series}</td><td>{r.source}</td><td><code>{r.path}</code></td><td>{r.ok ? "ok" : r.error}</td><td className="num">{r.ms}</td></tr>)}
          </tbody>
        </table>
      </Section>
    </StackLayout>
  );
}
