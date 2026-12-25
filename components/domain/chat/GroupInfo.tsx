"use client";

import { ProfileTrigger } from "@/components/providers/ProfileCardProvider";
import Link from "next/link";
import { useState } from "react";
import { ChannelService } from "@/app/services/ChannelService";
import { SpaceService } from "@/app/services/SpaceService";
import { SubcommunityService } from "@/app/services/SubcommunityService";
import { ShareButton } from "@/components/domain/ShareButton";
import { ReportDialog } from "@/components/domain/ReportDialog";
import { ChatMedia } from "@/components/domain/chat/ChatMedia";
import { ConfirmModal, RoleBadge } from "@/components/domain/space/parts";
import { useAuth } from "@/components/providers/AuthProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { Icon } from "@/components/ui/Icon";
import { Skeleton } from "@/components/ui/Skeleton";
import { useApi } from "@/lib/hooks/useApi";
import { LIMITS } from "@/lib/constants";
import { errorMessage } from "@/app/ApiCore";
import { groupLeaveLines } from "@/lib/groupLeave";
import { relativeStamp } from "@/lib/format";
import type { CommunityDTO, SubcommunityDTO } from "@/lib/types";
import { UserName } from "@/components/ui/UserName";
import { GroupRenewal } from "@/components/domain/space/GroupRenewal";
import { cx } from "@/components/ui/cx";

/**
 * A group's details (Dec 2026, the approved design; opened from its name): what it is, whose it is, its quick actions
 * (Join for the community's owner and admins, Add and Invite for the group's owner, Mute, Leave, Report), a paid one's
 * renewal, then Media, Links, Members, and Who left (its owner). Media and links come from the group's own rooms only.
 */
