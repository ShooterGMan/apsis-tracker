import Link from "next/link";
import type { Project } from "@/lib/types";
import { drift, quietFor, temperature } from "@/lib/view";

const SUN_X = 38;
const RING = 0.66; // where the reminder point sits, as a share of the widest orbit

/** Ellipses share the sun as a focus, so wider orbits reach further to the right. */
const ellipse = (f: number) => ({ cx: SUN_X + 12 * f, rx: 46 * f, ry: 42 * f });

type Body = { p: Project; x: number; y: number; ratio: number };
type Place = "right" | "left" | "above" | "below" | "upRight" | "upLeft" | "downRight" | "downLeft";
type Box = { l: number; r: number; t: number; b: number };

const overlaps = (a: Box, b: Box) => !(a.r < b.l || a.l > b.r || a.b < b.t || a.t > b.b);

/**
 * Where each name fits without covering a dot or another name: beside its dot, either side, or above or below it.
 * Drifting projects are placed first. A name that fits nowhere is left out, and gets a number and a key instead.
 */
function placeLabels(bodies: Body[], width: number, height: number, charWidth: number) {
  const at = (b: { x: number; y: number }) => ({ cx: (b.x / 100) * width, cy: (b.y / 100) * height });
  const taken: Box[] = [{ x: SUN_X, y: 50 }, ...bodies].map((b) => { const { cx, cy } = at(b); return { l: cx - 9, r: cx + 9, t: cy - 9, b: cy + 9 }; });
  const placed = new Map<string, Place>();
  for (const b of [...bodies].sort((m, n) => n.ratio - m.ratio)) {
    const { cx, cy } = at(b);
    const w = Math.min(b.p.name.length * charWidth + 8, 176), h = 17;
    const boxes: Record<Place, Box> = {
      right: { l: cx + 11, r: cx + 11 + w, t: cy - h / 2, b: cy + h / 2 },
      left: { l: cx - 11 - w, r: cx - 11, t: cy - h / 2, b: cy + h / 2 },
      above: { l: cx - w / 2, r: cx + w / 2, t: cy - 11 - h, b: cy - 11 },
      below: { l: cx - w / 2, r: cx + w / 2, t: cy + 11, b: cy + 11 + h },
      upRight: { l: cx + 6, r: cx + 6 + w, t: cy - 8 - h, b: cy - 8 },
      upLeft: { l: cx - 6 - w, r: cx - 6, t: cy - 8 - h, b: cy - 8 },
      downRight: { l: cx + 6, r: cx + 6 + w, t: cy + 8, b: cy + 8 + h },
      downLeft: { l: cx - 6 - w, r: cx - 6, t: cy + 8, b: cy + 8 + h },
    };
    const order: Place[] = b.x > 60
      ? ["left", "right", "above", "below", "upLeft", "downLeft", "upRight", "downRight"]
      : ["right", "left", "above", "below", "upRight", "downRight", "upLeft", "downLeft"];
    const mine = taken.findIndex((o) => o.l === cx - 9 && o.t === cy - 9);
    const fits = order.find((p) => {
      const box = boxes[p];
      return box.l >= 0 && box.r <= width && box.t >= 0 && box.b <= height && taken.every((o, i) => i === mine || !overlaps(o, box));
    });
    if (fits) { placed.set(b.p.id, fits); taken.push(boxes[fits]); }
  }
  return placed;
}

// Written out in full so Tailwind finds every class.
const PHONE: Record<Place, string> = {
  right: "max-sm:left-8 max-sm:top-1/2 max-sm:-translate-y-1/2",
  left: "max-sm:right-8 max-sm:top-1/2 max-sm:-translate-y-1/2",
  above: "max-sm:bottom-8 max-sm:left-1/2 max-sm:-translate-x-1/2",
  below: "max-sm:top-8 max-sm:left-1/2 max-sm:-translate-x-1/2",
  upRight: "max-sm:bottom-7 max-sm:left-7",
  upLeft: "max-sm:bottom-7 max-sm:right-7",
  downRight: "max-sm:top-7 max-sm:left-7",
  downLeft: "max-sm:top-7 max-sm:right-7",
};
const DESKTOP: Record<Place, string> = {
  right: "sm:left-8 sm:top-1/2 sm:-translate-y-1/2",
  left: "sm:right-8 sm:top-1/2 sm:-translate-y-1/2",
  above: "sm:bottom-8 sm:left-1/2 sm:-translate-x-1/2",
  below: "sm:top-8 sm:left-1/2 sm:-translate-x-1/2",
  upRight: "sm:bottom-7 sm:left-7",
  upLeft: "sm:bottom-7 sm:right-7",
  downRight: "sm:top-7 sm:left-7",
  downLeft: "sm:top-7 sm:right-7",
};
const NUMBER_PHONE = "max-sm:left-6 max-sm:-top-0.5";
const NUMBER_DESKTOP = "sm:left-6 sm:-top-0.5";

