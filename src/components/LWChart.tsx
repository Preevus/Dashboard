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
      const chart = lw.createChart(el.current, { autoSize: true, layout: { background: { color: "#ffffff" }, textColor: "#0b1526" }, grid: { vertLines: { color: "#d3dbe8" }, horzLines: { color: "#d3dbe8" } } });
      const candles = chart.addSeries(lw.CandlestickSeries, { upColor: "#04703f", downColor: "#b4232a", borderUpColor: "#04703f", borderDownColor: "#b4232a", wickUpColor: "#04703f", wickDownColor: "#b4232a" });
      candles.setData(bars as never);
      if (overlay?.length) chart.addSeries(lw.LineSeries, { lineWidth: 2, color: "#0050c8" }).setData(overlay as never);
      chart.timeScale().fitContent();
      cleanup = () => chart.remove();
    });
    return () => { off = true; cleanup(); };
  }, [bars, overlay]);
  return <div ref={el} className="chart" role="group" aria-label="Price chart" />;
}
