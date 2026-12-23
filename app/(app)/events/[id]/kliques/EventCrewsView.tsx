"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect } from "react";
import { EventService } from "@/app/services/EventService";
import { crewsHref } from "@/components/domain/crews/parts";
import { Button } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Skeleton";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { useApi } from "@/lib/hooks/useApi";

/**
 * /events/<id>/kliques, from older links: every event is in a community (Dec 2026), and its kliques are in that
 * community's Kliques view, opened on the event. This sends you there.
 */
export function EventCrewsView() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { data: event, error, status, reload } = useApi(() => EventService.get(id), [id], { key: `event:${id}` });
  const target = event ? crewsHref(event) : null;
  useEffect(() => {
    if (target) router.replace(target);
  }, [target, router]);
  if (status === 404 || status === 403 || status === 400) {
    return (
      <EmptyState icon="lock" title="Event not found" action={<Button href="/events">Browse events</Button>}>
        This event doesn&apos;t exist, or it&apos;s members-only.
      </EmptyState>
    );
  }
  if (error) return <ErrorState message={error} onRetry={reload} />;
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Skeleton className="h-8 w-1/2" />
      <Skeleton className="h-40 w-full" />
    </div>
  );
}
