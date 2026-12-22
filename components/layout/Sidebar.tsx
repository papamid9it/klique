"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useAuth } from "@/components/providers/AuthProvider";
import { Avatar } from "@/components/ui/Avatar";
import { Icon, type IconName } from "@/components/ui/Icon";
import { cx } from "@/components/ui/cx";
import { MarkArt } from "@/lib/brand-logo";
import { usePagePath } from "@/lib/nav";
import { CommunityRail } from "./CommunityRail";
import { UserMenu } from "./UserMenu";
import { PresenceDot } from "@/components/domain/profile/ProfileParts";

/** Klique's lime: what's open on the rail */
export const LIME = "#c8f560";
const INK = "#0a0a0a";

/**
 * The icon rail on the left of every page on big screens (Discord style, Dec 2026): the Klique "k" (Home), Events
 * and Communities fixed at the top; your communities as round pictures (only these scroll); settings and your
 * account at the bottom. What's open gets a lime circle with a black icon and a small lime pill on the rail's edge.
 */
export function Sidebar({ withPanel = false }: { /** the panel beside the rail has the account bar (UserBar): no picture here */ withPanel?: boolean } = {}) {
  const pathname = usePagePath();
  const { user, status } = useAuth();
  const activeSlug = /^\/communities\/(?!new$)([^/]+)/.exec(pathname)?.[1] ?? null;
  const p = pathname.replace(/\/$/, "") || "/";
  const homeOn = p === "/" || p.startsWith("/search");
  const top: { href: string; label: string; icon: IconName; on: boolean }[] = [
    { href: "/events", label: "Events", icon: "calendar", on: p.startsWith("/events") || p === "/kliques" },
    { href: "/communities", label: "Communities", icon: "users", on: p === "/communities" },
  ];
  return (
    <aside className="sticky top-0 hidden h-dvh w-[76px] flex-col items-center border-r border-line bg-canvas lg:flex" aria-label="Primary">
      {/* fixed at the top: nothing scrolls behind them */}
      <nav aria-label="Main" className="flex w-full shrink-0 flex-col items-center gap-2 pt-4 pb-3">
        <RailItem href="/" label="Klique, home" on={homeOn}>
          <span className={cx("inline-flex size-11 items-center justify-center rounded-full transition", homeOn ? "" : "bg-ink group-hover:opacity-90")} style={homeOn ? { background: LIME } : undefined}>
            <MarkArt size={26} colors={{ ink: homeOn ? INK : "var(--canvas)", accent: homeOn ? INK : "var(--canvas)" }} title="" />
          </span>
        </RailItem>
        {top.map((n) => (
          <RailItem key={n.href} href={n.href} label={n.label} on={n.on}>
            <span className={cx("inline-flex size-11 items-center justify-center rounded-full transition", n.on ? "" : "text-ink-muted group-hover:bg-[#1c1c1c] group-hover:text-ink")} style={n.on ? { background: LIME, color: INK } : undefined}>
              <Icon name={n.icon} size={20} />
            </span>
          </RailItem>
        ))}
        <span aria-hidden="true" className="mt-1 h-px w-8 bg-line" />
      </nav>
      {/* only your communities scroll (no bar) */}
      <div className="no-bar flex min-h-0 w-full flex-1 flex-col items-center gap-3 overflow-y-auto pt-2 pb-3 [&>*]:shrink-0">
        <CommunityRail activeSlug={activeSlug} />
      </div>
      <div className={cx("flex w-full shrink-0 flex-col items-center gap-2 border-t border-line py-3", withPanel && status === "authed" && "invisible h-[69px] py-0")}>
        {withPanel && status === "authed" ? null : status === "authed" && user ? (
          <>
            <RailItem href="/settings" label="Settings" on={false}>
              <span className="inline-flex size-10 items-center justify-center rounded-full text-ink-muted transition group-hover:bg-[#1c1c1c] group-hover:text-ink">
                <Icon name="sliders" size={18} />
              </span>
            </RailItem>
            <UserMenu
              trigger={({ props }) => (
                <button {...props} title={`${user.displayName}: profile, settings, ads`} aria-label="Account menu" className="relative rounded-full">
                  <Avatar name={user.displayName} src={user.avatarUrl} frame={user.avatarFrame} size={38} />
                  <PresenceDot presence={user.presence} self className="right-0 bottom-0 size-3 ring-2" />
                </button>
              )}
            />
          </>
        ) : status === "anon" ? (
          <Link href="/login" className="rounded-control px-2.5 py-2 text-[12px] font-bold" style={{ background: LIME, color: INK }}>
            Sign in
          </Link>
        ) : null}
      </div>
    </aside>
  );
}

/** One fixed rail button: a tooltip with its name, and the lime pill on the rail's left edge when it's open. */
function RailItem({ href, label, on, children }: { href: string; label: string; on: boolean; children: ReactNode }) {
  return (
    <Link href={href} aria-label={label} title={label} aria-current={on ? "page" : undefined} className="group relative flex w-full justify-center">
      <span aria-hidden="true" className={cx("absolute top-1/2 left-0 w-1 -translate-y-1/2 rounded-r-full transition-all", on ? "h-7" : "h-0 group-hover:h-3")} style={{ background: on ? LIME : "var(--ink)" }} />
      {children}
    </Link>
  );
}
