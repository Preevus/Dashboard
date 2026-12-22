"use client";
import { useState, useSyncExternalStore } from "react";
import { Button, Text } from "@salt-ds/core";
import { Empty, Switch, Verdict } from "@/components/summary";
import { Section, PageHeader } from "@/components/ui";
import { nameFor } from "@/lib/catalog";
import { clearAudit, snapshot, subscribe, type AuditEntry } from "@/lib/audit";
import { PROVIDERS } from "@/lib/providers";

let cache = snapshot();
const sub = (l: () => void) => { cache = snapshot(); return subscribe(() => { cache = snapshot(); l(); }); }; // catch up on requests made while this page was closed
const PAGE = 50;
/** A request with no named series is logged by its address, which says little to a reader. */
const what = (r: AuditEntry) => (r.path === PROVIDERS[r.source]?.healthPath ? "Connection test" : r.series.startsWith("/") ? "Data file" : nameFor(r.series));

export default function Audit() {
  const rows = useSyncExternalStore(sub, () => cache, () => []);
  const [only, setOnly] = useState<"all" | "failed">("all");
  const [limit, setLimit] = useState(PAGE);
  const failed = rows.filter((r) => !r.ok), list = only === "failed" ? failed : rows, sources = new Set(rows.map((r) => r.source)).size;
  return (
    <div className="health">
      <PageHeader title="Data audit">Every request for data since you opened the site, so you can see where a number came from and what went wrong. Times are AEST.</PageHeader>
      {!rows.length ? <Empty title="No requests yet"><p>Open any page that shows data, then come back here. The list clears when you reload the site.</p></Empty> : <>
        <Verdict label="Audit summary" title={<span>{failed.length ? <><em className="weak">{failed.length}</em> of {rows.length} {rows.length === 1 ? "request" : "requests"} failed.</> : <>{rows.length === 1 ? "The one request" : <>All {rows.length} requests</>} <em className="good">worked</em>.</>}</span>}
          stats={[{ label: "Requests", value: String(rows.length), note: rows.length >= 500 ? "only the latest 500 are kept" : undefined }, { label: "Failed", value: String(failed.length) }, { label: "Sources used", value: String(sources) }, { label: "Typical answer time", value: `${[...rows].sort((a, b) => a.ms - b.ms)[Math.floor(rows.length / 2)].ms.toLocaleString("en-AU")} ms`, note: "the middle one" }]} />
        <Section title={only === "failed" ? "Failed requests, newest first" : "Requests, newest first"}>
          <div className="controls"><Switch label="Show" options={[["all", `All ${rows.length}`], ["failed", `Failed ${failed.length}`]] as const} value={only} onPick={(v) => { setOnly(v); setLimit(PAGE); }} /><Button appearance="bordered" onClick={clearAudit}>Clear the list</Button></div>
          {!list.length ? <Text>Nothing failed.</Text> : <div className="table-wrap" tabIndex={0} role="region" aria-label="Requests"><table className="data-table">
            <thead><tr><th>Time (AEST)</th><th>What</th><th>Source</th><th>Result</th><th className="num">Time taken</th><th>Path</th></tr></thead>
            <tbody>
              {list.slice(0, limit).map((r, i) => <tr key={`${r.at}${i}`}><td className="nowrap">{r.at.slice(11, 19)}</td><td>{what(r)}</td><td>{PROVIDERS[r.source]?.label ?? r.source}</td><td><span className={`chip ${r.ok ? "ok" : "fail"}`}>{r.ok ? "Loaded" : "Failed"}</span>{r.ok ? "" : ` ${r.error ?? ""}`}</td><td className="num">{r.ms.toLocaleString("en-AU")} ms</td><td><code>{r.path}</code></td></tr>)}
            </tbody>
          </table></div>}
          {list.length > limit && <div><Button appearance="bordered" onClick={() => setLimit((n) => n + PAGE)}>Show {Math.min(PAGE, list.length - limit)} more</Button></div>}
          <Text color="secondary">Kept in this browser tab only. Your keys are never written here.</Text>
        </Section>
      </>}
    </div>
  );
}
