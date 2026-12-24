"use client";

import { useAppEvent } from "@/lib/appEvents";
import { useCategories } from "@/lib/hooks/useCategories";
import { useState } from "react";
import { CommunityService } from "@/app/services/CommunityService";
import { CommunityCard } from "@/components/domain/CommunityCard";
import { Button } from "@/components/ui/Button";
import { MoreOnScroll } from "@/components/ui/MoreOnScroll";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { CardGridSkeleton } from "@/components/ui/Skeleton";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { isInterestId, type InterestId } from "@/lib/constants";
import { ScopeButton } from "@/components/domain/places/ScopeButton";
import { usePlace } from "@/components/providers/PlaceProvider";
import { useDebounced, usePaged } from "@/lib/hooks/useApi";
import type { CommunityCardDTO } from "@/lib/types";

export function CommunitiesBrowser({ initialInterest, scope = "discover" }: { initialInterest?: InterestId; scope?: "discover" | "joined" }) {
  const categories = useCategories();
  const { where, ready, picked } = usePlace();
  const [interest, setInterest] = useState<InterestId | "">(initialInterest ?? "");
  // Follow the sidebar's ?interest= links without remounting (a remount blanks the grid and flickers).
  const [seenInitial, setSeenInitial] = useState(initialInterest);
  if (initialInterest !== seenInitial) {
    setSeenInitial(initialInterest);
    setInterest(initialInterest ?? "");
  }
  const [q, setQ] = useState("");
  const dq = useDebounced(q);

  const { items, loading, loadingMore, error, hasMore, loadMore, reload } = usePaged<CommunityCardDTO>(
    (page) => CommunityService.list({ where: scope === "joined" ? undefined : where, ...(picked && scope !== "joined" ? { only: "1" as const } : {}), interest: interest || undefined, q: dq || undefined, scope, page }),
    [where, picked, interest, dq, scope],
    { keepPrevious: true, key: `communities:${scope}:${where}:${interest}:${dq}`, wait: !ready },
  );
  // joined, left or made one (here or in another screen): the list follows at once
  useAppEvent("membership", () => void reload());
  const filtered = !!(interest || q);
  const [kindsOpen, setKindsOpen] = useState(false);

  return (
    <div>
      <div role="search" aria-label="Filter communities" className="mb-6 space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <label className="relative min-w-56 flex-1">
            <span className="sr-only">Search communities</span>
            <Icon name="search" size={16} className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-ink-muted" />
            <input type="search" maxLength={80} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or neighbourhood" className="h-12 w-full rounded-full border border-line bg-surface pr-4 pl-11 text-[15px] text-ink placeholder:text-ink-muted/70 focus:border-accent-text focus:outline-none" />
          </label>
          <div className="w-full sm:w-72">
            <ScopeButton />
          </div>
        </div>
        {/* phones: one button for the kind, the choices open in a panel */}
        <button type="button" onClick={() => setKindsOpen(true)} className="inline-flex h-10 items-center gap-2 rounded-full border border-line bg-surface px-4 text-sm font-semibold sm:hidden">
          <Icon name="sliders" size={15} />
          {interest ? `${categories.find((i) => i.id === interest)?.glyph ?? ""} ${categories.find((i) => i.id === interest)?.short ?? "Kind"}` : "All kinds"}
          <Icon name="chevron-down" size={14} className="text-ink-muted" />
        </button>
        <Modal open={kindsOpen} onClose={() => setKindsOpen(false)} title="What kind of community?">
          <div className="flex flex-wrap gap-2">
            {[{ id: "", name: "All", glyph: "" }, ...categories].map((i) => {
              const on = interest === i.id;
              return (
                <button key={i.id || "all"} type="button" aria-pressed={on} onClick={() => { setInterest(isInterestId(i.id) ? i.id : ""); setKindsOpen(false); }} className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-[13px] font-semibold transition ${on ? "border-transparent bg-accent text-accent-ink" : "border-line bg-surface text-ink-muted hover:text-ink"}`}>
                  {i.glyph && <span aria-hidden="true">{i.glyph}</span>}
                  {"short" in i ? i.short : i.name}
                </button>
              );
            })}
          </div>
        </Modal>
        <div className="hidden flex-wrap gap-2 sm:flex" role="group" aria-label="Interest">
          {[{ id: "", name: "All", glyph: "" }, ...categories].map((i) => {
            const on = interest === i.id;
            return (
              <button key={i.id || "all"} type="button" aria-pressed={on} onClick={() => setInterest(isInterestId(i.id) ? i.id : "")} className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-[13px] font-semibold transition ${on ? "border-transparent bg-accent text-accent-ink" : "border-line bg-surface text-ink-muted hover:border-ink-muted/50 hover:text-ink"}`}>
                {i.glyph && <span aria-hidden="true">{i.glyph}</span>}
                {"short" in i ? i.short : i.name}
              </button>
            );
          })}
        </div>
      </div>
      {loading && items.length === 0 ? (
        <CardGridSkeleton min={280} gap="gap-5" />
      ) : error ? (
        <ErrorState message={error} onRetry={reload} />
      ) : items.length === 0 ? (
        <EmptyState icon="users" title={filtered ? "No communities match" : "No communities yet"} action={<Button href="/communities/new" variant="primary">Start one</Button>}>
          {filtered ? "Try another city or interest, or start the scene yourself." : "Your people are out there — give them a place to find you."}
        </EmptyState>
      ) : (
        <>
          <div aria-busy={loading} style={{ gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 280px), 1fr))" }} className={`grid gap-5 transition-opacity duration-200 ${loading ? "opacity-60" : "opacity-100"}`}>
            {items.map((c) => (
              <CommunityCard key={c.id} community={c} tag={c.interest ? undefined : undefined} />
            ))}
          </div>
          <MoreOnScroll hasMore={hasMore} loading={loadingMore} count={items.length} onLoad={loadMore} className="mt-3" />
        </>
      )}
    </div>
  );
}