export function GroupInfo({ group: g, community: c, onNavigate, onChanged, onLeft }: { group: SubcommunityDTO; community?: CommunityDTO; onNavigate?: () => void; onChanged?: () => void; onLeft?: () => void }) {
  const toast = useToast();
  const { user } = useAuth();
  const parentHref = `/communities/${g.parent.slug}`;
  const base = `${parentHref}?g=${g.slug}`;
  const canSeeStaff = g.viewer.canView && !g.moderationOnly;
  const staff = useApi(canSeeStaff ? () => ChannelService.staff({ slug: g.parent.slug, sub: g.slug }) : null, [g.slug, g.viewer.role, canSeeStaff], { key: `staff:${g.parent.slug}:${g.slug}:${g.viewer.role}` });
  const v = g.viewer;
  // only the group's owner adds people and makes invite links (and the community's owner, Klique's admins)
  const owns = v.role === "owner" || !!v.canModerate;
  // the community's owner and admins (and Klique's) can step in themselves; a paid group: its owner and Klique only
  const parentRole = c?.viewer.role ?? null;
  const canJoin = !v.isMember && (!!user?.isAdmin || parentRole === "owner" || (parentRole === "admin" && !((g.price ?? 0) > 0)));
  const [tab, setTab] = useState<"media" | "members" | "left">("media");
  const [muted, setMuted] = useState(!!g.muted);
  const [leaving, setLeaving] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [busy, setBusy] = useState(false);

  const join = async () => {
    setBusy(true);
    try {
      await SpaceService.join(g.parent.slug, g.slug);
      toast(`You're in ${g.name}`, "success");
      onChanged?.();
    } catch (e) {
      toast(errorMessage(e), "error");
    }
    setBusy(false);
  };
  const mute = async () => {
    const next = !muted;
    setMuted(next);
    try {
      await SubcommunityService.mute(g.parent.slug, g.slug, next);
      toast(next ? `${g.name} muted` : `${g.name} unmuted`, "success");
    } catch (e) {
      setMuted(!next);
      toast(errorMessage(e), "error");
    }
  };

  const action = (icon: Parameters<typeof Icon>[0]["name"], label: string, onClick?: () => void, href?: string, danger?: boolean) => {
    const cls = cx("inline-flex h-9 items-center gap-1.5 rounded-full border border-line px-3.5 text-[13px] font-semibold transition hover:bg-raised", danger && "text-danger");
    return href ? (
      <Link key={label} href={href} onClick={onNavigate} className={cls}><Icon name={icon} size={14} /> {label}</Link>
    ) : (
      <button key={label} type="button" onClick={onClick} className={cls}><Icon name={icon} size={14} /> {label}</button>
    );
  };

  return (
    <div className="flex flex-col gap-6">
      <section>
        <Link href={parentHref} onClick={onNavigate} className="inline-flex items-center gap-1.5 text-[13px] font-medium text-accent-text hover:underline">
          <Icon name="arrow-left" size={13} /> Group of {g.parent.name}
        </Link>
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <Chip>
            <Icon name="lock" size={11} /> Private group
          </Chip>
          {v.role && <RoleBadge role={v.role} />}
        </div>
        {g.imageUrl ? <Avatar name={g.name} src={g.imageUrl} size={72} className="mt-4" /> : null}
        <h2 className="mt-3 text-xl font-semibold tracking-[-0.03em] break-words">{g.name}</h2>
        {/* a monthly group you pay for: paid up to, auto-renew, Top up */}
        <GroupRenewal g={g} className="mt-3" />
        <p className="mt-1.5 inline-flex items-center gap-1 text-[13px] text-ink-muted">
          <Icon name="users" size={13} /> {g.memberCount ?? 0}/{LIMITS.groupMembers} members
        </p>
        <p className={g.description ? "mt-3 text-sm leading-relaxed whitespace-pre-wrap text-ink" : "mt-3 text-sm text-ink-muted"}>{g.description || "No description yet."}</p>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {canJoin ? (
            <Button size="sm" variant="primary" onClick={() => void join()} disabled={busy}>
              <Icon name="userplus" size={13} /> Join
            </Button>
          ) : null}
          {v.isMember && owns ? action("userplus", "Add people", undefined, `${base}&view=members`) : null}
          {v.isMember && owns ? action("link", "Invite link", undefined, `${base}&settings=invites`) : null}
          {v.isMember ? action("bell", muted ? "Unmute" : "Mute", () => void mute()) : null}
          <ShareButton path={base} text={`${g.name} — ${g.parent.name} on klique`} label="Share" />
          {v.isMember && v.role !== "owner" ? action("logout", "Leave", () => setLeaving(true), undefined, true) : null}
          {v.isMember && v.role !== "owner" ? action("flag", "Report", () => setReporting(true)) : null}
        </div>
      </section>

      {canSeeStaff && (
        <section>
          <h3 className="eyebrow mb-3">Admins</h3>
          {staff.loading ? (
            <Skeleton className="h-10" />
          ) : (
            <ul className="space-y-1">
              {(staff.data ?? []).map((s) => (
                <li key={s.user.id}>
                  <ProfileTrigger handle={s.user.handle} className="flex items-center gap-3 rounded-control p-1.5 hover:bg-raised text-left">
                    <Avatar name={s.user.displayName} src={s.user.avatarUrl} frame={s.user.avatarFrame} size={36} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold"><UserName name={s.user.displayName} effect={s.user.nameEffect} /></span>
                      <span className="block truncate font-mono text-[12px] text-ink-muted">@{s.user.handle}</span>
                    </span>
                    <RoleBadge role={s.role} />
                  </ProfileTrigger>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {v.isMember || v.canModerate ? (
        <section className="border-t border-line pt-5">
          <div role="tablist" className="mb-3 flex flex-wrap gap-1.5">
            {(["media", "members", ...(owns ? (["left"] as const) : [])] as const).map((k) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={cx("h-8 rounded-full px-3.5 text-[13px] font-semibold", tab === k ? "bg-ink text-canvas" : "bg-raised text-ink")}>
                {k === "media" ? "Media and links" : k === "members" ? "Members" : "Who left"}
              </button>
            ))}
          </div>
          {tab === "media" ? (
            // the group's own rooms only: never the community's, never the board
            <ChatMedia load={(q) => SubcommunityService.media(g.parent.slug, g.slug, q)} cacheKey={`group:${g.parent.slug}:${g.slug}`} />
          ) : tab === "members" ? (
            <p className="text-sm text-ink-muted">
              {g.memberCount ?? 0} {g.memberCount === 1 ? "person" : "people"} in it.{" "}
              <Link href={`${base}&view=members`} onClick={onNavigate} className="font-semibold text-ink underline">See everyone{owns ? " and add people" : ""}</Link>
            </p>
          ) : (
            <WhoLeft slug={g.parent.slug} sub={g.slug} />
          )}
        </section>
      ) : null}

      <ConfirmModal
        open={leaving}
        onClose={() => setLeaving(false)}
        title={`Leave ${g.name}?`}
        description={groupLeaveLines(g).join(" ")}
        confirmLabel="Leave group"
        onConfirm={async () => {
          await SpaceService.leave(g.parent.slug, g.slug);
          toast(`You left ${g.name}`, "success");
          onLeft?.();
        }}
      />
      <ReportDialog open={reporting} onClose={() => setReporting(false)} targetType="subcommunity" targetId={g.id} subject="this group" />
    </div>
  );
}

/** Who left the group, newest first (its owner): themselves, or by leaving the community. */
function WhoLeft({ slug, sub }: { slug: string; sub: string }) {
  const [more, setMore] = useState<{ items: { user: { id: string; handle: string; displayName: string; avatarUrl: string | null }; leftAt: string; how: string }[]; next: string | null } | null>(null);
  const first = useApi(() => SubcommunityService.left(slug, sub), [slug, sub]);
  const items = [...(first.data?.items ?? []), ...(more?.items ?? [])];
  const next = more ? more.next : (first.data?.next ?? null);
  if (first.loading) return <Skeleton className="h-24" />;
  if (!items.length) return <p className="text-sm text-ink-muted">Nobody has left yet.</p>;
  return (
    <div>
      <ul className="space-y-1">
        {items.map((x) => (
          <li key={`${x.user.id}:${x.leftAt}`}>
            <ProfileTrigger handle={x.user.handle} className="flex w-full items-center gap-3 rounded-control p-1.5 text-left hover:bg-raised">
              <Avatar name={x.user.displayName} src={x.user.avatarUrl} size={34} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">{x.user.displayName}</span>
                <span className="block truncate text-[12px] text-ink-muted">{x.how === "left_community" ? "Left the community" : "Left"} · {relativeStamp(x.leftAt)}</span>
              </span>
            </ProfileTrigger>
          </li>
        ))}
      </ul>
      {next ? (
        <button type="button" onClick={() => void SubcommunityService.left(slug, sub, next).then((r) => setMore((m) => ({ items: [...(m?.items ?? []), ...r.data.items], next: r.data.next })))} className="mt-2 text-[13px] font-semibold underline">
          See more
        </button>
      ) : null}
    </div>
  );
}
