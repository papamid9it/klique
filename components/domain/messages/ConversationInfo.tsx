"use client";

import { ProfileBanner } from "@/components/domain/profile/ProfileParts";
import { placeLabel } from "@/lib/places";
import Link from "next/link";
import { CommunityService } from "@/app/services/CommunityService";
import { ProfileService } from "@/app/services/ProfileService";
import { FriendButton } from "@/components/domain/friends/FriendButton";
import { useProfileCard } from "@/components/providers/ProfileCardProvider";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { InterestChip } from "@/components/ui/Chip";
import { Cover } from "@/components/ui/Cover";
import { Icon } from "@/components/ui/Icon";
import { ProfilePanelSkeleton } from "@/components/ui/Skeleton";
import { Dropdown } from "@/components/ui/Dropdown";
import { cx } from "@/components/ui/cx";
import { FriendService } from "@/app/services/FriendService";
import { errorMessage } from "@/app/ApiCore";
import { emitAppEvent } from "@/lib/appEvents";
import { useToast } from "@/components/providers/ToastProvider";
import { useConfirm } from "@/components/providers/ConfirmProvider";

import { useApi } from "@/lib/hooks/useApi";
import { UserName } from "@/components/ui/UserName";

/**
 * Right pane of a conversation (Discord's profile panel): who this is, whether you're friends,
 * what you have in common, and the block/report actions.
 */
