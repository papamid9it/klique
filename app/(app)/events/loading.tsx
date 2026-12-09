import { PagePanel } from "@/components/layout/PagePanel";
import { EventsPageSkeleton, PanelRowsSkeleton } from "@/components/ui/Skeleton";

/** While Events is prepared: its left column (Discover, Going…), the title, filters and card grid. */
export default function Loading() {
  return (
    <>
      <PagePanel label="Events">
        <PanelRowsSkeleton rows={6} />
      </PagePanel>
      <EventsPageSkeleton />
    </>
  );
}
