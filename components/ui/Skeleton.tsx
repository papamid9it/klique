import { cx } from "./cx";
import { ChatBgLayer } from "./ChatBgLayer";
import Link from "next/link";
import { Icon } from "./Icon";

export function Skeleton({ className, style }: { className?: string; style?: React.CSSProperties }) {
  return <div aria-hidden="true" className={cx("skeleton", className)} style={style} />;
}

/** Shaped like EventCard: a 16:9 cover, the kind, the title, when and where, then going and the buttons. */
export function EventCardSkeleton() {
  return (
    <div className="flex flex-col overflow-hidden rounded-card border border-line bg-surface" aria-hidden="true">
      <Skeleton className="aspect-[16/9] w-full rounded-none" />
      <div className="flex flex-1 flex-col p-4">
        <Skeleton className="h-3 w-2/5 rounded-[5px]" />
        <Skeleton className="mt-2.5 h-[18px] w-4/5 rounded-[6px]" />
        <Skeleton className="mt-3 h-3 w-3/5 rounded-[5px] opacity-70" />
        <Skeleton className="mt-2 h-3 w-2/3 rounded-[5px] opacity-70" />
        <div className="mt-4 flex items-center justify-between border-t border-line pt-3.5">
          <Skeleton className="h-3 w-16 rounded-[5px]" />
          <div className="flex gap-1.5">
            <Skeleton className="size-8 rounded-full" />
            <Skeleton className="h-8 w-20 rounded-full" />
          </div>
        </div>
      </div>
    </div>
  );
}

/** Shaped like KliquePhotoCard: a 4:5 photo with rounded corners. */
export function KliqueCardSkeleton() {
  return <Skeleton className="aspect-[4/5] w-full rounded-[20px]" />;
}

