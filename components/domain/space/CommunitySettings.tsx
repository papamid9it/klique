"use client";

import { ShopRunners } from "@/components/domain/money/ShopRunners";
import { guideForCommunityTab } from "@/lib/help";
import { useRouter } from "next/navigation";
import { audienceLabel } from "@/lib/constants";
import { useAutoSave } from "@/lib/hooks/useAutoSave";
import { useEffect, useState } from "react";
import { SpaceService } from "@/app/services/SpaceService";
import { errorMessage } from "@/app/ApiCore";
import { CommunityService } from "@/app/services/CommunityService";
import { useAuth } from "@/components/providers/AuthProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { Button } from "@/components/ui/Button";
import { SelectField, Switch } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { SaveBar, SettingsBlock, SettingsShell, type SettingsGroup } from "@/components/ui/SettingsShell";
import type { CommunityDTO, GroupPolicy } from "@/lib/types";
import { CommunityForm } from "./CommunityForm";
import { InvitesPanel } from "./InvitesPanel";
import { MembersPanel } from "./MembersPanel";
import { MinPointField } from "./MinPoints";
import { PayoutsSettings } from "@/components/domain/money/CommunityMoney";
import { CausesSettings } from "@/components/domain/money/Causes";
import { ShopSettings } from "@/components/domain/money/Shop";
import { RequestsPanel } from "./RequestsPanel";
import { ConfirmModal } from "./parts";
import { ModLogPanel } from "./ModLogPanel";
import { ReportsPanel } from "./ReportsPanel";
import { ScreeningPanel } from "./ScreeningPanel";
import { WebhooksPanel } from "./WebhooksPanel";
import { CommunityNotifySettings } from "./CommunityNotifySettings";
import { RolesPanel } from "./RolesPanel";
import { AutoModPanel } from "./AutoModPanel";
import { VerificationBlock } from "./VerificationBlock";
import { WelcomePanel } from "./Welcome";
import { EmojiPanel } from "./EmojiPanel";
import { PostTagsEditor } from "./PostTagsEditor";
import { CommunityTabsEditor } from "./CommunityTabs";
import { RoomsPanel } from "./RoomsPanel";
import { useSubPage } from "@/lib/hooks/useSubPage";
import { useApi } from "@/lib/hooks/useApi";
import { JoinAnswersPanel } from "./JoinAnswersPanel";
import { Row, Rows, SubPage } from "./SettingsList";
import { GroupsPanel } from "./GroupsPanel";
import { BoardsManager } from "@/components/domain/topics/BoardsManager";

export type CommunityTab = "shop" | "overview" | "joining" | "events" | "kliques" | "mentions" | "groups" | "posts" | "donations" | "payouts" | "members" | "requests" | "invites" | "screening" | "roles" | "automod" | "welcome" | "emoji" | "modlog" | "webhooks" | "notifications" | "privacy" | "delete" | "sections" | "board" | "rooms" | "tags" | "teams" | "reports";
const TITLES: Record<CommunityTab, string> = {
  overview: "Profile", joining: "Who can join", welcome: "Welcome message", posts: "Posts", board: "Board", events: "Events", kliques: "Tabs", rooms: "Chat rooms", tags: "Tags", teams: "Groups",
  members: "Members", roles: "Roles", automod: "Auto-filters", reports: "Reports", mentions: "Who can ping everyone", modlog: "Mod log", emoji: "Custom emoji",
  shop: "Shop", webhooks: "Bots and apps", donations: "Causes", payouts: "Payouts", requests: "Join requests", delete: "Delete community",
  // older links still open
  groups: "Events and mentions", sections: "Board and kliques", privacy: "Privacy", invites: "Invite links", screening: "Questions for new members", notifications: "Your notifications",
};

