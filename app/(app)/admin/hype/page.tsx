"use client";

import { Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AdminHeader, Segmented } from "@/components/domain/admin/AdminParts";
import { AdminGate } from "@/components/domain/admin/AdminShell";
import { HypeDashboard, HypeSettings } from "@/components/domain/admin/HypeAdmin";

type View = "dashboard" | "settings";

const INTRO: Record<View, string> = {
  dashboard: "Hype bought (website, Apple, Google) and who bought it.",
  settings: "The Hype top-up packs and store fees.",
};

/** Admin → Hype: what was bought, and the packs on sale. */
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
          onChange={(next) => router.replace(`/admin/hype?view=${next}`, { scroll: false })}
          options={[
            { id: "dashboard", label: "Dashboard" },
            { id: "settings", label: "Settings" },
          ]}
        />
      </div>
      <AdminHeader title={view === "dashboard" ? "Hype" : "Hype settings"}>{INTRO[view]}</AdminHeader>
      {view === "dashboard" ? <HypeDashboard /> : <HypeSettings />}
    </>
  );
}

export default function AdminHypePage() {
  return (
    <AdminGate>
      <Suspense fallback={null}>
        <HypeAdminPage />
      </Suspense>
    </AdminGate>
  );
}
