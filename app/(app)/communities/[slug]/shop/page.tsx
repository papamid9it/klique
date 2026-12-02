import { redirect } from "next/navigation";

/** The Shop lives inside the community's workspace now (Dec 2026), so its panel stays beside it; old links still work. */
export default async function CommunityShopPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ item?: string }> }) {
  const { slug } = await params;
  const { item } = await searchParams;
  redirect(`/communities/${encodeURIComponent(slug)}?view=shop${item ? `&item=${encodeURIComponent(item)}` : ""}`);
}
