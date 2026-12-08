"use client";

import { StatusPicker } from "./StatusPicker";
import { StillImage } from "@/components/ui/StillImage";
import { isAnimatedPicture } from "@/lib/cosmetics";
import { useCalm } from "@/lib/hooks/useCalm";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { errorMessage } from "@/app/ApiCore";
import { CommunityService } from "@/app/services/CommunityService";
import { FriendService } from "@/app/services/FriendService";
import { MessageService } from "@/app/services/MessageService";
import { SafetyService } from "@/app/services/SafetyService";
import { FriendButton } from "@/components/domain/friends/FriendButton";
import { OverflowMenu } from "@/components/domain/OverflowMenu";
import { ReportDialog } from "@/components/domain/ReportDialog";
import { useAuth } from "@/components/providers/AuthProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { cdn } from "@/lib/cdn";
import { focalStyle, splitFocal } from "@/lib/focal";
import { useMediaViewer } from "@/components/providers/MediaViewerProvider";
import { cx } from "@/components/ui/cx";
import { Modal } from "@/components/ui/Modal";
import { useApi } from "@/lib/hooks/useApi";
import { PRESENCES, type Presence } from "@/lib/constants";
import type { CommunityCardDTO, FriendStatusDTO, ProfileView } from "@/lib/types";
import { useConfirm } from "@/components/providers/ConfirmProvider";

function hash(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

/** A profile picture that opens full size when tapped (when there is one). */
export function ZoomAvatar({ url, name, children }: { url?: string | null; name: string; children: React.ReactNode }) {
  const view = useMediaViewer();
  const { user } = useAuth();
  if (!url) return <>{children}</>;
  return (
    <button type="button" onClick={() => view([url], 0, { mine: url === user?.avatarUrl })} aria-label={`View ${name}'s picture full screen`} className="shrink-0 cursor-zoom-in rounded-full">
      {children}
    </button>
  );
}

/** Banner strip: a gradient from the accent tokens, rotated per person so everyone isn't identical. */
export function ProfileBanner({ handle, className, bannerUrl, bannerColor }: { handle: string; className?: string; bannerUrl?: string | null; bannerColor?: string | null }) {
  const angle = 100 + (hash(handle) % 160);
  const calm = useCalm();
  if (bannerUrl) {
    // shown as the person positioned it (lib/focal). An animated
    // (GIF) banner holds still for people who turn motion down or use data saver.
    const pic =
      calm && isAnimatedPicture(bannerUrl) ? (
        <StillImage src={cdn(bannerUrl, { w: 1200 })} style={focalStyle(splitFocal(bannerUrl).focal)} className="size-full object-cover" />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={cdn(bannerUrl, { w: 1200 })} alt="" aria-hidden="true" loading="lazy" style={focalStyle(splitFocal(bannerUrl).focal)} className="size-full object-cover" />
      );
    return <div className={cx("w-full overflow-hidden", className)}>{pic}</div>;
  }
  if (bannerColor) {
    return <div aria-hidden="true" className={className} style={{ background: `linear-gradient(135deg, ${bannerColor}, color-mix(in oklab, ${bannerColor} 55%, var(--surface)))` }} />;
  }
  return (
    <div
      aria-hidden="true"
      className={className}
      style={{
        background: `linear-gradient(${angle}deg, color-mix(in oklab, var(--accent) 60%, var(--surface)) 0%, color-mix(in oklab, var(--accent2) 45%, var(--surface)) 100%)`,
      }}
    />
  );
}

const PRESENCE_TONE: Record<Presence, string | null> = { online: "var(--success)", idle: "#f0b232", dnd: "var(--danger)", invisible: null };

/**
 * The status dot on a profile picture: the status the person set, while they are really around (the server sends
 * no dot when they are invisible or have not been seen for 5 minutes: shownPresence in server/serializers).
 * `self`: it's your own picture, so it follows the status you just picked, and Invisible shows as a hollow grey dot.
 */
export function PresenceDot({ presence, className, self }: { presence: Presence; className?: string; self?: boolean }) {
  const { user } = useAuth();
  if (self && user) presence = user.presence;
  const tone = PRESENCE_TONE[presence] ?? (self ? "var(--ink-muted)" : null);
  if (!tone) return null;
  const label = PRESENCES.find((p) => p.id === presence)?.label;
  return (
    <span role="img" aria-label={label} title={label} className={cx("absolute overflow-hidden rounded-full ring-[3px] ring-canvas", className)} style={{ background: tone }}>
      {presence === "idle" && <span aria-hidden="true" className="absolute -top-[12%] -left-[12%] size-[62%] rounded-full bg-surface" />}
      {presence === "dnd" && <span aria-hidden="true" className="absolute inset-x-[22%] top-1/2 h-[18%] -translate-y-1/2 rounded-full bg-surface" />}
      {presence === "invisible" && <span aria-hidden="true" className="absolute inset-[28%] rounded-full bg-surface" />}
    </span>
  );
}

/** cut-outs that let the row behind show through (menus, buttons): Idle's moon, Do not disturb's bar, Invisible's hole */
const STATUS_MASK: Record<Presence, string | undefined> = {
  online: undefined,
  idle: "radial-gradient(circle at 18% 18%, transparent 35%, #000 36%)",
  dnd: "linear-gradient(to bottom, #000 40%, transparent 40% 60%, #000 60%), linear-gradient(to right, #000 22%, transparent 22% 78%, #000 78%)",
  invisible: "radial-gradient(circle closest-side, transparent 48%, #000 52%)",
};

/** A status's icon on its own, for menus and buttons (the dot on a picture is PresenceDot). */
export function StatusIcon({ presence, size = 12 }: { presence: Presence; size?: number }) {
  const mask = STATUS_MASK[presence];
  return <span aria-hidden="true" className="inline-block shrink-0 rounded-full" style={{ width: size, height: size, background: PRESENCE_TONE[presence] ?? "var(--ink-muted)", maskImage: mask, WebkitMaskImage: mask }} />;
}

export const monthYear = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "Africa/Lagos" });
export const longDate = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Lagos" });

