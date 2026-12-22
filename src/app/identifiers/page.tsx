"use client";
import { useState } from "react";
import { Button, FormField, FormFieldLabel, Input, Text } from "@salt-ds/core";
import { useVault } from "@/components/Providers";
import { Empty, Verdict } from "@/components/summary";
import { onEnter, ErrorBanner, Section, PageHeader } from "@/components/ui";
import { proxyPost } from "@/lib/client-fetch";
import { figiRows, type FigiRow } from "@/lib/figi";

const TYPES = [["TICKER", "Ticker", "IBM"], ["ID_ISIN", "ISIN, 12 characters", "US4592001014"], ["ID_CUSIP", "CUSIP, 9 characters", "459200101"], ["ID_SEDOL", "SEDOL, 7 characters", "2005973"], ["ID_BB_GLOBAL", "FIGI, 12 characters", "BBG000BLNNH6"]] as const;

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

  const first = rows?.[0], kind = TYPES.find(([id]) => id === idType)!;
  return (
    <div className="health">
      <PageHeader title="Find a security&apos;s codes">Turn a ticker, ISIN, CUSIP or SEDOL into its name, exchange and FIGI, the free global code for a security. Works without a key.</PageHeader>
      <div className="form-row">
        <FormField><FormFieldLabel>What you have</FormFieldLabel>
          <select className="select" aria-label="What you have" value={idType} onChange={(e) => { const t = TYPES.find(([id]) => id === e.target.value)!; setIdType(t[0]); setValue(t[2]); setRows(null); setNote(null); setErr(null); }}>{TYPES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
        </FormField>
        <FormField><FormFieldLabel>Code</FormFieldLabel><Input inputProps={onEnter(look, !busy && !!value.trim())} value={value} onChange={(e) => setValue((e.target as HTMLInputElement).value)} /></FormField>
        {idType === "TICKER" && <FormField><FormFieldLabel>Country or exchange, for example US or AU</FormFieldLabel><Input inputProps={onEnter(look, !busy && !!value.trim())} value={exch} onChange={(e) => setExch((e.target as HTMLInputElement).value)} /></FormField>}
        <Button sentiment="accented" disabled={busy || !value.trim()} onClick={look}>{busy ? "Looking" : "Look up"}</Button>
      </div>
      <ErrorBanner message={err} />
      {!rows && !err && !busy && <Empty title="Press Look up to try the example"><p>The box holds IBM&apos;s {kind[1].split(",")[0]}. Replace it with your own.</p></Empty>}
      {rows && !rows.length && <Empty title="Nothing matched"><p>{note ?? "OpenFIGI knows no security with that code."} Check the code{idType === "TICKER" ? ", and the country or exchange" : ""}.</p></Empty>}
      {rows && first && (
        <>
          <Verdict label="Match" title={<span><em>{first.name}</em>{rows.length > 1 ? ` and ${rows.length - 1} other ${rows.length === 2 ? "listing" : "listings"}` : ""}</span>} stats={[
            { label: "FIGI", value: first.figi }, { label: "Ticker", value: first.ticker, note: first.exchCode ? `on ${first.exchCode}` : undefined }, { label: "Type", value: first.securityType || "Not given", note: first.marketSector || undefined }, ...(first.compositeFIGI ? [{ label: "Country level FIGI", value: first.compositeFIGI, note: "covers every exchange in the country" }] : []),
          ]} />
          {rows.length > 1 && <Section title={`All ${rows.length} matches`}>
            <div className="table-wrap" tabIndex={0}><table className="data-table stack">
              <thead><tr><th>Name</th><th>Ticker</th><th>Exchange</th><th>Type</th><th>FIGI</th><th>Country level FIGI</th></tr></thead>
              <tbody>{rows.map((r) => <tr key={r.figi}><th scope="row">{r.name}</th><td data-label="Ticker">{r.ticker}</td><td data-label="Exchange">{r.exchCode}</td><td data-label="Type">{r.securityType}</td><td data-label="FIGI"><code>{r.figi}</code></td><td data-label="Country level FIGI"><code>{r.compositeFIGI}</code></td></tr>)}</tbody>
            </table></div>
          </Section>}
          <Text color="secondary">Source: OpenFIGI.</Text>
        </>
      )}
    </div>
  );
}
