export type Step = { text: string; done: boolean };
/** A plan item, optionally broken into sub-steps (indented checkboxes under it). */
export type PlanItem = Step & { steps?: Step[] };
/** One line of the session log: what a coding session changed, in plain words. */
export type LogEntry = { date: string; tool: string | null; text: string };

export type Plan = {
  id: string;
  name: string;
  goal: string | null;
  next: string | null;
  items: PlanItem[];
  log: LogEntry[];
  ideas: string[];
  links: Link[];
};
export type Link = { label: string | null; url: string };

const CHECKBOX = /^([ \t]*)(?:[-*+]|\d+[.)])\s+\[([ xX])\]\s+(.+?)\s*$/;
const width = (indent: string) => indent.replace(/\t/g, "    ").length;

/** Checkboxes indented deeper than the first one become sub-steps of the item above them. */
function planItems(lines: string[]): PlanItem[] {
  const items: PlanItem[] = [];
  let base = -1;
  for (const line of lines) {
    const m = line.match(CHECKBOX);
    if (!m) continue;
    const step = { text: m[3], done: m[2] !== " " };
    const depth = width(m[1]);
    if (base < 0) base = depth;
    const parent = items.at(-1);
    if (depth > base && parent) { if ((parent.steps ??= []).length < 50) parent.steps.push(step); }
    else if (items.length < 200) items.push(step);
  }
  return items;
}

/** Plain bullet points, with or without a checkbox. */
const bullets = (lines: string[]) => lines
  .map((l) => l.match(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?(.+?)\s*$/)?.[1])
  .filter((t): t is string => !!t)
  .slice(0, 50);

/** "- Live: https://…", "- [Live](https://…)" or a bare URL. Only http(s). */
function links(lines: string[]): Link[] {
  const found: Link[] = [];
  for (const line of lines) {
    const md = line.match(/^\s*[-*+]\s+\[([^\]]{1,60})\]\((https?:\/\/[^\s)]+)\)/i);
    const plain = line.match(/^\s*[-*+]\s+(?:([^:]{1,60}?)\s*[:–—-]\s+)?<?(https?:\/\/[^\s>]+)>?/i);
    const m = md ?? plain;
    if (m && URL.canParse(m[2])) found.push({ label: m[1]?.trim() || null, url: m[2] });
    if (found.length === 10) break;
  }
  return found;
}

/** The link that points at the running app: labelled live, site, app, production or demo, else the first. */
export const liveLink = (all: Link[]) => all.find((l) => /\b(live|site|app|prod|production|demo|website)\b/i.test(l.label ?? "")) ?? all[0] ?? null;

/** Lines like "- 2026-12-21 · Claude Code · Added the invite email". The tool part is optional. */
function logEntries(lines: string[]): LogEntry[] {
  const entries: LogEntry[] = [];
  for (const line of lines) {
    const m = line.match(/^\s*(?:[-*+]|\d+[.)])\s+(\d{4}-\d{2}-\d{2})\b(?:[ T]\d{1,2}:\d{2})?\s*(?:[·|:–—-]\s*)?(.+?)\s*$/);
    if (!m || Number.isNaN(Date.parse(m[1]))) continue;
    const parts = m[2].split(/\s+[·|]\s+/);
    const tool = parts.length > 1 && parts[0].length <= 30 ? parts.shift()! : null;
    entries.push({ date: m[1], tool, text: parts.join(" · ") });
    if (entries.length === 50) break;
  }
  return entries;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (s: unknown): s is string => typeof s === "string" && UUID.test(s);

/** Forgiving by design: an AI writes this file. Returns null only without a valid project id. */
export function parseApsisMd(source: string): Plan | null {
  const text = source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").replace(/<!--[\s\S]*?-->/g, "");
  const front = text.match(/^\s*---\n([\s\S]*?)\n---[ \t]*(?:\n|$)/);
  if (!front) return null;

  const meta: Record<string, string> = {};
  for (const line of front[1].split("\n")) {
    const m = line.match(/^\s*([\w-]+)\s*:\s*(.*?)\s*$/);
    if (m) meta[m[1].toLowerCase()] = m[2].replace(/^(["'])(.*)\1$/, "$2");
  }
  if (!isUuid(meta.apsis)) return null;

  const sections: Record<string, string[]> = {};
  let current: string[] = [];
  for (const line of text.slice(front[0].length).split("\n")) {
    const heading = line.match(/^#{1,2}\s+(.+?)\s*#*\s*$/);
    if (heading) {
      const words = heading[1].toLowerCase().replace(/[^a-z ]/g, "").trim().split(/\s+/);
      const key = words.some((w) => ["log", "changelog", "history", "sessions"].includes(w)) ? "log"
        : words.some((w) => ["idea", "ideas", "someday", "later", "backlog"].includes(w)) ? "ideas"
        : words.some((w) => ["link", "links", "urls", "deployments"].includes(w)) ? "links" : words[0];
      current = sections[key] ??= [];
    } else current.push(line);
  }
  const prose = (key: string) => sections[key]?.join("\n").trim() || null;

  return {
    id: meta.apsis.toLowerCase(), name: meta.name ?? "", goal: prose("goal"), next: prose("next"),
    items: planItems(sections.plan ?? []), log: logEntries(sections.log ?? []), ideas: bullets(sections.ideas ?? []),
    links: links(sections.links ?? []),
  };
}

export function apsisTemplate(p: { id: string; name: string }) {
  return `---
apsis: ${p.id}
name: ${p.name.replace(/\s+/g, " ")}
---
## Goal
One sentence on what "done" looks like.

## Plan
- [x] Something already finished
- [ ] Something still to do
  - [x] A smaller step of it that's done
  - [ ] A smaller step still to do

## Next
The single most useful next step, in one short sentence.

## Log
- ${new Date().toISOString().slice(0, 10)} · Started tracking this project in Apsis
`;
}
