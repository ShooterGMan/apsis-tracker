"use client";

import { useEffect, useRef, useState } from "react";

export type ProgressPoint = { at: string; done: number; total: number; ticked: string[] };

const H = 150, PAD = { top: 14, right: 76, bottom: 26, left: 28 };

/** Steps done over time, as a step line: progress only moves when the plan is synced. */
export function ProgressChart({ points, now, timeZone }: { points: ProgressPoint[]; now: string; timeZone: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    const el = box.current!;
    const ro = new ResizeObserver(([e]) => setWidth(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const day = new Intl.DateTimeFormat("en", { day: "numeric", month: "short", timeZone });
  const t0 = Date.parse(points[0].at), t1 = Math.max(Date.parse(now), t0 + 864e5);
  const max = Math.max(1, ...points.map((p) => p.total));
  const x = (iso: string) => PAD.left + ((Date.parse(iso) - t0) / (t1 - t0)) * (width - PAD.left - PAD.right);
  const y = (v: number) => PAD.top + (1 - v / max) * (H - PAD.top - PAD.bottom);
  const last = points.at(-1)!;
  const end = PAD.left + (width - PAD.left - PAD.right);

  let line = `M${x(points[0].at)},${y(points[0].done)}`;
  for (const p of points.slice(1)) line += ` H${x(p.at)} V${y(p.done)}`;
  line += ` H${end}`;
  const area = `${line} V${y(0)} H${x(points[0].at)} Z`;

  function onMove(e: React.PointerEvent) {
    const px = e.clientX - box.current!.getBoundingClientRect().left;
    let best = 0;
    points.forEach((p, i) => { if (Math.abs(x(p.at) - px) < Math.abs(x(points[best].at) - px)) best = i; });
    setHover(best);
  }
  const h = hover === null ? null : points[hover];

  return (
    <figure className="mt-6">
      <figcaption className="text-[15px] font-medium">Steps done over time</figcaption>
      <div
        ref={box} className="relative mt-2 touch-none select-none" style={{ height: H }}
        onPointerMove={onMove} onPointerDown={onMove} onPointerLeave={() => setHover(null)}
        tabIndex={0} aria-label={`Progress chart: ${last.done} of ${last.total} steps done. Use the arrow keys to step through syncs.`}
        onKeyDown={(e) => {
          if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
          e.preventDefault();
          setHover((i) => Math.min(points.length - 1, Math.max(0, (i ?? points.length) + (e.key === "ArrowRight" ? 1 : -1))));
        }}
        onBlur={() => setHover(null)}
      >
        {width > 0 && (
          <svg width={width} height={H} className="absolute inset-0 overflow-visible" aria-hidden>
            <line x1={PAD.left} x2={end} y1={y(0)} y2={y(0)} stroke="var(--line)" />
            <line x1={PAD.left} x2={end} y1={y(max)} y2={y(max)} stroke="var(--line)" />
            <text x={PAD.left - 8} y={y(0)} dy="0.35em" textAnchor="end" className="fill-muted text-[12px] tabular-nums">0</text>
            <text x={PAD.left - 8} y={y(max)} dy="0.35em" textAnchor="end" className="fill-muted text-[12px] tabular-nums">{max}</text>
            <text x={PAD.left} y={H - 6} className="fill-muted text-[12px]">{day.format(new Date(points[0].at))}</text>
            <text x={end} y={H - 6} textAnchor="end" className="fill-muted text-[12px]">Today</text>
            <path d={area} fill="var(--chart)" opacity="0.1" />
            <path d={line} fill="none" stroke="var(--chart)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
            {h && <line x1={x(h.at)} x2={x(h.at)} y1={PAD.top} y2={y(0)} stroke="var(--muted)" />}
            {h && <circle cx={x(h.at)} cy={y(h.done)} r="5" fill="var(--chart)" stroke="var(--bg)" strokeWidth="2" />}
            <circle cx={end} cy={y(last.done)} r="5" fill="var(--chart)" stroke="var(--bg)" strokeWidth="2" />
            <text x={end + 10} y={y(last.done)} dy="0.35em" className="fill-ink text-[13px] font-semibold tabular-nums">
              {last.done} of {last.total}
            </text>
          </svg>
        )}
        {h && (
          <div
            className="pointer-events-none absolute z-10 w-56 rounded-lg border border-line bg-surface px-3 py-2 text-[13px] shadow-sm"
            style={{ left: Math.min(Math.max(0, x(h.at) - 112), width - 224), top: H + 4 }}
            role="status"
          >
            <p className="text-[15px] font-semibold tabular-nums">{h.done} of {h.total} steps done</p>
            <p className="text-muted">{day.format(new Date(h.at))}</p>
            {h.ticked.length > 0 && (
              <ul className="mt-1 grid gap-0.5">
                {h.ticked.slice(0, 4).map((t, i) => <li key={i} className="truncate">✓ {t}</li>)}
                {h.ticked.length > 4 && <li className="text-muted">and {h.ticked.length - 4} more</li>}
              </ul>
            )}
          </div>
        )}
      </div>
      <details className="mt-2 text-[13px]">
        <summary className="link inline-flex min-h-11 list-none items-center">Show as a table</summary>
        <table className="mt-1 w-full max-w-md text-left tabular-nums">
          <thead className="text-muted"><tr><th className="py-1 font-medium">Synced</th><th className="py-1 font-medium">Steps done</th></tr></thead>
          <tbody>
            {points.map((p, i) => (
              <tr key={i} className="border-t border-line"><td className="py-1">{day.format(new Date(p.at))}</td><td className="py-1">{p.done} of {p.total}</td></tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
