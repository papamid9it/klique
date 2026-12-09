import { PagePanel } from "@/components/layout/PagePanel";
import { KliquesPageSkeleton, PanelRowsSkeleton } from "@/components/ui/Skeleton";

/** While Kliques is prepared: its filters on the left, the title, the tabs and photo cards. */
export default function Loading() {
  return (
    <>
      <PagePanel label="Kliques">
        <PanelRowsSkeleton rows={7} />
      </PagePanel>
      <KliquesPageSkeleton />
    </>
  );
}