/** Communities both of you are in: the person's visible communities ∩ yours. */
export function useMutualCommunities(view: ProfileView | null): CommunityCardDTO[] {
  const mine = useApi(() => CommunityService.mine(), [], { key: "my-communities" });
  if (!view || view.isSelf) return view?.communities ?? [];
  const mineIds = new Set((mine.data ?? []).map((c) => c.id));
  return view.communities.filter((c) => mineIds.has(c.id));
}

/**
 * The profile card's action row: Message · friend button · "⋯" menu (remove friend, block, report). Owns the
 * block and report dialogs.
 */
export function ProfileActions({
  view,
  onFriendship,
  onReload,
  onNavigate,
  layout = "row",
  menu: withMenu = true,
}: {
  view: ProfileView;
  onFriendship: (s: FriendStatusDTO) => void;
  onReload: () => void;
  /** called when the action leaves this surface (opens a conversation, another page) */
  onNavigate: () => void;
  /** "popout": just the small round friend button and the "⋯" menu (the popout has its own Message box) */
  layout?: "row" | "stack" | "popout";
  /** show the "⋯" menu (remove friend, block, report) */
  menu?: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();
  const [busy, setBusy] = useState<"msg" | "block" | null>(null);
  const [blockOpen, setBlockOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const p = view.profile;

  // not someone you chat with yet: one Wave until they accept (Dec 2026)
  const waving = !!view.messaging.request;
  const [wavedAt, setWavedAt] = useState(view.messaging.wavedAt ?? null);
  async function message() {
    setBusy("msg");
    try {
      if (waving) {
        const w = await MessageService.wave(p.handle);
        if (!w.data.chat) {
          setWavedAt(w.data.wavedAt ?? new Date().toISOString());
          toast("Wave sent", "success");
          return;
        }
        onNavigate();
        router.push(`/messages/${w.data.conversationId}`);
        return;
      }
      const res = await MessageService.start(p.handle);
      onNavigate();
      router.push(`/messages/${res.data.conversation.id}`);
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setBusy(null);
    }
  }

  async function toggleBlock() {
    setBusy("block");
    try {
      if (view.blockedByMe) await SafetyService.unblock(p.handle);
      else await SafetyService.block(p.handle);
      toast(view.blockedByMe ? `Unblocked @${p.handle}` : `Blocked @${p.handle}`, "success");
      setBlockOpen(false);
      onReload();
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setBusy(null);
    }
  }

  if (view.isSelf) {
    return (
      <div className={cx("flex items-center gap-2", layout === "stack" && "w-full")}>
        <Button variant="primary" href="/settings#profile" onClick={onNavigate} className={layout === "stack" ? "flex-1" : undefined}>
          <Icon name="edit" size={15} /> Edit profile
        </Button>
        <StatusPicker />
      </div>
    );
  }

  const menu = [
    ...(view.friendship.state === "friends"
      ? [{
          label: "Remove friend",
          icon: "x" as const,
          danger: true,
          onSelect: async () => {
            if (!(await confirm({ title: "Remove friend?", body: "You can add each other again any time.", confirmLabel: "Remove" }))) return;
            FriendService.remove(p.handle).then(
              () => { onFriendship({ state: "none" }); toast("Removed from your friends", "success"); },
              (e) => toast(errorMessage(e), "error"),
            );
          },
        }]
      : []),
    { label: view.blockedByMe ? "Unblock" : "Block", icon: "ban" as const, danger: !view.blockedByMe, onSelect: () => setBlockOpen(true) },
    { label: "Report", icon: "flag" as const, danger: true, onSelect: () => setReportOpen(true) },
  ];

  if (layout === "popout") {
    return (
      <>
        <FriendButton handle={p.handle} status={view.friendship} onChange={onFriendship} iconOnly />
        <OverflowMenu items={menu} label="Profile options" align="right" />
        <Modal open={blockOpen} onClose={() => setBlockOpen(false)} size="sm" title={view.blockedByMe ? `Unblock @${p.handle}?` : `Block @${p.handle}?`} description={view.blockedByMe ? "They'll be able to find and interact with you again, subject to your privacy settings." : "You won't be able to message each other. You can unblock them any time in Settings → Blocked people."}>
          <div className="flex justify-end gap-2">
            <Button onClick={() => setBlockOpen(false)}>Cancel</Button>
            <Button variant={view.blockedByMe ? "primary" : "danger"} loading={busy === "block"} onClick={toggleBlock}>
              {view.blockedByMe ? "Unblock" : "Block"}
            </Button>
          </div>
        </Modal>
        <ReportDialog open={reportOpen} onClose={() => setReportOpen(false)} targetType="user" targetId={p.id} subject={`@${p.handle}`} />
      </>
    );
  }

  return (
    <>
      <div className={layout === "stack" ? "flex flex-wrap items-center gap-2" : "flex flex-wrap items-center gap-2"}>
        <Button variant="primary" onClick={message} disabled={!view.messaging.allowed || (waving && !!wavedAt)} loading={busy === "msg"} className={layout === "stack" ? "w-full" : undefined}>
          <Icon name={waving ? "wave" : "message"} size={15} /> {waving ? (wavedAt ? "Waved · waiting for them" : "Wave") : "Message"}
        </Button>
        <FriendButton handle={p.handle} status={view.friendship} onChange={onFriendship} noMenu />
        {withMenu && <OverflowMenu items={menu} label="Profile options" align="left" />}
      </div>
      {!view.messaging.allowed && view.messaging.message && (
        <p className="mt-2 inline-flex items-start gap-1.5 text-[12px] text-ink-muted">
          <Icon name="lock" size={12} className="mt-0.5 shrink-0" /> {view.messaging.message}
        </p>
      )}
      <Modal open={blockOpen} onClose={() => setBlockOpen(false)} size="sm" title={view.blockedByMe ? `Unblock @${p.handle}?` : `Block @${p.handle}?`}
        description={view.blockedByMe ? "They'll be able to find and interact with you again, subject to your privacy settings." : "You won't be able to message each other. You can unblock them any time in Settings → Blocked people."}
      >
        <div className="flex justify-end gap-2">
          <Button onClick={() => setBlockOpen(false)}>Cancel</Button>
          <Button variant={view.blockedByMe ? "primary" : "danger"} loading={busy === "block"} onClick={toggleBlock}>
            {view.blockedByMe ? "Unblock" : "Block"}
          </Button>
        </div>
      </Modal>
      <ReportDialog open={reportOpen} onClose={() => setReportOpen(false)} targetType="user" targetId={p.id} subject={`@${p.handle}`} />
    </>
  );
}
