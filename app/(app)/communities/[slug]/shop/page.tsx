"use client";

import { Suspense, use } from "react";
import { ShopPage } from "@/components/domain/money/Shop";

/** A community's Shop: its items, and Message / WhatsApp / Call the seller (nothing is paid on Klique). ?item= opens one. */
export default function CommunityShopPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  return (
    <Suspense>
      <ShopPage slug={slug} />
    </Suspense>
  );
}
