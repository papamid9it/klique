import { PagePanel } from "@/components/layout/PagePanel";
import { ListRowsSkeleton, PageHeadSkeleton, PanelRowsSkeleton, Skeleton } from "@/components/ui/Skeleton";

/** While Notifications is prepared: the filters on the left, the title and the list (as wide as the real one). */
export default function Loading() {
  return (
    <>
      <PagePanel label="Notifications">
        <PanelRowsSkeleton rows={6} />
      </PagePanel>
      <div className="mx-auto grid max-w-[1240px] gap-8 xl:grid-cols-[minmax(0,880px)_19rem]" role="status" aria-label="Loading">
        <div className="min-w-0">
          <PageHeadSkeleton line={false} />
          <Skeleton className="mb-2 h-3 w-16 rounded-[5px]" />
          <ListRowsSkeleton rows={7} />
        </div>
      </div>
    </>
  );
}
