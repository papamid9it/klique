"use client";

import { DesktopAppBanner } from "@/components/domain/DesktopAppBanner";
import { OpenInDesktop } from "@/components/domain/OpenInDesktop";
import { TooYoung } from "@/components/domain/account/TooYoung";
import { underAge } from "@/lib/constants";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { useAuth } from "@/components/providers/AuthProvider";
import { useRealtimeEvent } from "@/components/providers/RealtimeProvider";
import { warmApi } from "@/lib/hooks/useApi";
import { SubscriptionService } from "@/app/services/SubscriptionService";
import { MobileNav } from "./MobileNav";
import { HeaderIcons } from "./HeaderIcons";
import { MobileTopBar } from "./MobileTopBar";
import { RightRail } from "./RightRail";
import { CityPosterRail } from "@/components/domain/home/CityPoster";
import { VerifyBanner } from "./VerifyBanner";
import { CommunityPreloader } from "./CommunityPreloader";
import { Sidebar } from "./Sidebar";
import { SidePanel } from "./SidePanel";
import Link from "next/link";
import { Icon } from "@/components/ui/Icon";
import { usePagePath } from "@/lib/nav";
import { BirthdayGate } from "@/components/domain/account/BirthdayGate";

/** /communities/<slug> (not /communities/new) is the chat workspace and owns its own panes; so does a crew (its chat). */
const isWorkspace = (p: string) => /^\/communities\/(?!new$)[^/]+\/?$/.test(p) || /^\/kliques\/[^/]+\/?$/.test(p) || p === "/messages" || p.startsWith("/messages/");

const SKIP =
  "sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[200] focus:rounded-control focus:bg-ink focus:px-4 focus:py-2 focus:text-canvas";

