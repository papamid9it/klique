"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { isInstalledWebApp } from "@/lib/hooks/useInstalledWebApp";

const KEY = "klique.desktopBanner.hiddenUntil";
/** closed: back after this long (Slack-style: a gentle reminder, not every page) */
const AWAY_MS = 14 * 24 * 60 * 60 * 1000;

/**
 * Klique is meant for the desktop app or the phone app; the website points people to them (Dec 2026, like Slack).
 * A slim bar across the top on Windows and Linux computers: "Klique is better in the desktop app" with Download. Not on
 * Macs (no Mac app yet), phones and tablets (Android has its own "open in the app" sheet), the desktop app itself, or
 * Klique installed from the browser. Closing it hides it for two weeks.
 */
export function DesktopAppBanner() {
  const [os, setOs] = useState<"Windows" | "Linux" | null>(null);
  useEffect(() => {
    try {
      if ((window as unknown as { kliqueDesktop?: unknown }).kliqueDesktop || isInstalledWebApp()) return;
      if (Number(localStorage.getItem(KEY) ?? 0) > Date.now()) return;
    } catch {
      /* storage blocked: just show it */
    }
    const ua = navigator.userAgent;
    if (/Android|iPhone|iPad|Mobile/i.test(ua) || navigator.maxTouchPoints > 1) return;
    if (/Windows/i.test(ua)) setOs("Windows");
    else if (/Linux|X11/i.test(ua) && !/CrOS/i.test(ua)) setOs("Linux");
  }, []);
  if (!os) return null;
  const close = () => {
    try {
      localStorage.setItem(KEY, String(Date.now() + AWAY_MS));
    } catch {
      /* private window: just for this visit */
    }
    setOs(null);
  };
  return (
    <div role="region" aria-label="Desktop app" className="hidden items-center gap-3 border-b border-line bg-surface px-6 py-2 text-[13px] lg:flex">
      <Icon name="download" size={15} className="shrink-0 text-accent-text" />
      <p className="min-w-0 flex-1 truncate">
        <span className="font-semibold">Klique is better in the desktop app.</span>{" "}
        <span className="text-ink-muted">Its own window, and notifications even with the browser closed.</span>
      </p>
      <Link href="/download" className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-accent px-3.5 text-[13px] font-extrabold text-accent-ink transition hover:opacity-90">
        Get it for {os}
      </Link>
      <button type="button" onClick={close} aria-label="Not now" title="Not now" className="inline-flex size-7 shrink-0 items-center justify-center rounded-full text-ink-muted hover:bg-raised hover:text-ink">
        <Icon name="x" size={14} />
      </button>
    </div>
  );
}
