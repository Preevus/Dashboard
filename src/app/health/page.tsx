"use client";
import { useState } from "react";
import Link from "next/link";
import { Button, Text } from "@salt-ds/core";
import { useVault } from "@/components/Providers";
import { Verdict } from "@/components/summary";
import { Section, PageHeader } from "@/components/ui";
import { PROVIDERS } from "@/lib/providers";
import { testProvider, type Health } from "@/lib/health";

const LIST = Object.values(PROVIDERS);
/** OpenFIGI answers without a key, only more slowly. */
const OPTIONAL = new Set(["openfigi", "finra"]);

export default function HealthPage() {
  const { keys } = useVault();
  const [rows, setRows] = useState<Record<string, Health>>({});
  const [busy, setBusy] = useState<string[]>([]);
  const [all, setAll] = useState(false);
  const needsKey = (id: string) => PROVIDERS[id].auth !== "none" && !keys[id] && !OPTIONAL.has(id);

  async function test(id: string) {
    setBusy((b) => [...b, id]);
    const h = await testProvider(id, keys[id]);
    setRows((r) => ({ ...r, [id]: h }));
    setBusy((b) => b.filter((x) => x !== id));
  }
  // A few at a time, so one slow source does not hold up the rest. Sources with no key are left out because they can only fail.
  async function testAll() {
    const ids = LIST.filter((p) => p.enabled && !needsKey(p.id)).map((p) => p.id);
    let next = 0;
    const worker = async () => { while (next < ids.length) await test(ids[next++]); };
    setAll(true);
    await Promise.all([worker(), worker(), worker(), worker()]);
    setAll(false);
  }

  const tested = Object.values(rows), failed = tested.filter((h) => !h.ok), locked = LIST.filter((p) => p.enabled && needsKey(p.id));
  const state = (id: string) => { const h = rows[id]; return busy.includes(id) ? 2 : h ? (h.ok ? 3 : 0) : needsKey(id) ? 4 : 1; };
  const sorted = [...LIST].sort((a, b) => state(a.id) - state(b.id));
  return (
    <div className="health">
      <PageHeader title="Source health">Whether each place the site gets data from is answering right now.</PageHeader>
      <Verdict label="Source health summary" side={<Button sentiment="accented" onClick={testAll} disabled={all || busy.length > 0}>{all || busy.length ? "Testing" : tested.length ? "Test all again" : "Test all"}</Button>}
        title={<span>{!tested.length ? `${LIST.length} sources, not tested yet.` : failed.length ? <><em className="weak">{failed.length} of {tested.length}</em> tested sources {failed.length === 1 ? "is" : "are"} not working.</> : <>All <em className="good">{tested.length}</em> tested sources are working.</>}</span>}
        stats={[{ label: "Working", value: String(tested.length - failed.length) }, { label: "Not working", value: String(failed.length) }, { label: "Need a key", value: String(locked.length) }, { label: "Slowest answer", value: tested.length ? `${Math.max(...tested.map((h) => h.ms)).toLocaleString("en-AU")} ms` : "Not tested" }]}>
        {locked.length > 0 && <p className="verdict-text">{locked.map((p) => p.label).join(", ")} {locked.length === 1 ? "needs its key" : "need their keys"}. <Link href="/vault">Open the Vault</Link></p>}
      </Verdict>
      <Section title="Every source, problems first">
        <div className="table-wrap" tabIndex={0}><table className="data-table stack">
          <thead><tr><th>Source</th><th>Status</th><th>Access</th><th className="num">Answer time</th><th>Detail</th><th>Action</th></tr></thead>
          <tbody>
            {sorted.map((p) => {
              const h = rows[p.id], wait = needsKey(p.id) && !h;
              return (
                <tr key={p.id}>
                  <th scope="row">{p.label}</th>
                  <td data-label="Status"><span className={`chip ${busy.includes(p.id) ? "wait" : h ? (h.ok ? "ok" : "fail") : wait ? "need" : "wait"}`}>{!p.enabled ? "Off" : busy.includes(p.id) ? "Testing" : h ? (h.ok ? "Working" : "Failed") : wait ? "Needs key" : "Not tested"}</span></td>
                  <td data-label="Access">{p.auth === "none" ? "Open to all" : OPTIONAL.has(p.id) ? "Key optional" : keys[p.id] ? "Your key" : "Key not loaded"}</td>
                  <td data-label="Answer time" className="num">{h?.ms ? `${h.ms.toLocaleString("en-AU")} ms` : ""}</td>
                  <td>{h ? (h.ok ? "" : h.detail) : p.note ?? ""}</td>
                  <td><Button appearance="bordered" aria-label={`Test ${p.label}`} disabled={all || !p.enabled || busy.includes(p.id) || needsKey(p.id)} onClick={() => test(p.id)}>Test</Button></td>
                </tr>
              );
            })}
          </tbody>
        </table></div>
        <Text color="secondary">Each test asks the source one small question and counts towards any free limit it has.</Text>
      </Section>
    </div>
  );
}
