// In-memory audit trail of every fetch attempt in this browser session (blueprint view 4). Never stores keys.
export interface AuditEntry {
  at: string; series: string; source: string; path: string; ok: boolean; ms: number; status?: number; error?: string;
}
const entries: AuditEntry[] = [];
const listeners = new Set<() => void>();

export function record(e: AuditEntry) {
  entries.unshift(e);
  if (entries.length > 500) entries.pop();
  listeners.forEach((l) => l());
}
export const snapshot = (): AuditEntry[] => entries.slice();
export function subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; }
export const clearAudit = () => { entries.length = 0; listeners.forEach((l) => l()); };