/** Discord-style full-screen community settings. Owners and admins only; the server re-checks every change. */
export function CommunitySettings({ c, tab, onTab, onClose, onChanged }: { c: CommunityDTO; tab: string; onTab: (t: CommunityTab) => void; onClose: () => void; onChanged: () => Promise<void> | void }) {
  const toast = useToast();
  const router = useRouter();
  const isOwner = c.viewer.role === "owner";
  const { user } = useAuth();
  // webhooks (bots) are the owner's to manage (and site admins')
  const runsApps = isOwner || !!user?.isAdmin;
  const isPrivate = c.privacy === "private";
  // a public community with "Leavers need an invite": people coming back ask, so its requests list and links matter too
  const asks = isPrivate || !!c.leaversNeedInvite;
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const [deleting, setDeleting] = useState(false);

  // owners and admins see everything; a role with moderation powers sees just its tools
  const admin = c.viewer.canManage;
  const perms = c.viewer.perms ?? [];
  const may = (p: string) => admin || perms.includes(p as never);
  const canMembers = admin || ["kick", "ban", "timeout", "manageRoles"].some((p) => perms.includes(p as never));
  const requested = ((Object.keys(TITLES) as CommunityTab[]).includes(tab as CommunityTab) ? tab : "overview") as CommunityTab;
  const allowed = (t: CommunityTab) =>
    t === "notifications" || (t === "members" && canMembers) || (t === "roles" && may("manageRoles")) || (t === "emoji" && may("manageEmoji")) || (t === "modlog" && may("viewModLog")) || (t === "webhooks" && (runsApps || perms.includes("manageWebhooks"))) || admin;
  const active: CommunityTab = allowed(requested) ? requested : canMembers ? "members" : may("viewModLog") ? "modlog" : may("manageEmoji") ? "emoji" : "notifications";

  // this page's help guide: the ? beside its title
  const helpGuide = guideForCommunityTab(active);
  // settings that save the moment they change: a spinner in the field while saving, then "Saved" (useAutoSave)
  const feedSave = useAutoSave<GroupPolicy>();
  const eventsSave = useAutoSave<boolean>();
  const pauseSave = useAutoSave<boolean>();
  const massSave = useAutoSave<boolean>();
  const onlineSave = useAutoSave<boolean>();
  const countSave = useAutoSave<boolean>();
  const boardsSave = useAutoSave<boolean>();
  const privacySave = useAutoSave<boolean>();
  const leaversSave = useAutoSave<boolean>();
  const saveTo = async (patch: Parameters<typeof CommunityService.update>[1], done: string) => {
    try {
      await CommunityService.update(c.slug, patch);
      toast(done, "success");
      await onChanged();
    } catch (e) {
      toast(errorMessage(e), "error");
      throw e;
    }
  };
  const setFeed = (next: GroupPolicy) => feedSave.run(() => saveTo({ feedPolicy: next }, next === "off" ? "Posts turned off" : "Posts settings saved"), next);
  const setMemberEvents = (next: boolean) => eventsSave.run(() => saveTo({ memberEvents: next }, next ? "Members can suggest events" : "Only owners and admins post events now"), next);
  const setAutoPause = (next: boolean) => pauseSave.run(() => saveTo({ eventAutoPause: next }, next ? "Auto-pause is on" : "Auto-pause is off"), next);
  const setBoards = (next: boolean) => boardsSave.run(() => saveTo({ boardsOn: next }, next ? "Board turned on" : "Board turned off"), next);
  const setCount = (next: boolean) => countSave.run(() => saveTo({ showMemberCount: next }, next ? "Member count shown" : "Member count hidden"), next);
  const setOnline = (next: boolean) => onlineSave.run(() => saveTo({ showOnline: next }, next ? "The member list shows who's online" : "Who's online is hidden"), next);
  const setMass = (next: boolean) => massSave.run(() => saveTo({ membersMassMention: next }, next ? "Members can mention everyone" : "Only owners and admins can mention everyone"), next);
  const setLeavers = (next: boolean) => leaversSave.run(() => saveTo({ leaversNeedInvite: next }, next ? "People who leave now need an invite to come back" : "Anyone can join again after leaving"), next);
  const setPrivacy = (next: boolean) => privacySave.run(() => saveTo({ privacy: next ? "private" : "public" }, next ? "Community is now private" : "Community is now public"), next);

  // Who can join: which of its pages is open (null: the list of them)
  // (its own page, ?page=<id>: the browser's Back returns to the list)
  const joinSub = useSubPage();
  const joinPage = active === "joining" ? (joinSub.page as "privacy" | "waiting" | "invites" | "questions" | "answers" | "points" | null) : null;
  const setJoinPage = (id: "privacy" | "waiting" | "invites" | "questions" | "answers" | "points" | null) => (id ? joinSub.open(id) : joinSub.back());
  // Who can join: how many questions, and how many answered since you last looked (the "N new")
  const onJoinList = active === "joining" && !joinPage && admin && !c.official;
  const { data: screening } = useApi(onJoinList ? () => SpaceService.screening(c.slug) : null, [onJoinList, c.slug], { key: `screening:${c.slug}` });
  const { data: newData } = useApi(onJoinList ? () => SpaceService.newAnswers(c.slug) : null, [onJoinList, c.slug]);
  const newAnswers = newData?.count ?? 0;
  // people waiting to be let in: shown first, with a count, like the app
  const [waiting, setWaiting] = useState(0);
  useEffect(() => {
    if (!admin || !asks) return void setWaiting(0);
    let on = true;
    SpaceService.requests(c.slug).then((r) => on && setWaiting(r.data.length), () => {});
    return () => void (on = false);
  }, [admin, asks, c.slug, active]);
  // the same groups, names and explanations as the app's settings (components/settings/groups.ts there)
  const groups: SettingsGroup[] = [
    { title: "Needs your attention", items: [{ id: "requests", label: "Join requests", icon: "userplus", hint: "People waiting to be let in", count: waiting, hidden: !admin || !waiting }] },
    // Dec 2026, simpler: short names, one line each, the same order as the app
    {
      title: "Your community",
      items: [
        { id: "overview", label: "Profile", icon: "edit", hint: "Name, picture, description", hidden: !admin },
        { id: "joining", label: "Who can join", icon: "lock", hint: isPrivate ? "Private" : "Public", hidden: !admin },
        { id: "welcome", label: "Welcome message", icon: "heart", hint: "What new members see first", hidden: !admin },
      ],
    },
    {
      title: "Inside",
      items: [
        { id: "rooms", label: "Chat rooms", icon: "hash", hint: "Rooms and sections", hidden: !admin },
        { id: "board", label: "Board", icon: "topics", hint: c.boardsOn ? "On" : "Off", hidden: !admin },
        { id: "posts", label: "Posts", icon: "image", hint: "Who can post", hidden: !admin },
        { id: "tags", label: "Tags", icon: "check", hint: "Labels for posts", hidden: !admin },
        { id: "events", label: "Events", icon: "calendar", hint: "Who can suggest events", hidden: !admin },
        { id: "teams", label: "Groups", icon: "folder", hint: "Smaller spaces inside", hidden: !admin && !c.canCreateGroup },
        { id: "kliques", label: "Tabs", icon: "menu", hint: "Chat, Events, Posts, Kliques", hidden: !admin },
      ],
    },
    {
      title: "People",
      items: [
        { id: "members", label: "Members", icon: "users", hint: "Remove or ban", hidden: !canMembers },
        { id: "roles", label: "Roles", icon: "shield", hint: "Admins, moderators and more", hidden: !may("manageRoles") },
      ],
    },
    {
      title: "Safety",
      items: [
        { id: "reports", label: "Reports", icon: "flag", hint: "What people reported here", hidden: !admin },
        { id: "automod", label: "Auto-filters", icon: "ban", hint: "Links, words, spam", hidden: !admin },
        { id: "mentions", label: "Who can ping everyone", icon: "megaphone", hint: "@everyone and @here", hidden: !admin },
        { id: "modlog", label: "Mod log", icon: "topics", hint: "What was removed", hidden: !may("viewModLog") },
      ],
    },
    // Klique itself has no causes (and explicit communities no money); causes are given in Hype, paid out to the bank
    // (Klique HQ has causes too, for Klique itself: no payouts there)
    ...(c.explicit || !admin ? [] : [{ title: "Money", items: [{ id: "shop", label: "Shop", icon: "bag" as const, hint: "Sell things to your members" }, { id: "donations", label: "Causes", icon: "heart" as const, hint: "What members can give Hype to" }, ...(c.official || !isOwner ? [] : [{ id: "payouts", label: "Payouts", icon: "coin" as const, hint: "Where the money goes" }])] }]),
    {
      title: "Extras",
      items: [
        { id: "emoji", label: "Custom emoji", icon: "smile", hint: "Your own emoji", hidden: !may("manageEmoji") },
        // bots: never in 18+ communities
        { id: "webhooks", label: "Bots and apps", icon: "link", hint: "Bots, webhooks, welcome", hidden: !!c.adult || !(runsApps || perms.includes("manageWebhooks")) },
      ],
    },
    // your own (every member has one; members reach it from the community's menu)
    { title: "You", items: [{ id: "notifications", label: "Notifications", icon: "bell", hint: "What you hear about" }, { id: "help", label: "Help", icon: "info", hint: "How every setting works" }, { id: "delete", label: "Delete community", icon: "trash", hint: "Removes everything", danger: true, hidden: !isOwner }] },
  ];

  return (
    <SettingsShell
      heading={c.name}
      groups={groups}
      active={active}
      // Help opens the guides (for this community: their buttons come straight back here)
      onSelect={(id) => (id === "help" ? router.push(`/help?c=${encodeURIComponent(c.slug)}`) : onTab(id as CommunityTab))}
      onClose={onClose}
      title={TITLES[active]}
      help={helpGuide ? `/help/${helpGuide.slug}?c=${encodeURIComponent(c.slug)}` : null}
    >
      {active === "overview" && (
        <>
          <CommunityForm
            key={formKey}
            embedded={{ formId: "community-form", onDirty: setDirty, onBusy: setSaving }}
            initial={{ name: c.name, description: c.description, interest: c.interest, country: c.country, region: c.region, city: c.city, continent: c.continent ?? "", neighborhood: c.neighborhood, coverImage: c.coverImage ?? "", privacy: c.privacy, adult: c.adult, explicit: c.explicit }}
            submitLabel="Save changes"
            onSubmit={async (input) => {
              const res = await CommunityService.update(c.slug, input);
              toast("Community updated", "success");
              setDirty(false);
              if (res.data.slug !== c.slug) router.replace(`/communities/${res.data.slug}?settings=overview`);
              else await onChanged();
            }}
          />
          <SaveBar
            dirty={dirty}
            busy={saving}
            onReset={() => {
              setFormKey((k) => k + 1);
              setDirty(false);
            }}
            onSave={() => (document.getElementById("community-form") as HTMLFormElement | null)?.requestSubmit()}
          />
          {!c.official && c.viewer.role === "owner" && <VerificationBlock slug={c.slug} />}
        </>
      )}

      {(active === "groups" || active === "events") && (
        <SettingsBlock>
          <Switch
            checked={eventsSave.pending ?? c.memberEvents}
            status={eventsSave.status}
            onChange={(v) => void setMemberEvents(v)}
            label="Members can suggest events"
            hint="An admin approves each one first."
          />
          {(eventsSave.pending ?? c.memberEvents) && (
            <Switch
              checked={pauseSave.pending ?? !!c.eventAutoPause}
              status={pauseSave.status}
              onChange={(v) => void setAutoPause(v)}
              label="Auto-pause after 3 declines"
              hint="3 turned down in 30 days: no suggestions for 7 days."
            />
          )}
        </SettingsBlock>
      )}

      {(active === "groups" || active === "mentions") && (
        <SettingsBlock>
          <Switch
            checked={massSave.pending ?? !!c.membersMassMention}
            status={massSave.status}
            onChange={(v) => void setMass(v)}
            label="Members can use @everyone and @here"
            hint="Owners and admins always can."
          />
        </SettingsBlock>
      )}

      {active === "posts" && (
        <SettingsBlock>
          {/* on or off is in Tabs; here only who posts */}
          {c.feedPolicy === "off" ? (
            <p className="text-sm text-ink-muted">Posts is off. Turn it on in Tabs.</p>
          ) : (
            <SelectField label="Who can post" value={feedSave.pending ?? c.feedPolicy} status={feedSave.status} onChange={(e) => void setFeed(e.target.value as GroupPolicy)}>
              <option value="admins">Only owners and admins</option>
              <option value="members">Any member</option>
            </SelectField>
          )}
          {/* the Klique community never asks for points */}
          {!c.official && c.feedPolicy !== "off" && (
            <MinPointField
              label="Minimum points to post"
              hint="0 means any member. Owners and admins never need any."
              value={c.minPointsPost}
              onSave={async (minPointsPost) => {
                await CommunityService.update(c.slug, { minPointsPost });
                await onChanged();
              }}
            />
          )}
        </SettingsBlock>
      )}

      {/* tags: their own page (Dec 2026), shared by posts and the board */}
      {active === "tags" && (
        <SettingsBlock>
          <p className="-mt-1 mb-3 text-[13px] text-ink-muted">Labels people pick when they post, on Posts and the Board.</p>
          <PostTagsEditor c={c} onChanged={onChanged} />
        </SettingsBlock>
      )}

      {(active === "board" || active === "sections") && <BoardsManager slug={c.slug} on={boardsSave.pending ?? c.boardsOn} onToggle={(v) => void setBoards(v)} saving={boardsSave.status} />}

      {active === "rooms" && <RoomsPanel slug={c.slug} />}
      {active === "teams" && <GroupsPanel slug={c.slug} name={c.name} canCreate={!!c.canCreateGroup} />}

      {(active === "kliques" || active === "sections") && (
        <SettingsBlock>
          <p className="-mt-1 mb-3 text-[13px] text-ink-muted">What shows in this community. Turning one off deletes nothing.</p>
          <CommunityTabsEditor c={c} onChanged={onChanged} />
        </SettingsBlock>
      )}

      {active === "shop" && <ShopSettings c={c} />}
      {active === "donations" && <CausesSettings c={c} />}
      {active === "payouts" && !c.official && isOwner && <PayoutsSettings slug={c.slug} />}

      {active === "members" && c.viewer.canManage && (
        <SettingsBlock>
          <Switch
            checked={countSave.pending ?? c.showMemberCount !== false}
            status={countSave.status}
            onChange={(v) => void setCount(v)}
            label="Show member count"
            hint={(countSave.pending ?? c.showMemberCount !== false) ? "Members and invited people can see it." : "Only you and your admins can see it. It's also hidden in Discover, search and link previews."}
          />
        </SettingsBlock>
      )}
      {active === "members" && isOwner && (
        <SettingsBlock>
          <Switch
            checked={onlineSave.pending ?? c.showOnline !== false}
            status={onlineSave.status}
            onChange={(v) => void setOnline(v)}
            label="Show who's online"
            hint="Hide it while the community is small."
          />
        </SettingsBlock>
      )}
      {active === "members" && <MembersPanel key={String(c.showOnline !== false)} slug={c.slug} />}
      {active === "modlog" && <ModLogPanel slug={c.slug} />}
      {active === "roles" && <RolesPanel slug={c.slug} />}
      {/* who runs the shop, with the rest of who-can-do-what (Dec 2026, Jonah): one place it's set */}
      {active === "roles" && c.shop ? <ShopRunners slug={c.slug} /> : null}
      {active === "automod" && <AutoModPanel slug={c.slug} />}
      {active === "reports" && <ReportsPanel slug={c.slug} />}
      {active === "welcome" && <WelcomePanel slug={c.slug} name={c.name} />}
      {active === "emoji" && <EmojiPanel slug={c.slug} />}
      {active === "notifications" && (
        <SettingsBlock>
          <CommunityNotifySettings c={c} onChanged={onChanged} />
        </SettingsBlock>
      )}
      {active === "webhooks" && !c.adult && (runsApps || perms.includes("manageWebhooks")) && <WebhooksPanel slug={c.slug} onWelcome={admin ? () => onTab("welcome") : undefined} />}
      {active === "screening" && <ScreeningPanel slug={c.slug} onBack={() => onTab("joining")} />}
      {active === "requests" && <RequestsPanel slug={c.slug} onDecided={async () => { setWaiting((n) => Math.max(0, n - 1)); await onChanged(); }} />}
      {active === "invites" && <InvitesPanel slug={c.slug} spaceName={c.name} />}

      {/* Who can join (Dec 2026): short rows, each opening its own page */}
      {active === "joining" && !joinPage && (
        <Rows>
          {isOwner && <Row icon="lock" title="Public or private" sub={isPrivate ? "Private: people ask or use an invite" : "Public: anyone can join"} onClick={() => setJoinPage("privacy")} />}
          {asks && <Row icon="userplus" title="Waiting to join" sub={waiting ? `${waiting} waiting` : "Nobody waiting"} onClick={() => setJoinPage("waiting")} />}
          {asks && <Row icon="link" title="Invite links" sub="Anyone with a link joins straight away" onClick={() => setJoinPage("invites")} />}
          {!c.official && <Row icon="info" title="Questions for new members" sub={screening?.questions.length ? `${screening.questions.length} ${screening.questions.length === 1 ? "question" : "questions"}${screening.enabled ? "" : " · off"}` : "Optional, answered before joining"} onClick={() => setJoinPage("questions")} />}
          {!c.official && <Row icon="users" title="Answers" sub="See what new members said" tag={newAnswers ? <span className="shrink-0 rounded-full bg-accent px-2 py-0.5 text-[12px] font-bold text-accent-ink">{newAnswers > 98 ? "99+" : newAnswers} new</span> : null} onClick={() => setJoinPage("answers")} />}
          {!c.official && <Row icon="coin" title="Points to join" sub={c.minPointsJoin ? `${c.minPointsJoin.toLocaleString("en-NG")} points` : "Anyone"} onClick={() => setJoinPage("points")} />}
        </Rows>
      )}
      {active === "joining" && joinPage === "privacy" && isOwner && (
        <SubPage title="Public or private" onBack={() => setJoinPage(null)}>
          <SettingsBlock>
            <Switch
              checked={privacySave.pending ?? isPrivate}
              onChange={(v) => void setPrivacy(v)}
              status={privacySave.status}
              label="Private community"
              disabled={!!audienceLabel(c.audience)}
              hint={audienceLabel(c.audience) ? `A ${audienceLabel(c.audience)!.toLowerCase()} community stays private.` : "Only members see what's inside; new people need your OK or an invite."}
            />
          </SettingsBlock>
          {/* public only (a private one already asks): coming back after leaving */}
          {!isPrivate ? (
            <SettingsBlock>
              <Switch
                checked={leaversSave.pending ?? !!c.leaversNeedInvite}
                onChange={(v) => void setLeavers(v)}
                status={leaversSave.status}
                label="Leavers need an invite"
                hint="People who leave can't just tap Join again: they come back with an invite link, or by asking, and you or an admin say yes in Waiting to join. Only people who leave after you turn this on."
              />
            </SettingsBlock>
          ) : null}
        </SubPage>
      )}
      {active === "joining" && joinPage === "waiting" && asks && (
        <SubPage title="Waiting to join" onBack={() => setJoinPage(null)}>
          <RequestsPanel slug={c.slug} onDecided={async () => { setWaiting((n) => Math.max(0, n - 1)); await onChanged(); }} />
        </SubPage>
      )}
      {active === "joining" && joinPage === "invites" && asks && (
        <SubPage title="Invite links" onBack={() => setJoinPage(null)}>
          <InvitesPanel slug={c.slug} spaceName={c.name} />
        </SubPage>
      )}
      {active === "joining" && joinPage === "questions" && !c.official && <ScreeningPanel slug={c.slug} onBack={() => setJoinPage(null)} />}
      {active === "joining" && joinPage === "answers" && !c.official && <JoinAnswersPanel slug={c.slug} onBack={() => setJoinPage(null)} />}
      {active === "joining" && joinPage === "points" && (
        <SubPage title="Points to join" onBack={() => setJoinPage(null)}>
          {!c.official && (
            <SettingsBlock>
              <MinPointField
                label="Minimum points to join"
                hint="Points come from other people and can't be bought. 0 means anyone."
                value={c.minPointsJoin}
                onSave={async (minPointsJoin) => {
                  await CommunityService.update(c.slug, { minPointsJoin });
                  await onChanged();
                }}
              />
            </SettingsBlock>
          )}
        </SubPage>
      )}

      {active === "privacy" && (
        <SettingsBlock title="Access">
          <Switch
            checked={privacySave.pending ?? isPrivate}
            onChange={(v) => void setPrivacy(v)}
            status={privacySave.status}
            label="Private community"
            // only the owner can switch it (the server says so too); an admin on an old link sees why
            disabled={!!audienceLabel(c.audience) || !isOwner}
            hint={audienceLabel(c.audience) ? `This is a ${audienceLabel(c.audience)!.toLowerCase()} community, so it stays private. Who it's for can't be changed.` : !isOwner ? "Only the owner can change this." : "When on, only members can see posts, events and members, and new people need approval or an invite."}
          />
        </SettingsBlock>
      )}

      {active === "delete" && isOwner && !c.official && (
        <SettingsBlock danger>
          <p className="text-sm font-medium">Delete this community</p>
          <p className="mt-1 mb-4 text-sm text-ink-muted">Removes the community, its channels, posts and groups for everyone. This can&apos;t be undone.</p>
          <Button variant="danger" onClick={() => setDeleting(true)}>
            <Icon name="trash" size={15} /> Delete community
          </Button>
        </SettingsBlock>
      )}

      <ConfirmModal
        open={deleting}
        onClose={() => setDeleting(false)}
        title="Delete this community?"
        description="This can't be undone."
        confirmLabel="Delete forever"
        requireText={c.name}
        onConfirm={async () => {
          await CommunityService.remove(c.slug);
          toast("Community deleted", "success");
          router.replace("/communities");
        }}
      />
    </SettingsShell>
  );
}
