"use server";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { deleteAccount } from "@/lib/account";
import { claimShared, removeImage } from "@/lib/images";
import { requireUser, SESSION } from "@/lib/firebase";
import { DAY, localTime, PACES, SLOTS, type Pace, type ReminderPrefs, type Slot } from "@/lib/nudges";
import { normaliseRepo } from "@/lib/repo";
import * as store from "@/lib/store";
import { approvePairing, removeComputer } from "@/lib/tokens";
import { createWidgetToken, listWidgets, removeWidget } from "@/lib/widgets";

const str = (form: FormData, key: string) => String(form.get(key) ?? "").trim();
const Id = z.uuid();
const refresh = () => revalidatePath("/", "layout");

export async function endSession() {
  (await cookies()).delete(SESSION);
}

/** Deletes the account and all its data. The form asks the person to type a phrase first. */
export async function deleteMyAccount(_: string | null, form: FormData): Promise<string | null> {
  const { uid } = await requireUser();
  if (str(form, "confirm").toLowerCase() !== "delete my account") return "Type “delete my account” to confirm.";
  await deleteAccount(uid);
  (await cookies()).delete(SESSION);
  return "deleted";
}

export async function approveComputer(code: string) {
  const { uid } = await requireUser();
  redirect((await approvePairing(uid, code)) ? "/connect?done=1" : "/connect?code=expired");
}

// Projects

export type AddState = { error?: string; name?: string; next_step?: string; repo?: string };
export async function addProject(_: AddState, form: FormData): Promise<AddState> {
  const { uid } = await requireUser();
  const name = str(form, "name").slice(0, 120);
  const repo = str(form, "repo_url");
  const next_step = str(form, "next_step").slice(0, 300);
  const fail = (error: string) => ({ error, name, next_step, repo }); // keep what was typed
  const repo_url = normaliseRepo(repo);
  if (!name) return fail("Give the project a name.");
  if (repo && !repo_url) return fail("That repository address doesn’t look right. Try github.com/you/project.");
  let project;
  try { project = await store.registerProject(uid, { name, repo_url, next_step: next_step || null }); }
  catch (e) { if (e instanceof store.ProjectLimit) return fail(e.message); throw e; }
  redirect(`/projects/${project.id}`);
}

const Change = z.discriminatedUnion("do", [
  z.object({ do: z.enum(["active", "paused", "shipped"]) }),
  z.object({ do: z.literal("snooze") }),
  z.object({ do: z.literal("keep") }),
  z.object({ do: z.literal("unsnooze") }),
  z.object({
    do: z.literal("remind"), days: z.coerce.number().int().min(1).max(365),
    every: z.union([z.literal(""), z.coerce.number().int().min(1).max(60)]).default(""),
    slot: z.enum(Object.keys(SLOTS) as [Slot, ...Slot[]]).default("any"),
    off: z.literal("on").optional(),
  }),
]);

export async function changeProject(id: string, form: FormData) {
  const { uid } = await requireUser();
  const c = Change.parse(Object.fromEntries(form));
  await store.updateProject(uid, Id.parse(id),
    c.do === "snooze" ? { snoozed_until: new Date(Date.now() + 7 * DAY).toISOString() }
    : c.do === "keep" ? { snoozed_until: new Date(Date.now() + 30 * DAY).toISOString() }
    : c.do === "unsnooze" ? { snoozed_until: null }
    : c.do === "remind" ? { nudge_after_days: c.days, remind_every_days: c.every === "" ? null : c.every, remind_slot: c.slot, reminders_off: c.off === "on" }
    : { status: c.do, let_go_note: null, let_go_at: null });
  refresh();
}

export async function logWork(id: string) {
  const { uid } = await requireUser();
  const now = new Date();
  const { timezone } = await store.getProfile(uid);
  await store.applyPing(uid, Id.parse(id), [
    { source: "manual", summary: "Logged by hand", occurred_at: now.toISOString(), key: `manual:${localTime(timezone, now).date}` },
  ]);
  refresh();
}

export type IdeaState = { error?: string; text?: string; at?: number };
export async function addIdea(id: string, _: IdeaState, form: FormData): Promise<IdeaState> {
  const { uid } = await requireUser();
  const text = str(form, "idea").slice(0, 500);
  if (!text) return { error: "Write the idea first." };
  if (!(await store.addIdea(uid, Id.parse(id), text))) return { error: "There are already 30 ideas waiting. Open the project in your coding tool to add them to APSIS.md.", text };
  refresh();
  return { at: Date.now() };
}

/** From the share sheet: adds what was shared to a project's ideas, then opens the project. */
export async function shareIdea(_: string | null, form: FormData): Promise<string | null> {
  const { uid } = await requireUser();
  const text = str(form, "idea").replace(/\s+/g, " ").slice(0, 500);
  const id = Id.safeParse(str(form, "project"));
  if (!id.success) return "Pick a project.";
  if (str(form, "image") === "1") {
    const saved = await claimShared(uid, id.data, text);
    if (!saved.ok) return saved.error;
    refresh();
    redirect(`/projects/${id.data}?image=added#image-${saved.id}`);
  }
  if (!text) return "There’s nothing to add. Type the idea first.";
  if (!(await store.addIdea(uid, id.data, text))) return "That project already has 30 ideas waiting. Open it in your coding tool to add them to APSIS.md, or pick another project.";
  refresh();
  redirect(`/projects/${id.data}?idea=added#ideas`);
}

