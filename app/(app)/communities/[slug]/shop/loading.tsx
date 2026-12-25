import { ShopSkeleton } from "@/components/ui/Skeleton";

/** While the shop's page is prepared: the slim top bar and the shop's own shape, not the community's layout. */
export default function Loading() {
  return (
    <div className="min-h-dvh bg-canvas">
      <div className="h-14 border-b border-line" />
      <div className="mx-auto max-w-[1280px]">
        <ShopSkeleton />
      </div>
    </div>
  );
}
