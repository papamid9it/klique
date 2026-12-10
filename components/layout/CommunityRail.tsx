"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { softNavigate } from "@/lib/nav";
import { useEffect, useRef, useState } from "react";
import { CommunityService } from "@/app/services/CommunityService";
import { useAuth } from "@/components/providers/AuthProvider";
import { SpaceService } from "@/app/services/SpaceService";
import { errorMessage } from "@/app/ApiCore";
import { absoluteUrl } from "@/components/domain/ShareButton";
import { useConfirm } from "@/components/providers/ConfirmProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { ContextMenu, Dropdown, type MenuEntry } from "@/components/ui/Dropdown";
import { JoinCommunitiesModal } from "@/components/domain/JoinCommunitiesModal";
import { OnboardingService } from "@/app/services/OnboardingService";
import { PinService } from "@/app/services/PinService";
import { KLIQUE_SLUG } from "@/lib/constants";
import { CountBadge } from "@/components/ui/CountBadge";
import { useAppEvent } from "@/lib/appEvents";
import { Cover } from "@/components/ui/Cover";
import { Icon } from "@/components/ui/Icon";
import { cx } from "@/components/ui/cx";
import { useRealtime, useRealtimeEvent } from "@/components/providers/RealtimeProvider";
import { useApi } from "@/lib/hooks/useApi";
import type { MyCommunityDTO } from "@/lib/types";
import { prefetchCommunity } from "./prefetchCommunity";

/**
 * Your communities, one tile each, so you can hop between them without going back to a list.
 * Shows an unread dot and an @mention count. The one you're in has an accent bar on its left edge (like Discord's)
 * and an accent line around it, and is scrolled into view; the others are a little dimmed until pointed at.
 * `horizontal` is the compact strip used inside the mobile drawer.
 */
