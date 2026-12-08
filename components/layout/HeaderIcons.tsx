"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "@/components/providers/AuthProvider";
import { Icon } from "@/components/ui/Icon";
import { cx } from "@/components/ui/cx";

/**
 * Notifications as a round icon at the top right of every page on big screens (phones keep their own top bar and
 * tabs), with its unread count. Messages live in the panel beside the rail now (Dec 2026), so no icon for them here.
 */
export function HeaderIcons({ className }: { className?: string }) {
  const { user, status } = useAuth();
  const pathname = usePathname();
  // signed out (Dec 2026, the desktop polish): Sign in at the top right, where people look (not only in the rail's corner)
  if (status === "anon") {
    return (
      <Link href={`/login?next=${encodeURIComponent(pathname)}`} className={cx("hidden h-9 shrink-0 items-center rounded-full bg-accent px-4 text-[13px] font-extrabold text-accent-ink hover:opacity-90 lg:inline-flex", className)}>
        Sign in
      </Link>
    );
  }
  if (status !== "authed" || !user) return null;
  const items = [
    { href: "/notifications", label: "Notifications", icon: "bell" as const, unread: user.unreadNotifications ?? 0, on: pathname.startsWith("/notifications") },
  ];
  return (
    <span className={cx("hidden shrink-0 items-center gap-1 lg:flex", className)}>
      {items.map((n) => (
        <Link
          key={n.href}
          href={n.href}
          aria-label={n.unread ? `${n.label}, ${n.unread} unread` : n.label}
          aria-current={n.on ? "page" : undefined}
          title={n.label}
          className={cx("relative inline-flex size-11 items-center justify-center rounded-full transition", n.on ? "bg-raised text-ink" : "text-ink-muted hover:bg-raised hover:text-ink")}
        >
          <Icon name={n.icon} size={22} />
          {n.unread > 0 && (
            <span aria-hidden="true" className="absolute -top-0.5 -right-0.5 inline-flex min-w-5 items-center justify-center rounded-full bg-accent px-1 text-[12px] leading-5 font-bold text-accent-ink ring-2 ring-canvas">
              {n.unread > 9 ? "9+" : n.unread}
            </span>
          )}
        </Link>
      ))}
    </span>
  );
}
