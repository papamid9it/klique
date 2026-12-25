"use client";

import { AdminHeader } from "@/components/domain/admin/AdminParts";
import { AdminGate } from "@/components/domain/admin/AdminShell";
import { LooksAdmin } from "@/components/domain/admin/LooksAdmin";
import { ShopNeedsPro } from "@/components/domain/money/Shop";

/**
 * Admin → Shop (Dec 2026, its own section, out of Plans): the shop looks (each one's name, price and place in the
 * store, and the communities that have it), the price of a single part, and each plan's room for digital files.
 */
export default function AdminShopPage() {
  return (
    <AdminGate>
      <AdminHeader title="Shop">Community shops: the looks in the store and who has them, what a single part costs, and how much room each plan gives for digital files. A shop that has a look keeps it for good.</AdminHeader>
      <div className="space-y-6">
        <LooksAdmin />
        <ShopNeedsPro />
      </div>
    </AdminGate>
  );
}
