"use client";

import { UserBar } from "./UserBar";
import { DmSidebar } from "@/components/domain/messages/DmSidebar";
import { usePagePath } from "@/lib/nav";
import { PanelSlot, hasPagePanel } from "./PagePanel";

/** The panel's middle: scrolls on its own, fading out at its top and bottom edges. */
const SCROLL = "min-h-0 flex-1 overflow-y-auto px-4 py-4 [mask-image:linear-gradient(to_bottom,transparent,black_14px,black_calc(100%-18px),transparent)]";

/**
 * The panel beside the rail on big screens (Dec 2026): your messages (the Messages list: search, friends, requests,
 * new group, direct messages), so chats are one click from Home. Pages with sections of their own (Events,
 * Communities, Saved, Notifications, Search) put those here instead (PagePanel).
 */
export function SidePanel() {
  const pathname = usePagePath();
  if (hasPagePanel(pathname)) {
    return (
      <aside className="sticky top-0 hidden h-dvh flex-col border-r border-line lg:flex" aria-label="Sections">
        <div className={SCROLL}>
          <PanelSlot />
        </div>
        <UserBar />
      </aside>
    );
  }
  return (
    <aside className="sticky top-0 hidden h-dvh min-h-0 flex-col border-r border-line bg-surface/40 lg:flex" aria-label="Messages">
      <DmSidebar />
      <UserBar />
    </aside>
  );
}
