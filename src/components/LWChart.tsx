"use client";
import { useEffect, useRef } from "react";
import type { Bar, LinePoint } from "@/lib/transform";

export function LWChart({ bars, overlay }: { bars: Bar[]; overlay?: LinePoint[] }) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let cleanup = () => {};
    let off = false;
    import("lightweight-charts").then((lw) => {
      if (off || !el.current) return;
      const chart = lw.createChart(el.current, { autoSize: true, layout: { background: { color: "transparent" } } });
      const candles = chart.addSeries(lw.CandlestickSeries, {});
      candles.setData(bars as never);
      if (overlay?.length) chart.addSeries(lw.LineSeries, { lineWidth: 2 }).setData(overlay as never);
      chart.timeScale().fitContent();
      cleanup = () => chart.remove();
    });
    return () => { off = true; cleanup(); };
  }, [bars, overlay]);
  return <div ref={el} className="chart" role="img" aria-label="Price chart" />;
}
