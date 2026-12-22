import type { ActivityEvent, Project } from "./types";
import { leaves } from "./view";

const day = (iso: string) => iso.slice(0, 10);

/**
 * A prompt to paste into a coding tool to pick a project back up: where it stands, what happened last
 * and what to do next. Built only from what Apsis already stores, so it never contains code.
 */
export function resumePrompt(p: Project, events: ActivityEvent[]) {
  const logs = events.filter((e) => e.source === "log").slice(0, 3);
  const ticked = events.filter((e) => e.source === "plan").flatMap((e) => e.ticked ?? []).slice(0, 5);
  const open = leaves(p.items).filter((s) => !s.done);
  const lines = [`Let's pick up ${p.name} where we left off.`];
  if (p.goal) lines.push("", `Goal: ${p.goal}`);
  if (logs.length) lines.push("", "Recent sessions:", ...logs.map((e) => `- ${day(e.occurred_at)}: ${e.summary}`));
  if (ticked.length) lines.push("", "Recently finished:", ...ticked.map((t) => `- ${t}`));
  if (open.length) lines.push("", "Still to do:", ...open.slice(0, 8).map((s) => `- ${s.text}`), ...(open.length > 8 ? [`- and ${open.length - 8} more in APSIS.md`] : []));
  if (p.blocked_on) lines.push("", `It has been blocked on: ${p.blocked_on}. Start by checking whether that's resolved, and help me get past it.`);
  lines.push("", p.next_step ? `Next step: ${p.next_step}` : "There's no next step written down yet.");
  lines.push("", p.next_step
    ? "Read APSIS.md and look at the code involved, then tell me in a few lines where things stand and how you'd tackle the next step. Wait for my go-ahead before changing anything."
    : "Read APSIS.md and look at the code, then suggest the single most useful next step and wait for my go-ahead.");
  return lines.join("\n");
}
