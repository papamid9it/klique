"use client";

import { useEffect, useState } from "react";
import { MoreOnScroll } from "@/components/ui/MoreOnScroll";
import type { MembershipRequestDTO } from "@/lib/types";
import { errorMessage } from "@/app/ApiCore";
import { SpaceService } from "@/app/services/SpaceService";
import { PersonRow } from "@/components/domain/PersonRow";
import { useToast } from "@/components/providers/ToastProvider";
import { Button } from "@/components/ui/Button";
import { RowSkeleton } from "@/components/ui/Skeleton";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { useApi } from "@/lib/hooks/useApi";
import { useRealtimeEvent } from "@/components/providers/RealtimeProvider";
import { EntryAnswers } from "./EntryQuestions";

/** requests loaded at a time */
const PAGE = 30;

/** Pending join requests for a private community. */
export function RequestsPanel({ slug, onDecided }: { slug: string; onDecided?: () => void }) {
  const toast = useToast();
  const { data: first, loading, error, reload } = useApi(() => SpaceService.requests(slug, { limit: PAGE }), [slug]);
  // the next ones as the bottom comes into view (MoreOnScroll)
  const [later, setLater] = useState<MembershipRequestDTO[]>([]);
  const [gone, setGone] = useState<Set<string>>(new Set());
  const [end, setEnd] = useState(false);
  const [more, setMore] = useState(false);
  useEffect(() => (setLater([]), setEnd(false)), [first]);
  const data = first ? [...first, ...later] : null;
  // the next page starts after the last one loaded, decided or not
  const loadMore = async () => {
    const last = data?.[data.length - 1];
    if (!last || more) return;
    setMore(true);
    try {
      const r = (await SpaceService.requests(slug, { after: last.createdAt, limit: PAGE })).data;
      setLater((x) => [...x, ...r.filter((p) => !x.some((y) => y.id === p.id))]);
      if (r.length < PAGE) setEnd(true);
    } catch (e) {
      toast(errorMessage(e), "error");
    }
    setMore(false);
  };
  // a new request arrives while you're looking: it appears
  useRealtimeEvent(() => void reload(), { filter: (e) => e.type === "notify" && e.category === "admin", debounceMs: 400 });
  const [busy, setBusy] = useState<string | null>(null);

  async function decide(id: string, action: "approve" | "reject") {
    setBusy(id);
    try {
      await SpaceService.decideRequest(slug, id, action);
      // gone from the list where it is (the pages loaded after it stay)
      setGone((g) => new Set(g).add(id));
      toast(action === "approve" ? "Request approved" : "Request declined", "success");
      onDecided?.();
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setBusy(null);
    }
  }

  if (loading) return <RowSkeleton rows={2} />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  const pending = (data ?? []).filter((r) => r.status === "pending" && !gone.has(r.id));
  if (!pending.length) {
    return (
      <EmptyState icon="users" title="No pending requests" compact>
        When someone asks to join, they&apos;ll show up here.
      </EmptyState>
    );
  }
  return (
    <ul className="space-y-2">
      {pending.map((r) => (
        <li key={r.id} className="space-y-2">
          <PersonRow
            user={r.user}
            action={
              <div className="flex gap-1.5">
                <Button size="sm" variant="primary" loading={busy === r.id} onClick={() => decide(r.id, "approve")} aria-label={`Approve ${r.user.displayName}`}>
                  Approve
                </Button>
                <Button size="sm" disabled={busy === r.id} onClick={() => decide(r.id, "reject")} aria-label={`Decline ${r.user.displayName}`}>
                  Decline
                </Button>
              </div>
            }
          />
          {/* coming back after leaving ("Leavers need an invite") */}
          {r.leftAt ? <p className="text-[13px] font-semibold text-ink-muted">Left on {new Date(r.leftAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })} · asking to come back</p> : null}
          {r.message && <p className="rounded-control bg-raised px-3.5 py-2 text-[13px] text-ink-muted">&ldquo;{r.message}&rdquo;</p>}
          <EntryAnswers answers={r.answers} />
        </li>
      ))}
      <li><MoreOnScroll hasMore={!!first && first.length >= PAGE && !end} loading={more} count={data?.length ?? 0} onLoad={loadMore} /></li>
    </ul>
  );
}