export async function removePicture(id: string, imageId: string) {
  const { uid } = await requireUser();
  await removeImage(uid, Id.parse(id), Id.parse(imageId));
  refresh();
}

export async function removeIdea(id: string, ideaId: string) {
  const { uid } = await requireUser();
  await store.removeIdeas(uid, Id.parse(id), [Id.parse(ideaId)]);
  refresh();
}

export async function letGo(id: string, form: FormData) {
  const { uid } = await requireUser();
  const note = str(form, "note").replace(/\s+/g, " ").slice(0, 300);
  await store.updateProject(uid, Id.parse(id), { status: "let_go", let_go_note: note || null, let_go_at: new Date().toISOString() });
  refresh();
}

export async function shareProject(id: string, on: boolean) {
  const { uid } = await requireUser();
  await store.setShare(uid, Id.parse(id), on);
  refresh();
}

export async function setBlocker(id: string, form: FormData) {
  const { uid } = await requireUser();
  const text = str(form, "blocked_on").replace(/\s+/g, " ").slice(0, 200);
  await store.updateProject(uid, Id.parse(id), text
    ? { blocked_on: text, blocked_since: new Date().toISOString() }
    : { blocked_on: null, blocked_since: null });
  refresh();
}

export async function deleteProject(id: string) {
  const { uid } = await requireUser();
  await store.deleteProject(uid, Id.parse(id));
  refresh();
  redirect("/");
}

// Settings

/** A token for the Android widget, handed straight to the app through an intent link that only the app can open. */
export async function newWidget(): Promise<string> {
  const { uid } = await requireUser();
  if ((await listWidgets(uid)).length >= 10) throw new Error("Too many widgets. Remove one first.");
  const token = await createWidgetToken(uid);
  revalidatePath("/settings");
  return token;
}

export async function disconnectWidget(id: string) {
  const { uid } = await requireUser();
  await removeWidget(uid, z.string().regex(/^[0-9a-f]{64}$/).parse(id));
  revalidatePath("/settings");
}

export async function disconnectComputer(id: string) {
  const { uid } = await requireUser();
  await removeComputer(uid, z.string().regex(/^[0-9a-f]{64}$/).parse(id));
  revalidatePath("/settings");
}

const Hour = z.coerce.number().int().min(0).max(23);
const Prefs = z.object({
  start: Hour, end: Hour,
  days: z.array(z.coerce.number().int().min(0).max(6)).min(1),
  pace: z.enum(Object.keys(PACES) as [Pace, ...Pace[]]),
  weekly_day: z.union([z.literal("none").transform(() => null), z.coerce.number().int().min(0).max(6)]),
  after_days: z.coerce.number().int().min(1).max(365),
  timezone: z.string().max(64).refine((t) => { try { new Intl.DateTimeFormat("en", { timeZone: t }); return true; } catch { return false; } }),
});

function readPrefs(form: FormData) {
  const parsed = Prefs.safeParse({ ...Object.fromEntries(form), days: form.getAll("days") });
  if (!parsed.success) return null;
  const { timezone, ...reminders } = parsed.data;
  return { timezone, reminders: { ...reminders, days: [...new Set(reminders.days)].sort() } satisfies ReminderPrefs };
}

export async function saveReminders(_: string | null, form: FormData): Promise<string | null> {
  const { uid } = await requireUser();
  const prefs = readPrefs(form);
  if (!prefs) return "Not saved. Pick at least one day, and check the times.";
  await store.userRef(uid).update(prefs);
  revalidatePath("/settings");
  return "Saved.";
}

/** The welcome screens. Their quiet-days answer also applies to every project already here. */
export async function finishWelcome(_: string | null, form: FormData): Promise<string | null> {
  const { uid } = await requireUser();
  const prefs = readPrefs(form);
  if (!prefs) return "Pick at least one day, then try again.";
  await store.userRef(uid).update({ ...prefs, onboarded_at: new Date().toISOString() });
  for (const p of await store.listProjects(uid)) await store.updateProject(uid, p.id, { nudge_after_days: prefs.reminders.after_days });
  refresh();
  redirect("/");
}

export async function trackRepo(repo: string) {
  const { uid } = await requireUser();
  const repo_url = normaliseRepo(repo);
  if (!repo_url) return;
  if (!(await store.projectsForRepo(uid, repo_url)).length) await store.registerProject(uid, { name: repo.split("/").pop()!, repo_url });
  refresh();
}

export async function disconnectGithub(installationId: number) {
  const { uid } = await requireUser();
  await store.removeInstallation(uid, z.int().parse(installationId));
  revalidatePath("/settings");
}
