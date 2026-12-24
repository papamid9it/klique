"use client";

import { compactCount } from "@/lib/format";
import { PlanBadge } from "@/components/domain/account/PlanTab";
import { ProfileEffect } from "@/components/ui/ProfileEffect";
import { themeStyle } from "@/components/ui/profileTheme";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { errorMessage } from "@/app/ApiCore";
import { MessageService } from "@/app/services/MessageService";
import { ProfileService } from "@/app/services/ProfileService";
import { SpaceService } from "@/app/services/SpaceService";
import { EntryAnswers } from "@/components/domain/space/EntryQuestions";
import { useAuth } from "@/components/providers/AuthProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { Icon, type IconName } from "@/components/ui/Icon";
import { SocialRow } from "@/components/ui/SocialIcons";
import { Skeleton } from "@/components/ui/Skeleton";
import { UserName } from "@/components/ui/UserName";
import { LIMITS, type Presence, hiddenProfileText } from "@/lib/constants";
import { useApi } from "@/lib/hooks/useApi";
import type { ProfileView } from "@/lib/types";
import { PresenceDot, ProfileActions, ProfileBanner } from "./ProfileParts";
import { StatusPicker } from "./StatusPicker";
import { VerifiedCheck } from "@/components/ui/VerifiedCheck";

function Count({ n, icon, label, title, verified }: { n: number; icon: IconName; label: string; title: string; verified?: boolean }) {
  return (
    <span title={title} className="flex flex-col">
      <span className="text-[15px] leading-tight font-semibold text-ink">{compactCount(n)}</span>
      <span className="mt-0.5 flex items-center gap-1 text-[12px] whitespace-nowrap text-ink-muted">
        <Icon name={icon} size={12} className="shrink-0" /> {label}
        {verified && <VerifiedCheck on size={13} />}
      </span>
    </span>
  );
}

/**
 * Under the handle, number on top: their points, and everyone across the communities they created (Klique's regulars:
 * none shown if they created none or hide it; a gold check if any is verified).
 */
export function ProfileCounts({ view, points }: { view: Pick<ProfileView, "communityReach" | "communityReachVerified">; points: number }) {
  const reach = view.communityReach;
  return (
    <div className="mt-2 flex items-start gap-5">
      <Count n={points} icon="asterisk" label={points === 1 ? "point" : "points"} title="Earned by hosting, showing up and good reactions from others" />
      {reach !== null && reach !== undefined && <Count n={reach} icon="users" label={reach === 1 ? "regular" : "regulars"} title="Members across the communities they created" verified={view.communityReachVerified} />}
    </div>
  );
}

/**
 * The profile popout (Discord's, first click on a name or picture): banner, picture with their status, name in
 * its style, points, a few lines of bio, and a "Message @name" box. The picture, the banner or "View full profile"
 * opens the full profile (ProfileModal).
 */
export function ProfileCard({ handle, onClose, onExpand }: { handle: string; onClose: () => void; onExpand: () => void }) {
  const { data: view, loading, status, setData, reload } = useApi(() => ProfileService.get(handle), [handle], { key: `profile:${handle}` });

  if (loading) {
    return (
      // the card's own shape: banner, picture over it, name, @username, the counts and the buttons (nothing jumps)
      <div aria-busy="true">
        <Skeleton className="h-[60px] rounded-none" />
        <div className="px-4 pb-4">
          <span className="relative -mt-10 block size-20 rounded-full bg-surface"><Skeleton className="size-20 rounded-full" /></span>
          <div className="mt-2 flex h-6 items-center"><Skeleton className="h-4 w-36" /></div>
          <div className="mt-0.5 flex h-5 items-center"><Skeleton className="h-3 w-20" /></div>
          <div className="mt-2 flex gap-5"><Skeleton className="h-[37px] w-14" /><Skeleton className="h-[37px] w-16" /></div>
          <Skeleton className="mt-3 h-10 rounded-full" />
        </div>
      </div>
    );
  }
  if (!view) {
    return (
      <div className="p-5 text-sm text-ink-muted">
        <p className="font-semibold text-ink">{status === 404 ? "Person not found" : "Couldn't load this profile"}</p>
        <p className="mt-1">{status === 404 ? `Nobody goes by @${handle}.` : "Try again in a moment."}</p>
      </div>
    );
  }

  const p = view.profile;
  return (
    // their theme tints the card, their effect plays over it; their name and frame move here (kq-live)
    <div className="kq-live relative" style={themeStyle(p.profileTheme)}>
      <ProfileEffect id={p.profileEffect} />
      <button type="button" onClick={onExpand} aria-label={`Open ${p.displayName}'s full profile`} className="relative block w-full">
        <ProfileBanner handle={p.handle} bannerUrl={p.bannerUrl} bannerColor={p.bannerColor} className="h-[60px]" />
      </button>
      <div className="relative px-4 pb-4">
        <button type="button" onClick={onExpand} aria-label={`Open ${p.displayName}'s full profile`} className="relative -mt-10 block rounded-full ring-4 ring-surface">
          <Avatar name={p.displayName} src={p.avatarUrl} frame={p.avatarFrame} size={80} />
          <PresenceDot presence={p.presence} self={view.isSelf} className="right-0 bottom-0 size-[18px]" />
        </button>
        <h2 className="mt-2 text-lg leading-tight font-semibold tracking-[-0.02em] break-words">
          <UserName name={p.displayName} effect={p.nameEffect} /><PlanBadge plan={p.badge} size={17} className="ml-[2px]" />
        </h2>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[13px] text-ink-muted">
          <span className="font-mono text-xs">@{p.handle}</span>
          {p.pronouns && <span>· {p.pronouns}</span>}
        </p>
        {view.visible && <ProfileCounts view={view} points={p.points} />}
        {view.visible && <SocialRow socials={p.socials} className="mt-2.5" />}
        {view.visible && p.bio && <p className="mt-3 line-clamp-3 text-[13px] leading-relaxed whitespace-pre-wrap">{p.bio}</p>}
        {/* their photos and videos: swipe through */}
        {/* the gallery shows in the full profile only, not on this quick card */}
        {!view.visible && <p className="mt-3 text-[13px] text-ink-muted">{hiddenProfileText(view.hiddenReason)}</p>}

        {view.isSelf ? <SelfActions view={view} onSaved={(presence) => setData((d) => (d ? { ...d, profile: { ...d.profile, presence } } : d))} onClose={onClose} /> : <OtherActions view={view} onFriendship={(friendship) => setData((d) => (d ? { ...d, friendship } : d))} onReload={() => void reload()} onClose={onClose} />}

        {!view.isSelf && <JoinAnswersBox handle={p.handle} />}

        <button type="button" onClick={onExpand} className="mt-3 inline-flex items-center gap-1 text-[12.5px] font-semibold text-accent-text hover:underline">
          View full profile <Icon name="arrow-up-right" size={12} />
        </button>
      </div>
    </div>
  );
}

