import "server-only";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { apsisTemplate } from "./apsis-md";
import { appUrl } from "./env";
import { daysSince } from "./nudges";
import { normaliseRepo } from "./repo";
import { resumePrompt } from "./resume";
import { scopeCreep, scopeLine } from "./scope";
import { toolInfo, toolsByRecent } from "./tools";
import { progress } from "./view";
import { getProject, listEvents, listProjects, listTime, ProjectLimit, registerProject, updateProject } from "./store";
import { sumSince } from "./time";

const text = (value: unknown, isError = false) => ({
  content: [{ type: "text" as const, text: typeof value === "string" ? value : JSON.stringify(value, null, 2) }], isError,
});
const NOT_FOUND = "No project with that id in this Apsis Tracker account.";

export function buildMcpServer(userId: string) {
  const server = new McpServer({ name: "apsis-tracker", version: "0.1.0" });

  server.registerTool("register_project", {
    description: "Start tracking the current project in Apsis Tracker. Returns the project id and the APSIS.md format to write in the project root. Safe to repeat: an existing project with the same repository and name is reused.",
    inputSchema: {
      name: z.string().trim().min(1).max(120).describe("Human-friendly project name"),
      repo_url: z.string().max(300).optional().describe("Output of `git remote get-url origin`, if there is one"),
    },
  }, async ({ name, repo_url }) => {
    let project;
    try { project = await registerProject(userId, { name, repo_url: normaliseRepo(repo_url) }); }
    catch (e) { if (e instanceof ProjectLimit) return text(e.message); throw e; }
    return text(`Registered. Write this as APSIS.md in the project root, replacing the example goal, plan and next step with this project's real ones. Keep the first block exactly as it is.\n\n${apsisTemplate(project)}\nView it at ${appUrl()}/projects/${project.id}`);
  });

  server.registerTool("list_projects", {
    description: "List the user's tracked projects, quietest first, with days since last activity, progress and next step. Use it to answer what they should work on.",
    inputSchema: { status: z.enum(["active", "paused", "shipped", "let_go"]).default("active") },
    annotations: { readOnlyHint: true },
  }, async ({ status }) => {
    const projects = (await listProjects(userId)).filter((p) => p.status === status);
    const since = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
    const minutes = await Promise.all(projects.map(async (p) => sumSince(await listTime(userId, p.id, 31), since)));
    return text(projects.map((p, i) => ({
      id: p.id, name: p.name, days_quiet: daysSince(p.last_activity_at, new Date()), reminder_after_days: p.nudge_after_days,
      steps_done: progress(p.items).done, steps_total: progress(p.items).total, next_step: p.next_step, blocked_on: p.blocked_on ?? null,
      worked_on_with: toolsByRecent(p.tools).map((t) => toolInfo(t).label),
      hours_last_30_days: Math.round(minutes[i] / 30) / 2,
    })));
  });

  server.registerTool("get_project", {
    description: "Get one tracked project with its goal, full plan, recent session log and activity, plus a resume brief: where it stands and what to do next. Use it when the user wants to pick a project back up.",
    inputSchema: { id: z.uuid() },
    annotations: { readOnlyHint: true },
  }, async ({ id }) => {
    const p = await getProject(userId, id);
    if (!p) return text(NOT_FOUND, true);
    const events = await listEvents(userId, id, 150);
    const creep = scopeCreep(events, new Date());
    const activity = events.slice(0, 20).map(({ source, tool, summary, ticked, occurred_at }) => ({ source, tool, summary, ticked, occurred_at }));
    return text({ id, name: p.name, status: p.status, goal: p.goal, next_step: p.next_step, blocked_on: p.blocked_on ?? null, worked_on_with: toolsByRecent(p.tools).map((t) => toolInfo(t).label), live_url: p.live_url ?? null, live_check: p.live_check ?? null, build: p.build ?? null, repo_url: p.repo_url, last_activity_at: p.last_activity_at, plan: p.items, activity, resume_brief: resumePrompt(p, events), scope_check: creep ? scopeLine(creep) : null });
  });

  server.registerTool("set_status", {
    description: "Mark a project active, paused (no reminders), shipped, or let_go (stopped on purpose). Only when the user asks for it.",
    inputSchema: { id: z.uuid(), status: z.enum(["active", "paused", "shipped", "let_go"]) },
  }, async ({ id, status }) => (await updateProject(userId, id, { status })) ? text(`The project is now ${status}.`) : text(NOT_FOUND, true));

  server.registerTool("set_blocker", {
    description: "Record what a project is waiting on (an API key, a decision, someone else's work), or clear it with null once it's resolved. Reminders then ask about the blocker instead of nagging. Use it when the user says they're stuck or blocked, or when a session resolves the blocker.",
    inputSchema: { id: z.uuid(), blocked_on: z.string().trim().min(1).max(200).nullable().describe("Short phrase, e.g. \"Stripe account approval\", or null to clear") },
  }, async ({ id, blocked_on }) => {
    const done = await updateProject(userId, id, blocked_on ? { blocked_on, blocked_since: new Date().toISOString() } : { blocked_on: null, blocked_since: null });
    return done ? text(blocked_on ? `Marked as blocked on ${blocked_on}.` : "Blocker cleared.") : text(NOT_FOUND, true);
  });

  return server;
}
