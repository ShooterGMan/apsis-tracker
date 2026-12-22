import Link from "next/link";
import type { Project } from "@/lib/types";
import { ToolTags } from "./tool-tags";
import { drift, isSnoozed, progress, quietFor, temperature } from "@/lib/view";

export function ProjectRow({ p, now }: { p: Project; now: Date }) {
  const { done, total } = progress(p.items);
  return (
    <li>
      <Link href={`/projects/${p.id}`} className="-mx-3 grid grid-cols-[auto_1fr_auto] items-baseline gap-x-3 rounded-lg px-3 py-4 hover:bg-surface">
        <span className="size-2.5 rounded-full" style={{ background: p.status === "active" ? temperature(drift(p, now)) : "var(--line)" }} aria-hidden />
        <span className="truncate text-[17px] font-semibold">{p.name}</span>
        <span className="text-[15px] tabular-nums text-muted">{isSnoozed(p, now) ? "Snoozed" : quietFor(p.last_activity_at, now)}</span>
        <span className="col-start-2 truncate text-[15px] text-muted">{p.status === "let_go" ? (p.let_go_note ?? "Let go") : p.live_check && !p.live_check.ok ? "Live site is down" : p.build && !p.build.ok ? "Last build failed" : p.blocked_on ? `Blocked on ${p.blocked_on}` : p.next_step?.split("\n")[0] ?? (p.status === "active" ? (total ? "No next step written" : "No plan yet") : "")}</span>
        {total > 0 && <span className="text-right text-[13px] tabular-nums text-muted" aria-label={`${done} of ${total} steps done`}>{done}/{total}</span>}
        <ToolTags tools={p.tools} className="col-start-2 mt-1 text-[13px] text-muted" />
      </Link>
    </li>
  );
}
