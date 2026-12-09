"use client";

import { usePathname } from "next/navigation";
import { PagePanel, hasPagePanel } from "@/components/layout/PagePanel";
import { CommunitiesPageSkeleton, HomeSkeleton, ListRowsSkeleton, PageHeadSkeleton, PanelRowsSkeleton } from "@/components/ui/Skeleton";

/**
 * Shows at once while a page loads, so nothing ever looks frozen. The menus around it stay in place. Shaped like the
 * page that's coming (Dec 2026, the desktop polish): Home's poster and cards, Communities' card grid, else an
 * app-sized title and a list. Events, Kliques, Notifications, a community and a conversation have their own file.
 */
export default function Loading() {
  const path = usePathname().replace(/\/$/, "") || "/";
  const panel = hasPagePanel(path) && (
    <PagePanel label="Loading">
      <PanelRowsSkeleton rows={5} />
    </PagePanel>
  );
  if (path === "/") return <HomeSkeleton />;
  if (path === "/communities") {
    return (
      <>
        {panel}
        <CommunitiesPageSkeleton />
      </>
    );
  }
  return (
    <>
      {panel}
      <div role="status" aria-label="Loading" className="mx-auto w-full max-w-3xl">
        <PageHeadSkeleton action={false} />
        <ListRowsSkeleton rows={6} />
      </div>
    </>
  );
}
