export interface FigiRow { figi: string; name: string; ticker: string; exchCode: string; securityType: string; marketSector: string; compositeFIGI: string }

/** OpenFIGI /v3/mapping returns one entry per job: { data: [...] } on a match, { warning } for no match, { error } for a bad job. */
export function figiRows(json: unknown): { rows: FigiRow[]; note: string | null } {
  const first = Array.isArray(json) ? (json[0] as Record<string, unknown> | undefined) : undefined;
  if (!first) return { rows: [], note: "OpenFIGI returned an empty answer." };
  if (typeof first.error === "string") return { rows: [], note: `OpenFIGI error: ${first.error}` };
  if (typeof first.warning === "string") return { rows: [], note: `OpenFIGI: ${first.warning}` };
  const data = Array.isArray(first.data) ? (first.data as Record<string, unknown>[]) : [];
  const s = (v: unknown) => (typeof v === "string" ? v : "");
  return {
    rows: data.filter((d) => typeof d.figi === "string").map((d) => ({ figi: s(d.figi), name: s(d.name), ticker: s(d.ticker), exchCode: s(d.exchCode), securityType: s(d.securityType), marketSector: s(d.marketSector), compositeFIGI: s(d.compositeFIGI) })),
    note: null,
  };
}