/**
 * Inside a community, its owner and admins see what this person answered to join (Dec 2026). The server gives the
 * answers to them only; anyone else gets none, and then nothing shows.
 */
function JoinAnswersBox({ handle }: { handle: string }) {
  const slug = /^\/communities\/([^/]+)/.exec(usePathname() ?? "")?.[1] ?? null;
  const { user } = useAuth();
  const on = !!slug && !!user;
  const { data } = useApi(on ? () => SpaceService.answersOf(slug!, handle) : null, [on, slug, handle], { key: `join-answers-of:${slug}:${handle}` });
  if (!data?.answers.length) return null;
  return (
    <div className="mt-3">
      <p className="mb-1 text-[12.5px] font-semibold text-accent-text">Answers</p>
      <EntryAnswers answers={data.answers} />
    </div>
  );
}

/** Someone else: a round message button (opens your chat with them), add friend, and ⋯ (block, report). */
function OtherActions({ view, onFriendship, onReload, onClose }: { view: ProfileView; onFriendship: Parameters<typeof ProfileActions>[0]["onFriendship"]; onReload: () => void; onClose: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const { requireAuth } = useAuth();
  const [busy, setBusy] = useState(false);
  const p = view.profile;
  // not someone you chat with yet: one wave until they accept, then the message icon (Dec 2026)
  const waving = !!view.messaging.request;
  const [wavedAt, setWavedAt] = useState(view.messaging.wavedAt ?? null);
  // opened from inside your chat with them: you're already there, so no message button
  const pathname = usePathname();
  const inTheirChat = !!view.messaging.conversationId && pathname.replace(/\/$/, "") === `/messages/${view.messaging.conversationId}`;

  async function open() {
    if (busy || !requireAuth()) return;
    setBusy(true);
    try {
      if (waving) {
        const res = await MessageService.wave(p.handle);
        if (res.data.chat) {
          onClose();
          router.push(`/messages/${res.data.conversationId}`);
        } else {
          setWavedAt(res.data.wavedAt ?? new Date().toISOString());
          toast("Wave sent", "success");
        }
        return;
      }
      const convo = view.messaging.conversationId ?? (await MessageService.start(p.handle)).data.conversation.id; // opens (or finds) the conversation
      onClose();
      router.push(`/messages/${convo}`);
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setBusy(false);
    }
  }
  const label = waving ? (wavedAt ? "Waved · waiting for them" : `Wave at @${p.handle}`) : `Message @${p.handle}`;

  return (
    <div className="mt-3.5 flex items-center justify-end gap-1.5">
      {/* they don't take messages from you (or you blocked them): no button */}
      {view.messaging.allowed && !inTheirChat && (
        <button
          type="button"
          onClick={() => void open()}
          disabled={busy || (waving && !!wavedAt)}
          aria-label={label}
          title={label}
          className={waving && !wavedAt ? "grid size-9 shrink-0 place-items-center rounded-full bg-[#c8f560] text-[#0a0a0a] hover:opacity-90 disabled:opacity-60" : "grid size-9 shrink-0 place-items-center rounded-full border border-line bg-raised text-ink hover:bg-line disabled:opacity-50"}
        >
          <Icon name={waving ? "wave" : "message"} size={16} />
        </button>
      )}
      <ProfileActions view={view} layout="popout" onFriendship={onFriendship} onReload={onReload} onNavigate={onClose} />
    </div>
  );
}

/** You: Edit profile, and set your status (the dot on your picture). */
function SelfActions({ onSaved, onClose }: { view: ProfileView; onSaved: (p: Presence) => void; onClose: () => void }) {
  return (
    <div className="mt-3.5 flex items-center gap-2">
      <Button variant="primary" size="sm" href="/settings#profile" onClick={onClose} className="flex-1">
        <Icon name="edit" size={14} /> Edit profile
      </Button>
      <StatusPicker onChange={onSaved} />
    </div>
  );
}
