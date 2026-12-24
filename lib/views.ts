"use client";

import { useEffect, type RefObject } from "react";

/**
 * View counts (Dec 2026): a post counts as viewed once someone really looked at it (a video playing 2 seconds, a
 * picture or text open for 1). Views wait here and go to the server together, a few seconds later or as the page is
 * left, in one small request. Each post is sent once per visit; the server counts each person once a day.
 */
const sent = new Set<string>();
let queue: string[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;

function flush() {
  if (timer) clearTimeout(timer);
  timer = null;
  if (!queue.length) return;
  const ids = queue.slice(0, 30);
  queue = queue.slice(30);
  try {
    void fetch("/api/posts/views", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids }), credentials: "include", keepalive: true }).catch(() => {});
  } catch {
    /* never in the way */
  }
  if (queue.length) timer = setTimeout(flush, 1000);
}

if (typeof window !== "undefined") window.addEventListener("pagehide", flush);

/** This post was looked at: counted (once per visit), sent with the others shortly. */
export function noteView(postId: string) {
  // a hidden tab: nobody's looking
  if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
  if (!/^[a-f0-9]{24}$/i.test(postId) || sent.has(postId)) return;
  sent.add(postId);
  queue.push(postId);
  if (queue.length >= 20) flush();
  else if (!timer) timer = setTimeout(flush, 5000);
}

/** Counts a view once `postId` has been on screen (`on`) for `ms` without a break. */
export function useViewAfter(postId: string | null | undefined, on: boolean, ms: number) {
  useEffect(() => {
    if (!postId || !on) return;
    const t = setTimeout(() => noteView(postId), ms);
    return () => clearTimeout(t);
  }, [postId, on, ms]);
}

/** "12.4K views", "1 view" */
export function viewsText(n: number | undefined) {
  const v = n ?? 0;
  const short = v >= 1_000_000 ? `${(v / 1_000_000).toFixed(v >= 10_000_000 ? 0 : 1).replace(/\.0$/, "")}M` : v >= 1000 ? `${(v / 1000).toFixed(v >= 10_000 ? 0 : 1).replace(/\.0$/, "")}K` : String(v);
  return `${short} ${v === 1 ? "view" : "views"}`;
}

/**
 * In a list (the feed, a community's Posts, a profile): counts a view once at least half of the element has been on
 * screen for `ms` without a break (a video 2 seconds, a picture or text 1), so scrolling past doesn't count.
 */
export function useViewOnScreen(ref: RefObject<HTMLElement | null>, postId: string | null | undefined, ms: number) {
  useEffect(() => {
    const el = ref.current;
    if (!el || !postId || typeof IntersectionObserver === "undefined") return;
    let t: ReturnType<typeof setTimeout> | null = null;
    const io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting && e.intersectionRatio >= 0.5) {
          if (!t) t = setTimeout(() => noteView(postId), ms);
        } else if (t) {
          clearTimeout(t);
          t = null;
        }
      },
      { threshold: [0, 0.5, 1] },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      if (t) clearTimeout(t);
    };
  }, [ref, postId, ms]);
}
