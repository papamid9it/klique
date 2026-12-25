"use client";

import { Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AdminHeader, Segmented } from "@/components/domain/admin/AdminParts";
import { AdminGate } from "@/components/domain/admin/AdminShell";
import { GiftsDashboard, GiftsSettings } from "@/components/domain/admin/GiftsAdmin";

type View = "dashboard" | "settings";

const INTRO: Record<View, string> = {
  dashboard: "Hype bought (website, Apple, Google) and who bought it.",
  settings: "The Hype top-up packs and store fees.",
};

/** Admin → Hype (awards were removed, Dec 2026; their data is kept). */
function HypeAdminPage() {
  const sp = useSearchParams();
  const router = useRouter();
  const view: View = sp.get("view") === "settings" ? "settings" : "dashboard";
  return (
    <>
      <div className="mb-5">
        <Segmented
          label="Hype"
          value={view}
          onChange={(next) => router.replace(`/admin/gifts?view=${next}`, { scroll: false })}
          options={[
            { id: "dashboard", label: "Dashboard" },
            { id: "settings", label: "Settings" },
          ]}
        />
      </div>
      <AdminHeader title={view === "dashboard" ? "Hype" : "Hype settings"}>{INTRO[view]}</AdminHeader>
      {view === "dashboard" ? <GiftsDashboard /> : <GiftsSettings />}
    </>
  );
}

export default function AdminGiftsPage() {
  return (
    <AdminGate>
      <Suspense fallback={null}>
        <HypeAdminPage />
      </Suspense>
    </AdminGate>
  );
}
