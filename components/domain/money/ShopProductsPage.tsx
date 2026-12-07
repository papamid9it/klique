"use client";

import Link from "next/link";
import { CommunityService } from "@/app/services/CommunityService";
import { Products } from "@/components/domain/money/Shop";
import { Icon } from "@/components/ui/Icon";
import { RowSkeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/States";
import { useApi } from "@/lib/hooks/useApi";

/**
 * All of a shop's products on their own page (Dec 2026): a back button to the shop's settings, search, the status
 * filter and a sort, more showing as you scroll down. For the shop's owner and admins.
 */
export function ShopProductsPage({ slug }: { slug: string }) {
  const { data, loading, error, reload } = useApi(() => CommunityService.shop(slug), [slug], { key: `shop:${slug}` });
  return (
    <div className="mx-auto w-full max-w-3xl space-y-4 p-4 lg:px-6">
      <div className="flex items-center gap-3">
        <Link href={`/communities/${slug}?settings=shop`} aria-label="Back" className="grid size-10 place-items-center rounded-full bg-raised hover:bg-line"><Icon name="chevron-left" size={18} /></Link>
        <h1 className="text-[22px] font-extrabold">Products</h1>
      </div>
      {loading && !data ? <RowSkeleton rows={4} /> : error || !data ? <ErrorState message={error} onRetry={reload} /> : data.canManage ? <Products full slug={slug} shop={data} reload={reload} /> : <ErrorState message="Only this shop's owner and admins can see this." onRetry={reload} />}
    </div>
  );
}
