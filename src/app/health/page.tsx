"use client";
import { useState } from "react";
import { Badge, Button, StackLayout, Text } from "@salt-ds/core";
import { useVault } from "@/components/Providers";
import { Section } from "@/components/ui";
import { PROVIDERS } from "@/lib/providers";
import { testProvider, type Health } from "@/lib/health";

export default function HealthPage() {
  const { keys, unlocked } = useVault();
  const [rows, setRows] = useState<Record<string, Health>>({});
  const [busy, setBusy] = useState<string | null>(null);

  async function test(id: string) {
    setBusy(id);
    const h = await testProvider(id, keys[id]);
    setRows((r) => ({ ...r, [id]: h }));
    setBusy(null);
  }
  async function testAll() {
    for (const id of Object.keys(PROVIDERS)) if (PROVIDERS[id].enabled) await test(id);
  }

  return (
    <StackLayout gap={3}>
      <Text styleAs="h1" as="h1">Source health</Text>
      <Section title="Provider health">
        <Text color="secondary">
          Run this from a normal network first. Keyed providers use the keys in your unlocked vault{unlocked ? "" : " (vault is locked, so keyed tests will report missing keys)"}.
        </Text>
        <div><Button sentiment="accented" onClick={testAll} disabled={!!busy}>Test all</Button></div>
        <table className="data-table">
          <thead><tr><th>Provider</th><th>Auth</th><th>Status</th><th className="num">Latency</th><th>Detail</th><th /></tr></thead>
          <tbody>
            {Object.values(PROVIDERS).map((p) => {
              const h = rows[p.id];
              return (
                <tr key={p.id}>
                  <td>{p.label}</td>
                  <td>{p.auth === "none" ? "Keyless" : "Your key"}</td>
                  <td>{!p.enabled ? <Badge value="disabled" /> : h ? <Badge value={h.ok ? "ok" : "fail"} /> : <Badge value="untested" />}</td>
                  <td className="num">{h?.ms ? `${h.ms} ms` : ""}</td>
                  <td>{h?.detail ?? p.note ?? ""}</td>
                  <td><Button appearance="transparent" disabled={!p.enabled || busy === p.id} onClick={() => test(p.id)}>Test</Button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Section>
    </StackLayout>
  );
}
