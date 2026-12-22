"use client";

import { useAppEvent } from "@/lib/appEvents";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { FriendService } from "@/app/services/FriendService";
import { MessageService } from "@/app/services/MessageService";
import { PinService } from "@/app/services/PinService";
import { NewChatGroupModal } from "./ChatGroup";
import { ContextMenu } from "@/components/ui/Dropdown";
import { errorMessage } from "@/app/ApiCore";
import { useToast } from "@/components/providers/ToastProvider";
import { useAuth } from "@/components/providers/AuthProvider";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { Icon, type IconName } from "@/components/ui/Icon";
import { ConversationListSkeleton, Skeleton } from "@/components/ui/Skeleton";
import { cx } from "@/components/ui/cx";
import { relativeStamp } from "@/lib/format";
import { useRealtime, useRealtimeEvent } from "@/components/providers/RealtimeProvider";
import { useApi, useDebounced, useNow } from "@/lib/hooks/useApi";
import ApiClient from "@/app/ApiCore";
import type { Envelope, SearchHitDTO } from "@/lib/types";

const api = new ApiClient();
import { stickerOf } from "@/lib/reactions";
import { UserName } from "@/components/ui/UserName";

/** Left pane of Messages: Friends, Friend requests, then everyone you're chatting with. */
export function DmSidebar({ onNavigate }: { onNavigate?: () => void }) {
  const [makingGroup, setMakingGroup] = useState(false);
  const toast = useToast();
  const { status, requireAuth } = useAuth();
  const authed = status === "authed";
  const pathname = usePathname();
  const router = useRouter();
  const now = useNow();
  const [q, setQ] = useState("");
  // the same box searches what's been said (text plus from:@user, has:image|link, before:/after:)
  const dq = useDebounced(q.trim());
  const found = useApi(authed && dq.length >= 2 ? () => api.get<Envelope<{ hits: SearchHitDTO[] }>>(`/api/conversations/search?q=${encodeURIComponent(dq)}`) : null, [authed, dq], { key: `dm-search:${dq}` });
  const { connected } = useRealtime();
  const inbox = useApi(authed ? () => MessageService.inbox() : null, [authed], { key: "dm-inbox" });
  const summary = useApi(authed ? () => FriendService.summary() : null, [authed], { key: "friends-summary" });
  // message requests: a small count, not the red badge
  const requests = useApi(authed ? () => MessageService.requests() : null, [authed], { key: "dm-requests" });
  useRealtimeEvent(() => void requests.reload(), { filter: (e) => e.type === "dm", debounceMs: 600 });
  // a friend request or an accept: the counts update by themselves
  useRealtimeEvent(() => void summary.reload(), { filter: (e) => e.type === "notify" && e.category === "friends", debounceMs: 400 });
  // ...and when you answer one yourself (no notification comes back for that)
  useAppEvent("friends", () => void summary.reload());

  // few chats (fewer than 8): people you may know, from your communities, to wave at (Dec 2026). Not friends, not ones
  // you already have a chat or a waiting wave with, not blocked (the server leaves friends and blocked out)
  const fewChats = !!inbox.data && inbox.data.length < 8;
  const people = useApi(authed && fewChats ? () => FriendService.suggestions() : null, [authed, fewChats], { key: "dm-people-you-may-know" });
  const [waved, setWaved] = useState<Record<string, boolean>>({});
  const chattingWith = new Set((inbox.data ?? []).map((c) => c.other.id));
  const mayKnow = (people.data ?? []).filter((x) => !chattingWith.has(x.user.id)).slice(0, 5);
  async function wave(handle: string, id: string) {
    setWaved((w) => ({ ...w, [id]: true }));
    try {
      const res = await MessageService.wave(handle);
      if (res.data.chat) router.push(`/messages/${res.data.conversationId}`);
      void inbox.reload();
    } catch (e) {
      setWaved((w) => ({ ...w, [id]: false }));
      toast(errorMessage(e), "error");
    }
  }

  const reloadInbox = inbox.reload;
  const reloadSummary = summary.reload;
  useEffect(() => {
    if (!authed) return;
    const tick = () => {
      if (document.visibilityState !== "visible") return;
      void reloadInbox();
      void reloadSummary();
    };
    const t = setInterval(tick, connected ? 90_000 : 20_000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [authed, reloadInbox, reloadSummary, connected]);
  // a new message anywhere: refresh the inbox right away
  useRealtimeEvent(() => void reloadInbox(), { filter: (e) => e.type === "dm", debounceMs: 400 });

  const activeId = /^\/messages\/([a-f0-9]{24})/.exec(pathname)?.[1] ?? null;
  const onFriends = pathname.startsWith("/messages/friends");
  // the Friends tab in the address (?tab=pending…): followed as it changes, so the highlight moves on the first click
  const tab = useSearchParams().get("tab");

  const rows = useMemo(() => {
    const list = inbox.data ?? [];
    const needle = q.trim().toLowerCase();
    return needle ? list.filter((c) => c.other.displayName.toLowerCase().includes(needle) || c.other.handle.includes(needle)) : list;
  }, [inbox.data, q]);

  const incoming = summary.data?.incoming ?? 0;
  const nav: { href: string; label: string; icon: IconName; active: boolean; badge?: number; count?: number }[] = [
    { href: "/messages/friends", label: "Friends", icon: "users", active: onFriends && tab !== "pending" && tab !== "add" },
    { href: "/messages/friends?tab=pending", label: "Friend requests", icon: "userplus", active: onFriends && tab === "pending", badge: incoming },
    { href: "/messages/requests", label: "Message requests", icon: "message", active: pathname.startsWith("/messages/requests"), count: requests.data?.length ?? 0 },
  ];

  if (status === "loading") {
    return (
      <div aria-busy="true">
        <div className="space-y-2 p-3 pb-1">
          <Skeleton className="h-9" />
          <Skeleton className="h-8 opacity-70" />
          <Skeleton className="h-8 opacity-70" />
        </div>
        <ConversationListSkeleton rows={5} />
      </div>
    );
  }
  if (!authed) {
    return (
      <div className="p-5 text-center">
        <p className="text-sm text-ink-muted">Sign in to chat with people and manage your friends.</p>
        <Button variant="primary" className="mt-3" onClick={() => requireAuth()}>
          Sign in
        </Button>
      </div>
    );
  }

  return (
    <nav aria-label="Messages" className="flex h-full flex-col">
      <div className="border-b border-line p-3">
        <label htmlFor="dm-find" className="sr-only">
          Find a conversation
        </label>
        <div className="flex h-9 items-center gap-2 rounded-control bg-raised px-3 focus-within:ring-1 focus-within:ring-accent-text">
          <Icon name="search" size={14} className="shrink-0 text-ink-muted" />
          <input
            id="dm-find"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && q.trim() && !rows.length) router.push(`/search?q=${encodeURIComponent(q.trim())}`);
            }}
            placeholder="Find a chat or search messages"
            className="min-w-0 flex-1 bg-transparent text-[15px] text-ink placeholder:text-ink-muted/80 focus:outline-none"
          />
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
        <ul className="space-y-0.5">
          {nav.map((n) => (
            <li key={n.label}>
              <Link href={n.href} onClick={onNavigate} aria-current={n.active ? "page" : undefined} className={cx("flex h-10 items-center gap-3 rounded-control px-2.5 text-[15px] font-medium transition", n.active ? "bg-raised text-ink" : "text-ink-muted hover:bg-raised/60 hover:text-ink")}>
                <Icon name={n.icon} size={18} />
                {n.label}
                {!!n.count && <span className="ml-auto font-mono text-[12px] text-ink-muted">{n.count > 99 ? "99+" : n.count}</span>}
                {!!n.badge && (
                  <span className="ml-auto inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-danger px-1.5 text-[12px] leading-none font-bold text-white" aria-label={`${n.badge} waiting`}>
                    {n.badge > 99 ? "99+" : n.badge}
                  </span>
                )}
              </Link>
            </li>
          ))}
          <li>
            <button type="button" onClick={() => setMakingGroup(true)} className="flex h-10 w-full items-center gap-3 rounded-control px-2.5 text-[15px] font-medium text-ink-muted transition hover:bg-raised/60 hover:text-ink">
              <Icon name="users" size={18} /> New group
            </button>
          </li>
        </ul>
        {makingGroup && <NewChatGroupModal onClose={() => setMakingGroup(false)} />}

        <div className="mt-4 mb-1 flex items-center justify-between px-2.5">
          <h2 className="text-[12px] font-bold tracking-[0.08em] text-ink-muted uppercase">Direct messages</h2>
          <Link href="/search?only=people" onClick={onNavigate} aria-label="Find people to message" title="Find people" className="inline-flex size-6 items-center justify-center rounded-full text-ink-muted hover:bg-raised hover:text-ink">
            <Icon name="plus" size={14} />
          </Link>
        </div>

        {inbox.loading ? (
          <div className="space-y-2 px-1" aria-busy="true">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="flex items-center gap-3 px-1.5 py-1">
                <Skeleton className="size-9 shrink-0 rounded-full" />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <Skeleton className="h-3 w-2/3" />
                  <Skeleton className="h-2.5 w-full" />
                </div>
              </div>
            ))}
          </div>
        ) : !rows.length ? (
          <p className="px-2.5 py-3 text-[14px] text-ink-muted">{q ? "No one matches. Press Enter to search people." : "No conversations yet. Message a friend or find people from a community."}</p>
        ) : (
          <ul className="space-y-0.5">
            {rows.map((c) => {
              const active = c.id === activeId;
              // the one you have open is read (opening it, and every message that arrives while it's open, marks it read)
              const unread = c.unreadCount > 0 && !active;
              const sticker = c.lastMessage?.sticker ? stickerOf(c.lastMessage.sticker) : null;
              const preview = c.request?.fromMe ? "Request sent · waiting for them to accept" : c.lastMessage ? `${c.lastMessage.mine ? "You: " : ""}${sticker ? `${sticker.emoji} Sticker` : c.lastMessage.body}` : "No messages yet";
              return (
                <li key={c.id}>
                  <ContextMenu label={`${c.other.displayName} options`} items={[{ label: c.pinned ? "Unpin chat" : "Pin chat", icon: "pin", onSelect: () => {
                    // shows at once; the server is told behind (put back if that fails)
                    const before = inbox.data;
                    inbox.setData((now) => [...(now ?? [])].map((x) => (x.id === c.id ? { ...x, pinned: !c.pinned } : x)).sort((x, y) => Number(!!y.pinned) - Number(!!x.pinned)));
                    void PinService.set("chat", c.id, !c.pinned).then(() => inbox.reload(), (e) => {
                      inbox.setData(before ?? null);
                      toast(errorMessage(e), "error");
                    });
                  } }]}>
                  <Link href={`/messages/${c.id}`} onClick={onNavigate} aria-current={active ? "page" : undefined} className={cx("flex items-center gap-3 rounded-control px-2.5 py-1.5 transition", active ? "bg-raised" : "hover:bg-raised/60")}>
                    <Avatar name={c.other.displayName} src={c.other.avatarUrl} frame={c.other.avatarFrame} size={36} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className={cx("truncate text-[15px] text-ink", unread || active ? "font-semibold" : "font-medium")}><UserName name={c.other.displayName} effect={c.other.nameEffect} /></span>
                        {c.pinned && <Icon name="pin" size={12} className="shrink-0 text-accent-text" />}
                        <span className="ml-auto shrink-0 font-mono text-[12px] text-ink-muted">{c.lastMessage && now ? relativeStamp(c.lastMessage.createdAt, now) : ""}</span>
                      </span>
                      <span className="flex items-center gap-2">
                        <span className={cx("truncate text-[14px]", unread ? "font-medium text-ink" : "text-ink-muted")}>{c.blockedByMe ? "Blocked" : preview}</span>
                        {unread && !active && (
                          <span className="ml-auto inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-accent px-1.5 text-[12px] leading-none font-bold text-accent-ink" aria-label={`${c.unreadCount} unread`}>
                            {c.unreadCount > 99 ? "99+" : c.unreadCount}
                          </span>
                        )}
                      </span>
                    </span>
                  </Link>
                  </ContextMenu>
                </li>
              );
            })}
          </ul>
        )}

        {!q && fewChats && mayKnow.length > 0 && (
          <section aria-labelledby="dm-may-know" className="mt-5">
            <h2 id="dm-may-know" className="mb-1 px-2.5 text-[12px] font-bold tracking-[0.08em] text-ink-muted uppercase">People you may know</h2>
            <ul className="space-y-0.5">
              {mayKnow.map((x) => (
                <li key={x.user.id} className="flex items-center gap-3 rounded-control px-2.5 py-1.5">
                  <Link href={`/people/${x.user.handle}`} onClick={onNavigate} className="flex min-w-0 flex-1 items-center gap-3">
                    <Avatar name={x.user.displayName} src={x.user.avatarUrl} frame={x.user.avatarFrame} size={36} />
                    <span className="min-w-0">
                      <span className="block truncate text-[15px] font-medium text-ink"><UserName name={x.user.displayName} effect={x.user.nameEffect} /></span>
                      <span className="block truncate text-[13px] text-ink-muted">{x.mutualCommunities === 1 ? "1 community in common" : `${x.mutualCommunities} communities in common`}</span>
                    </span>
                  </Link>
                  <button type="button" disabled={!!waved[x.user.id]} onClick={() => void wave(x.user.handle, x.user.id)} aria-label={`Wave at ${x.user.displayName}`} className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full bg-raised px-3 text-[13px] font-semibold text-ink transition hover:opacity-90 disabled:opacity-60">
                    {waved[x.user.id] ? "Waved" : "👋 Wave"}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {dq.length >= 2 && (
          <section aria-label="Messages found" className="mt-4">
            <h2 className="mb-1 px-2.5 text-[12px] font-bold tracking-[0.08em] text-ink-muted uppercase">In your messages</h2>
            {found.loading && !found.data ? (
              <Skeleton className="mx-2.5 h-10" />
            ) : !found.data?.hits.length ? (
              <p className="px-2.5 py-2 text-[14px] text-ink-muted">Nothing found. Try from:@name, has:image, has:link or before:2026-10-01.</p>
            ) : (
              <ul className="space-y-0.5">
                {found.data.hits.map((h) => (
                  <li key={h.id}>
                    <Link href={h.href} onClick={onNavigate} className="block rounded-control px-2.5 py-1.5 hover:bg-raised/60">
                      <span className="flex items-center gap-2 text-[12px]">
                        <span className="truncate font-semibold text-ink">{h.title}</span>
                        <span className="ml-auto shrink-0 font-mono text-[12px] text-ink-muted">{now ? relativeStamp(h.at, now) : ""}</span>
                      </span>
                      <span className="line-clamp-2 text-[12px] text-ink-muted">
                        {h.author ? `${h.author.displayName}: ` : ""}
                        {h.snippet}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </div>
    </nav>
  );
}
