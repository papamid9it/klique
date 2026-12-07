import { cx } from "./cx";

export function Skeleton({ className, style }: { className?: string; style?: React.CSSProperties }) {
  return <div aria-hidden="true" className={cx("skeleton", className)} style={style} />;
}

export function EventCardSkeleton() {
  return (
    <div className="overflow-hidden rounded-card border border-line bg-surface" aria-hidden="true">
      <Skeleton className="h-32 rounded-none" />
      <div className="space-y-3 p-4">
        <Skeleton className="h-3 w-1/3" />
        <Skeleton className="h-5 w-3/4" />
        <Skeleton className="h-3 w-1/2" />
      </div>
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

export function CardGridSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="grid gap-5 min-[540px]:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4" role="status" aria-label="Loading">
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

export function ChatSkeleton({ header = true, rows = 6 }: { header?: boolean; rows?: number }) {
  return (
    <div className="flex h-full min-h-0 flex-1 flex-col" role="status" aria-label="Loading chat">
      {header && (
        <div className="flex h-14 shrink-0 items-center gap-3 border-b border-line px-4 sm:px-6">
          <Skeleton className="size-8 shrink-0 rounded-full" />
          <div className="space-y-1.5">
            <Line className="w-32" />
            <Line className="h-2.5 w-20 opacity-70" />
          </div>
        </div>
      )}
      {/* the Bubbles chats (Dec 2026): others grey on the left (a face and name on the first of a run), yours lime on the right */}
      <div className="flex min-h-0 flex-1 flex-col justify-end gap-1.5 overflow-hidden px-4 py-5 sm:px-6">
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
      <div className="shrink-0 border-t border-line px-4 py-3 sm:px-6">
        <Skeleton className="h-12 w-full rounded-card" />
      </div>
    </div>
  );
}

/** A community's channel list: its name, the sections, then a category or two of channels. */
export function ChannelListSkeleton() {
  return (
    <div aria-hidden="true">
      {/* the name at the top */}
      <div className="space-y-2.5 border-b border-line px-5 py-4">
        <Line className="h-2.5 w-24 opacity-70" />
        <Line className="h-5 w-40" />
      </div>
      <div className="space-y-5 p-2">
        {/* Posts, Events, Kliques, Members */}
        <div className="space-y-0.5">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex h-9 items-center gap-2.5 px-2.5">
              <Skeleton className="size-4 shrink-0 rounded-[5px]" />
              <Line className={widths[i]} />
            </div>
          ))}
        </div>
        {[3, 3, 2].map((n, g) => (
          <div key={g} className="space-y-0.5">
            <Line className="mx-2 mb-2 h-2.5 w-20 opacity-70" />
            {Array.from({ length: n }, (_, i) => (
              <div key={i} className="flex h-9 items-center gap-2.5 px-2.5">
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
          <span className="relative -mt-14 inline-block rounded-full bg-surface p-1.5">
            <Skeleton className="size-[104px] rounded-full" />
          </span>
          <div className="mt-2 space-y-2">
            <Skeleton className="h-6 w-44 rounded-[8px]" />
            <Line className="w-24 opacity-70" />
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

/** A community while it loads: the channel list and a chat, where they'll be (its route's loading screen uses it too). */
export function CommunitySkeleton() {
  return (
    <div className="flex h-dvh" role="status" aria-label="Loading community">
      <div className="hidden w-64 shrink-0 border-r border-line bg-surface/40 lg:block">
        <ChannelListSkeleton />
      </div>
      <ChatSkeleton />
    </div>
  );
}

/** A community's shop while it loads (Dec 2026), shaped like it: the header, search and chips, then product cards. */
export function ShopSkeleton() {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 p-4 lg:px-6" role="status" aria-label="Loading the shop">
      <div className="flex items-center gap-3">
        <Skeleton className="size-12 shrink-0 rounded-full" />
        <div className="space-y-2">
          <Line className="w-40" />
          <Line className="h-2.5 w-28 opacity-70" />
        </div>
      </div>
      <Skeleton className="h-11 w-full rounded-full" />
      <div className="flex gap-2">
        {[16, 24, 20, 16].map((w, i) => <Skeleton key={i} className="h-9 rounded-full" style={{ width: w * 4 }} />)}
      </div>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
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
