import type { Metadata } from "next";
import { cacheLife } from "next/cache";
import { DynamicMarker } from "@/components/layout/DynamicMarker";
import { ogMetadata } from "@/lib/share-metadata";
import { productOg, shopOg } from "@/server/services/og.service";
import { ShopScreen } from "./ShopScreen";

const ID = /^[a-f0-9]{24}$/;

/** the shop or one of its products (?item=…): in the shop's look; a private one's is the plain card */
async function shopPreview(slug: string, item: string | null) {
  "use cache";
  cacheLife("minutes");
  return ogMetadata(item ? await productOg(item) : await shopOg(slug));
}

export async function generateMetadata({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }): Promise<Metadata> {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  return shopPreview(slug, typeof sp.item === "string" && ID.test(sp.item) ? sp.item : null);
}

/** A community's shop, full screen (Dec 2026). Old /communities/<slug>?view=shop links come here too. */
export default function CommunityShopPage() {
  return (
    <>
      <ShopScreen />
      <DynamicMarker />
    </>
  );
}
