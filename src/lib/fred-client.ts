import { proxyFetch } from "./client-fetch";
import { checkFresh } from "./freshness";

const MINUTE = 60_000, MOST = 100, sent: number[] = [];
let line = Promise.resolve();
/** FRED allows 120 requests a minute. Opening several pages in a row can pass that, so later requests wait their turn. */
export function fredTurn(): Promise<void> {
  return (line = line.then(async () => {
    while (sent.length && Date.now() - sent[0] >= MINUTE) sent.shift();
    if (sent.length >= MOST) { await new Promise((r) => setTimeout(r, MINUTE - (Date.now() - sent[0]))); sent.shift(); }
    sent.push(Date.now());
  }));
}

/** Observations through the keyed FRED API proxy (the path the health check proves). Stale series are refused. */
export async function fredObservations(id: string, key: string | undefined, start = "2010-01-01"): Promise<{ date: string; value: number }[]> {
  if (!key) throw new Error("Unlock the Vault with your FRED key first.");
  await fredTurn();
  const j = await proxyFetch<{ observations?: { date: string; value: string }[] }>("fred", { path: "/series/observations", series_id: id, observation_start: start, file_type: "json" }, key);
  const pts = (j.observations ?? []).filter((o) => o.value !== ".").map((o) => ({ date: o.date, value: Number(o.value) })).filter((p) => Number.isFinite(p.value));
  const fresh = checkFresh(pts.at(-1)?.date);
  if (!fresh.fresh) throw new Error(`${id} refused: ${fresh.reason}.`);
  return pts;
}