export function Orbit({ projects, now }: { projects: Project[]; now: Date }) {
  // Projects inside the reminder ring are spread out by how recent they are, half by rank and half by how quiet,
  // so recent ones don't all pile onto the same orbit. Order is kept: closer is always more recent.
  const inside = projects.filter((p) => drift(p, now) < 1).sort((a, b) => drift(a, now) - drift(b, now));
  const rank = new Map(inside.map((p, i) => [p.id, inside.length > 1 ? i / (inside.length - 1) : 0.5]));
  // Creation order keeps each project at the same angle from one visit to the next.
  const bodies = [...projects].sort((a, b) => a.created_at.localeCompare(b.created_at)).map((p, i) => {
    const ratio = drift(p, now);
    const f = ratio < 1 ? 0.22 + (RING - 0.3) * (ratio + (rank.get(p.id) ?? 0)) / 2 : Math.min(1, RING + 0.1 + 0.08 * (ratio - 1));
    const e = ellipse(f);
    const angle = ((i * 137.5 + 320) * Math.PI) / 180;
    return { p, e, ratio, i, x: e.cx + e.rx * Math.cos(angle), y: 50 + e.ry * Math.sin(angle) };
  });
  const ring = ellipse(RING);
  const onPhone = placeLabels(bodies, 330, 330, 6.4);
  const onDesktop = placeLabels(bodies, 700, 280, 7);
  // Names that don't fit by their dot, on either screen size, are numbered and listed under the picture.
  const numbered = bodies.filter((b) => !onPhone.has(b.p.id) || !onDesktop.has(b.p.id));
  const number = new Map(numbered.map((b, i) => [b.p.id, i + 1]));

  return (
    <figure className="my-6 sm:my-8">
      <div className="relative aspect-square w-full sm:aspect-[5/2]" style={{ "--sun-x": `${SUN_X}%` } as React.CSSProperties}>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full" aria-hidden>
          {bodies.slice(0, 10).map(({ p, e }) => (
            <ellipse key={p.id} cx={e.cx} cy="50" rx={e.rx} ry={e.ry} fill="none" stroke="var(--line)" vectorEffect="non-scaling-stroke" />
          ))}
          <ellipse cx={ring.cx} cy="50" rx={ring.rx} ry={ring.ry} fill="none" stroke="var(--muted)" strokeWidth="1.25" strokeDasharray="3 6" vectorEffect="non-scaling-stroke" />
        </svg>
        <span className="absolute size-5 -translate-1/2 rounded-full bg-near sm:size-6" style={{ left: `${SUN_X}%`, top: "50%" }} aria-hidden />
        {bodies.map(({ p, x, y, ratio, i }) => {
          const phone = onPhone.get(p.id), desktop = onDesktop.get(p.id), n = number.get(p.id);
          return (
            <Link
              key={p.id} href={`/projects/${p.id}`} title={p.name}
              aria-label={`${p.name}, last worked on: ${quietFor(p.last_activity_at, now)}`}
              className="body group absolute grid size-11 -translate-1/2 place-items-center hover:z-10"
              style={{ left: `${x}%`, top: `${y}%`, "--delay": `${Math.min(i, 10) * 50}ms` } as React.CSSProperties}
            >
              <span className="size-3.5 rounded-full ring-4 ring-bg transition-transform group-hover:scale-125" style={{ background: temperature(ratio) }} />
              <span aria-hidden className={`pointer-events-none absolute max-w-44 truncate rounded bg-bg/85 px-1 text-[12px] font-medium sm:text-[13px] ${phone ? PHONE[phone] : "max-sm:hidden"} ${desktop ? DESKTOP[desktop] : "sm:hidden"}`}>
                {p.name}
              </span>
              {n && (
                <span aria-hidden className={`pointer-events-none absolute z-20 rounded bg-bg/85 px-0.5 text-[11px] font-semibold text-muted tabular-nums ${phone ? "max-sm:hidden" : NUMBER_PHONE} ${desktop ? "sm:hidden" : NUMBER_DESKTOP}`}>
                  {n}
                </span>
              )}
            </Link>
          );
        })}
      </div>
      {numbered.length > 0 && (
        <ol aria-hidden className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[13px]">
          {numbered.map(({ p }) => (
            <li key={p.id} className={`${onPhone.has(p.id) ? "max-sm:hidden" : ""} ${onDesktop.has(p.id) ? "sm:hidden" : ""}`}>
              <span className="font-semibold text-muted tabular-nums">{number.get(p.id)}</span> {p.name}
            </li>
          ))}
        </ol>
      )}
      <figcaption className="mt-2 text-[13px] text-muted">Closer means more recent. Past the dashed line, we remind you.</figcaption>
    </figure>
  );
}