/** The card grids' columns (Dec 2026, the desktop polish): as many as fit, 4–5 across on a wide screen. */
export const gridCols = (min: number) => ({ gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${min}px), 1fr))` });

/** Kliques as photo cards, in the same grid as the real ones. */
export function KliqueGridSkeleton({ count = 10 }: { count?: number }) {
  return (
    <div className="kq-delay-in grid gap-4" style={gridCols(240)} role="status" aria-label="Loading">
      {Array.from({ length: count }, (_, i) => (
        <KliqueCardSkeleton key={i} />
      ))}
    </div>
  );
}

export function RowSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-3" role="status" aria-label="Loading">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-3 rounded-card border border-line bg-surface p-3">
          <Skeleton className="size-11 shrink-0 rounded-full" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-3 w-3/4" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** Cards in the real grid: `min` is the narrowest card (events 260, communities 280). */
export function CardGridSkeleton({ count = 8, min = 260, gap = "gap-4" }: { count?: number; min?: number; gap?: string }) {
  return (
    <div className={cx("kq-delay-in grid", gap)} style={gridCols(min)} role="status" aria-label="Loading">
      {Array.from({ length: count }).map((_, i) => (
        <EventCardSkeleton key={i} />
      ))}
    </div>
  );
}

/* Page-shaped placeholders: each mirrors the real layout it stands in for, so nothing jumps when it arrives. */

/** a line of text: varied widths read as text instead of a stack of bars */
const Line = ({ className }: { className?: string }) => <Skeleton className={cx("h-3 rounded-[5px]", className)} />;
const widths = ["w-3/5", "w-2/5", "w-4/5", "w-1/2", "w-2/3", "w-1/3"];

/** A chat: a header (who or which channel), messages (picture, name, a line or two) and the message box. */
const BUBBLES = [
  { mine: false, w: 210, h: 40 },
  { mine: false, w: 280, h: 62 },
  { mine: true, w: 170, h: 40 },
  { mine: false, w: 140, h: 40 },
  { mine: true, w: 250, h: 62 },
  { mine: true, w: 130, h: 40 },
  { mine: false, w: 230, h: 40 },
];

/** `room`: a community's chat (the slim 48px header with the room's square picture and its icons), else a conversation's. */
export function ChatSkeleton({ header = true, rows = 6, room }: { header?: boolean; rows?: number; room?: boolean }) {
  return (
    <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col" role="status" aria-label="Loading chat">
      {header && (
        <div className={cx("flex shrink-0 items-center gap-3 border-b border-line", room ? "min-h-12 px-3 sm:px-4" : "min-h-14 px-3 sm:px-5")}>
          <Skeleton className={cx("shrink-0", room ? "size-9 rounded-[12px]" : "size-10 rounded-full")} />
          <div className="min-w-0 flex-1 space-y-1.5">
            <Line className="w-32" />
            <Line className="h-2.5 w-24 opacity-70" />
          </div>
          {room ? (
            <span className="hidden items-center gap-2 sm:flex">
              <Skeleton className="size-8 rounded-full" />
              <Skeleton className="size-8 rounded-full" />
              <Skeleton className="size-8 rounded-full" />
              <Skeleton className="h-8 w-44 rounded-full" />
            </span>
          ) : (
            <span className="flex items-center gap-2">
              <Skeleton className="size-9 rounded-full" />
              <Skeleton className="hidden size-9 rounded-full xl:block" />
            </span>
          )}
        </div>
      )}
      {/* the Bubbles chats (Dec 2026): others grey on the left (a face and name on the first of a run), yours lime on the right */}
      <div className="relative isolate flex min-h-0 flex-1 flex-col justify-end gap-1.5 overflow-hidden px-4 py-5 sm:px-6 kq-delay-kids">
        {/* your chat background, if you set one (the shapes pulse on top of it) */}
        <ChatBgLayer />
        {BUBBLES.slice(0, Math.max(rows, 4)).map((b, i, all) => {
          const first = i === 0 || all[i - 1].mine !== b.mine;
          const last = i === all.length - 1 || all[i + 1].mine !== b.mine;
          return (
            <div key={i} className={`flex items-start gap-2 ${b.mine ? "justify-end" : "justify-start"} ${first && i ? "mt-3" : ""}`}>
              {!b.mine && <div className="w-[30px] shrink-0">{first && <Skeleton className="size-[30px] rounded-full" />}</div>}
              <div className={`flex flex-col gap-1 ${b.mine ? "items-end" : "items-start"}`}>
                {!b.mine && first && <Line className="w-24" />}
                {b.mine ? (
                  <div className={`rounded-[20px] bg-accent/25 ${last ? "rounded-br-md" : ""}`} style={{ width: b.w, height: b.h }} />
                ) : (
                  <Skeleton className={`rounded-[20px] ${last ? "rounded-bl-md" : ""}`} style={{ width: b.w, height: b.h }} />
                )}
              </div>
            </div>
          );
        })}
      </div>
      <div className="shrink-0 px-4 pb-3 sm:px-6">
        <Skeleton className="h-14 w-full rounded-card" />
      </div>
    </div>
  );
}

/** A community's channel list: its name, the sections, then a category or two of channels. */
export function ChannelListSkeleton({ slug }: { /** known: Chat, Posts, Events and Kliques work already (Dec 2026) */ slug?: string }) {
  return (
    <div aria-hidden={slug ? undefined : true}>
      {/* the name at the top */}
      <div className="space-y-2.5 border-b border-line px-5 py-4">
        <Line className="h-2.5 w-24 opacity-70" />
        <Line className="h-5 w-36" />
      </div>
      <div className="space-y-5 p-2">
        {/* Chat, Posts, Events, Kliques: real and clickable while the rest loads (its area below shows the shapes) */}
        {slug ? (
          <nav aria-label="Community" className="space-y-0.5">
            {([["", "hash", "Chat"], ["posts", "image", "Posts"], ["events", "calendar", "Events"], ["kliques", "pin", "Kliques"]] as const).map(([view, icon, label]) => (
              <Link key={label} href={`/communities/${slug}${view ? `?view=${view}` : ""}`} scroll={false} className="flex h-[33px] items-center gap-2.5 rounded-control px-2.5 text-[15px] font-medium text-ink-muted hover:bg-raised/60 hover:text-ink">
                <Icon name={icon} size={16} className="shrink-0" />
                {label}
              </Link>
            ))}
          </nav>
        ) : (
          <div className="space-y-0.5">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="flex h-[33px] items-center gap-2.5 px-2.5">
                <Skeleton className="size-4 shrink-0 rounded-[5px]" />
                <Line className={widths[i]} />
              </div>
            ))}
          </div>
        )}
        {[3, 3, 2].map((n, g) => (
          <div key={g} className="space-y-0.5">
            <Line className="mx-2 mb-2 h-2.5 w-20 opacity-70" />
            {Array.from({ length: n }, (_, i) => (
              <div key={i} className="flex h-[33px] items-center gap-2.5 px-2.5">
                <Skeleton className="size-4 shrink-0 rounded-[5px]" />
                <Line className={widths[(i + g + 1) % widths.length]} />
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

/** A conversation list: avatar, name and last message per row. */
export function ConversationListSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="space-y-1 p-2" aria-hidden="true">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3 rounded-control px-2 py-2">
          <Skeleton className="size-9 shrink-0 rounded-full" />
          <div className="min-w-0 flex-1 space-y-1.5">
            <Line className="w-24" />
            <Line className={cx("h-2.5 opacity-70", widths[(i + 1) % widths.length])} />
          </div>
        </div>
      ))}
    </div>
  );
}

/** An event page: the cover, then the details beside the going-or-not card. */
export function EventPageSkeleton() {
  // the event page's layout: Back, the flyer on the left, details and the Going / tickets box on the right
  return (
    <div role="status" aria-label="Loading event">
      <Skeleton className="mb-4 h-9 w-24 rounded-control" />
      <div className="grid gap-8 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] lg:items-start">
        <Skeleton className="aspect-[4/5] w-full rounded-card" />
        <div className="min-w-0 space-y-6">
          <div className="space-y-3">
            <Skeleton className="h-6 w-32 rounded-control" />
            <div className="space-y-2.5">
              <Skeleton className="h-8 w-4/5 rounded-[8px]" />
              <Skeleton className="h-8 w-1/2 rounded-[8px]" />
            </div>
          </div>
          <div className="space-y-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex gap-3">
                <Skeleton className="size-5 shrink-0 rounded-[6px]" />
                <div className="flex-1 space-y-1.5">
                  <Line className={widths[i]} />
                  <Line className={cx("h-2.5 opacity-70", widths[i + 2])} />
                </div>
              </div>
            ))}
          </div>
          <div className="max-w-md space-y-3 rounded-card border border-line bg-surface p-4">
            <Skeleton className="h-11 w-full rounded-control" />
            <Skeleton className="h-11 w-full rounded-control opacity-70" />
            <Skeleton className="h-11 w-full rounded-control opacity-50" />
          </div>
          <div className="space-y-2.5">
            <Line className="h-4 w-20" />
            <Line className="w-full" />
            <Line className="w-11/12" />
            <Line className="w-3/5" />
          </div>
        </div>
      </div>
    </div>
  );
}

/** The full profile: the person's side (banner, picture, name, about) and their tabs and list. */
export function ProfileSkeleton() {
  return (
    <div className="flex h-full flex-col md:min-h-[34rem] md:flex-row" role="status" aria-label="Loading profile">
      <div className="shrink-0 border-b border-line md:w-[22rem] md:border-r md:border-b-0">
        <Skeleton className="h-32 rounded-none" />
        <div className="px-5 pb-5">
          {/* the same boxes as the real profile (picture 104, name text-2xl, @username, the counts, the buttons), so
              nothing moves when it arrives */}
          <span className="relative -mt-14 inline-block rounded-full">
            <Skeleton className="size-[104px] rounded-full" />
          </span>
          <div className="mt-2 flex h-8 items-center"><Skeleton className="h-6 w-44 rounded-[8px]" /></div>
          <div className="mt-0.5 flex h-5 items-center"><Line className="w-24 opacity-70" /></div>
          <div className="mt-2 flex gap-5">
            <Skeleton className="h-[37px] w-14 rounded-[8px]" />
            <Skeleton className="h-[37px] w-16 rounded-[8px]" />
          </div>
          <Skeleton className="mt-4 h-9 w-full rounded-full" />
          <div className="mt-5 space-y-2.5 rounded-card border border-line p-4">
            <Line className="h-2.5 w-16 opacity-70" />
            <Line className="w-full" />
            <Line className="w-3/4" />
          </div>
        </div>
      </div>
      <div className="min-w-0 flex-1 p-5">
        <div className="flex gap-5 border-b border-line pb-3">
          {["w-14", "w-24", "w-16"].map((w) => (
            <Line key={w} className={w} />
          ))}
        </div>
        <div className="mt-4 space-y-3">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex items-center gap-3 rounded-card border border-line p-3">
              <Skeleton className="size-11 shrink-0 rounded-[10px]" />
              <div className="flex-1 space-y-1.5">
                <Line className={widths[i]} />
                <Line className={cx("h-2.5 opacity-70", widths[i + 1])} />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * A community while it loads, shaped like the page it opens on (Dec 2026, the desktop polish): the channel list, the slim
 * 48px header, then a room's chat (with its right panel unless they hid it), Posts as a centred column, or Kliques /
 * Events as card grids beside About. Its route's loading screen uses it too (a room, the usual way in).
 */
export function CommunitySkeleton({ view, panel = true, slug }: { view?: string | null; panel?: boolean; slug?: string }) {
  const grid = view === "kliques" || view === "events" || view === "members";
  const slimHeader = (
    <div className="flex min-h-12 shrink-0 items-center gap-2.5 border-b border-line px-3 sm:px-4" aria-hidden="true">
      <Skeleton className="size-[18px] rounded-[5px]" />
      <Line className="w-28" />
      <Skeleton className="ml-auto hidden h-8 w-44 rounded-full sm:block" />
    </div>
  );
  return (
    <div className="flex h-dvh" role="status" aria-label="Loading community">
      <div className="hidden w-64 shrink-0 border-r border-line bg-surface/40 lg:block">
        <ChannelListSkeleton slug={slug} />
      </div>
      {!view ? (
        <>
          <ChatSkeleton room />
          {/* the room's right panel (wide screens): its topic, then About */}
          {panel && (
            <div className="hidden w-[22rem] shrink-0 space-y-3 border-l border-line px-4 pt-[68px] xl:block 2xl:w-[24rem]" aria-hidden="true">
              <SideBoxSkeleton lines={2} />
              <SideBoxSkeleton lines={3} />
            </div>
          )}
        </>
      ) : (
        <div className="flex min-w-0 flex-1 flex-col">
          {slimHeader}
          <div className="flex min-h-0 flex-1">
            <div className="min-w-0 flex-1 overflow-hidden px-4 py-5 sm:px-6 lg:px-8">
              {grid ? (
                <div className="max-w-[1400px]">
                  <div className="mb-5 space-y-2">
                    <Skeleton className="h-6 w-28 rounded-[7px]" />
                    <Line className="w-64 opacity-70" />
                  </div>
                  <div className="mb-6">
                    <ChipsSkeleton widths={[210, 52, 76, 92, 120, 100]} />
                  </div>
                  {view === "kliques" ? <KliqueGridSkeleton count={4} /> : view === "events" ? <CardGridSkeleton count={4} /> : <ListRowsSkeleton rows={8} />}
                </div>
              ) : (
                <FeedSkeleton />
              )}
            </div>
            {/* About and Coming up beside a grid; a feed's panel spans the full height (below) */}
            {grid && (
              <div className="hidden w-[300px] shrink-0 space-y-3 border-l border-line px-4 pt-5 xl:block" aria-hidden="true">
                <SideBoxSkeleton lines={2} />
              </div>
            )}
          </div>
        </div>
      )}
      {view === "posts" || view === "topics" ? (
        <div className="hidden w-[22rem] shrink-0 space-y-4 border-l border-line px-4 pt-[68px] xl:block 2xl:w-[24rem]" aria-hidden="true">
          <SideBoxSkeleton lines={3} />
          <SideBoxSkeleton lines={3} />
        </div>
      ) : null}
    </div>
  );
}

/** A box in a right panel: a title and a few lines. */
export function SideBoxSkeleton({ lines = 3 }: { lines?: number }) {
  return (
    <div className="space-y-2.5 rounded-card border border-line bg-surface p-4" aria-hidden="true">
      <Line className="h-4 w-28" />
      {Array.from({ length: lines }, (_, i) => (
        <Line key={i} className={cx("opacity-70", widths[(i + 2) % widths.length])} />
      ))}
    </div>
  );
}

/** A page's title and the line under it, app-sized (22px and 14px), with a button on the right. */
export function PageHeadSkeleton({ action = true, line = true }: { action?: boolean; line?: boolean }) {
  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3" aria-hidden="true">
      <div className="space-y-2">
        <Skeleton className="h-[26px] w-44 rounded-[7px]" />
        {line && <Line className="h-3.5 w-72 max-w-full opacity-70" />}
      </div>
      {action && <Skeleton className="h-10 w-36 rounded-full" />}
    </div>
  );
}

/** Rows for a page's left panel (inside <PagePanel>), like its 40px items. */
export function PanelRowsSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className="space-y-0.5" aria-hidden="true">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex h-10 items-center gap-3 px-3">
          <Skeleton className="size-4 shrink-0 rounded-[5px]" />
          <Line className={widths[i % widths.length]} />
        </div>
      ))}
    </div>
  );
}

/** A row of filter pills. */
export function ChipsSkeleton({ widths: w = [220, 56, 72, 88, 110, 100] }: { widths?: number[] }) {
  return (
    <div className="flex flex-wrap items-center gap-2" aria-hidden="true">
      {w.map((x, i) => (
        <Skeleton key={i} className="h-9 rounded-full" style={{ width: x }} />
      ))}
    </div>
  );
}

/** The Events page: the title, the filter box, the card grid; the calendar and places on the right (1280px+). */
export function EventsPageSkeleton() {
  return (
    <div className="grid gap-x-10 gap-y-6 xl:grid-cols-[minmax(0,1fr)_21rem]" role="status" aria-label="Loading events">
      <div className="min-w-0">
        <Skeleton className="h-[38px] w-60 rounded-[8px]" />
        <Line className="mt-2 h-3.5 w-28 opacity-70" />
        <div className="mt-5 hidden rounded-card border border-line bg-surface p-3.5 sm:block">
          <div className="flex flex-wrap items-center gap-2.5">
            <Skeleton className="h-10 min-w-48 flex-1 rounded-full" />
            <Skeleton className="h-10 w-72 rounded-full" />
            <Skeleton className="h-10 w-16 rounded-full" />
            <Skeleton className="h-9 w-32 rounded-full" />
            <Skeleton className="h-9 w-32 rounded-full" />
          </div>
        </div>
        <Skeleton className="mt-5 h-11 w-full rounded-full sm:hidden" />
        <div className="mt-7">
          <CardGridSkeleton count={8} />
        </div>
      </div>
      <div className="hidden space-y-5 xl:block" aria-hidden="true">
        <Skeleton className="h-[296px] w-full rounded-card" />
        <SideBoxSkeleton lines={3} />
      </div>
    </div>
  );
}

/** The Kliques page: the title with Start a klique, Discover / Joined, then photo cards. */
export function KliquesPageSkeleton() {
  return (
    <div role="status" aria-label="Loading kliques">
      <PageHeadSkeleton />
      <div className="mb-5 flex gap-2" aria-hidden="true">
        <Skeleton className="h-9 w-24 rounded-full" />
        <Skeleton className="h-9 w-20 rounded-full" />
      </div>
      <KliqueGridSkeleton />
    </div>
  );
}

/** The Communities page: the title with Start a community, the kinds, then community cards. */
export function CommunitiesPageSkeleton() {
  return (
    <div role="status" aria-label="Loading communities">
      <PageHeadSkeleton />
      <div className="mb-5">
        <ChipsSkeleton widths={[160, 56, 88, 72, 96, 80, 104, 76]} />
      </div>
      <CardGridSkeleton count={8} min={280} gap="gap-5" />
    </div>
  );
}

/** Home (signed in, big screens): "This week" in a slim line, the featured poster and the next events as cards. */
export function HomeSkeleton() {
  return (
    <div role="status" aria-label="Loading">
      <div className="hidden lg:block" aria-hidden="true">
        <div className="flex items-center gap-3 border-b border-line pb-4">
          <Skeleton className="h-[26px] w-32 rounded-[7px]" />
          <Skeleton className="h-9 w-28 rounded-full" />
          <Line className="w-48 opacity-70" />
        </div>
        <div className="mt-6 grid gap-6 min-[1440px]:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <Skeleton className="h-[420px] w-full !rounded-hero" />
          <div className="grid grid-cols-2 content-start gap-3 max-[1439px]:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="overflow-hidden rounded-card border border-line bg-surface">
                <Skeleton className="aspect-[16/9] w-full rounded-none" />
                <div className="space-y-2 p-3">
                  <Line className="w-4/5" />
                  <Line className="h-2.5 w-3/5 opacity-70" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="lg:hidden">
        <FeedSkeleton />
      </div>
    </div>
  );
}

/** A one-column feed of posts (a community's Posts, Home on phones), centred like the real one. */
export function FeedSkeleton({ posts = 3 }: { posts?: number }) {
  return (
    <div className="kq-delay-in mx-auto w-full max-w-[720px] space-y-4" role="status" aria-label="Loading posts">
      {Array.from({ length: posts }, (_, i) => (
        <div key={i} className="space-y-3 rounded-card border border-line bg-surface p-4" aria-hidden="true">
          <div className="flex items-center gap-2.5">
            <Skeleton className="size-8 shrink-0 rounded-full" />
            <Line className="w-32" />
            <Skeleton className="ml-auto size-9 rounded-full" />
          </div>
          <Line className={cx("h-4", widths[i % widths.length])} />
          <Skeleton className="aspect-[5/4] w-full rounded-2xl" />
          <div className="flex gap-4">
            <Skeleton className="h-5 w-10 rounded-full" />
            <Skeleton className="h-5 w-6 rounded-full" />
            <Skeleton className="h-5 w-6 rounded-full" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** A list of rows: a picture, a line and a smaller one (notifications, search results, saved). */
export function ListRowsSkeleton({ rows = 8 }: { rows?: number }) {
  return (
    <div className="kq-delay-in divide-y divide-line overflow-hidden rounded-card border border-line bg-surface" role="status" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3 px-4 py-3" aria-hidden="true">
          <Skeleton className="size-10 shrink-0 rounded-full" />
          <div className="min-w-0 flex-1 space-y-1.5">
            <Line className={widths[i % widths.length]} />
            <Line className={cx("h-2.5 opacity-70", widths[(i + 3) % widths.length])} />
          </div>
          <Line className="h-2.5 w-8 opacity-60" />
        </div>
      ))}
    </div>
  );
}

/** The profile panel beside a conversation: banner, picture, name, the buttons, then about and interests. */
export function ProfilePanelSkeleton() {
  return (
    <div className="flex flex-col gap-5 pb-6" aria-hidden="true">
      <Skeleton className="h-24 w-full rounded-none" />
      <div className="-mt-12 px-5">
        <span className="inline-block rounded-full bg-canvas p-1">
          <Skeleton className="size-[84px] rounded-full" />
        </span>
        <Skeleton className="mt-2 h-6 w-36 rounded-[7px]" />
        <Line className="mt-2 w-24 opacity-70" />
        <div className="mt-4 flex gap-2">
          <Skeleton className="h-8 w-24 rounded-full" />
          <Skeleton className="h-8 w-28 rounded-full" />
          <Skeleton className="size-9 rounded-full" />
        </div>
      </div>
      <div className="space-y-2.5 px-5">
        <Line className="h-2.5 w-14 opacity-70" />
        <Line className="w-4/5" />
      </div>
      <div className="flex flex-wrap gap-2 px-5">
        {[64, 120, 56, 52, 96].map((w, i) => (
          <Skeleton key={i} className="h-7 rounded-full" style={{ width: w }} />
        ))}
      </div>
    </div>
  );
}

/** A conversation while it loads: the chat and, on wide screens, the profile beside it (unless they hid it). */
export function ConversationSkeleton({ panel = true }: { panel?: boolean }) {
  return (
    <div className="flex min-h-0 flex-1">
      <ChatSkeleton />
      {panel && (
        <div className="hidden w-80 shrink-0 overflow-hidden border-l border-line xl:block">
          <ProfilePanelSkeleton />
        </div>
      )}
    </div>
  );
}

/** A community's shop while it loads (Dec 2026), shaped like it: the header, search and chips, then product cards. */
export function ShopSkeleton() {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 pb-4" role="status" aria-label="Loading the shop">
      {/* the plain shop's sign: its picture, name and facts in the middle (the same height as a look's front) */}
      <div className="grid h-[176px] content-center justify-items-center gap-2 bg-raised/60">
        <Skeleton className="size-[52px] rounded-full" />
        <Line className="w-40" />
        <Line className="h-2.5 w-28 opacity-70" />
      </div>
      <div className="flex gap-2 px-3 lg:px-6">
        <Skeleton className="h-11 flex-1 rounded-full" />
        <Skeleton className="h-11 w-24 rounded-full" />
      </div>
      <div className="flex gap-2 px-3 lg:px-6">
        {[16, 24, 20, 16].map((w, i) => <Skeleton key={i} className="h-10 rounded-full" style={{ width: w * 4 }} />)}
      </div>
      <ul className="grid grid-cols-2 gap-3 px-4 sm:grid-cols-3 lg:grid-cols-4 lg:px-6 xl:grid-cols-5">
        {Array.from({ length: 10 }, (_, i) => (
          <li key={i} className={cx("overflow-hidden rounded-[20px] bg-surface", i >= 4 && "hidden sm:block", i >= 6 && "sm:hidden lg:block", i >= 8 && "lg:hidden xl:block")}>
            <Skeleton className="aspect-[4/5] w-full rounded-none" />
            <div className="space-y-2 p-3">
              <Line className="w-4/5" />
              <Line className="h-2.5 w-1/2 opacity-70" />
              <Line className="w-2/5" />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A shop's dashboard while it loads: its tabs, the shop card, and a few product rows. */
export function ShopManageSkeleton() {
  return (
    <div className="space-y-5" role="status" aria-label="Loading">
      <div className="flex gap-3 border-b border-line pb-2.5">
        {[80, 80, 56, 64, 64].map((w, i) => <Skeleton key={i} className="h-4 rounded-[5px]" style={{ width: w }} />)}
      </div>
      <div className="space-y-3 rounded-[24px] bg-surface p-5">
        <Line className="h-4 w-1/3" />
        <Line className="h-2.5 w-1/2 opacity-70" />
      </div>
      <div className="divide-y divide-line overflow-hidden rounded-[20px] bg-surface">
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex items-center gap-3 px-4 py-3">
            <Skeleton className="size-14 shrink-0 rounded-[16px]" />
            <div className="flex-1 space-y-2">
              <Line className="w-2/3" />
              <Line className="w-1/4" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
