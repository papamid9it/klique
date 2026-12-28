"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { ProfileService } from "@/app/services/ProfileService";
import { DEFAULT_PREF, LEGACY_MOODS, STORED_MOOD_PREFS, toMoodPref, WEB_DEFAULT_MOOD, WEB_MOODS, webMood, type MoodId, type MoodPref } from "@/lib/moods";
import { useAuth } from "./AuthProvider";

export const MOOD_STORAGE_KEY = "klique.mood";
// Monochrome and then Paper Mono were once saved for everyone as the default, chosen or not: a saved mood only counts
// with this marker (set when someone picks one, or when their account has one picked)
export const MOOD_PICKED_KEY = "klique.mood.picked";

/**
 * Runs in <head> before first paint, so nobody sees a flash of the wrong mood. The website is dark only (Dec 2026): no
 * choice saved or "system" show Black & White; a mood taken out in Dec 2026 shows where it went (each mood's dark side).
 * (A plain string: no React, no bundle.)
 */
export const MOOD_BOOT_SCRIPT = `(function(){try{var m=localStorage.getItem("${MOOD_STORAGE_KEY}");if(m!=="system"&&!localStorage.getItem("${MOOD_PICKED_KEY}"))m=null;var old=${JSON.stringify(LEGACY_MOODS)};if(m&&old[m])m=old[m];var all=${JSON.stringify(WEB_MOODS.map((x) => x.id))};if(!m||all.indexOf(m)<0)m="${WEB_DEFAULT_MOOD}";document.documentElement.setAttribute("data-theme",m)}catch(e){}})()`;

function apply(id: MoodId) {
  document.documentElement.setAttribute("data-theme", id);
  // the browser's own bars (address bar on phones) follow along
  const colour = getComputedStyle(document.documentElement).getPropertyValue("--canvas").trim() || "#0a0a0a";
  document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => meta.setAttribute("content", colour));
}
function remember(pref: MoodPref) {
  try {
    localStorage.setItem(MOOD_STORAGE_KEY, pref);
    if (pref === "system") localStorage.removeItem(MOOD_PICKED_KEY);
    else localStorage.setItem(MOOD_PICKED_KEY, "1");
  } catch {
    /* private mode / storage blocked: it still applies for this visit */
  }
}

interface ThemeCtx {
  /** what they chose: a mood, or "system" (match the device) */
  mood: MoodPref;
  /** the mood actually showing */
  shown: MoodId;
  setMood: (pref: MoodPref) => void;
}
const Ctx = createContext<ThemeCtx | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const { user, status } = useAuth();
  const [pref, setPref] = useState<MoodPref>(DEFAULT_PREF);

  // the stored choice (the boot script already painted it), and the device's light / dark setting, live
  useEffect(() => {
    try {
      const stored = localStorage.getItem(MOOD_STORAGE_KEY);
      if (stored && STORED_MOOD_PREFS.includes(stored) && (stored === "system" || localStorage.getItem(MOOD_PICKED_KEY))) setPref(toMoodPref(stored));
    } catch {
      /* ignore */
    }
  }, []);

  // signed in: their saved choice wins, on any device
  useEffect(() => {
    if (status === "authed" && user && STORED_MOOD_PREFS.includes(user.mood)) {
      setPref(toMoodPref(user.mood));
      remember(toMoodPref(user.mood));
    }
  }, [status, user]);

  // dark only on the website: a light mood (or "system") shows Monochrome; the choice itself is kept for the app
  const shown = webMood(pref);
  useEffect(() => {
    apply(shown);
  }, [shown]);

  const setMood = useCallback(
    (next: MoodPref) => {
      setPref(next); // instant
      remember(next);
      if (status === "authed") void ProfileService.updateMe({ mood: next }).catch(() => {}); // best-effort sync
    },
    [status],
  );

  const value = useMemo(() => ({ mood: pref, shown, setMood }), [pref, shown, setMood]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useMood() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useMood must be used inside <Providers>");
  return c;
}
