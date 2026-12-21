"use client";
import { useEffect, useRef } from "react";
import type { EChartsOption } from "echarts";

export function EChart({ option }: { option: EChartsOption }) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let disposed = false;
    let inst: { setOption(o: EChartsOption, notMerge?: boolean): void; resize(): void; dispose(): void } | null = null;
    let ro: ResizeObserver | null = null;
    import("echarts").then((e) => {
      if (disposed || !el.current) return;
      inst = e.init(el.current);
      inst.setOption(option, true);
      ro = new ResizeObserver(() => inst?.resize());
      ro.observe(el.current);
    });
    return () => { disposed = true; ro?.disconnect(); inst?.dispose(); };
  }, [option]);
  return <div ref={el} className="chart" role="img" aria-label="Chart" />;
}
