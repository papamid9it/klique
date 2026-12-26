"use client";

import { CommunityService } from "@/app/services/CommunityService";
import { useState } from "react";
import { errorMessage } from "@/app/ApiCore";
import { SpaceService } from "@/app/services/SpaceService";
import { LiveService } from "@/app/services/LiveService";
import { PersonRow } from "@/components/domain/PersonRow";
import { ReportDialog } from "@/components/domain/ReportDialog";
import { useAuth } from "@/components/providers/AuthProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { Button, Spinner } from "@/components/ui/Button";
import { Avatar } from "@/components/ui/Avatar";
import { Icon, type IconName } from "@/components/ui/Icon";
import { ProfileTrigger } from "@/components/providers/ProfileCardProvider";
import { RowSkeleton } from "@/components/ui/Skeleton";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { useApi, useDebounced, useNow, usePaged } from "@/lib/hooks/useApi";
import { cx } from "@/components/ui/cx";
import { useSteps } from "@/lib/hooks/useSteps";
import type { MemberDTO, Role } from "@/lib/types";
import { ConfirmModal, RoleBadge } from "./parts";
import { RowMenu, SubPage } from "./SettingsList";
import type { MenuEntry } from "@/components/ui/Dropdown";
import { useSubPage } from "@/lib/hooks/useSubPage";
import { AddMembersModal } from "./AddMembersModal";
import { LIMITS } from "@/lib/constants";
import { EntryAnswers } from "./EntryQuestions";
import { Modal } from "@/components/ui/Modal";
import { GroupModModal } from "./GroupModModal";
import { PostBanModal } from "./PostBanModal";
import { EventBanModal } from "./EventBanModal";
import { TimeoutModal, timeLeft } from "./TimeoutModal";
import { MemberRolesModal, RoleChip } from "./RolesPanel";
import { compactCount } from "@/lib/format";

const isTimedOut = (m: MemberDTO, now: Date | null) => !!now && !!m.timedOutUntil && +new Date(m.timedOutUntil) > +now;

/** For a group: what the "Add members" button needs (shown to the group's owners and admins). */
export interface GroupAdding {
  name: string;
  communityName: string;
  memberCount: number;
  canAdd: boolean;
  onChanged?: () => void;
}

