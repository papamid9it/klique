"use client";

import { CHAT_IMAGES_MAX, withSize } from "@/lib/media-size";
import { useCallback, useRef, useState } from "react";
import { errorMessage } from "@/app/ApiCore";
import { UploadService } from "@/app/services/UploadService";
import { SubscriptionService } from "@/app/services/SubscriptionService";
import { checkFile } from "@/lib/uploads";
import { useUploadStatus } from "./useUploads";

export const MAX_CHAT_IMAGES = CHAT_IMAGES_MAX;

/** Pictures being attached to a chat message: choose, upload with progress, remove, clear after sending. */
export function useAttachments() {
  const enabled = !!useUploadStatus()?.photo;
  const [urls, setUrls] = useState<string[]>([]);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const urlsRef = useRef<string[]>([]);
  urlsRef.current = urls;

  const add = useCallback(async (files: FileList | File[] | null | undefined) => {
    const list = Array.from(files ?? []).slice(0, MAX_CHAT_IMAGES - urlsRef.current.length);
    if (!list.length) return;
    setError(null);
    for (const f of list) {
      const problem = checkFile("photo", f);
      if (problem) return setError(`${f.name}: ${problem}`);
    }
    try {
      for (const f of list) {
        setProgress(0);
        const up = await UploadService.upload("photo", f, { onProgress: setProgress });
        // its size goes with it, so chats hold its space before it loads (lib/media-size)
        setUrls((u) => [...u, withSize(up.url, up.width, up.height)].slice(0, MAX_CHAT_IMAGES));
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setProgress(null);
    }
  }, []);

  /**
   * A video (Dec 2026, as in the app): on its own in the message, made smaller first, as long and as big as your plan
   * allows (Free 3 min, Lite 20, Pro 60 by default: Admin → Plans). Too long is said at once, before any compressing.
   */
  const addVideo = useCallback(async (file: File | null | undefined) => {
    if (!file || urlsRef.current.length) return;
    setError(null);
    const sub = await SubscriptionService.mine().then((r) => r.data, () => null);
    const plan = sub?.plan ?? "free";
    const cfg = sub?.config;
    const mins = cfg?.chatVideoMinutes?.[plan] ?? 3;
    const mb = cfg?.chatVideoMB?.[plan] ?? 200;
    const size = (n: number) => (n >= 1000 ? `${n / 1000} GB` : `${n} MB`);
    const nudge = plan === "pro" ? "" : ` Lite gets ${cfg?.chatVideoMinutes?.lite ?? 20} min, Pro ${cfg?.chatVideoMinutes?.pro ?? 60} min (Settings, Plan).`;
    // way over what any compressing could bring down: said before anything happens
    if (file.size > mb * 4 * 1024 * 1024) return setError(`That video is too big. Videos in chats can be up to ${size(mb)} on your plan.${nudge}`);
    try {
      setProgress(0);
      const up = await UploadService.upload("video", file, {
        onProgress: setProgress,
        chat: { maxSeconds: mins * 60, maxBytes: mb * 1024 * 1024, tooLong: `Videos in chats can be up to ${mins} min on your plan.${nudge}`, tooBig: `That video is over ${size(mb)} even after making it smaller. Try a shorter one.` },
      });
      setUrls([up.url]);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setProgress(null);
    }
  }, []);

  /** a file (pdf, doc, zip, audio…): on its own in the message */
  const addFile = useCallback(async (file: File | null | undefined) => {
    if (!file || urlsRef.current.length) return;
    setError(null);
    try {
      setProgress(0);
      const url = await UploadService.uploadChatFile(file, { onProgress: setProgress });
      setUrls([url]);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setProgress(null);
    }
  }, []);

  return {
    enabled,
    addFile,
    addVideo,
    urls,
    progress,
    uploading: progress !== null,
    error,
    full: urls.length >= MAX_CHAT_IMAGES,
    add,
    remove: (u: string) => setUrls((x) => x.filter((v) => v !== u)),
    clear: () => setUrls([]),
    restore: (u: string[]) => setUrls(u),
  };
}
