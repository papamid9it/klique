"use client";

import { AdminHeader } from "@/components/domain/admin/AdminParts";
import { AdminGate } from "@/components/domain/admin/AdminShell";
import { PlansAdmin } from "@/components/domain/admin/PlansAdmin";
import { FxAdmin } from "@/components/domain/admin/FxAdmin";
import Link from "next/link";
import { Panel } from "@/components/domain/admin/AdminParts";

/** Admin → Plans: Lite and Pro prices, every plan's limits, and free days for someone. */
export default function AdminPlansPage() {
  return (
    <AdminGate>
      <AdminHeader title="Plans">Free, Lite and Pro: what the paid plans cost a month, and what each plan allows. Paid through Flutterwave: naira in Nigeria, US dollars everywhere else (Dollar prices below).</AdminHeader>
      <PlansAdmin />
      <FxAdmin />
      {/* the Shop has its own section now (Dec 2026) */}
      <Panel title="Shop">
        <p className="p-4 text-[14px] text-ink-muted">Shop looks, part prices and each plan&apos;s room for digital files are in <Link href="/admin/shop" className="font-semibold text-ink underline">Admin → Shop</Link>.</p>
      </Panel>
    </AdminGate>
  );
}
