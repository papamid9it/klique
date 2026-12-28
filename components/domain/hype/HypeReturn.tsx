"use client";

import { useEffect } from "react";
import { errorMessage } from "@/app/ApiCore";
import { HypeService } from "@/app/services/HypeService";
import { useAuth } from "@/components/providers/AuthProvider";
import { useToast } from "@/components/providers/ToastProvider";

/**
 * Back from paying for Hype on a shop, cause or paid group page (`?hype_ref=` on the same page): check the payment,
 * say how it went and tidy the address. Settings → Hype handles its own returns.
 */
export function HypeReturn() {
  const { user } = useAuth();
  const toast = useToast();
  useEffect(() => {
    if (!user) return;
    const url = new URL(window.location.href);
    const ref = url.searchParams.get("hype_ref");
    if (!ref || (url.pathname === "/settings" && url.searchParams.get("tab") === "hype")) return;
    url.searchParams.delete("hype_ref");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    void (async () => {
      try {
        const r = await HypeService.verify(ref);
        if (!r.data.paid) return toast("Your payment hasn't come through yet. The Hype is added once it does.");
        toast(`${r.data.hype.toLocaleString("en-NG")} Hype added`, "success");
      } catch (e) {
        toast(errorMessage(e), "error");
      }
    })();
    // once, when signed in
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!user]);
  return null;
}
