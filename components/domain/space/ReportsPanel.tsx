"use client";

import Link from "next/link";
import { useState } from "react";
import ApiClient, { errorMessage } from "@/app/ApiCore";
import { useToast } from "@/components/providers/ToastProvider";
import { Button } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Skeleton";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { REPORT_REASONS } from "@/lib/constants";
import { relativeStamp } from "@/lib/format";
import { useApi, useNow } from "@/lib/hooks/useApi";
import type { CommunityReportDTO, Envelope } from "@/lib/types";

const api = new ApiClient();
type Page = { items: CommunityReportDTO[]; next: string | null };

/** what was reported, in a word */
const KIND: Record<string, string> = { channelMessage: "Chat message", crewMessage: "Klique message", feedPost: "Post", feedComment: "Post comment", topic: "Board post", event: "Event", klique: "Klique", live: "Live stream", subcommunity: "Group", shopItem: "Product", shopReview: "Product review", post: "Group update", message: "Message" };
const reasonOf = (id: string) => REPORT_REASONS.find((r) => r.id === id)?.label ?? id;

/**
 * Settings → Reports (Dec 2026, Jonah): what people reported inside this community, newest first, for its owner and
 * admins. Never who reported. Klique sees every one too and decides on it; here the people who run it can look and act
 * (remove it, time someone out) from the thing itself.
 */
export function ReportsPanel({ slug }: { slug: string }) {
  const toast = useToast();
  const now = useNow();
  const { data, loading, error, reload } = useApi(() => api.get<Envelope<Page>>(`/api/communities/${slug}/reports`), [slug]);
  const [more, setMore] = useState<CommunityReportDTO[]>([]);
  const [next, setNext] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  if (loading && !data) return <Skeleton className="h-60 w-full rounded-card" />;
  if (error || !data) return <ErrorState message={error} onRetry={reload} />;
  const items = [...data.items, ...more.filter((x) => !data.items.some((y) => y.id === x.id))];
  const cursor = next === undefined ? data.next : next;
  const loadMore = async () => {
    if (!cursor || busy) return;
    setBusy(true);
    try {
      const r = (await api.get<Envelope<Page>>(`/api/communities/${slug}/reports?before=${encodeURIComponent(cursor)}`)).data;
      setMore((m) => [...m, ...r.items]);
      setNext(r.next);
    } catch (e) {
      toast(errorMessage(e), "error");
    }
    setBusy(false);
  };
  if (!items.length) {
    return (
      <EmptyState icon="shield" title="No reports">
        When someone reports a message, post, comment, event or klique here, it shows here (never who reported it). Klique sees them too.
      </EmptyState>
    );
  }
  return (
    <div className="space-y-3">
      <p className="text-[13px] text-ink-muted">Reported here and not yet settled by Klique. You never see who reported. Open one to remove it or deal with whoever posted it.</p>
      <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface">
        {items.map((r) => (
          <li key={r.id} className="px-4 py-3">
            <p className="text-[12px] font-semibold text-ink-muted">
              {KIND[r.targetType] ?? "Reported"} · {reasonOf(r.reason)}
              {r.count > 1 ? ` · ${r.count} reports` : ""}
              {now ? ` · ${relativeStamp(r.createdAt, now)}` : ""}
            </p>
            <p className="mt-0.5 text-sm font-semibold">{r.target.title}</p>
            {r.target.body ? <p className="mt-0.5 line-clamp-3 text-sm text-ink-muted">{r.target.body}</p> : null}
            {r.target.author ? <p className="mt-1 text-[12.5px] text-ink-muted">By {r.target.author.displayName} (@{r.target.author.handle})</p> : null}
            {r.target.gone ? <p className="mt-1 text-[12.5px] font-semibold text-ink-muted">Already removed</p> : r.target.href ? <Link href={r.target.href} className="mt-1.5 inline-block text-[13px] font-semibold text-accent-text hover:underline">Open</Link> : null}
          </li>
        ))}
      </ul>
      {cursor ? (
        <Button onClick={() => void loadMore()} loading={busy}>
          See more
        </Button>
      ) : null}
    </div>
  );
}
