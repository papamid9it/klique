"use client";

import { useEffect, useSyncExternalStore } from "react";
import { AdminService } from "@/app/services/AdminService";
import { useAuth } from "@/components/providers/AuthProvider";

// one count for every badge on the page (the account bar, the account menu), asked at most once a minute
let total = 0;
let askedAt = 0;
let asking = false;
const listeners = new Set<() => void>();
const subscribe = (f: () => void) => (listeners.add(f), () => void listeners.delete(f));

async function ask(force = false) {
  if (asking || (!force && Date.now() - askedAt < 60_000)) return;
  asking = true;
  try {
    const res = await AdminService.summary(false);
    total = res.data.total ?? 0;
    askedAt = Date.now();
    listeners.forEach((f) => f());
  } catch {
    /* not an admin any more, or offline: keep the last count */
  } finally {
    asking = false;
  }
}

/**
 * Site admins only (Dec 2026): how many things wait in the admin console (open reports, events to check, ads to
 * review or refund, payouts, verification). Looked at when the page opens, when you come back to the tab, and every
 * few minutes. Everyone else gets 0 and nothing is asked.
 */
export function useAdminAlerts(): number {
  const { user } = useAuth();
  const admin = !!user?.isAdmin;
  const n = useSyncExternalStore(subscribe, () => total, () => 0);
  useEffect(() => {
    if (!admin) return;
    void ask();
    const onFocus = () => document.visibilityState === "visible" && void ask();
    document.addEventListener("visibilitychange", onFocus);
    window.addEventListener("focus", onFocus);
    const id = window.setInterval(() => void ask(true), 3 * 60_000);
    return () => {
      document.removeEventListener("visibilitychange", onFocus);
      window.removeEventListener("focus", onFocus);
      window.clearInterval(id);
    };
  }, [admin]);
  return admin ? n : 0;
}

/** after acting in the console: the badge follows straight away */
export function setAdminAlerts(n: number) {
  total = n;
  askedAt = Date.now();
  listeners.forEach((f) => f());
}
