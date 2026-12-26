"use client";

import { Linkified } from "@/components/ui/Linkified";
import { placeLabel } from "@/lib/places";
import { ProfileTrigger } from "@/components/providers/ProfileCardProvider";
import { ChannelService } from "@/app/services/ChannelService";
import { MemberCount } from "@/components/domain/CommunityRow";
import { JoinButton } from "@/components/domain/JoinButton";
import { ShareButton } from "@/components/domain/ShareButton";
import { CommunityQrModal } from "@/components/domain/space/CommunityQr";
import { useState } from "react";
import { RoleBadge } from "@/components/domain/space/parts";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { Chip, InterestChip } from "@/components/ui/Chip";
import { Cover } from "@/components/ui/Cover";
import { Icon } from "@/components/ui/Icon";
import { Skeleton } from "@/components/ui/Skeleton";

import { useApi } from "@/lib/hooks/useApi";
import type { CommunityDTO } from "@/lib/types";
import { UserName } from "@/components/ui/UserName";

/**
 * The community's About (opened from its name menu): what it is, who runs it, what's coming up, and share.
 * Leaving lives in the name menu itself, so it isn't repeated here.
 */
export function CommunityInfo({ community: c, onJoined, onNavigate }: { community: CommunityDTO; onJoined: (c: CommunityDTO) => void; onNavigate?: () => void }) {
  const base = `/communities/${c.slug}`;
  const staff = useApi(() => ChannelService.staff({ slug: c.slug }), [c.slug, c.viewer.role], { key: `staff:${c.slug}:${c.viewer.role}` });
  const v = c.viewer;
  const [qrOpen, setQrOpen] = useState(false);

  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="about-h">
        <Cover src={c.coverImage} seed={c.id} interest={c.interest} className="aspect-[16/8] rounded-card" />
        <div className="mt-4 flex flex-wrap items-center gap-1.5">
          {c.official ? (
            <Chip>
              <Icon name="check" size={11} /> Official
            </Chip>
          ) : (
            <InterestChip id={c.interest} />
          )}
          <Chip>
            <Icon name={c.privacy === "private" ? "lock" : "globe"} size={11} /> {c.privacy === "private" ? "Private" : "Public"}
          </Chip>
          {v.role && <RoleBadge role={v.role} />}
        </div>
        <h2 id="about-h" className="mt-3 text-xl font-semibold tracking-[-0.03em] break-words">
          {c.name}
        </h2>
        <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-ink-muted">
          <span className="inline-flex items-center gap-1">
            <Icon name="pin" size={13} /> {c.neighborhood ? `${c.neighborhood}, ` : ""}
            {placeLabel(c)}
          </span>
          <span className="inline-flex items-center gap-1">
            <Icon name="users" size={13} /> <MemberCount community={c} />
          </span>
        </p>
        {c.description ? (
          <p className="mt-3 text-sm leading-relaxed whitespace-pre-wrap text-ink"><Linkified text={c.description} /></p>
        ) : (
          <p className="mt-3 text-sm text-ink-muted">No description yet.</p>
        )}
        <p className="mt-3 font-mono text-[12px] text-ink-muted">Created {new Date(c.createdAt).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "Africa/Lagos" })}</p>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          {v.isMember ? (
            v.role === "owner" && <Chip tone="accent">You own this</Chip>
          ) : (
            <JoinButton size="md" community={c} onChange={(next) => onJoined(next as CommunityDTO)} />
          )}
          <ShareButton path={base} text={`${c.name} on klique`} label="Share" />
          {/* its QR code (Dec 2026): anyone for a public community, members for a private one */}
          {(c.privacy !== "private" || v.isMember) && (
            <Button size="sm" onClick={() => setQrOpen(true)}>
              <Icon name="link" size={13} /> QR code
            </Button>
          )}
          {qrOpen && <CommunityQrModal open onClose={() => setQrOpen(false)} community={{ slug: c.slug, name: c.name, coverImage: c.coverImage ?? null }} />}
          {c.viewer.role === "owner" && c.privacy === "public" && !c.official && (
            <Button size="sm" href={`/ads/new?community=${c.slug}`} onClick={onNavigate}>
              <Icon name="megaphone" size={15} /> Promote
            </Button>
          )}
          {v.canManage && c.privacy === "private" && (
            <Button size="sm" href={`${base}?settings=invites`} onClick={onNavigate}>
              <Icon name="link" size={13} /> Invite
            </Button>
          )}
        </div>
      </section>

      <section aria-labelledby="staff-h">
        <h3 id="staff-h" className="eyebrow mb-3">
          Admins
        </h3>
        {staff.loading ? (
          <div className="space-y-3">
            <Skeleton className="h-10" />
            <Skeleton className="h-10" />
          </div>
        ) : staff.error ? (
          <p className="text-sm text-ink-muted">Couldn&apos;t load the team.</p>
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
    </div>
  );
}
