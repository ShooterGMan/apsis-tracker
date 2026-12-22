import "server-only";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { appUrl } from "./env";
import { db } from "./firebase";
import { userRef } from "./store";
import type { ImageIdea, Project } from "./types";

// Image ideas: a screenshot or photo saved with a project, e.g. shared from the phone.
// Every upload is decoded and re-encoded here, which strips location and camera metadata and rejects anything
// that isn't really a picture (SVG is refused outright, since it can carry script). The bytes live in Firestore,
// which only this server can reach, and are served only to their owner.

export const MAX_UPLOAD = 12 * 1024 * 1024;
const MAX_IMAGES = 30;
const ACCEPTED = new Set(["jpeg", "png", "webp", "gif", "heif", "avif", "tiff"]);
const MAX_STORED = 900_000; // a Firestore document holds at most 1 MiB

const project = (uid: string, id: string) => userRef(uid).collection("projects").doc(id);
const imageDoc = (uid: string, projectId: string, id: string) => project(uid, projectId).collection("images").doc(id);

/** A smaller WebP without metadata, or null if the bytes aren't an image we accept. */
export async function toStoredImage(input: Buffer) {
  let meta;
  try { meta = await sharp(input, { limitInputPixels: 50_000_000 }).metadata(); } catch { return null; }
  if (!meta.format || !ACCEPTED.has(meta.format)) return null;
  for (const [size, quality] of [[1280, 78], [1024, 70], [800, 62]] as const) {
    const { data, info } = await sharp(input, { limitInputPixels: 50_000_000, animated: false })
      .rotate().resize({ width: size, height: size, fit: "inside", withoutEnlargement: true })
      .webp({ quality }).toBuffer({ resolveWithObject: true });
    if (data.length <= MAX_STORED) return { data, width: info.width, height: info.height };
  }
  return null;
}

export type SaveResult = { ok: true; id: string } | { ok: false; error: string };

/** Stores an image idea and queues its note for APSIS.md, which links back to the picture in Apsis. */
export async function saveImageIdea(uid: string, projectId: string, text: string, bytes: Buffer): Promise<SaveResult> {
  const image = await toStoredImage(bytes);
  if (!image) return { ok: false, error: NOT_AN_IMAGE };
  return storeImage(uid, projectId, text, image);
}

const NOT_AN_IMAGE = "That file isn’t a picture Apsis can use. Try a JPEG, PNG or WebP.";
type Stored = { data: Buffer; width: number; height: number };

async function storeImage(uid: string, projectId: string, text: string, image: Stored, after?: (tx: FirebaseFirestore.Transaction) => void): Promise<SaveResult> {
  const id = randomUUID(), now = new Date().toISOString();
  const note = text.replace(/\s+/g, " ").trim().slice(0, 400);
  return db.runTransaction(async (tx) => {
    const ref = project(uid, projectId);
    const p = (await tx.get(ref)).data() as Project | undefined;
    if (!p) return { ok: false as const, error: "That project isn’t in your account." };
    if ((p.images?.length ?? 0) >= MAX_IMAGES) return { ok: false as const, error: `This project already has ${MAX_IMAGES} images. Remove one first.` };
    const meta: ImageIdea = { id, text: note, created_at: now, width: image.width, height: image.height };
    const inboxText = `${note || "An image"} (picture in Apsis: ${appUrl()}/projects/${projectId}#image-${id})`;
    tx.create(imageDoc(uid, projectId, id), { data: image.data, type: "image/webp", created_at: now });
    tx.update(ref, {
      images: [...(p.images ?? []), meta],
      inbox: [...(p.inbox ?? []), { id: randomUUID(), text: inboxText.slice(0, 500), created_at: now }].slice(-30),
    });
    after?.(tx);
    return { ok: true as const, id };
  });
}

/** The picture's bytes, only from the owner's own project. */
export async function readImage(uid: string, projectId: string, id: string) {
  const doc = (await imageDoc(uid, projectId, id).get()).data() as { data: Buffer; type: string } | undefined;
  return doc ? { data: Buffer.from(doc.data), type: doc.type } : null;
}

export async function removeImage(uid: string, projectId: string, id: string) {
  const ref = project(uid, projectId);
  await db.runTransaction(async (tx) => {
    const p = (await tx.get(ref)).data() as Project | undefined;
    if (!p?.images?.some((i) => i.id === id)) return;
    tx.update(ref, { images: p.images.filter((i) => i.id !== id) });
    tx.delete(imageDoc(uid, projectId, id));
  });
}

// A picture shared from another app waits here, one at a time, while its owner picks the project for it.
const pending = (uid: string) => userRef(uid).collection("pending").doc("share");

export async function stashShared(uid: string, bytes: Buffer) {
  const image = await toStoredImage(bytes);
  if (!image) return false;
  await pending(uid).set({ ...image, created_at: new Date().toISOString() });
  return true;
}

export async function readShared(uid: string) {
  const doc = (await pending(uid).get()).data() as Stored | undefined;
  return doc ? { data: Buffer.from(doc.data), type: "image/webp" } : null;
}

/** Moves the waiting picture into a project. */
export async function claimShared(uid: string, projectId: string, text: string): Promise<SaveResult> {
  const doc = (await pending(uid).get()).data() as Stored | undefined;
  if (!doc) return { ok: false, error: "The shared picture has expired. Share it again." };
  return storeImage(uid, projectId, text, { ...doc, data: Buffer.from(doc.data) }, (tx) => tx.delete(pending(uid)));
}

export async function dropShared(uid: string) { await pending(uid).delete(); }
