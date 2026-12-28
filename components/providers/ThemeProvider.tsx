"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { ProfileService } from "@/app/services/ProfileService";
import { DEFAULT_PREF, isSchemePref, LEGACY_MOODS, SCHEME_STORAGE_KEY, STORED_MOOD_PREFS, toMoodPref, WEB_DEFAULT_MOOD, WEB_MOODS, webMood, type MoodId, type MoodPref, type SchemePref } from "@/lib/moods";
import { useAuth } from "./AuthProvider";

export const MOOD_STORAGE_KEY = "klique.mood";
// Monochrome and then Paper Mono were once saved for everyone as the default, chosen or not: a saved mood only counts
// with this marker (set when someone picks one, or when their account has one picked)
export const MOOD_PICKED_KEY = "klique.mood.picked";

/**
 * Runs in <head> before first paint, so nobody sees a flash of the wrong mood or side (light or dark). No
 * choice saved or "system" show Black & White; a mood taken out in Dec 2026 shows where it went.
 * (A plain string: no React, no bundle.)
 */
export const MOOD_BOOT_SCRIPT = `(function(){try{var m=localStorage.getItem("${MOOD_STORAGE_KEY}");if(m!=="system"&&!localStorage.getItem("${MOOD_PICKED_KEY}"))m=null;var old=${JSON.stringify(LEGACY_MOODS)};if(m&&old[m])m=old[m];var all=${JSON.stringify(WEB_MOODS.map((x) => x.id))};if(!m||all.indexOf(m)<0)m="${WEB_DEFAULT_MOOD}";document.documentElement.setAttribute("data-theme",m);var s=localStorage.getItem("${SCHEME_STORAGE_KEY}");if(s!=="light"&&s!=="dark")s=window.matchMedia&&window.matchMedia("(prefers-color-scheme: light)").matches?"light":"dark";document.documentElement.setAttribute("data-scheme",s)}catch(e){}})()`;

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
  /** light, dark, or "default" (follow the computer or phone) (Dec 2026) */
  scheme: SchemePref;
  setScheme: (s: SchemePref) => void;
}
const Ctx = createContext<ThemeCtx | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const { user, status } = useAuth();
  const [pref, setPref] = useState<MoodPref>(DEFAULT_PREF);
  // read from what the boot script already painted, so the first render doesn't flip a light page to dark for a moment
  const [scheme, setSchemeState] = useState<SchemePref>(() => {
    try {
      const s = typeof window === "undefined" ? null : localStorage.getItem(SCHEME_STORAGE_KEY);
      return isSchemePref(s) ? s : "default";
    } catch {
      return "default";
    }
  });
  // the device's own light or dark, for "default"
  const [deviceLight, setDeviceLight] = useState(() => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-color-scheme: light)").matches);
  useEffect(() => {
    try {
      const s = localStorage.getItem(SCHEME_STORAGE_KEY);
      if (isSchemePref(s)) setSchemeState(s);
    } catch {
      /* ignore */
    }
    const q = window.matchMedia?.("(prefers-color-scheme: light)");
    if (!q) return;
    setDeviceLight(q.matches);
    const on = (e: MediaQueryListEvent) => setDeviceLight(e.matches);
    q.addEventListener("change", on);
    return () => q.removeEventListener("change", on);
  }, []);
  const light = scheme === "default" ? deviceLight : scheme === "light";
  useEffect(() => {
    document.documentElement.setAttribute("data-scheme", light ? "light" : "dark");
    const colour = getComputedStyle(document.documentElement).getPropertyValue("--canvas").trim();
    if (colour) document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => meta.setAttribute("content", colour));
  }, [light]);
  const setScheme = useCallback((s: SchemePref) => {
    setSchemeState(s);
    try {
      localStorage.setItem(SCHEME_STORAGE_KEY, s);
    } catch {
      /* this visit only */
    }
  }, []);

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

  // "system" is Black & White; the side shown follows Light / Dark / Default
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

  const value = useMemo(() => ({ mood: pref, shown, setMood, scheme, setScheme }), [pref, shown, setMood, scheme, setScheme]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useMood() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useMood must be used inside <Providers>");
  return c;
}
