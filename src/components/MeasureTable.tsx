"use client";
import { Button } from "@salt-ds/core";
import { fmtDate } from "@/lib/format";
import type { Scored } from "@/lib/consumer";

export const word = (s: number) => (s >= 60 ? "Healthier than average" : s >= 40 ? "Near average" : "Weaker than average");

/** Colour class matching the wording above. */
export const tone = (s: number) => (s >= 60 ? "good" : s >= 40 ? "mid" : "weak");

export function MeasureTable({ scored, onPick }: { scored: Scored[]; onPick: (id: string) => void }) {
  return (
    <div className="table-wrap" tabIndex={0}><table className="data-table">
      <thead><tr><th>Measure</th><th>Group</th><th>Signal</th><th className="num">Latest</th><th>Period</th><th className="num">Score</th><th>Chart</th></tr></thead>
      <tbody>{scored.map((s) => (
        <tr key={s.ind.id}><td>{s.ind.label} <code>{s.ind.id}</code></td><td>{s.ind.group}</td><td>{s.ind.signal}</td><td className="num">{s.value.toFixed(2)}</td><td>{fmtDate(s.date)}</td><td className="num"><span className={`delta ${s.score >= 60 ? "up" : s.score >= 40 ? "" : "down"}`}>{s.score.toFixed(0)}</span></td>
          <td><Button appearance="transparent" onClick={() => onPick(s.ind.id)}>History</Button></td></tr>
      ))}</tbody>
    </table></div>
  );
}
