/** let_go: archived on purpose, with an optional note on why. */
export type Status = "active" | "paused" | "shipped" | "let_go";
import type { PlanItem } from "./apsis-md";
import type { ReminderPrefs, Slot } from "./nudges";
export type { PlanItem, Step } from "./apsis-md";

/** Stored at users/{uid}/projects/{id}. Times are UTC ISO strings, so they compare and sort as text. */
export type Project = {
  id: string; name: string; status: Status;
  goal: string | null; next_step: string | null; items: PlanItem[];
  repo_url: string | null; // normalised: host/owner/repo
  last_activity_at: string; plan_synced_at: string | null; created_at: string;
  nudge_after_days: number; snoozed_until: string | null; nudge_stage: number; last_nudged_at: string | null;
  /** Days between reminders while it stays quiet (null: same as nudge_after_days), the time of day for them, or none at all. */
  remind_every_days?: number | null; remind_slot?: Slot; reminders_off?: boolean;
  /** What the project is waiting on, set in the app or by the coding AI. Reminders ask about it instead. */
  blocked_on?: string | null; blocked_since?: string | null;
  /** The Links section of APSIS.md, and the one that points at the running app. */
  links?: { label: string | null; url: string }[]; live_url?: string | null;
  /** Whether live_url answered, checked by the hourly job. */
  live_check?: { ok: boolean; status: number | null; error: string | null; at: string } | null;
  /** The latest GitHub Actions run on the default branch, from the GitHub App. */
  build?: { ok: boolean; conclusion: string; name: string; url: string; at: string } | null;
  let_go_note?: string | null; let_go_at?: string | null;
  /** Id of the public progress page, if the owner turned it on. Lives in shares/{id}. */
  share_id?: string | null;
  /** Coding tools it was worked on with: tool id (see lib/tools.ts) to when it was last seen. */
  tools?: Record<string, string>;
  /** The Ideas section of APSIS.md. */
  ideas?: string[];
  /** Ideas typed in the app that haven't reached APSIS.md yet. The plugin adds them when a session starts. */
  inbox?: Idea[];
  images?: ImageIdea[];
};
export type Idea = { id: string; text: string; created_at: string };
/** A picture saved with a project. The bytes are at users/{uid}/projects/{id}/images/{image id}, served only to the owner. */
export type ImageIdea = { id: string; text: string; created_at: string; width: number; height: number };

/**
 * Stored at users/{uid}/projects/{id}/events/{key}. Sources: a plugin source such as claude-code, antigravity, codex or copilot ("worked in"), commit,
 * log (a session summary the coding AI wrote in APSIS.md) and plan (steps ticked in one sync, with progress after it).
 */
export type ActivityEvent = {
  source: string; summary: string; occurred_at: string; key: string;
  tool?: string | null; ticked?: string[]; progress?: { done: number; total: number };
};
export type PushSub = { endpoint: string; p256dh: string; auth: string };

/** Stored at users/{uid}. */
export type Profile = {
  email: string; timezone: string;
  push: PushSub[]; has_push: boolean;
  /** Missing until the person goes through the welcome screens; see prefsOf for defaults. */
  reminders?: ReminderPrefs; onboarded_at?: string | null;
  /** When the last reminder went out, and how many in the current coding session. */
  last_sent_at?: string | null; sent_on?: { date: string; count: number } | null;
  /** The date of the last weekly summary. */
  last_weekly_on?: string | null;
  /** From before reminder settings existed: the hour of the one daily message. Read as the start of their hours. */
  nudge_hour?: number; last_nudge_on?: string | null;
};
export type Installation = { installation_id: number; uid: string; account_login: string; is_owner: boolean; repos: string[] };
