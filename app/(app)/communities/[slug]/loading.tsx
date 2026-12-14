"use client";

import { useParams, useSearchParams } from "next/navigation";
import { CommunitySkeleton } from "@/components/ui/Skeleton";

/**
 * While a community's page is prepared: its own layout (channels and a chat), the same one it shows while loading data.
 * Chat, Posts, Events and Kliques in the sidebar already work (Dec 2026), so you can pick one before the main chat loads.
 */
export default function Loading() {
  const slug = useParams<{ slug: string }>()?.slug;
  const view = useSearchParams()?.get("view");
  return <CommunitySkeleton slug={slug} view={view} />;
}
