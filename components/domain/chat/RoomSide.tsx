"use client";

import { EmojiText } from "@/components/ui/CustomEmoji";
import { ChannelService, type SpaceRef } from "@/app/services/ChannelService";
import { SpaceService } from "@/app/services/SpaceService";
import { Avatar } from "@/components/ui/Avatar";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { Skeleton } from "@/components/ui/Skeleton";
import { cx } from "@/components/ui/cx";
import { useApi } from "@/lib/hooks/useApi";
import { formatDateShort } from "@/lib/format";
import type { ChannelDTO, ChannelMessageDTO, CommunityDTO, MemberDTO } from "@/lib/types";
import { CommunitySide } from "@/components/domain/space/CommunitySide";

const pinsKey = (space: SpaceRef, slug: string) => `room-pins:${space.slug}:${space.sub ?? ""}:${slug}`;

/**
 * The right side of a chat room on wide screens (Dec 2026, the desktop polish, like Discord's member list and Slack's
 * details): what the room is for, its pinned messages, who's around (staff first, then members online; only for those
 * allowed to see the member list), then the community's About and what's coming up. Hidden from the room's header (the
 * members button); boxes with nothing in them don't show.
 */
export function RoomSide({ space, channel, c, onJump }: { space: SpaceRef; channel: ChannelDTO; c: CommunityDTO; onJump?: (messageId: string) => void }) {
  const pins = useApi(() => ChannelService.pins(space, channel.slug), [space.slug, space.sub, channel.slug], { key: pinsKey(space, channel.slug) });
  const list = (pins.data ?? []).filter((m) => !m.deleted).slice(0, 5);
  const box = "rounded-card border border-line bg-surface p-4";
  return (
    <div className="h-full space-y-3 overflow-y-auto px-4 pt-[68px] pb-4">
      <section className={box}>
        <h2 className="flex items-center gap-1.5 text-[15px] font-semibold">
          <Icon name={channel.type === "announcement" ? "megaphone" : "hash"} size={15} className="text-ink-muted" />
          {channel.name}
        </h2>
        <p className="mt-1.5 text-[13.5px] leading-relaxed text-ink-muted">{channel.topic || "Say hi and talk about anything here."}</p>
      </section>
      {list.length > 0 && (
        <section className={box}>
          <h2 className="flex items-center gap-1.5 text-[15px] font-semibold">
            <Icon name="pushpin" size={14} className="text-ink-muted" /> Pinned
          </h2>
          <PinList items={list} onJump={onJump} />
        </section>
      )}
      {/* the member list is for the owner, admins and moderators (Nov 2026): nobody else sees who's in it */}
      {!space.sub && c.viewer.canSeeMembers && <RoomMembers slug={space.slug} />}
      {/* the community's About and Coming up, without its own frame */}
      <div className="[&>aside]:block [&>aside]:w-auto [&>aside]:border-0 [&>aside]:p-0">
        <CommunitySide c={c} />
      </div>
    </div>
  );
}

