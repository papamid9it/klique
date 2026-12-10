"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { CommunityService } from "@/app/services/CommunityService";
import { useAuth } from "@/components/providers/AuthProvider";
import { useApi } from "@/lib/hooks/useApi";
import { useDataSaver } from "@/lib/hooks/useDataSaver";
import { prefetchInBackground } from "./prefetchCommunity";
import { usePlace } from "@/components/providers/PlaceProvider";
import { eventsPageAheadWeb } from "@/lib/instantWeb";

/**
 * Renders nothing. On every page of the app (not just inside a community), quietly gets the communities you're
 * likeliest to open ready in the background; see prefetchInBackground. Shares the "my communities" list with the
 * rail, so it costs no extra request.
 */
export function CommunityPreloader() {
  const { status, user } = useAuth();
  const authed = status === "authed";
  const { data } = useApi(authed ? () => CommunityService.mine() : null, [authed, user?.id], { key: "my-communities" });
  const pathname = usePathname();
  const activeSlug = /^\/communities\/([^/]+)/.exec(pathname)?.[1] ?? null;
  // data saver: nothing is fetched for communities you haven't opened
  const saver = useDataSaver().on;

  useEffect(() => {
    if (!data?.length || saver) return;
    const signal = { cancelled: false };
    prefetchInBackground(data, activeSlug, signal);
    return () => {
      signal.cancelled = true;
    };
  }, [data, activeSlug, saver]);
  // the Events page for your place, ready before it's opened (lib/instantWeb: at most every 5 minutes)
  const place = usePlace();
  useEffect(() => {
    if (authed && place.ready && !saver) eventsPageAheadWeb(place.where);
  }, [authed, place.ready, place.where, saver]);
  return null;
}
