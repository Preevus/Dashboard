"use client";
import { useState } from "react";
import { Button, FlexLayout, FormField, FormFieldLabel, Input, StackLayout, Text } from "@salt-ds/core";
import { useVault } from "@/components/Providers";
import { onEnter, ErrorBanner, Section, PageHeader } from "@/components/ui";
import { proxyPost } from "@/lib/client-fetch";
import { figiRows, type FigiRow } from "@/lib/figi";

const TYPES = ["TICKER", "ID_ISIN", "ID_CUSIP", "ID_SEDOL", "ID_BB_GLOBAL"];

export default function Identifiers() {
  const { keys } = useVault();
  const [idType, setIdType] = useState("TICKER");
  const [value, setValue] = useState("IBM");
  const [exch, setExch] = useState("US");
  const [rows, setRows] = useState<FigiRow[] | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function look() {
    setErr(null); setNote(null); setRows(null); setBusy(true);
    try {
      const job: Record<string, string> = { idType, idValue: value.trim() };
      if (idType === "TICKER" && exch.trim()) job.exchCode = exch.trim().toUpperCase();
      const j = await proxyPost("openfigi", "/v3/mapping", [job], keys.openfigi);
      const r = figiRows(j);
      setRows(r.rows); setNote(r.note);
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }

  return (
    <StackLayout gap={3}>
      <PageHeader title="Identifiers (OpenFIGI)">
        Map a ticker, ISIN, CUSIP or SEDOL to its FIGI and listing details. Works without a key at a lower rate limit.
      </PageHeader>
      <FlexLayout gap={1} wrap align="end">
        <FormField><FormFieldLabel>ID type</FormFieldLabel>
          <select className="select" aria-label="ID type" value={idType} onChange={(e) => setIdType(e.target.value)}>{TYPES.map((t) => <option key={t}>{t}</option>)}</select>
        </FormField>
        <FormField><FormFieldLabel>Value</FormFieldLabel><Input inputProps={onEnter(look, !busy && !!value.trim())} value={value} onChange={(e) => setValue((e.target as HTMLInputElement).value)} /></FormField>
        {idType === "TICKER" && <FormField><FormFieldLabel>Exchange code</FormFieldLabel><Input inputProps={onEnter(look, !busy && !!value.trim())} value={exch} onChange={(e) => setExch((e.target as HTMLInputElement).value)} /></FormField>}
        <Button sentiment="accented" disabled={busy || !value.trim()} onClick={look}>Look up</Button>
      </FlexLayout>
      <ErrorBanner message={err} />
      {note && <Text color="secondary">{note}</Text>}
      {rows && rows.length > 0 && (
        <Section title="Matches">
          <div className="table-wrap" tabIndex={0}><table className="data-table">
            <thead><tr><th>FIGI</th><th>Name</th><th>Ticker</th><th>Exchange</th><th>Type</th><th>Sector</th><th>Composite FIGI</th></tr></thead>
            <tbody>{rows.map((r) => <tr key={r.figi}><td><code>{r.figi}</code></td><td>{r.name}</td><td>{r.ticker}</td><td>{r.exchCode}</td><td>{r.securityType}</td><td>{r.marketSector}</td><td><code>{r.compositeFIGI}</code></td></tr>)}</tbody>
          </table></div>
        </Section>
      )}
    </StackLayout>
  );
}
