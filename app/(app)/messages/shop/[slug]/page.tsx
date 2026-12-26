"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { errorMessage } from "@/app/ApiCore";
import { ShopInboxService } from "@/app/services/ShopInboxService";
import { ShopOrdersTab } from "@/components/domain/money/ShopOrders";
import { HeaderIcons } from "@/components/layout/HeaderIcons";
import { useToast } from "@/components/providers/ToastProvider";
import { useRealtimeEvent } from "@/components/providers/RealtimeProvider";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { EmojiText } from "@/components/ui/CustomEmoji";
import { Icon } from "@/components/ui/Icon";
import { RowSkeleton } from "@/components/ui/Skeleton";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { cx } from "@/components/ui/cx";
import { relativeStamp } from "@/lib/format";
import { mutateApi, useApi, useDebounced, useNow } from "@/lib/hooks/useApi";
import type { ConversationDTO } from "@/lib/types";

/**
 * A shop's own inbox (Dec 2026), for the people who run it: its chats with buyers, newest first, search, Mark all as
 * read, and ⚙ for its settings. Not a chat itself; each row opens the chat, answered as the shop. Orders come later.
 */
export default function ShopInboxPage() {
  const { slug } = useParams<{ slug: string }>();
  const toast = useToast();
  const now = useNow();
  const [q, setQ] = useState("");
  // Chats, or the shop's Orders (Dec 2026)
  const [tab, setTab] = useState<"chats" | "orders">("chats");
  const dq = useDebounced(q.trim());
  const inbox = useApi(() => ShopInboxService.chats(slug, { q: dq || undefined }), [slug, dq], { key: `shop-inbox:${slug}:${dq}`, keepPrevious: true });
  useRealtimeEvent(() => void inbox.reload(), { filter: (e) => e.type === "dm", debounceMs: 500 });
  const [more, setMore] = useState<ConversationDTO[]>([]);
  // whether there are older chats after the last page loaded (null: go by the first page)
  const [moreLeft, setMoreLeft] = useState<boolean | null>(null);
  // a new search starts paging again
  const [pagedFor, setPagedFor] = useState(dq);
  if (pagedFor !== dq) {
    setPagedFor(dq);
    setMore([]);
    setMoreLeft(null);
  }
  const [loadingMore, setLoadingMore] = useState(false);
  const data = inbox.data;
  const chats = [...(data?.chats ?? []), ...more.filter((m) => !data?.chats.some((c) => c.id === m.id))];

  const readAll = async () => {
    try {
      await ShopInboxService.readAll(slug);
      inbox.setData((d) => (d ? { ...d, shop: { ...d.shop, unread: 0 }, chats: d.chats.map((c) => ({ ...c, unreadCount: 0 })) } : d));
      setMore((m) => m.map((c) => ({ ...c, unreadCount: 0 })));
      mutateApi<{ slug: string; unread: number }[] | null>("shop-inboxes", (l) => (l ? l.map((s) => (s.slug === slug ? { ...s, unread: 0 } : s)) : l));
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  };
  const loadMore = async () => {
    const last = chats[chats.length - 1];
    if (!last) return;
    setLoadingMore(true);
    try {
      const r = await ShopInboxService.chats(slug, { q: dq || undefined, before: last.updatedAt });
      setMore((m) => [...m, ...r.data.chats]);
      setMoreLeft(r.data.hasMore);
    } catch (e) {
      toast(errorMessage(e), "error");
    }
    setLoadingMore(false);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex min-h-14 items-center gap-3 border-b border-line px-3 sm:px-5">
        <Link href="/messages" aria-label="Back to messages" className="inline-flex size-9 items-center justify-center rounded-full text-ink-muted hover:bg-raised hover:text-ink lg:hidden">
          <Icon name="arrow-left" size={18} />
        </Link>
        {data ? <Avatar name={data.shop.name} src={data.shop.avatarUrl} size={36} /> : null}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-bold">{data?.shop.name ?? "Shop"}</span>
          <span className="block truncate text-[12px] text-ink-muted">{data ? (data.shop.closed ? "Closed · chats are read-only" : `Shop inbox · ${data.shop.communityName}`) : " "}</span>
        </span>
        <Link href={`/messages/shop/${slug}/settings`} aria-label="Shop inbox settings" title="Shop inbox settings" className="inline-flex size-9 items-center justify-center rounded-full text-ink-muted hover:bg-raised hover:text-ink">
          <Icon name="cog" size={18} />
        </Link>
        <HeaderIcons className="ml-1" />
      </header>
      <div className="flex items-center gap-2 border-b border-line px-3 py-2 sm:px-5">
        <button type="button" onClick={() => setTab("chats")} aria-pressed={tab === "chats"} className={cx("inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-bold", tab === "chats" ? "bg-ink text-canvas" : "bg-raised text-ink")}>
          Chats {data?.shop.unread ? <span className="rounded-full bg-accent px-1.5 text-[11px] text-accent-ink">{data.shop.unread}</span> : null}
        </button>
        <button type="button" onClick={() => setTab("orders")} aria-pressed={tab === "orders"} className={cx("inline-flex h-8 shrink-0 items-center rounded-full px-3.5 text-[13px] font-bold", tab === "orders" ? "bg-ink text-canvas" : "bg-raised text-ink")}>
          Orders
        </button>
        {tab === "chats" ? <>
        <div className="ml-2 flex h-9 min-w-0 flex-1 items-center gap-2 rounded-control bg-raised px-3 focus-within:ring-1 focus-within:ring-accent-text">
          <Icon name="search" size={14} className="shrink-0 text-ink-muted" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search buyers or messages" aria-label="Search shop chats" className="min-w-0 flex-1 bg-transparent text-[15px] text-ink placeholder:text-ink-muted/80 focus:outline-none" />
        </div>
        <Button size="sm" disabled={!data?.shop.unread} onClick={() => void readAll()}>
          <Icon name="check" size={14} /> Mark all as read
        </Button>
        </> : null}
      </div>
      {tab === "orders" ? <ShopOrdersTab slug={slug} /> : (
      <div className="min-h-0 flex-1 overflow-y-auto">
        {inbox.loading && !data ? (
          <RowSkeleton rows={6} />
        ) : inbox.error && !data ? (
          <ErrorState message={inbox.error} onRetry={inbox.reload} />
        ) : !chats.length ? (
          <EmptyState icon="bag" title={dq ? "Nothing matches" : "No shop messages yet"}>{dq ? "Try another name or word." : "When buyers message your shop, their chats show here. You answer as the shop."}</EmptyState>
        ) : (
          <ul className="divide-y divide-line">
            {chats.map((c) => {
              const unread = c.unreadCount > 0;
              return (
                <li key={c.id}>
                  <Link href={`/messages/${c.id}`} className="flex items-center gap-3 px-4 py-3 transition hover:bg-raised/60 sm:px-5">
                    <Avatar name={c.other.displayName} src={c.other.avatarUrl} size={44} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className={cx("truncate text-[15px]", unread ? "font-bold" : "font-semibold")}>{c.other.displayName}</span>
                        {c.shop?.done ? <span className="shrink-0 rounded-full bg-raised px-2 py-0.5 text-[11px] font-bold text-ink-muted">Done</span> : null}
                        {c.shop?.blocked ? <span className="shrink-0 rounded-full bg-danger/10 px-2 py-0.5 text-[11px] font-bold text-danger">Blocked</span> : null}
                        <span className="ml-auto shrink-0 font-mono text-[12px] text-ink-muted">{c.lastMessage && now ? relativeStamp(c.lastMessage.createdAt, now) : ""}</span>
                      </span>
                      <span className="flex items-center gap-2">
                        <span className={cx("truncate text-[14px]", unread ? "font-medium text-ink" : "text-ink-muted")}>
                          <EmojiText text={c.lastMessage ? `${c.lastMessage.mine ? "You: " : ""}${c.lastMessage.body}` : "No messages yet"} size={16} />
                        </span>
                        {unread ? <span className="ml-auto inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-accent px-1.5 text-[12px] leading-none font-bold text-accent-ink">{c.unreadCount > 99 ? "99+" : c.unreadCount}</span> : null}
                      </span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
        {(moreLeft ?? data?.hasMore) ? (
          <div className="flex justify-center p-4">
            <Button size="sm" loading={loadingMore} onClick={() => void loadMore()}>Load more</Button>
          </div>
        ) : null}
      </div>
      )}
    </div>
  );
}