export function MembersPanel({ slug, subSlug, group }: { slug: string; subSlug?: string; group?: GroupAdding }) {
  const { user } = useAuth();
  // a group: the community's owner (or Klique) can hand it over too, at once (Dec 2026)
  const community = useApi(subSlug ? () => CommunityService.get(slug) : null, [slug, subSlug], { key: `community:${slug}` });
  const boss = !!subSlug && !!user && (community.data?.viewer.role === "owner" || !!user.isAdmin);
  const toast = useToast();
  const [q, setQ] = useState("");
  const dq = useDebounced(q.trim());
  // All, or who's online now, the owner, admins and moderators, or people who joined in the last two weeks (as in the app)
  const [filter, setFilter] = useState<"online" | "admins" | "new" | null>(null);
  const { items, loading, loadingMore, error, hasMore, loadMore, reload, setItems } = usePaged<MemberDTO>((p) => SpaceService.members(slug, subSlug, p, dq || undefined, filter ?? undefined), [slug, subSlug, dq, filter], { keepPrevious: true, key: `members:${slug}:${subSlug ?? ""}:${dq}:${filter ?? ""}` });
  // how many in all, and online now (sent with the first page of "All")
  const counts = useApi(() => SpaceService.members(slug, subSlug, 1), [slug, subSlug], { key: `members-counts:${slug}:${subSlug ?? ""}` }).data;
  const [removing, setRemoving] = useState<{ m: MemberDTO; ban: boolean } | null>(null);
  const [reporting, setReporting] = useState<MemberDTO | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [handingOver, setHandingOver] = useState<MemberDTO | null>(null);
  const [adding, setAdding] = useState(false);
  const now = useNow(30_000);
  const [editingRoles, setEditingRoles] = useState<MemberDTO | null>(null);
  const [namingMod, setNamingMod] = useState<MemberDTO | null>(null);
  const [timingOut, setTimingOut] = useState<{ m: MemberDTO; lifting: boolean } | null>(null);
  // a member's own page (?page=<user id>; Back returns to the list)
  const { page: openId, open: openMember, back: closeMember } = useSubPage();
  const setOpenId = (id: string | null) => (id ? openMember(id) : closeMember());
  // "are you sure?" for what changes someone's standing with one click
  const [passing, setPassing] = useState<MemberDTO | null>(null);
  const [asking, setAsking] = useState<{ title: string; description: string; label: string; danger?: boolean; run: () => Promise<void> } | null>(null);
  const [postBanning, setPostBanning] = useState<MemberDTO | null>(null);
  const [eventBanning, setEventBanning] = useState<MemberDTO | null>(null);
  const opened = openId ? (items.find((x) => x.user.id === openId) ?? null) : null;
  // an option that opens its own window, over the member's page
  const swap = (next: () => void) => next();
  // a choice in the member window, with a few words on what it does (as in the app)
  const option = (label: string, icon: IconName, onClick: () => void, busy = false, danger = false, hint?: string) => (
    <button type="button" key={label} disabled={busy} onClick={onClick} className={cx("flex min-h-10 w-full items-center gap-2.5 rounded-control px-3 py-1.5 text-left text-sm font-medium hover:bg-raised disabled:opacity-60", danger && "text-danger")}>
      {busy ? <Spinner size={15} /> : <Icon name={icon} size={15} className="shrink-0" />}
      <span className="min-w-0 flex-1">
        <span className="block">{label}</span>
        {hint && <span className="block text-[12.5px] font-normal text-ink-muted">{hint}</span>}
      </span>
    </button>
  );
  const section = (title: string, items: React.ReactNode[]) => {
    const shown = items.filter(Boolean);
    return shown.length ? (
      <div key={title} className="space-y-0.5 border-t border-line pt-2">
        <p className="px-3 pb-1 text-[12px] font-semibold text-ink-muted">{title}</p>
        {shown}
      </div>
    ) : null;
  };
  async function liftPostBan(m: MemberDTO) {
    setBusyId(m.user.id);
    try {
      await SpaceService.setPostBan(slug, m.user.id, 0);
      setItems((prev) => prev.map((x) => (x.user.id === m.user.id ? { ...x, postBan: null } : x)));
      toast(`${m.user.displayName} can write in Posts and Boards again`, "success");
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setBusyId(null);
    }
  }
  async function liftEventBan(m: MemberDTO) {
    setBusyId(m.user.id);
    try {
      await SpaceService.setEventBan(slug, m.user.id, 0);
      setItems((prev) => prev.map((x) => (x.user.id === m.user.id ? { ...x, eventBan: null } : x)));
      toast(`${m.user.displayName} can suggest events again`, "success");
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setBusyId(null);
    }
  }
  const iOwn = !!user && items.some((x) => x.user.id === user.id && x.role === "owner");

  async function changeRole(m: MemberDTO, role: Exclude<Role, "owner">) {
    setBusyId(m.user.id);
    try {
      await SpaceService.changeRole(slug, m.user.id, role, subSlug);
      setItems((prev) => prev.map((x) => (x.user.id === m.user.id ? { ...x, role } : x)));
      toast(`${m.user.displayName} is now ${role === "admin" ? "an admin" : "a member"}`, "success");
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setBusyId(null);
    }
  }

  const addBar =
    group && subSlug && group.canAdd ? (
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-card border border-line bg-surface px-4 py-3">
        <p className="text-sm text-ink-muted">
          <span className="font-semibold text-ink">
            {group.memberCount}/{LIMITS.groupMembers}
          </span>{" "}
          people. Only people you add can see this group.
        </p>
        <Button size="sm" variant="primary" onClick={() => setAdding(true)} disabled={group.memberCount >= LIMITS.groupMembers}>
          <Icon name="userplus" size={14} /> {group.memberCount >= LIMITS.groupMembers ? "Group is full" : "Add members"}
        </Button>
        {adding && (
          <AddMembersModal
            slug={slug}
            subSlug={subSlug}
            groupName={group.name}
            communityName={group.communityName}
            memberCount={group.memberCount}
            onClose={() => setAdding(false)}
            onAdded={() => {
              void reload();
              group.onChanged?.();
            }}
          />
        )}
      </div>
    ) : null;

  const steps = useSteps(items.length, hasMore, loadingMore, loadMore, `${slug}:${subSlug ?? ""}:${dq}`);

  const search = (
    <>
    {counts?.total !== undefined && (
      <p className="mb-2 text-sm text-ink-muted">
        {counts.total.toLocaleString("en-NG")} {counts.total === 1 ? "person" : "people"}
        {counts.online ? ` · ${compactCount(counts.online)} online` : ""}
      </p>
    )}
    <label className="relative mb-3 block">
      <span className="sr-only">Search members by name</span>
      <Icon name="search" size={15} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-ink-muted" />
      <input type="search" maxLength={80} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search members by name or @handle" className="h-10 w-full rounded-full border border-line bg-surface pr-3 pl-10 text-sm text-ink placeholder:text-ink-muted/70 focus:border-accent-text focus:outline-none" />
    </label>
    <div role="radiogroup" aria-label="Show" className="mb-4 flex flex-wrap gap-2">
      {([[null, "All"], ["online", "Online"], ["admins", "Admins"], ["new", "New"]] as const).filter(([id]) => !(id === "online" && counts?.onlineHidden)).map(([id, label]) => (
        <button key={label} type="button" role="radio" aria-checked={filter === id} onClick={() => setFilter(id)} className={cx("h-8 rounded-control border px-3.5 text-sm font-semibold transition", filter === id ? "border-ink bg-ink text-canvas" : "border-line bg-surface text-ink hover:bg-raised")}>
          {label}
        </button>
      ))}
    </div>
    </>
  );

  if (loading && items.length === 0) return <div>{addBar}{search}<RowSkeleton /></div>;
  if (error) return <div>{addBar}{search}<ErrorState message={error} onRetry={reload} /></div>;
  if (!items.length) return <div>{addBar}{search}<EmptyState icon="users" title={dq ? `No members match “${dq}”` : "No members to show"} compact /></div>;

  const rows = items.slice(0, steps.shown).map((m) => (
        <PersonRow
          key={m.user.id}
          user={m.user}
          badge={m.roleBadge ? { icon: m.roleBadge.icon, label: m.roleBadge.name } : null}
          onOpen={() => setOpenId(m.user.id)}
          action={
            <div className="flex flex-wrap items-center justify-end gap-1.5">
              <RoleBadge role={m.role} />
              {m.title ? <span className="inline-flex items-center rounded-full border border-line px-2 py-0.5 text-[12px] font-semibold text-ink">{m.title}</span> : null}
              {m.roles?.filter((r) => r.name !== "Admin").slice(0, 3).map((r) => <RoleChip key={r.id} role={r} className="hidden sm:inline-flex" />)}
              {isTimedOut(m, now) && (
                <span className="inline-flex items-center gap-1 rounded-full border border-danger/40 px-2 py-0.5 text-[12px] font-semibold text-danger" title={m.timeoutReason ?? undefined}>
                  <Icon name="clock" size={11} /> Muted · {timeLeft(m.timedOutUntil!, now!)}
                </span>
              )}
              {m.postBan && (
                <span className="inline-flex items-center gap-1 rounded-full border border-danger/40 px-2 py-0.5 text-[12px] font-semibold text-danger" title={m.postBan.reason ?? undefined}>
                  <Icon name="ban" size={11} /> Can&apos;t post
                </span>
              )}
              {m.eventBan && (
                <span className="inline-flex items-center gap-1 rounded-full border border-danger/40 px-2 py-0.5 text-[12px] font-semibold text-danger" title={m.eventBan.reason ?? undefined}>
                  <Icon name="ban" size={11} /> No events
                </span>
              )}
              {m.answers?.length ? <span className="inline-flex items-center rounded-full border border-line px-2 py-0.5 text-[12px] font-semibold text-ink-muted" title="They answered the questions to join: open them to read">Answered</span> : null}
              {now && +now - +new Date(m.joinedAt) < 14 * 86_400_000 && <span className="inline-flex items-center rounded-full border border-line px-2 py-0.5 text-[12px] font-semibold text-ink-muted">New</span>}
              <RowMenu
                label={`${m.user.displayName} options`}
                items={[
                  { label: "Open", icon: "chevron-right", onSelect: () => setOpenId(m.user.id) },
                  ...(!subSlug && m.canEditRoles ? ([{ label: "Roles", icon: "shield", onSelect: () => setEditingRoles(m) }] as MenuEntry[]) : []),
                  ...(m.canTimeout ? ([{ label: isTimedOut(m, now) ? "Unmute" : "Mute", icon: "clock", onSelect: () => setTimingOut({ m, lifting: isTimedOut(m, now) }) }] as MenuEntry[]) : []),
                  ...(m.canRemove ? ([{ type: "sep" }, { label: "Remove", icon: "logout", danger: true, onSelect: () => setRemoving({ m, ban: false }) }, { label: "Ban", icon: "ban", danger: true, onSelect: () => setRemoving({ m, ban: true }) }] as MenuEntry[]) : []),
                ]}
              />
            </div>
          }
        />
  ));

  return (
    <div className="space-y-2">
      {!opened && addBar}
      {!opened && search}
      {!opened && rows}
      {opened && (
        <SubPage onBack={() => setOpenId(null)} title={opened.user.displayName} line={`@${opened.user.handle} · Joined ${new Date(opened.joinedAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}`}>
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <Avatar name={opened.user.displayName} src={opened.user.avatarUrl} frame={opened.user.avatarFrame} size={56} />
              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                <RoleBadge role={opened.role} />
                {opened.title ? <span className="rounded-full border border-line px-2 py-0.5 text-[12px] font-semibold text-ink">{opened.title}</span> : null}
                {opened.roles?.filter((r) => r.name !== "Admin").map((r) => <RoleChip key={r.id} role={r} />)}
              </div>
            </div>
            {isTimedOut(opened, now) && <p className="rounded-control border border-danger/40 px-3 py-2 text-sm text-ink">Muted · {timeLeft(opened.timedOutUntil!, now!)}{opened.timeoutReason ? `. ${opened.timeoutReason}` : ""}</p>}
            {opened.postBan && <p className="rounded-control border border-danger/40 px-3 py-2 text-sm text-ink">Can&apos;t write in Posts or on Boards{opened.postBan.until && now ? ` · ${timeLeft(opened.postBan.until, now)}` : " until it's lifted"}{opened.postBan.reason ? `. ${opened.postBan.reason}` : ""}. They can still chat.</p>}
            {opened.eventBan && <p className="rounded-control border border-danger/40 px-3 py-2 text-sm text-ink">Can&apos;t suggest events{opened.eventBan.until && now ? ` · ${timeLeft(opened.eventBan.until, now)}` : " until it's lifted"}{opened.eventBan.reason ? `. ${opened.eventBan.reason}` : ""}.</p>}
            {opened.answers?.length ? <EntryAnswers answers={opened.answers} /> : null}
            <div className="space-y-2">
              <div className="space-y-0.5">
                <ProfileTrigger handle={opened.user.handle} className="flex h-10 w-full items-center gap-2.5 rounded-control px-3 text-left text-sm font-medium hover:bg-raised">
                  <Icon name="user" size={15} /> View profile
                </ProfileTrigger>
                {user && opened.user.id !== user.id && option("Report", "flag", () => swap(() => setReporting(opened)), false, false, "Tell the Klique team")}
              </div>
              {section("Manage", [
                opened.canChangeRole && opened.role !== "owner" && option(opened.role === "admin" ? "Make member" : "Make admin", "shield", () => swap(() => setAsking(opened.role === "admin" ? { title: `Make ${opened.user.displayName} a member?`, description: "They'll stop being an admin here.", label: "Make member", run: () => changeRole(opened, "member") } : { title: `Make ${opened.user.displayName} an admin?`, description: "They'll be able to manage members, channels and events here.", label: "Make admin", danger: false, run: () => changeRole(opened, "admin") })), busyId === opened.user.id, false, opened.role === "admin" ? "They stop running things here" : "They can help run everything"),
                opened.canEditRoles && option("Roles", "shield", () => swap(() => setEditingRoles(opened)), false, false, "Give or take away roles"),
                opened.canEditMod && option("Title and powers", "shield", () => swap(() => setNamingMod(opened)), false, false, "What they can do in this group"),
                opened.canLivePass && option(opened.livePassUntil ? "Stop them going live" : "Let them go live", "live", () => swap(() => setPassing(opened)), false, false, opened.livePassUntil ? `Can go live until ${new Date(opened.livePassUntil).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}` : "For a few hours, a day or a week"),
              ])}
              {/* gentle first, strongest last */}
              {section("Take action", [
                opened.canTimeout && option(isTimedOut(opened, now) ? "Unmute" : "Mute", "clock", () => swap(() => setTimingOut({ m: opened, lifting: isTimedOut(opened, now) })), false, false, isTimedOut(opened, now) ? "Let them write again now" : "They can read but not write for a while"),
                opened.canPostBan && (opened.postBan ? option("Let them post again", "check", () => swap(() => setAsking({ title: `Let ${opened.user.displayName} post again?`, description: "They'll be able to post and comment in Posts and on Boards.", label: "Let them post", danger: false, run: () => liftPostBan(opened) })), busyId === opened.user.id, false, "In Posts and on the board") : option("Stop them posting", "ban", () => swap(() => setPostBanning(opened)), false, false, "No Posts or board. They can still chat")),
                opened.canPostBan && (opened.eventBan ? option("Let them suggest events", "check", () => swap(() => setAsking({ title: `Let ${opened.user.displayName} suggest events again?`, description: "They'll be able to send events in for approval here.", label: "Let them", danger: false, run: () => liftEventBan(opened) })), busyId === opened.user.id, false, "Send events in for approval") : option("Stop them suggesting events", "calendar", () => swap(() => setEventBanning(opened)), false, false, "For a day, a week, a month or until lifted")),
                opened.canRemove && option("Remove", "logout", () => swap(() => setRemoving({ m: opened, ban: false })), false, false, "They can join again"),
                opened.canRemove && option("Ban", "ban", () => swap(() => setRemoving({ m: opened, ban: true })), false, true, "Removed for good"),
              ])}
              {section("Owner only", [(iOwn || boss) && opened.user.id !== user?.id && opened.role !== "owner" && option(subSlug ? "Hand the group over" : "Make owner", "shield", () => swap(() => setHandingOver(opened)), false, false, subSlug ? (iOwn ? "They accept first. You become a member" : "They own it at once") : "Hand the community over. You stay an admin")])}
            </div>
          </div>
        </SubPage>
      )}
      {passing && <LivePassModal slug={slug} m={passing} onClose={() => setPassing(null)} onDone={() => (setPassing(null), void reload())} />}
      {eventBanning && (
        <EventBanModal
          slug={slug}
          user={eventBanning.user}
          onClose={() => setEventBanning(null)}
          onDone={(eventBan) => {
            const id = eventBanning.user.id;
            setItems((prev) => prev.map((x) => (x.user.id === id ? { ...x, eventBan } : x)));
            setEventBanning(null);
          }}
        />
      )}
      {postBanning && (
        <PostBanModal
          slug={slug}
          user={postBanning.user}
          onClose={() => setPostBanning(null)}
          onDone={(postBan) => {
            const id = postBanning.user.id;
            setItems((prev) => prev.map((x) => (x.user.id === id ? { ...x, postBan } : x)));
            setPostBanning(null);
          }}
        />
      )}
      {steps.canMore && !opened && (
        <div className="flex justify-center pt-2">
          <Button onClick={steps.more} loading={steps.waiting}>See more</Button>
        </div>
      )}

      {namingMod && subSlug && (
        <GroupModModal
          slug={slug}
          subSlug={subSlug}
          member={namingMod}
          onClose={() => setNamingMod(null)}
          onSaved={(title, powers) => {
            const id = namingMod.user.id;
            setItems((prev) => prev.map((x) => (x.user.id === id ? { ...x, title, powers } : x)));
            setNamingMod(null);
          }}
        />
      )}
      {editingRoles && (
        <MemberRolesModal
          slug={slug}
          user={editingRoles.user}
          current={(editingRoles.roles ?? []).map((r) => r.id)}
          onClose={() => setEditingRoles(null)}
          onSaved={(roles) => {
            const id = editingRoles.user.id;
            const admin = roles.some((r) => r.builtin === "admin");
            setItems((prev) => prev.map((x) => (x.user.id === id ? { ...x, roles, role: x.role === "owner" ? x.role : admin ? "admin" : "member" } : x)));
            setEditingRoles(null);
          }}
        />
      )}
      {timingOut && (
        <TimeoutModal
          slug={slug}
          user={timingOut.m.user}
          lifting={timingOut.lifting}
          onClose={() => setTimingOut(null)}
          onDone={(until) => {
            const id = timingOut.m.user.id;
            setItems((prev) => prev.map((x) => (x.user.id === id ? { ...x, timedOutUntil: until } : x)));
            setTimingOut(null);
          }}
        />
      )}

      <ConfirmModal open={!!asking} onClose={() => setAsking(null)} title={asking?.title ?? ""} description={asking?.description} confirmLabel={asking?.label ?? ""} danger={asking?.danger ?? true} onConfirm={async () => {
        await asking?.run();
        setAsking(null);
      }} />
      <ConfirmModal
        open={!!handingOver}
        onClose={() => setHandingOver(null)}
        title={subSlug ? `Hand the group to ${handingOver?.user.displayName ?? ""}?` : `Make ${handingOver?.user.displayName ?? ""} the owner?`}
        description={subSlug ? (iOwn ? "They're asked first, and nothing changes until they accept. Then they own it and you're an ordinary member." : "They own it at once, and everyone in it is told.") : "They get full control, including deleting it. You stay on as an admin and can't undo this yourself."}
        confirmLabel={subSlug ? (iOwn ? "Ask them" : "Hand it over") : "Hand over ownership"}
        onConfirm={async () => {
          if (!handingOver) return;
          const res = (await SpaceService.transferOwnership(slug, handingOver.user.id, subSlug)) as { data?: { offered?: boolean } };
          if (res?.data?.offered) toast(`Asked ${handingOver.user.displayName}. Nothing changes until they accept.`, "success");
          else {
            setItems((prev) => prev.map((x) => (x.user.id === handingOver.user.id ? { ...x, role: "owner" } : x.role === "owner" ? { ...x, role: subSlug ? "member" : "admin" } : x)));
            toast(`${handingOver.user.displayName} is now the owner`, "success");
          }
          setHandingOver(null);
        }}
      />

      <ConfirmModal
        open={!!removing}
        onClose={() => setRemoving(null)}
        title={removing?.ban ? `Ban ${removing.m.user.displayName}?` : `Remove ${removing?.m.user.displayName ?? ""}?`}
        description={removing?.ban ? "They'll be removed and won't be able to rejoin." : "They'll be removed but can join again later."}
        confirmLabel={removing?.ban ? "Ban member" : "Remove member"}
        onConfirm={async () => {
          if (!removing) return;
          await SpaceService.removeMember(slug, removing.m.user.id, { ban: removing.ban, subSlug });
          setItems((prev) => prev.filter((x) => x.user.id !== removing.m.user.id));
          toast(removing.ban ? "Member banned" : "Member removed", "success");
        }}
      />
      {reporting && <ReportDialog open onClose={() => setReporting(null)} targetType="user" targetId={reporting.user.id} subject={`@${reporting.user.handle}`} />}
    </div>
  );
}

