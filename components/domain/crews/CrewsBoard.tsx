"use client";

import { useState } from "react";
import { EventService } from "@/app/services/EventService";
import { useAuth } from "@/components/providers/AuthProvider";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { KliqueGridSkeleton } from "@/components/ui/Skeleton";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { formatDateShort } from "@/lib/format";
import { useApi, useDebounced, usePaged } from "@/lib/hooks/useApi";
import { FilterChip, FilterSearch, FilterSelect } from "@/components/domain/space/ListFilters";
import { useSteps } from "@/lib/hooks/useSteps";
import { softNavigate } from "@/lib/nav";
import type { CrewCardDTO, EventDTO } from "@/lib/types";
import { CrewService } from "@/app/services/CrewService";
import { useRealtimeEvent } from "@/components/providers/RealtimeProvider";
import { CrewResults, useEventCrews } from "./CrewSearch";
import { KliquePhotoCard, crewHref } from "./parts";
import { StartCrewModal } from "./StartCrewModal";
import { ScopeButton } from "@/components/domain/places/ScopeButton";
import { WORLD, scopeToString, type Scope } from "@/lib/places";

const KLIQUE_PAGE = 30;

/**
 * A community's (or group's) "Kliques" view: the community's own kliques ("who wants to…"), with Start a klique.
 * `eventId` (?e=…), from an event's page, opens that event's kliques.
 */
export function CrewsBoard({ slug, sub, eventId, community, onChanged }: { slug: string; sub: string | null; eventId: string | null; community: { slug: string; name: string; interest: string }; onChanged: () => void }) {
  const { requireAuth } = useAuth();
  const events = useApi(() => EventService.list({ community: slug, sub: sub ?? undefined, page: 1 }), [slug, sub], { key: `crew-events:${slug}:${sub ?? ""}` });
  // like the Kliques page: search, All · Joined · Has spots, when, and for an event or just meeting up
  const [show, setShow] = useState<"all" | "joined" | "open">("all");
  const [q, setQ] = useState("");
  const dq = useDebounced(q.trim(), 300);
  const [when, setWhen] = useState<"any" | "today" | "weekend" | "week">("any");
  const [forWhat, setFor] = useState<"any" | "event" | "meetup">("any");
  // where: anywhere (all of the community's kliques) until a place is picked
  const [place, setPlace] = useState<Scope>(WORLD);
  const where = place.level === "world" ? undefined : scopeToString(place);
  const fkey = `${dq}:${when}:${show === "open"}:${where ?? ""}`;
  const kliques = usePaged<CrewCardDTO>((page) => CrewService.list({ community: slug, limit: KLIQUE_PAGE, page, q: dq || undefined, when: when === "any" ? undefined : when, open: show === "open" || undefined, where }).then((r) => ({ ...r, data: { ...r.data, page } })), [slug, fkey], { key: `kliques:${slug}:${fkey}`, keepPrevious: true });
  useRealtimeEvent(() => void kliques.reload(), { filter: (e) => e.type === "crew" && !e.chat, debounceMs: 400 });
  const [starting, setStarting] = useState(false);
  const upcoming = (events.data?.items ?? []).filter((e) => !e.online && !e.isPast);
  const base = `/communities/${slug}?${sub ? `g=${sub}&` : ""}view=kliques`;
  const event = eventId ? upcoming.find((e) => e.id === eventId) : undefined;

  const list = kliques.items.filter((k) => (!sub || k.space?.sub === sub) && (show !== "joined" || !!k.viewer.standing) && (forWhat === "any" || (forWhat === "event" ? !!k.event : !k.event)));
  const filtered = !!dq || when !== "any" || forWhat !== "any" || show !== "all" || !!where;
  const steps = useSteps(list.length, kliques.hasMore, kliques.loadingMore, kliques.loadMore, `${slug}:${sub ?? ""}`);

  if (event) {
    return (
      <div className="space-y-5">
        <button type="button" onClick={() => softNavigate(base, { replace: true })} className="inline-flex items-center gap-1.5 text-sm text-ink-muted hover:text-ink">
          <Icon name="chevron-left" size={15} /> All kliques
        </button>
        <EventCrewList key={event.id} event={event} onChanged={onChanged} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-ink">Kliques</h2>
          <p className="text-sm text-ink-muted">Get people together: a movie, a match, a run, a night out.</p>
        </div>
        {!sub && (
          <Button size="sm" variant="primary" onClick={() => requireAuth() && setStarting(true)}>
            <Icon name="plus" size={14} /> Start a klique
          </Button>
        )}
      </div>

      <div role="tablist" aria-label="Filter kliques" className="flex flex-wrap items-center gap-2">
        <FilterSearch value={q} onChange={setQ} placeholder="Search these kliques" />
        {(["all", "joined", "open"] as const).map((s) => (
          <FilterChip key={s} label={s === "all" ? "All" : s === "joined" ? "Joined" : "Has spots"} on={show === s} onClick={() => setShow(s)} />
        ))}
        <ScopeButton variant="pill" value={place} onChange={setPlace} />
        <FilterSelect label="When" value={when} onChange={setWhen} options={[{ id: "any", label: "Any" }, { id: "today", label: "Today" }, { id: "weekend", label: "This weekend" }, { id: "week", label: "This week" }]} />
        <FilterSelect label="For" value={forWhat} onChange={setFor} options={[{ id: "any", label: "Any" }, { id: "event", label: "An event" }, { id: "meetup", label: "Just meeting up" }]} />
      </div>

      {kliques.loading && !kliques.items.length ? (
        <KliqueGridSkeleton count={4} />
      ) : kliques.error && !kliques.items.length ? (
        <ErrorState message={kliques.error} onRetry={kliques.reload} />
      ) : list.length ? (
        <>
          <ul className="grid gap-4" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))" }}>
            {list.slice(0, steps.shown).map((k) => (
              <li key={k.id}>
                <KliquePhotoCard crew={k} />
              </li>
            ))}
            {/* only a few: a tile to start another, so the row isn't one card and empty space (Dec 2026, the desktop polish) */}
            {!sub && !filtered && list.length < 4 && (
              <li>
                <button type="button" onClick={() => requireAuth() && setStarting(true)} className="flex h-full min-h-[280px] w-full flex-col items-center justify-center gap-2 rounded-card border border-dashed border-line p-6 text-center text-ink-muted transition hover:border-ink-muted hover:text-ink">
                  <span className="inline-flex size-11 items-center justify-center rounded-full bg-raised"><Icon name="plus" size={20} /></span>
                  <span className="text-[15px] font-semibold text-ink">Start a klique</span>
                  <span className="text-[13px]">A movie, a match, a run, a night out</span>
                </button>
              </li>
            )}
          </ul>
          {steps.canMore && (
            <div className="flex justify-center">
              <Button onClick={steps.more} loading={steps.waiting}>See more</Button>
            </div>
          )}
        </>
      ) : kliques.hasMore ? (
        <div className="flex justify-center">
          <Button onClick={() => void kliques.loadMore()} loading={kliques.loadingMore}>See more</Button>
        </div>
      ) : filtered ? (
        <EmptyState icon="users" title={show === "joined" && !dq && when === "any" && forWhat === "any" ? "You're not in any here yet" : "Nothing matches"}>
          Try other words or fewer filters.
        </EmptyState>
      ) : (
        <EmptyState icon="users" title="No kliques yet" action={!sub ? <Button variant="primary" onClick={() => requireAuth() && setStarting(true)}>Start a klique</Button> : undefined}>
          Start the first one. Pick a plan, add a picture, and people here can join you.
        </EmptyState>
      )}

      {starting && (
        <StartCrewModal
          community={community}
          open
          onClose={() => setStarting(false)}
          onCreated={(crew) => {
            setStarting(false);
            void kliques.reload();
            onChanged();
            softNavigate(crewHref(crew));
          }}
        />
      )}
    </div>
  );
}

