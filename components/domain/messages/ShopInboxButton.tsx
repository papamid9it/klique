"use client";

import Link from "next/link";
import { ShopInboxService } from "@/app/services/ShopInboxService";
import { useRealtimeEvent } from "@/components/providers/RealtimeProvider";
import { Avatar } from "@/components/ui/Avatar";
import { Icon } from "@/components/ui/Icon";
import { useApi } from "@/lib/hooks/useApi";
import { lookTop } from "@/lib/shop-looks";
import type { MyShopInboxDTO } from "@/lib/types";

/**
 * The Shop button at the top of Messages (Dec 2026), for whoever runs a shop and only them: in the shop's look (its
 * colours, the community's picture, the shop's name) with its own unread count. Shop chats never mix with your own.
 */
export function ShopInboxButtons({ onNavigate }: { onNavigate?: () => void }) {
  const shops = useApi(() => ShopInboxService.mine(), [], { key: "shop-inboxes" });
  useRealtimeEvent(() => void shops.reload(), { filter: (e) => e.type === "dm", debounceMs: 600 });
  if (!shops.data?.length) return null;
  return (
    <ul className="space-y-1.5 px-2 pt-2">
      {shops.data.map((s) => (
        <li key={s.slug}>
          <ShopInboxButton s={s} onNavigate={onNavigate} />
        </li>
      ))}
    </ul>
  );
}

function ShopInboxButton({ s, onNavigate }: { s: MyShopInboxDTO; onNavigate?: () => void }) {
  const top = lookTop(s.look);
  return (
    <Link
      href={`/messages/shop/${s.slug}`}
      onClick={onNavigate}
      className="flex items-center gap-3 rounded-[16px] border border-line px-3 py-2.5 transition hover:opacity-90"
      style={top ? { background: top.bg, color: top.ink, borderColor: top.line } : undefined}
    >
      <span className="relative shrink-0">
        <Avatar name={s.name} src={s.avatarUrl} size={36} />
        <span className="absolute -right-1 -bottom-1 grid size-[18px] place-items-center rounded-full bg-ink text-canvas ring-2 ring-surface"><Icon name="bag" size={10} /></span>
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-bold">{s.name}</span>
        <span className="block truncate text-[13px] opacity-75">{s.closed ? "Shop closed · chats are read-only" : s.unread ? `${s.unread} new ${s.unread === 1 ? "message" : "messages"}` : "Shop messages"}</span>
      </span>
      {s.unread ? (
        <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-accent px-1.5 text-[12px] leading-none font-bold text-accent-ink" aria-label={`${s.unread} unread`}>
          {s.unread > 99 ? "99+" : s.unread}
        </span>
      ) : (
        <Icon name="chevron-right" size={16} className="shrink-0 opacity-60" />
      )}
    </Link>
  );
}

/**
 * A new message in a shop you run (Dec 2026): a red dot on the Messages icon, never added to your own unread count
 * (the number is on the Shop button). The same list as the Shop button, so reading the shop's chats clears both.
 */
export function useShopNew(authed: boolean): boolean {
  const shops = useApi(authed ? () => ShopInboxService.mine() : null, [authed], { key: "shop-inboxes" });
  useRealtimeEvent(() => void shops.reload(), { filter: (e) => e.type === "dm", debounceMs: 600 });
  return authed && !!shops.data?.some((s) => s.unread > 0);
}
