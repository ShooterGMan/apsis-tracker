// The coding tools a project has been worked on with. Known tools get a fixed id, label and colour; a tool named
// only in an APSIS.md log line (say "Windsurf") is kept under its own name.

export type ToolInfo = { id: string; label: string; hue: string };

/** Ids match the plugin's source names. Hues are only a mark beside the label, never the label itself. */
export const TOOLS: ToolInfo[] = [
  { id: "claude-code", label: "Claude Code", hue: "#d97757" },
  { id: "antigravity", label: "Antigravity", hue: "#4285f4" },
  { id: "codex", label: "Codex", hue: "#10a37f" },
  { id: "copilot", label: "Copilot", hue: "#8957e5" },
  { id: "cursor", label: "Cursor", hue: "#6b7280" },
];

/** Plugin sources that report work. "connect" only sends drafts, so it never counts. */
export const PING_SOURCES = ["claude-code", "antigravity", "codex", "copilot"] as const;
export type PingSource = (typeof PING_SOURCES)[number];

const ALIASES: [RegExp, string][] = [
  [/^claude(\s*code)?$/i, "claude-code"],
  [/^(google\s*)?antigravity|^gemini(\s*cli)?$/i, "antigravity"],
  [/^(openai\s*)?codex/i, "codex"],
  [/^(github\s*)?copilot/i, "copilot"],
  [/^cursor/i, "cursor"],
];
/** Names in log lines that aren't a coding tool: the connect command's git history and the app itself. */
const NOT_TOOLS = /^(git|github|apsis|manual|me|owner|unknown|-)$/i;

/** The tool id for a name as written in a log line, or null if it isn't a tool. */
export function toolId(name: string | null | undefined): string | null {
  const text = name?.replace(/\s+/g, " ").trim().slice(0, 40);
  if (!text || NOT_TOOLS.test(text)) return null;
  return ALIASES.find(([re]) => re.test(text))?.[1] ?? text;
}

export function toolInfo(id: string): ToolInfo {
  return TOOLS.find((t) => t.id === id) ?? { id, label: id, hue: "var(--muted)" };
}

/** Tool ids, the most recently used first. */
export function toolsByRecent(tools: Record<string, string> | undefined | null) {
  return Object.entries(tools ?? {}).sort((a, b) => b[1].localeCompare(a[1])).map(([id]) => id);
}

/** Adds sightings to a project's tools, keeping the latest time for each and at most 8 tools. */
export function mergeTools(current: Record<string, string> | undefined | null, seen: [string, string][]) {
  const next = { ...(current ?? {}) };
  for (const [id, at] of seen) if (!next[id] || at > next[id]) next[id] = at;
  const keep = toolsByRecent(next).slice(0, 8);
  return Object.fromEntries(keep.map((id) => [id, next[id]]));
}

const TRAILER = /^co-authored-by:\s*([^<\n]+)/gim;

/** Known tools behind a commit: its author (Copilot's cloud agent commits as Copilot) or a Co-authored-by trailer. */
export function commitTools(message: string, author?: { name?: string; email?: string; username?: string }) {
  const names = [author?.name, author?.username, ...[...message.matchAll(TRAILER)].map((m) => m[1])];
  if (/\bcopilot\b/i.test(author?.email ?? "")) names.push("Copilot");
  const ids = names.map((n) => n?.replace(/\[bot\]|-swe-agent|\s+(opus|sonnet|haiku|fable|agent)\b.*$/gi, "").trim()).map(toolId);
  return [...new Set(ids.filter((id): id is string => !!id && TOOLS.some((t) => t.id === id)))];
}
