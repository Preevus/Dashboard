"use client";
import { useState } from "react";
import { Banner, BannerContent, Button, FlexLayout, FormField, FormFieldHelperText, FormFieldLabel, Input, StackLayout, Text } from "@salt-ds/core";
import { useVault } from "@/components/Providers";
import { onEnter, ErrorBanner, Section, PageHeader } from "@/components/ui";
import { PROVIDERS } from "@/lib/providers";

const keyed = Object.values(PROVIDERS).filter((p) => p.enabled && p.auth !== "none");

export default function VaultPage() {
  const v = useVault();
  const [pass, setPass] = useState("");
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const run = async (fn: () => Promise<void>, ok: string) => {
    setErr(null); setMsg(null);
    try { await fn(); setMsg(ok); } catch (e) { setErr((e as Error).message); }
  };

  const enter = () => {
    if (!v.hasVault) { if (pass.length >= 8) run(() => v.create(pass, {}), "Vault created."); }
    else if (!v.unlocked) run(() => v.unlock(pass), "Unlocked.");
  };

  return (
    <StackLayout gap={3}>
      <PageHeader title="Vault">
        Your provider keys are encrypted in this browser with AES-GCM, using a key derived from your passphrase with PBKDF2 (310,000 iterations). Keys reach the proxy per request in a header and are never stored or logged on the server. Forget the passphrase and the vault cannot be recovered.
      </PageHeader>
      <ErrorBanner message={err} />
      {msg && <Banner status="success"><BannerContent>{msg}</BannerContent></Banner>}
      <Section title={v.hasVault ? (v.unlocked ? "Vault unlocked" : "Unlock vault") : "Create vault"}>
        <FormField>
          <FormFieldLabel>Passphrase</FormFieldLabel>
          <Input inputProps={{ type: "password", autoComplete: "off", ...onEnter(enter) }} value={pass} onChange={(e) => setPass((e.target as HTMLInputElement).value)} />
        </FormField>
        <FlexLayout gap={1}>
          {!v.hasVault && <Button sentiment="accented" disabled={pass.length < 8} onClick={() => run(() => v.create(pass, {}), "Vault created.")}>Create (8+ characters)</Button>}
          {v.hasVault && !v.unlocked && <Button sentiment="accented" onClick={() => run(() => v.unlock(pass), "Unlocked.")}>Unlock</Button>}
          {v.unlocked && <Button onClick={() => { v.lock(); setPass(""); }}>Lock</Button>}
          {v.hasVault && <Button sentiment="negative" appearance="transparent" onClick={() => { if (confirm("Delete the encrypted vault from this browser?")) v.wipe(); }}>Delete vault</Button>}
        </FlexLayout>
      </Section>
      {v.unlocked && (
        <Section title="Provider keys">
          {keyed.map((p) => (
            <FormField key={p.id} className="wide">
              <FormFieldLabel>{p.label}{v.keys[p.id] ? " (saved)" : ""}</FormFieldLabel>
              <Input inputProps={{ type: "password", autoComplete: "off" }} value={draft[p.id] ?? ""} onChange={(e) => setDraft((d) => ({ ...d, [p.id]: (e.target as HTMLInputElement).value }))} />
              {p.keyHelp && <FormFieldHelperText>{p.keyHelp}</FormFieldHelperText>}
            </FormField>
          ))}
          <div>
            <Button sentiment="accented" disabled={pass.length < 8} onClick={() => run(() => v.save(pass, { ...v.keys, ...Object.fromEntries(Object.entries(draft).filter(([, x]) => x.trim())) }).then(() => setDraft({})), "Saved and re-encrypted.")}>Save keys</Button>
          </div>
          <Text color="secondary">Saving needs your current passphrase in the box above.</Text>
        </Section>
      )}
    </StackLayout>
  );
}