/** Let a member go live here for a while (or stop it): they're told. */
function LivePassModal({ slug, m, onClose, onDone }: { slug: string; m: MemberDTO; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState<number | null>(null);
  const run = async (hours: number) => {
    setBusy(hours);
    try {
      await LiveService.pass(slug, m.user.id, hours);
      toast(hours ? `${m.user.displayName} can go live` : `${m.user.displayName} can't go live now`, "success");
      onDone();
    } catch (e) {
      toast(errorMessage(e), "error");
      setBusy(null);
    }
  };
  return (
    <Modal open onClose={onClose} title={m.livePassUntil ? `Stop ${m.user.displayName} going live?` : `Let ${m.user.displayName} go live`} description={m.livePassUntil ? "They won't be able to start a stream here." : "One stream at a time in the community. They're told."} size="sm">
      <div className="space-y-2">
        {m.livePassUntil ? (
          <Button variant="danger" className="w-full" loading={busy === 0} onClick={() => void run(0)}>Stop it</Button>
        ) : (
          ([[3, "For 3 hours"], [24, "For a day"], [24 * 7, "For a week"], [24 * 30, "For a month"]] as const).map(([h, label]) => (
            <Button key={h} className="w-full" loading={busy === h} disabled={busy !== null} onClick={() => void run(h)}>{label}</Button>
          ))
        )}
      </div>
    </Modal>
  );
}
