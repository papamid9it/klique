"use client";

import { useSyncExternalStore } from "react";

/*
 * A picture behind your chats (Dec 2026, like WhatsApp's wallpaper): picked in Settings → Chat background, with how dark
 * to dim it. It never leaves this browser: the picture is made smaller (1600px at most) and kept in this browser's
 * own storage (IndexedDB), with the dim beside it. Shown behind DMs, group chats, klique chats and community rooms and
 * threads; never behind a board post's replies.
 */

export type ChatBackground = { url: string; dim: number } | null;

export const DEFAULT_DIM = 0.4;
const DB = "klique-local";
const STORE = "kv";
const KEY = "chatBackground";

let current: ChatBackground = null;
let loaded = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const clampDim = (d: unknown) => (typeof d === "number" && Number.isFinite(d) ? Math.min(0.8, Math.max(0, d)) : DEFAULT_DIM);

function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function readSaved(): Promise<{ blob: Blob; dim: number } | null> {
  const d = await db();
  return new Promise((resolve) => {
    const req = d.transaction(STORE, "readonly").objectStore(STORE).get(KEY);
    req.onsuccess = () => resolve((req.result as { blob: Blob; dim: number } | undefined) ?? null);
    req.onerror = () => resolve(null);
  });
}

async function writeSaved(v: { blob: Blob; dim: number } | null): Promise<void> {
  const d = await db();
  await new Promise<void>((resolve) => {
    const store = d.transaction(STORE, "readwrite").objectStore(STORE);
    const req = v ? store.put(v, KEY) : store.delete(KEY);
    req.onsuccess = () => resolve();
    req.onerror = () => resolve();
  });
}

let blob: Blob | null = null;
function show(next: { blob: Blob; dim: number } | null) {
  if (current?.url && (!next || next.blob !== blob)) URL.revokeObjectURL(current.url);
  if (!next) {
    blob = null;
    current = null;
  } else {
    const url = next.blob === blob && current ? current.url : URL.createObjectURL(next.blob);
    blob = next.blob;
    current = { url, dim: clampDim(next.dim) };
  }
  emit();
}

function load() {
  if (loaded || typeof indexedDB === "undefined") return;
  loaded = true;
  void readSaved().then((v) => v && show(v), () => {});
}

/** The chat background (or null), the same everywhere on the page. */
export function useChatBackground(): ChatBackground {
  return useSyncExternalStore(
    (l) => {
      load();
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
    () => null,
  );
}

/** A picture from this computer becomes the chat background: made at most 1600px long, kept in this browser only. */
export async function setChatBackgroundImage(file: File): Promise<void> {
  const small = await shrink(file, 1600, 0.82);
  const next = { blob: small, dim: current?.dim ?? DEFAULT_DIM };
  await writeSaved(next);
  show(next);
}

export async function setChatBackgroundDim(dim: number): Promise<void> {
  if (!blob) return;
  const next = { blob, dim: clampDim(dim) };
  show(next);
  await writeSaved(next);
}

export async function resetChatBackground(): Promise<void> {
  show(null);
  await writeSaved(null);
}

async function shrink(file: File, longEdge: number, quality: number): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, longEdge / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't read that picture"))), "image/jpeg", quality));
}

/** The layer itself: the picture, dimmed, filling its (relatively placed) parent behind everything in it. */
export function chatBackgroundStyle(bg: NonNullable<ChatBackground>): React.CSSProperties {
  return { backgroundImage: `linear-gradient(rgba(0,0,0,${bg.dim}), rgba(0,0,0,${bg.dim})), url(${bg.url})`, backgroundSize: "cover", backgroundPosition: "center" };
}
