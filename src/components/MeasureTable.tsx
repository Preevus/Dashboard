"use client";
import { Button } from "@salt-ds/core";
import type { Scored } from "@/lib/consumer";

export const word = (s: number) => (s >= 60 ? "Healthier than average" : s >= 40 ? "Near average" : "Weaker than average");

export function MeasureTable({ scored, onPick }: { scored: Scored[]; onPick: (id: string) => void }) {
  return (
    <table className="data-table">
      <thead><tr><th>Measure</th><th>Group</th><th>Signal</th><th className="num">Latest</th><th>Period</th><th className="num">Score</th><th /></tr></thead>
      <tbody>{scored.map((s) => (
        <tr key={s.ind.id}><td>{s.ind.label} <code>{s.ind.id}</code></td><td>{s.ind.group}</td><td>{s.ind.signal}</td><td className="num">{s.value.toFixed(2)}</td><td>{s.date}</td><td className="num">{s.score.toFixed(0)}</td>
          <td><Button appearance="transparent" onClick={() => onPick(s.ind.id)}>History</Button></td></tr>
      ))}</tbody>
    </table>
  );
}
