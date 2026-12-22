"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { OPEN_IN_DESKTOP_ENABLED } from "@/lib/constants";
import { isInstalledWebApp } from "@/lib/hooks/useInstalledWebApp";

/** set by the download page: this computer has probably got the desktop app */
export const DESKTOP_DOWNLOADED_KEY = "klique.desktop.downloaded";
const BROWSER_KEY = "klique.openInDesktop.browserUntil";
/** "Continue in browser": not asked again on this computer for two weeks */
const BROWSER_MS = 14 * 24 * 60 * 60 * 1000;

/** the pages people share: a community and its chat, an event, a post, a klique, an invite */
const SHARED = /^\/(c|communities|events|p|kliques|invite)\/[^/]+/;

export function rememberDesktopDownload() {
  try {
    localStorage.setItem(DESKTOP_DOWNLOADED_KEY, String(Date.now()));
  } catch {
    /* storage blocked */
  }
}

/**
 * "Open in the Klique app" on a shared link (Dec 2026, like Slack and Discord). On Windows and Linux, in a normal
 * browser, for people who have been to the download page: a card over the page with a button that opens the same page
 * in the desktop app (klique://open?path=…), "Continue in browser" (not asked again for two weeks) and Download. It
 * only shows after the page has loaded in the browser, so the page itself (and what search engines read) is untouched.
 * Off until OPEN_IN_DESKTOP_ENABLED.
 */
export function OpenInDesktop() {
  const pathname = usePathname();
  const [show, setShow] = useState(false);
  const [tried, setTried] = useState(false);
  useEffect(() => {
    if (!OPEN_IN_DESKTOP_ENABLED || !SHARED.test(pathname)) return setShow(false);
    try {
      if ((window as unknown as { kliqueDesktop?: unknown }).kliqueDesktop || isInstalledWebApp()) return;
      if (!localStorage.getItem(DESKTOP_DOWNLOADED_KEY)) return;
      if (Number(localStorage.getItem(BROWSER_KEY) ?? 0) > Date.now()) return;
    } catch {
      return;
    }
    const ua = navigator.userAgent;
    if (/Android|iPhone|iPad|Mobile|CrOS/i.test(ua) || navigator.maxTouchPoints > 1) return;
    if (!/Windows|Linux|X11/i.test(ua)) return;
    setTried(false);
    setShow(true);
  }, [pathname]);
  useEffect(() => {
    if (!show) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setShow(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [show]);
  if (!show) return null;
  const open = () => {
    const path = window.location.pathname + window.location.search;
    window.location.href = `klique://open?path=${encodeURIComponent(path)}`;
    setTried(true);
  };
  const browser = () => {
    try {
      localStorage.setItem(BROWSER_KEY, String(Date.now() + BROWSER_MS));
    } catch {
      /* just for this visit */
    }
    setShow(false);
  };
  return (
    <div role="dialog" aria-modal="true" aria-labelledby="open-in-desktop" className="fixed inset-0 z-[80] flex items-center justify-center bg-black/70 px-4">
      <div className="w-full max-w-[380px] rounded-card border border-line bg-surface p-6 text-center">
        <div className="mx-auto mb-4 inline-flex size-12 items-center justify-center rounded-full bg-raised">
          <Icon name="download" size={20} className="text-accent-text" />
        </div>
        <h2 id="open-in-desktop" className="text-[18px] font-extrabold">
          {tried ? "Opening the Klique app…" : "Open this in the Klique app?"}
        </h2>
        <p className="mt-1.5 text-[14px] text-ink-muted">{tried ? "Nothing happened? Open it again, or carry on here." : "It opens right here in the desktop app."}</p>
        <button type="button" onClick={open} className="mt-5 inline-flex h-11 w-full items-center justify-center rounded-full bg-accent text-[15px] font-extrabold text-accent-ink transition hover:opacity-90">
          {tried ? "Open again" : "Open in the Klique app"}
        </button>
        <button type="button" onClick={browser} className="mt-3 text-[14px] font-semibold text-ink-muted hover:text-ink">
          Continue in browser
        </button>
        <p className="mt-4 text-[13px] text-ink-muted">
          Don&apos;t have it?{" "}
          <Link href="/download" onClick={() => setShow(false)} className="font-semibold text-ink underline-offset-4 hover:underline">
            Download
          </Link>
        </p>
      </div>
    </div>
  );
}
