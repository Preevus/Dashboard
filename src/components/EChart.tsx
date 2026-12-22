"use client";
import { useEffect, useRef } from "react";
import type { EChartsOption } from "echarts";
import { CHART_THEME } from "./charts-theme";

/** What the chart shows, for screen readers. Uses the names of its lines or bars when no label is given. */
const describe = (o: EChartsOption) => { const names = [o.series ?? []].flat().flatMap((s) => (s.name ? [String(s.name)] : [])); return names.length ? `Chart of ${names.join(", ")}` : "Chart"; };

export function EChart({ option, label }: { option: EChartsOption; label?: string }) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let disposed = false;
    let inst: { setOption(o: EChartsOption, notMerge?: boolean): void; resize(): void; dispose(): void } | null = null;
    let ro: ResizeObserver | null = null;
    import("echarts").then((e) => {
      if (disposed || !el.current) return;
      e.registerTheme("fin", CHART_THEME);
      inst = e.init(el.current, "fin");
      const legend = option.legend && !Array.isArray(option.legend) ? { type: "scroll" as const, ...option.legend } : option.legend;
      inst.setOption(legend ? { ...option, legend } : option, true);
      ro = new ResizeObserver(() => inst?.resize());
      ro.observe(el.current);
    });
    return () => { disposed = true; ro?.disconnect(); inst?.dispose(); };
  }, [option]);
  return <div ref={el} className="chart" role="img" aria-label={label ?? describe(option)} />;
}
