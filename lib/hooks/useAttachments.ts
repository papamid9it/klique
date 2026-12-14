"use client";

import { CHAT_IMAGES_MAX, isChatFile, withSize } from "@/lib/media-size";
import { useCallback, useRef, useState } from "react";
import { errorMessage } from "@/app/ApiCore";
import { UploadService } from "@/app/services/UploadService";
import { SubscriptionService } from "@/app/services/SubscriptionService";
import { checkFile } from "@/lib/uploads";
import { useUploadStatus } from "./useUploads";

export const MAX_CHAT_IMAGES = CHAT_IMAGES_MAX;

/** Your plan's chat video length and size (Free 3 min / 200 MB, Lite 20 / 1 GB, Pro 60 / 2 GB by default: Admin → Plans). */
async function videoLimits() {
  const sub = await SubscriptionService.mine().then((r) => r.data, () => null);
  const plan = sub?.plan ?? "free";
  const cfg = sub?.config;
  const mins = cfg?.chatVideoMinutes?.[plan] ?? 3;
  const mb = cfg?.chatVideoMB?.[plan] ?? 200;
  const size = (n: number) => (n >= 1000 ? `${n / 1000} GB` : `${n} MB`);
  const nudge = plan === "pro" ? "" : ` Lite gets ${cfg?.chatVideoMinutes?.lite ?? 20} min, Pro ${cfg?.chatVideoMinutes?.pro ?? 60} min (Settings, Plan).`;
  return { mins, mb, size, nudge, chat: { maxSeconds: mins * 60, maxBytes: mb * 1024 * 1024, tooLong: `Videos in chats can be up to ${mins} min on your plan.${nudge}`, tooBig: `That video is over ${size(mb)} even after making it smaller. Try a shorter one.` } };
}

/** Photos and videos being attached to a chat message: choose, upload with progress, remove, clear after sending. */
export function useAttachments() {
  const enabled = !!useUploadStatus()?.photo;
  const [urls, setUrls] = useState<string[]>([]);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const urlsRef = useRef<string[]>([]);
  urlsRef.current = urls;

  /**
   * Photos and videos, together (Dec 2026, like WhatsApp): up to 10 in one message, shown as an album. They upload one
   * after another in the order chosen; a video is held to your plan's length and size like one sent on its own. One
   * that can't go (too long, too big, a failed upload) is left out with a note, and the others still go.
   */
  const add = useCallback(async (files: FileList | File[] | null | undefined) => {
    if (urlsRef.current.some((u) => isChatFile(u))) return;
    const list = Array.from(files ?? []).slice(0, MAX_CHAT_IMAGES - urlsRef.current.length);
    if (!list.length) return;
    setError(null);
    const isVideo = (f: File) => f.type.startsWith("video/") || /\.(mp4|mov|m4v|webm)$/i.test(f.name);
    const limits = list.some(isVideo) ? await videoLimits() : null;
    const problems: string[] = [];
    try {
      for (const f of list) {
        setProgress(0);
        try {
          if (isVideo(f)) {
            if (!limits) continue;
            if (f.size > limits.mb * 4 * 1024 * 1024) {
              problems.push(`${f.name}: too big. Videos in chats can be up to ${limits.size(limits.mb)} on your plan.${limits.nudge}`);
              continue;
            }
            const up = await UploadService.upload("video", f, { onProgress: setProgress, chat: limits.chat });
            setUrls((u) => [...u, up.url].slice(0, MAX_CHAT_IMAGES));
          } else {
            const problem = checkFile("photo", f);
            if (problem) {
              problems.push(`${f.name}: ${problem}`);
              continue;
            }
            const up = await UploadService.upload("photo", f, { onProgress: setProgress });
            // its size goes with it, so chats hold its space before it loads (lib/media-size)
            setUrls((u) => [...u, withSize(up.url, up.width, up.height)].slice(0, MAX_CHAT_IMAGES));
          }
        } catch (e) {
          problems.push(`${f.name}: ${errorMessage(e)}`);
        }
      }
    } finally {
      setProgress(null);
      if (problems.length) setError(problems.length === 1 ? problems[0] : `${problems.length} weren't added. ${problems[0]}`);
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
