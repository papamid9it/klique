import { ShopProductsPage } from "@/components/domain/money/ShopProductsPage";

/** All of a shop's products, for its owner and admins: "See all" from the shop's dashboard (Dec 2026). */
export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <ShopProductsPage slug={slug} />;
}