function PinList({ items, onJump }: { items: ChannelMessageDTO[]; onJump?: (id: string) => void }) {
  return (
    <ul className="mt-2 space-y-1">
      {items.map((m) => (
        <li key={m.id}>
          <button type="button" onClick={() => onJump?.(m.id)} className="-mx-2 block w-[calc(100%+1rem)] rounded-control px-2 py-1.5 text-left hover:bg-raised">
            <span className="block truncate text-[13px] font-semibold">{m.author.displayName}</span>
            <span className="line-clamp-2 text-[13px] text-ink-muted">{m.body ? <EmojiText text={m.body} size={16} /> : m.images.length ? "Picture" : "Message"}</span>
            <span className="block text-[12px] text-ink-muted">{formatDateShort(m.createdAt)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Staff (online ones bright, the rest greyed), then members online, like Discord's member list. */
function RoomMembers({ slug }: { slug: string }) {
  const staff = useApi(() => SpaceService.members(slug, undefined, 1, undefined, "admins"), [slug], { key: `room-staff:${slug}` });
  const online = useApi(() => SpaceService.members(slug, undefined, 1, undefined, "online"), [slug], { key: `room-online:${slug}` });
  if ((staff.loading && !staff.data) || (online.loading && !online.data)) {
    return (
      <section className="rounded-card border border-line bg-surface p-4">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="mt-3 h-8 w-full" />
        <Skeleton className="mt-2 h-8 w-full" />
      </section>
    );
  }
  const hidden = !!online.data?.onlineHidden;
  const onlineIds = new Set((online.data?.items ?? []).map((m) => m.user.id));
  const staffList = (staff.data?.items ?? []).slice().sort((a, b) => Number(onlineIds.has(b.user.id)) - Number(onlineIds.has(a.user.id)));
  const staffIds = new Set(staffList.map((m) => m.user.id));
  const others = hidden ? [] : (online.data?.items ?? []).filter((m) => !staffIds.has(m.user.id)).slice(0, 30);
  if (!staffList.length && !others.length) return null;
  return (
    <section aria-label="Members" className="rounded-card border border-line bg-surface p-4">
      {staffList.length > 0 && (
        <>
          <h2 className="text-[13px] font-semibold text-ink-muted">Staff · {staffList.length}</h2>
          <ul className="mt-1.5 space-y-0.5">
            {staffList.map((m) => (
              <MemberRow key={m.user.id} m={m} away={!hidden && !onlineIds.has(m.user.id)} />
            ))}
          </ul>
        </>
      )}
      {others.length > 0 && (
        <>
          <h2 className={cx("text-[13px] font-semibold text-ink-muted", staffList.length > 0 && "mt-3")}>Online · {Math.max(others.length, (online.data?.online ?? 0) - staffList.filter((m) => onlineIds.has(m.user.id)).length)}</h2>
          <ul className="mt-1.5 space-y-0.5">
            {others.map((m) => (
              <MemberRow key={m.user.id} m={m} />
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function MemberRow({ m, away }: { m: MemberDTO; away?: boolean }) {
  return (
    <li className={cx("flex h-9 items-center gap-2.5", away && "opacity-45")}>
      <span className="relative shrink-0">
        <Avatar name={m.user.displayName} src={m.user.avatarUrl} size={28} badge={m.roleBadge ? { icon: m.roleBadge.icon, label: m.roleBadge.name } : null} />
        {!away && <span aria-hidden className="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2 border-surface bg-[#22C55E]" />}
      </span>
      <span className="min-w-0 truncate text-[14px] font-medium">{m.user.displayName}</span>
      {(m.role !== "member" || m.roles?.[0]) && <span className="ml-auto max-w-[40%] shrink-0 truncate text-[12px] text-ink-muted capitalize">{m.role !== "member" ? m.role : m.roles?.[0]?.name}</span>}
    </li>
  );
}

/** The room header's Pins button: the pinned messages in a window, any of them a jump away. */
export function PinsModal({ open, onClose, space, channel, onJump }: { open: boolean; onClose: () => void; space: SpaceRef; channel: ChannelDTO; onJump: (id: string) => void }) {
  const pins = useApi(open ? () => ChannelService.pins(space, channel.slug) : null, [open, space.slug, space.sub, channel.slug], { key: pinsKey(space, channel.slug) });
  const list = (pins.data ?? []).filter((m) => !m.deleted);
  return (
    <Modal open={open} onClose={onClose} title={`Pinned in #${channel.name}`}>
      {pins.loading && !pins.data ? (
        <div className="space-y-2">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ) : list.length ? (
        <PinList
          items={list}
          onJump={(id) => {
            onClose();
            onJump(id);
          }}
        />
      ) : (
        <p className="text-[14px] text-ink-muted">Nothing pinned yet. Pin a message from its menu to keep it here.</p>
      )}
    </Modal>
  );
}
