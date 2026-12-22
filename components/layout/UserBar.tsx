"use client";

import Link from "next/link";
import { useAuth } from "@/components/providers/AuthProvider";
import { Avatar } from "@/components/ui/Avatar";
import { Icon } from "@/components/ui/Icon";
import { PresenceDot } from "@/components/domain/profile/ProfileParts";
import { UserMenu } from "./UserMenu";

/**
 * Your account at the bottom left on big screens (Dec 2026, like Discord's user panel): one bar across the icon rail
 * and the panel beside it, with your picture and status, your name and @handle (both open the account menu), then
 * the mood and Settings. It sits at the foot of the panel and reaches left over the rail, whose own picture then hides.
 */
export function UserBar() {
  const { user, status } = useAuth();
  if (status !== "authed" || !user) return null;
  return (
    <div className="relative z-20 -ml-[76px] shrink-0 border-t border-line bg-canvas px-2 py-2">
      <div className="flex h-[52px] items-center gap-1 rounded-card bg-surface px-1.5">
        <UserMenu
          trigger={({ props }) => (
            <button {...props} title={`${user.displayName}: profile, settings, ads`} aria-label="Account menu" className="flex min-w-0 flex-1 items-center gap-2.5 rounded-control px-1.5 py-1 text-left transition hover:bg-raised">
              <span className="relative shrink-0">
                <Avatar name={user.displayName} src={user.avatarUrl} frame={user.avatarFrame} size={34} />
                <PresenceDot presence={user.presence} self className="right-0 bottom-0 size-3 ring-2" />
              </span>
              <span className="min-w-0">
                <span className="block truncate text-[14px] leading-tight font-semibold text-ink">{user.displayName}</span>
                <span className="block truncate text-[12px] leading-tight text-ink-muted">@{user.handle}</span>
              </span>
            </button>
          )}
        />
        <Link href="/settings#mood" title="Change the mood" aria-label="Change the mood" className="ml-auto inline-flex size-9 shrink-0 items-center justify-center rounded-control text-ink-muted transition hover:bg-raised hover:text-ink">
          <Icon name="sliders" size={18} />
        </Link>
        <Link href="/settings" title="Settings" aria-label="Settings" className="inline-flex size-9 shrink-0 items-center justify-center rounded-control text-ink-muted transition hover:bg-raised hover:text-ink">
          <Icon name="cog" size={18} />
        </Link>
      </div>
    </div>
  );
}