function EventCrewList({ event, onChanged }: { event: EventDTO; onChanged: () => void }) {
  const { requireAuth } = useAuth();
  const crewsApi = useEventCrews(event.id);
  const { data, reload } = crewsApi;
  const [starting, setStarting] = useState(false);
  const start = () => requireAuth() && setStarting(true);

  return (
    <section aria-label={`Kliques for ${event.title}`} className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-card border border-line bg-surface p-3.5">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">{event.title}</p>
          <p className="truncate text-xs text-ink-muted">
            {formatDateShort(event.startsAt, event.timeZone)} · {event.venue}
          </p>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="ghost" href={`/events/${event.id}`}>
            Event details
          </Button>
          {data?.canStart && (
            <Button size="sm" variant="primary" onClick={start}>
              <Icon name="plus" size={14} /> Start a klique
            </Button>
          )}
        </div>
      </div>

      {/* outside the community (or group), or not signed in: say what it takes, before the list */}
      {data && !data.canJoin && !data.mine && data.startBlockedReason && data.total > 0 && (
        <p className="flex items-center gap-2 rounded-control border border-line bg-raised px-3.5 py-2.5 text-sm">
          <Icon name="lock" size={15} className="shrink-0 text-ink-muted" />
          {data.startBlockedReason}
        </p>
      )}
      <CrewResults
        crews={crewsApi}
        onStart={data?.canStart ? start : undefined}
        empty={
        <div className="rounded-card border border-dashed border-line p-6 text-center">
          <p className="text-sm font-medium">No kliques for this one yet</p>
          <p className="mx-auto mt-1 max-w-sm text-sm text-ink-muted">{data?.canStart ? "Start one from your area. Pick a public meetup spot, and people heading the same way can join you." : (data?.startBlockedReason ?? "")}</p>
          {data?.canStart && (
            <Button variant="primary" className="mt-3" onClick={start}>
              <Icon name="plus" size={15} /> Start a klique
            </Button>
          )}
        </div>
        }
      />
      <p className="text-xs text-ink-muted">
        Kliques disappear a day after the event. Meet in public places.
      </p>

      {starting && (
        <StartCrewModal
          event={event}
          open
          onClose={() => setStarting(false)}
          onCreated={(crew) => {
            setStarting(false);
            void reload();
            onChanged();
            softNavigate(crewHref(crew));
          }}
        />
      )}
    </section>
  );
}
