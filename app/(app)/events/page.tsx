import type { Metadata } from "next";
import { Suspense } from "react";
import { EventsExplorer } from "@/components/domain/events/EventsExplorer";
import { EventsPageSkeleton } from "@/components/ui/Skeleton";

export const metadata: Metadata = { title: "Events", description: "Real-life events near you and around the world. Find something on and go with people on klique." };

export default function EventsPage() {
  return (
    <Suspense
      fallback={<EventsPageSkeleton />}
    >
      <EventsExplorer />
    </Suspense>
  );
}
