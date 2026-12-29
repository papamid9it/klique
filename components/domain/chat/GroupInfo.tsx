"use client";

import { Linkified } from "@/components/ui/Linkified";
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
 * A group's details (the redesign, Dec 2026, Jonah's yes; the same as the app's): a cover with the picture on its edge,
 * the name and its facts as chips, the actions as even tiles (members: Mute, Share, Leave; its owner: Add, Invite,
 * Mute; outside: one big Join), an About card with the whole description (line breaks kept, folded after 6 lines) and
 * who made it, when, and whether it's invite only; a paid one's renewal; then its admins, and Media and links, Members
 * and Who left. Media and links come from the group's own rooms only.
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
  // a long description folds after 6 lines ("Read more")
  const [open, setOpen] = useState(false);
  const long = g.description.trim().split("\n").length > 6 || g.description.trim().length > 360;
  const maker = (staff.data ?? []).find((x) => x.role === "owner")?.user ?? null;
  const cover = g.imageUrl ?? c?.coverImage ?? null;
  const price = g.price ? `${g.price.toLocaleString("en-NG")} Hype${g.billing === "monthly" ? " / month" : ""}` : null;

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

  const tile = (icon: Parameters<typeof Icon>[0]["name"], label: string, onClick?: () => void, href?: string, tone?: "danger" | "main") => {
    const cls = cx("flex min-w-0 flex-1 flex-col items-center gap-1 rounded-[16px] px-1 py-2.5 text-[12.5px] font-bold transition", tone === "main" ? "bg-accent text-accent-ink hover:opacity-90" : "border border-line bg-surface hover:bg-raised", tone === "danger" && "text-danger");
    return href ? (
      <Link key={label} href={href} onClick={onNavigate} className={cls}><Icon name={icon} size={18} /> <span className="truncate">{label}</span></Link>
    ) : (
      <button key={label} type="button" onClick={onClick} className={cls}><Icon name={icon} size={18} /> <span className="truncate">{label}</span></button>
    );
  };
  const chip = (text: string, gold?: boolean) => <span key={text} className={cx("rounded-full px-2.5 py-1 text-[12px] font-bold", gold ? "bg-[#d9a43a]/20" : "bg-raised")}>{text}</span>;

  return (
    <div className="flex flex-col gap-4">
      <section>
        {/* the cover (the group's picture blurred, or the community's), the picture on its edge */}
        <div className="relative isolate h-24 w-full overflow-hidden rounded-[18px] bg-raised [transform:translateZ(0)]">
          {cover ? <img src={cover} alt="" className={cx("absolute inset-0 size-full object-cover", g.imageUrl && "scale-110 blur-xl")} /> : null}
          <div className="absolute inset-0 bg-black/20" />
        </div>
        <div className="relative z-10 -mt-10 ml-4 grid size-[80px] place-items-center overflow-hidden rounded-[24px] border-4 border-canvas bg-raised">
          {g.imageUrl ? <img src={g.imageUrl} alt="" className="size-full object-cover" /> : <Icon name="folder" size={28} className="text-ink-muted" />}
        </div>
        <h2 className="mt-3 text-[22px] font-black tracking-[-0.02em] break-words">{g.name}</h2>
        <Link href={parentHref} onClick={onNavigate} className="text-[13px] text-ink-muted hover:underline">Group in {g.parent.name}{v.role === "owner" ? " · you own it" : ""}</Link>
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          {chip(`${g.memberCount ?? 0} / ${LIMITS.groupMembers} members`)}
          {price ? chip(price, true) : null}
          {g.visibility === "private" ? chip("Invite only") : null}
          {v.role && <RoleBadge role={v.role} />}
        </div>
        {canJoin ? (
          <button type="button" disabled={busy} onClick={() => void join()} className="mt-4 h-12 w-full rounded-full bg-accent text-[15px] font-black text-accent-ink hover:opacity-90 disabled:opacity-60">
            {busy ? "Joining…" : price ? `Join · ${price}` : "Join"}
          </button>
        ) : v.isMember ? (
          <div className="mt-4 flex gap-2">
            {owns ? tile("userplus", "Add", undefined, `${base}&view=members`, "main") : null}
            {owns ? tile("link", "Invite", undefined, `${base}&settings=invites`) : null}
            {tile("bell", muted ? "Unmute" : "Mute", () => void mute())}
            {!owns ? <span className="flex min-w-0 flex-1 [&>*]:h-full [&>*]:w-full [&>*]:flex-col [&>*]:justify-center [&>*]:rounded-[16px]"><ShareButton path={base} text={`${g.name} — ${g.parent.name} on klique`} label="Share" /></span> : null}
            {v.role !== "owner" ? tile("logout", "Leave", () => setLeaving(true), undefined, "danger") : null}
          </div>
        ) : null}
        {/* a monthly group you pay for: paid up to, auto-renew, Top up */}
        <GroupRenewal g={g} className="mt-3" />
        {/* handing it over (Dec 2026): asked to own it, or waiting for the person asked */}
        {g.handover ? (
          <div className="mt-3 rounded-[16px] border border-line bg-surface p-3.5 text-[14px]">
            {g.handover.forYou ? (
              <>
                <p className="font-semibold">You&apos;ve been asked to own {g.name}.</p>
                <p className="mt-0.5 text-ink-muted">You&apos;d run it: its members, rooms and settings. Its money stays the community&apos;s.</p>
                <div className="mt-3 flex gap-2">
                  <Button size="sm" variant="primary" onClick={() => void SpaceService.answerHandover(g.parent.slug, g.slug, true).then(() => (toast(`You own ${g.name} now`, "success"), onChanged?.()), (e) => toast(errorMessage(e), "error"))}>Accept</Button>
                  <Button size="sm" onClick={() => void SpaceService.answerHandover(g.parent.slug, g.slug, false).then(() => onChanged?.(), (e) => toast(errorMessage(e), "error"))}>No thanks</Button>
                </div>
              </>
            ) : (
              <div className="flex items-center gap-3">
                <p className="min-w-0 flex-1">Waiting for <span className="font-semibold">{g.handover.to.displayName}</span> to accept owning it.</p>
                <Button size="sm" onClick={() => void SpaceService.answerHandover(g.parent.slug, g.slug, false).then(() => onChanged?.(), (e) => toast(errorMessage(e), "error"))}>Cancel</Button>
              </div>
            )}
          </div>
        ) : null}
        {/* the community's owner: take the group back, whoever runs it (even when its owner has left) */}
        {c?.viewer.role === "owner" && v.role !== "owner" ? (
          <button type="button" onClick={() => user && void SpaceService.transferOwnership(g.parent.slug, user.id, g.slug).then(() => (toast(`You own ${g.name} now`, "success"), onChanged?.()), (e) => toast(errorMessage(e), "error"))} className="mt-3 text-[13px] font-bold text-ink-muted hover:text-ink hover:underline">
            Take this group back
          </button>
        ) : null}
      </section>

      {/* About: the whole description, its own line breaks kept, folded after 6 lines */}
      <section className="rounded-[20px] border border-line bg-surface p-4">
        <h3 className="mb-1.5 text-[11px] font-extrabold tracking-[0.08em] text-ink-muted uppercase">About</h3>
        {g.description.trim() ? (
          <>
            <p className={cx("text-[15px] leading-relaxed break-words whitespace-pre-wrap text-ink", long && !open && "line-clamp-6")}><Linkified text={g.description.trim()} /></p>
            {long ? <button type="button" onClick={() => setOpen((o) => !o)} className="mt-1.5 text-[14px] font-extrabold">{open ? "Show less" : "Read more"}</button> : null}
          </>
        ) : (
          <>
            <p className="text-[15px] text-ink-muted">No description yet.</p>
            {owns ? <Link href={`${base}&settings=overview`} onClick={onNavigate} className="mt-1.5 inline-block text-[14px] font-extrabold">Add a description</Link> : null}
          </>
        )}
        <div className="mt-3 space-y-2 border-t border-line pt-3 text-[14px]">
          {maker ? (
            <p className="flex items-center gap-2"><Icon name="asterisk" size={14} className="text-ink-muted" /> Made by <ProfileTrigger handle={maker.handle} className="font-bold hover:underline">@{maker.handle}</ProfileTrigger></p>
          ) : null}
          <p className="flex items-center gap-2"><Icon name="calendar" size={14} className="text-ink-muted" /> Started {new Date(g.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</p>
          <p className="flex items-center gap-2"><Icon name={g.visibility === "private" ? "lock" : "globe"} size={14} className="text-ink-muted" /> {g.visibility === "private" ? (c?.leaversNeedInvite ? "Invite only · people who leave need a new invite" : "Invite only") : `Open to ${g.parent.name}'s members`}</p>
        </div>
        {v.isMember && v.role !== "owner" ? <button type="button" onClick={() => setReporting(true)} className="mt-3 text-[13px] font-bold text-danger hover:underline">Report group</button> : null}
      </section>

      {canSeeStaff && (
        <section className="rounded-[20px] border border-line bg-surface p-4">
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
        <section className="rounded-[20px] border border-line bg-surface p-4">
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
              <Link href={`${base}&view=members`} onClick={onNavigate} className="font-semibold text-ink underline">See everyone</Link>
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
                <span className="block truncate text-[12px] text-ink-muted">{x.how === "left_community" ? "Left the community" : x.how === "lapsed" ? "Month ended" : "Left"} · {relativeStamp(x.leftAt)}</span>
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