/**
 * Home and other top-level pages (big screens, Dec 2026): icon rail · messages panel (or the page's own sections) ·
 * content; Home also gets a right panel.
 * Mobile: top bar + bottom tabs. Community pages: slim nav · [channels · chat · community info] — the right side is the page's own
 * content, not a fixed rail, so it can show whatever that page needs.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, status, refresh } = useAuth();
  // your account changed elsewhere (a plan given by the Klique Team, bought on the phone, or ended): shown at once
  useRealtimeEvent(
    () => {
      void refresh();
      warmApi("my-plan", () => SubscriptionService.mine());
    },
    { filter: (e) => e.type === "account", debounceMs: 500 },
  );
  // Not finished joining (new, or an older account that never did it): /welcome first, once.
  // in the desktop app: the red dot on its icons
  const unread = status === "authed" && user ? (user.unreadNotifications ?? 0) + (user.unreadMessages ?? 0) : 0;
  useEffect(() => {
    (window as unknown as { kliqueDesktop?: { setBadge?: (n: number) => void } }).kliqueDesktop?.setBadge?.(unread);
  }, [unread]);
  // no date of birth yet: that comes first, before /welcome and everything else (the server insists too)
  const needsBirthday = status === "authed" && !!user && !user.dob;
  // Klique is for 18+: an older account whose birthday says under 18 sees only this
  const tooYoung = status === "authed" && !!user && underAge(user.dob);
  const mustOnboard = !needsBirthday && status === "authed" && !!user && !user.onboarded && pathname !== "/welcome";
  useEffect(() => {
    // ?why=finish: the welcome page says why they're back there instead of silently bouncing them
    if (mustOnboard) router.replace("/welcome?why=finish");
  }, [mustOnboard, router]);
  if (tooYoung) return <TooYoung />;
  if (needsBirthday) return <BirthdayGate />;
  if (mustOnboard) return null;
  // /welcome is a full-screen flow of its own
  if (pathname === "/welcome") return <>{children}</>;
  return (
    <>
      <CommunityPreloader />
      <Shell>{children}</Shell>
    </>
  );
}

function Shell({ children }: { children: ReactNode }) {
  // the page on screen (under an open post's /p/[id] link, the feed it was opened from)
  const pathname = usePagePath();

  // Settings is a full-screen surface of its own (categories · page), like Discord's.
  if (pathname === "/settings" || pathname === "/settings/") return <>{children}</>;
  // So is the admin console, with its own menu.
  if (pathname === "/admin" || pathname.startsWith("/admin/")) return <>{children}</>;
  // Making a community is a focused, full-screen step (no menus around it)
  if (pathname.replace(/\/$/, "") === "/communities/new") return <>{children}</>;
  // So are the plans: one decision, nothing around it
  if (pathname.replace(/\/$/, "") === "/pricing") return <>{children}</>;
  // A bot's invite (Dec 2026, like Discord's "add to server"): one decision, full screen
  if (pathname.startsWith("/bots/")) return <>{children}</>;
  // A community's shop (Dec 2026): the whole window, like a store's own page; its top bar leads back to the community
  if (/^\/communities\/[^/]+\/shop\/?$/.test(pathname)) return <>{children}</>;

  if (isWorkspace(pathname)) {
    return (
      <div className="min-h-dvh lg:grid lg:grid-cols-[76px_minmax(0,1fr)]">
        <a href="#main" className={SKIP}>
          Skip to content
        </a>
        <Sidebar />
        <main id="main" className="h-dvh min-w-0">
          {children}
        </main>
        {/* phones: the Messages list is a page of its own, so it keeps the bottom tabs */}
        {(pathname === "/messages" || pathname === "/messages/") && <MobileNav />}
        <OpenInDesktop />
      </div>
    );
  }

  // Ads Manager brings its own left panel: icon rail · its panel · page.
  if (/^\/ads(\/|$)/.test(pathname)) {
    return (
      <div className="min-h-dvh lg:grid lg:grid-cols-[76px_minmax(0,1fr)]">
        <a href="#main" className={SKIP}>
          Skip to content
        </a>
        <Sidebar />
        <div className="min-w-0">
          <MobileTopBar />
          <VerifyBanner />
          <main id="main" className="min-w-0">
            {children}
          </main>
        </div>
        <MobileNav />
      </div>
    );
  }

  // Everything else (Home, Events, Notifications, Communities, Saved, search…): the home panel · page,
  // and the suggestions rail beside the home feed on wide screens.
  const home = pathname === "/";
  // Communities home: the same home panel as every other page, the city poster across the rest (no suggestions rail).
  // Everyone gets it, signed in or out (Dec 2026: the For you / Popular feed home is gone)
  const cityHome = home;
  const wide = ["/events", "/saved", "/communities", "/search", "/notifications"].includes(pathname.replace(/\/$/, ""));
  const rail = home && !cityHome;

  return (
    <div className={rail ? "min-h-dvh lg:grid lg:grid-cols-[76px_288px_minmax(0,1fr)] xl:grid-cols-[76px_288px_minmax(0,1fr)_320px]" : cityHome ? "min-h-dvh lg:grid lg:grid-cols-[76px_288px_minmax(0,1fr)] xl:grid-cols-[76px_288px_minmax(0,1fr)_300px]" : "min-h-dvh lg:grid lg:grid-cols-[76px_288px_minmax(0,1fr)]"}>
      <a href="#main" className={SKIP}>
        Skip to content
      </a>
      {/* big screens: the icon rail (Home, Events, Communities, your communities), then your messages; your account
          bar sits across the foot of both (UserBar, in the panel) */}
      <Sidebar withPanel />
      <SidePanel />
      <div className="min-w-0">
        <MobileTopBar />
        {/* big screens: search and Notifications at the top right (on Home, 1280px and up: in its right panel) */}
        <div className={`sticky top-0 z-30 hidden h-12 items-center justify-end gap-2 bg-canvas/92 px-6 backdrop-blur-lg lg:flex ${rail || cityHome ? "xl:hidden" : ""}`}>
          {pathname.replace(/\/$/, "") !== "/search" && (
            <Link href="/search" className="flex h-9 w-full max-w-[280px] items-center gap-2 rounded-control border border-line bg-surface px-3 text-[13px] text-ink-muted transition hover:text-ink">
              <Icon name="search" size={14} /> Search Klique
            </Link>
          )}
          <HeaderIcons />
        </div>
        {/* Windows and Linux: "Klique is better in the desktop app" (Dec 2026, like Slack) */}
        <DesktopAppBanner />
        <VerifyBanner />
        {/* the wide pages (Events, Kliques, Communities…) start right beside the panel and fill the window (Dec 2026, the
            desktop polish: no narrow column centred in an empty screen); reading pages stay centred */}
        <main id="main" className={`w-full ${cityHome ? "mx-auto max-w-[1240px] lg:px-10" : home ? "mx-auto max-w-[1120px] lg:px-10" : wide ? "max-w-none lg:px-8" : "mx-auto max-w-[1040px] lg:px-10"} px-4 pt-6 pb-32 sm:px-8 lg:pt-2 lg:pb-20 ${rail || cityHome ? "xl:pt-9" : ""}`}>
          {children}
        </main>
      </div>
      {rail && <RightRail />}
      {cityHome && <CityPosterRail />}
      <MobileNav />
      {/* shared links on Windows/Linux: "Open in the Klique app" (off until the desktop app can open them) */}
      <OpenInDesktop />
    </div>
  );
}
