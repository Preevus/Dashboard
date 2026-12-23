"use client";
import { useState } from "react";
import { Banner, BannerContent, Button, FormField, FormFieldHelperText, FormFieldLabel, Input, Text } from "@salt-ds/core";
import { useVault } from "@/components/Providers";
import { Verdict } from "@/components/summary";
import { onEnter, ErrorBanner, Section, PageHeader } from "@/components/ui";
import { PROVIDERS } from "@/lib/providers";

/** What each key opens up, in the order it is most useful. */
const OPENS: Record<string, string> = {
  fred: "US economy, US consumer health, sentiment score, most US figures in Macro", massive: "Share prices in Chart studio and Portfolio lab", alphavantage: "Company figures, and share prices as a backup", finra: "Short selling",
  bea: "US GDP, spending and saving straight from the source", eia: "Oil, petrol and gas prices", bls: "More history and your own daily limit for US prices and jobs. Works without a key",
  finimpulse: "A second source for prices and analyst targets", eodhd: "Share prices as a backup", finnhub: "A second source for the latest share price", openfigi: "Faster code look ups. Works without a key",
};
const ORDER = Object.keys(OPENS);
const keyed = Object.values(PROVIDERS).filter((p) => p.enabled && p.auth !== "none").sort((a, b) => ((ORDER.indexOf(a.id) + 99) % 99) - ((ORDER.indexOf(b.id) + 99) % 99));

export default function VaultPage() {
  const v = useVault();
  const [pass, setPass] = useState("");
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);
  const [show, setShow] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const run = async (fn: () => Promise<void>, ok: string) => {
    setErr(null); setMsg(null);
    try { await fn(); setMsg(ok); } catch (e) { setErr((e as Error).message); }
  };

  const enter = () => {
    if (!v.hasVault) { if (pass.length >= 8) run(() => v.create(pass, {}), "Vault created."); }
    else if (!v.unlocked) run(() => v.unlock(pass), "Unlocked.");
  };

  const saved = keyed.filter((p) => v.keys[p.id]).length, typed = Object.values(draft).some((x) => x.trim()), kind = show ? "text" : "password";
  return (
    <div className="health">
      <PageHeader title="Vault">Your data keys, locked in this browser with a passphrase only you know.</PageHeader>
      <Verdict label="Vault status" title={<span>{!v.hasVault ? <>You have <em className="mid">no vault</em> on this browser yet. Choose a passphrase to make one.</> : v.unlocked ? <>Your vault is <em className="good">unlocked</em>, with {saved} of {keyed.length} keys saved.</> : <>Your vault is <em className="mid">locked</em>. Enter your passphrase to use your keys.</>}</span>}>
        <p className="verdict-text">{v.unlocked ? "It locks again when you reload or close the page." : "Pages that need no key work either way."}</p>
      </Verdict>
      <ErrorBanner message={err} />
      {msg && <Banner status="success"><BannerContent>{msg}</BannerContent></Banner>}
      <Section title={v.hasVault ? (v.unlocked ? "Passphrase" : "Unlock vault") : "Create vault"}>
        <div className="form-row">
          <FormField>
            <FormFieldLabel>Passphrase</FormFieldLabel>
            <Input inputProps={{ type: kind, autoComplete: "off", ...onEnter(enter) }} value={pass} onChange={(e) => setPass((e.target as HTMLInputElement).value)} />
          </FormField>
          {!v.hasVault && <Button sentiment="accented" disabled={pass.length < 8} onClick={() => run(() => v.create(pass, {}), "Vault created.")}>Create vault</Button>}
          {v.hasVault && !v.unlocked && <Button sentiment="accented" disabled={!pass} onClick={() => run(() => v.unlock(pass), "Unlocked.")}>Unlock</Button>}
          {v.unlocked && <Button onClick={() => { v.lock(); setPass(""); setDraft({}); setMsg(null); setErr(null); }}>Lock now</Button>}
          <Button appearance="transparent" aria-pressed={show} onClick={() => setShow((x) => !x)}>{show ? "Hide what I type" : "Show what I type"}</Button>
        </div>
        {!v.hasVault && <Text color="secondary">Use 8 or more characters and write it down. A forgotten passphrase cannot be recovered, and you would need to enter your keys again.</Text>}
      </Section>
      {v.unlocked && (
        <Section title="Your keys">
          <Text color="secondary">Paste a key into its box and press Save keys. Leave a box empty to keep the key you already have. Every one of these has a free plan.</Text>
          <div className="keys">{keyed.map((p) => (
            <div key={p.id} className={`key${v.keys[p.id] ? " saved" : ""}`}>
              <span className={`chip ${v.keys[p.id] ? "ok" : ""}`}>{v.keys[p.id] ? "Saved" : "Not added"}</span>
              <FormField>
                <FormFieldLabel>{p.label}</FormFieldLabel>
                <Input inputProps={{ type: kind, autoComplete: "off", placeholder: v.keys[p.id] ? "Saved. Paste here to replace it" : "" }} value={draft[p.id] ?? ""} onChange={(e) => setDraft((d) => ({ ...d, [p.id]: (e.target as HTMLInputElement).value }))} />
                <FormFieldHelperText>{OPENS[p.id] ? `Opens: ${OPENS[p.id]}.` : ""}{p.keyUrl && <> <a href={p.keyUrl} target="_blank" rel="noreferrer">Get a free key</a></>}{p.id === "finra" ? " Optional: the page works without it. Enter it as CLIENT_ID:CLIENT_SECRET." : ""}</FormFieldHelperText>
              </FormField>
            </div>
          ))}</div>
          <div className="form-row">
            <Button sentiment="accented" disabled={pass.length < 8 || !typed} onClick={() => run(() => v.save(pass, Object.fromEntries(Object.entries(draft).map(([k, x]) => [k, x.trim()]).filter(([, x]) => x))).then(() => setDraft({})), "Saved and re-encrypted.")}>Save keys</Button>
            {pass.length < 8 && <Text color="secondary">Enter your passphrase in the box above to save.</Text>}
          </div>
        </Section>
      )}
      {v.hasVault && <div><Button sentiment="negative" appearance="bordered" onClick={() => { if (confirm("Delete the vault and every key in it from this browser? This cannot be undone.")) { v.wipe(); setPass(""); setErr(null); setDraft({}); setMsg("Vault deleted from this browser."); } }}>Delete vault</Button></div>}
      <details className="source"><summary>How your keys are protected</summary>
        <p>Keys are encrypted in this browser with AES-GCM. The encryption key is worked out from your passphrase with PBKDF2 and 310,000 rounds. A key leaves the browser only with a request that needs it, in a header, and the server neither stores nor logs it. The EIA key is the exception: your browser sends it straight to the EIA, because the EIA only answers browsers.</p>
      </details>
    </div>
  );
}