export function CommunityRail({ activeSlug, horizontal, onNavigate }: { activeSlug: string | null; horizontal?: boolean; onNavigate?: () => void }) {
  const { status, user, refresh: refreshMe } = useAuth();
  const authed = status === "authed";
  // the + menu's join list, and the first-time tour pointing at + (done for good once skipped or used, any device)
  const [joining, setJoining] = useState(false);
  const [tourSkipped, setTourSkipped] = useState(false);
  const skipTour = () => {
    setTourSkipped(true);
    void OnboardingService.joinTip().then(() => refreshMe(), () => {});
  };
  const { data, loading, reload, setData } = useApi(authed ? () => CommunityService.mine() : null, [authed, user?.id], { key: "my-communities" });

  const pathname = usePathname();
  // already in a community: switching to another one stays in the browser (everything it needs is preloaded)
  const inWorkspace = /^\/communities\/(?!new$)[^/]+$/.test(pathname);

  const toast = useToast();
  const confirm = useConfirm();
  const { connected } = useRealtime();
  useEffect(() => {
    if (!authed) return;
    const t = setInterval(() => document.visibilityState === "visible" && void reload(), connected ? 180_000 : 60_000);
    return () => clearInterval(t);
  }, [authed, reload, connected]);
  // activity in any of your communities: refresh the unread dots
  // the rail is on nearly every page: its unread dots catch up at most every 15 seconds, however busy the chats are
  useRealtimeEvent(() => void reload(), { filter: (e) => e.type === "channel" || (e.type === "crew" && !!e.chat), throttleMs: 15_000 });
  // someone went live in one of yours (or stopped): the red ring comes or goes at once
  useRealtimeEvent(() => void reload(), { filter: (e) => e.type === "live", debounceMs: 800 });
  // you joined or left one in this tab: its icon appears or goes at once
  useAppEvent("membership", () => void reload());
  // you were let into a community (or added to a group): its icon appears
  useRealtimeEvent(() => void reload(), { filter: (e) => e.type === "notify" && e.category === "community", debounceMs: 500 });


  // the one you're in: scrolled into view when the strip is long
  const navRef = useRef<HTMLElement>(null);
  const ready = !!data;
  useEffect(() => {
    if (ready && activeSlug) navRef.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [ready, activeSlug]);

  if (status === "loading" || (authed && loading && !data)) {
    // Same tile + label shape as the real thing, so nothing jumps when it loads.
    return (
      <nav aria-label="Your communities" aria-busy="true" className={horizontal ? "border-b border-line px-3 py-3" : "w-full"}>
        <ul className={horizontal ? "flex gap-2 overflow-hidden" : "flex w-full flex-col items-center gap-2.5"}>
          {[0, 1, 2].map((i) => (
            <li key={i} className={cx("flex flex-col items-center gap-1", horizontal ? "w-14 shrink-0" : "w-full")}>
              {/* the same shape as a community's picture on the rail: a rounded square */}
              <span className={cx("skeleton block rounded-full", horizontal ? "size-11" : "size-12")} aria-hidden="true" />
              {horizontal && <span className="skeleton block h-2 w-10 rounded" aria-hidden="true" />}
            </li>
          ))}
          <li className={cx("flex justify-center", horizontal ? "shrink-0 self-start" : "w-full")}>
            {/* the "find communities" box */}
            <span className={cx("skeleton block rounded-full", horizontal ? "size-11" : "size-12")} aria-hidden="true" />
          </li>
        </ul>
      </nav>
    );
  }
  if (!authed) return null;
  const items: MyCommunityDTO[] = data ?? [];
  const refresh = () => void reload();
  const failed = (e: unknown) => toast(errorMessage(e), "error");
  const copyLink = (link: string, done: string) => void navigator.clipboard.writeText(absoluteUrl(link)).then(() => toast(done, "success"), failed);
  const menuFor = (c: MyCommunityDTO): MenuEntry[] => {
    const link = `/communities/${c.slug}`;
    const manages = c.role === "owner" || c.role === "admin";
    return [
      { label: "Mark as read", icon: "check", disabled: !c.unread && !c.unreadCount && !c.mentions, onSelect: () => void CommunityService.markRead(c.slug).then(refresh, failed) },
      { label: "Invite people", icon: "userplus", onSelect: () => (c.privacy === "private" && manages ? softNavigate(`${link}?settings=invites`) : copyLink(link, "Community link copied. Send it to invite them.")) },
      { label: c.pinned ? "Unpin from top" : "Pin to top", icon: "pin", onSelect: () => {
          // shows at once; the server is told behind (put back if that fails)
          const before = data;
          setData((now) => [...(now ?? [])].map((x) => (x.id === c.id ? { ...x, pinned: !c.pinned } : x)).sort((x, y) => Number(!!y.pinned) - Number(!!x.pinned)));
          void PinService.set("community", c.id, !c.pinned).then(refresh, (e) => {
            setData(before ?? null);
            failed(e);
          });
        } },
      { label: "Copy link", icon: "link", onSelect: () => copyLink(link, "Link copied") },
      { type: "sep" },
      {
        label: c.muted ? "Unmute community" : "Mute community",
        icon: "bell",
        onSelect: () =>
          void CommunityService.setMuted(c.slug, !c.muted).then(() => {
            toast(c.muted ? `${c.name} unmuted` : `${c.name} muted`, "success");
            refresh();
          }, failed),
      },
      ...(manages ? ([{ label: "Community settings", icon: "sliders", onSelect: () => softNavigate(`${link}?settings=overview`) }] as MenuEntry[]) : []),
      ...(c.role !== "owner" && c.slug !== KLIQUE_SLUG
        ? ([
            { type: "sep" },
            {
              label: "Leave community",
              icon: "logout",
              danger: true,
              onSelect: async () => {
                if (await confirm({ title: `Leave ${c.name}?`, body: "You can join again later." })) await SpaceService.leave(c.slug).then(refresh, failed);
              },
            },
          ] as MenuEntry[])
        : []),
    ];
  };

  const tiles = items.map((c) => {
    const active = c.slug === activeSlug;
    return (
      <li key={c.id} className={cx("relative", horizontal ? "shrink-0" : "w-full")}>
        <ContextMenu items={menuFor(c)} label={`${c.name} options`}>
        <Link
          href={`/communities/${c.slug}`}
          onClick={(e) => {
            onNavigate?.();
            if (!inWorkspace || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
            e.preventDefault();
            if (!active || window.location.search) softNavigate(`/communities/${c.slug}`);
          }}
          // pointing at it is a strong hint: load it now if the background pass hasn't yet
          onPointerEnter={() => void prefetchCommunity(c.slug)}
          onFocus={() => void prefetchCommunity(c.slug)}
          onTouchStart={() => void prefetchCommunity(c.slug)}
          title={c.name}
          aria-label={`${c.name}${c.live ? ", live now" : ""}${c.unreadCount ? `, ${c.unreadCount} unread` : c.unread ? ", unread messages" : ""}${c.mentions ? `, ${c.mentions} mention you` : ""}`}
          aria-current={active ? "page" : undefined}
          className={cx("group flex flex-col items-center gap-1", horizontal ? "w-14" : "w-full")}
        >
          {/* the one you're in: a bar on the rail's left edge (a short one on hover) */}
          {!horizontal && (
            <span aria-hidden="true" className={cx("absolute top-1/2 left-0 w-1 -translate-y-1/2 rounded-r-full transition-all", active ? "h-8 bg-[#c8f560]" : "h-0 bg-ink group-hover:h-3")} />
          )}
          {/* someone's live in it: a red ring, and LIVE under it */}
          <span className={cx("relative block overflow-hidden transition-[border-radius,box-shadow]", horizontal ? "size-11" : "size-12", active ? "rounded-full ring-2 ring-[#c8f560] ring-offset-2 ring-offset-canvas" : c.live ? "rounded-full ring-2 ring-danger ring-offset-2 ring-offset-canvas" : "rounded-full opacity-80 transition-opacity group-hover:opacity-100")}>
            <Cover src={c.coverImage} seed={c.id} interest={c.interest} initialsOf={c.name} className={cx("size-full", c.muted && "opacity-50")} small />
          </span>
          {/* how many unseen messages (channels and your crews' chats); red when some mention you */}
          {(c.unreadCount ?? 0) > 0 || c.mentions > 0 ? (
            <CountBadge n={Math.max(c.unreadCount ?? 0, c.mentions)} mention={c.mentions > 0} className="absolute top-0 right-1 ring-2 ring-canvas" label="" />
          ) : (
            c.unread && <span className="absolute top-0 right-1 size-3 rounded-full bg-accent ring-2 ring-canvas" aria-hidden="true" />
          )}
          {c.live && <span aria-hidden="true" className={cx("absolute left-1/2 -translate-x-1/2 rounded-[4px] bg-danger px-1 font-mono text-[9px] leading-[13px] font-bold text-white ring-2 ring-canvas", horizontal ? "top-[38px]" : "top-[40px]")}>LIVE</span>}
          {horizontal && <span className={cx("w-full truncate px-1 text-center text-[12px] leading-tight", active ? "font-semibold text-ink" : "text-ink-muted group-hover:text-ink")}>{c.name}</span>}
        </Link>
        </ContextMenu>
      </li>
    );
  });

  // +: join a community, make one (Dec 2026); the first-time tour points at it (UserMe.joinTip, new accounts, once)
  const tour = !!user?.joinTip && !tourSkipped && !horizontal;
  const add = (
    <li className={cx("relative flex justify-center", horizontal ? "shrink-0 self-start" : "w-full", tour && "z-[60]")}>
      <Dropdown
        label="Add a community"
        align="left"
        items={[
          { label: "Join a community", icon: "search", onSelect: () => (setJoining(true), onNavigate?.()) },
          { label: "Create a community", icon: "plus", onSelect: () => (softNavigate("/communities/new"), onNavigate?.()) },
          { label: "Find communities", icon: "users", onSelect: () => (softNavigate("/communities"), onNavigate?.()) },
        ]}
        trigger={({ props }) => (
          <button {...props} title="Add a community" aria-label="Add a community" className={cx("flex items-center justify-center rounded-full border border-dashed text-ink-muted transition hover:border-ink hover:text-ink", horizontal ? "size-11" : "size-12", tour ? "border-transparent bg-accent text-black ring-4 ring-accent/40" : "border-line")}>
            <Icon name="plus" size={18} />
          </button>
        )}
      />
      {tour && (
        <div role="status" className="absolute top-1/2 left-full ml-3 w-60 -translate-y-1/2 rounded-[18px] bg-accent p-3.5 text-black shadow-xl">
          <p className="text-[15px] font-extrabold">Tap + to join your first community</p>
          <button type="button" onClick={skipTour} className="mt-1 text-[13px] font-bold underline">Skip</button>
        </div>
      )}
    </li>
  );

  return (
    <>
    {/* the tour: everything but + dimmed */}
    {tour && <div aria-hidden="true" onClick={skipTour} className="fixed inset-0 z-50 bg-black/60" />}
    {joining && <JoinCommunitiesModal open onClose={() => (setJoining(false), setTourSkipped(true))} />}
    <nav ref={navRef} aria-label="Your communities" className={horizontal ? "border-b border-line px-3 py-3" : "w-full"}>
      <ul className={horizontal ? "flex gap-2 overflow-x-auto no-bar" : "flex w-full flex-col items-center gap-2.5"}>
        {tiles}
        {add}
      </ul>
    </nav>
    </>
  );
}