export function ConversationInfo({
  handle,
  blockedByMe,
  onBlock,
  onReport,
  onNavigate,
}: {
  handle: string;
  blockedByMe: boolean;
  onBlock: () => void;
  onReport: () => void;
  onNavigate?: () => void;
}) {
  // no handle (a shop, or a deleted account): nothing to look up ("/api/people/" is another route, and its answer has
  // no profile in it, which crashed the page: Dec 2026)
  const profile = useApi(handle ? () => ProfileService.get(handle) : null, [handle], { key: `profile:${handle}` });
  const card = useProfileCard();
  const toast = useToast();
  const confirm = useConfirm();
  const mine = useApi(() => CommunityService.mine(), [], { key: "my-communities" });
  const view = profile.data;

  if (!handle) return null;
  if (profile.loading || !view?.profile) {
    // shaped like the panel below, so nothing moves when it arrives
    return (
      <div aria-busy="true">
        <ProfilePanelSkeleton />
      </div>
    );
  }

  const p = view.profile;
  const myIds = new Set((mine.data ?? []).map((c) => c.id));
  const mutual = view.communities.filter((c) => myIds.has(c.id));

  return (
    <div className="flex flex-col gap-5 pb-6">
      {/* their own banner (picture or colour), the same as on their profile; none set: a quiet dark band, not the
          generated gradient (Dec 2026: it read as a grey smear in the panel) */}
      {p.bannerUrl || p.bannerColor ? <ProfileBanner handle={p.handle} bannerUrl={p.bannerUrl} bannerColor={p.bannerColor} className="relative h-24" /> : <div aria-hidden="true" className="h-24 bg-raised" />}
      <div className="-mt-12 px-5">
        {/* in front of the banner (which is positioned, so it would paint over a plain block) */}
        <span className="relative z-10 inline-block rounded-full bg-canvas p-1">
          <Avatar name={p.displayName} src={p.avatarUrl} frame={p.avatarFrame} size={84} />
        </span>
        <h2 className="mt-2 text-xl font-semibold tracking-[-0.03em] break-words"><UserName name={p.displayName} effect={p.nameEffect} /></h2>
        <p className="font-mono text-xs text-ink-muted">@{p.handle}</p>
        {view.visible && (
          <p className="mt-2 inline-flex items-center gap-1 text-[13px] text-ink-muted">
            <Icon name="pin" size={13} /> {p.neighborhood ? `${p.neighborhood}, ` : ""}
            {placeLabel(p)}
          </p>
        )}
        {/* Friends, the full profile, and ⋯ for Block and Report (Dec 2026, the desktop polish: no big buttons at the bottom) */}
        {/* they asked to be friends: Accept and Decline share a row of their own, always fitting the panel */}
        {!view.isSelf && view.friendship.state === "incoming" && (
          <div className="mt-4 [&>div]:grid [&>div]:w-full [&>div]:grid-cols-2 [&_button]:w-full">
            <FriendButton size="sm" noMenu handle={p.handle} status={view.friendship} onChange={(friendship) => profile.setData((d) => (d ? { ...d, friendship } : d))} />
          </div>
        )}
        <div className={cx("flex flex-wrap items-center gap-2", view.friendship.state === "incoming" ? "mt-2" : "mt-4")}>
          {/* small buttons, one ⋯ (Remove friend lives in it, not in a second menu); they wrap rather than spill out */}
          {!view.isSelf && view.friendship.state !== "incoming" && <FriendButton size="sm" noMenu handle={p.handle} status={view.friendship} onChange={(friendship) => profile.setData((d) => (d ? { ...d, friendship } : d))} />}
          <Button size="sm" onClick={() => card.openFull(p.handle)}>
            View profile
          </Button>
          {!view.isSelf && (
            <Dropdown
              label={`More about ${p.displayName}`}
              align="right"
              items={[
                ...(view.friendship.state === "friends"
                  ? [
                      {
                        label: "Remove friend",
                        icon: "x" as const,
                        onSelect: async () => {
                          if (!(await confirm({ title: "Remove friend?", body: "You can add each other again any time.", confirmLabel: "Remove" }))) return;
                          try {
                            await FriendService.remove(p.handle);
                            emitAppEvent("friends");
                            profile.setData((d) => (d ? { ...d, friendship: { state: "none" } } : d));
                            toast("Removed from your friends", "success");
                          } catch (err) {
                            toast(errorMessage(err), "error");
                          }
                        },
                      },
                    ]
                  : []),
                { label: blockedByMe ? "Unblock" : "Block", icon: "ban", onSelect: onBlock },
                { label: "Report", icon: "flag", danger: true, onSelect: onReport },
              ]}
              trigger={({ props }) => (
                <button {...props} aria-label={`More about ${p.displayName}`} title="More" className="inline-flex size-9 items-center justify-center rounded-full border border-line text-ink-muted hover:bg-raised hover:text-ink">
                  <Icon name="more" size={16} />
                </button>
              )}
            />
          )}
        </div>
      </div>

      {view.visible ? (
        <>
          {p.bio && (
            <section className="px-5">
              <h3 className="eyebrow mb-1.5">About</h3>
              <p className="text-sm leading-relaxed whitespace-pre-wrap">{p.bio}</p>
            </section>
          )}
          {p.interests.length > 0 && (
            <section className="px-5">
              <h3 className="eyebrow mb-2">Into</h3>
              <div className="flex flex-wrap gap-1.5">
                {p.interests.map((i) => (
                  <InterestChip key={i} id={i} />
                ))}
              </div>
            </section>
          )}
          <section className="px-5">
            <h3 className="eyebrow mb-1.5">On klique since</h3>
            <p className="text-sm">{new Date(p.joinedAt).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "Africa/Lagos" })}</p>
          </section>
          <section className="px-5">
            <h3 className="eyebrow mb-2">{mutual.length ? `${mutual.length} ${mutual.length === 1 ? "community" : "communities"} in common` : "Communities in common"}</h3>
            {mutual.length ? (
              <ul className="flex gap-2">
                {mutual.slice(0, 5).map((c) => (
                  <li key={c.id}>
                    <Link
                      href={`/communities/${c.slug}`}
                      onClick={onNavigate}
                      title={c.name}
                      aria-label={c.name}
                      className="relative block size-12 overflow-hidden rounded-[12px] ring-1 ring-line transition hover:-translate-y-0.5 hover:ring-2 hover:ring-ink-muted focus-visible:ring-2 focus-visible:ring-accent-text"
                    >
                      <Cover src={c.coverImage} seed={c.id} interest={c.interest} className="size-full" />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-ink-muted">You don&apos;t share a community yet.</p>
            )}
          </section>
        </>
      ) : (
        <p className="mx-5 flex items-start gap-2 rounded-control bg-raised px-3 py-2.5 text-[13px] text-ink-muted">
          <Icon name="lock" size={14} className="mt-0.5 shrink-0" />
          <span>{view.friendship.state === "incoming" ? "This profile is private. Accept their request to see more." : "This profile is private. Friends can see more."}</span>
        </p>
      )}

    </div>
  );
}
