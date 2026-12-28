"use client";

import { useState } from "react";
import { errorMessage } from "@/app/ApiCore";
import { CommunityService } from "@/app/services/CommunityService";
import { useToast } from "@/components/providers/ToastProvider";
import { Icon, type IconName } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { cx } from "@/components/ui/cx";
import type { CommunityDTO, GroupPolicy } from "@/lib/types";

/**
 * Community tabs (Dec 2026): what's in a community, Chat, Events, Posts and Kliques, picked when it's made and changed
 * any time from "Edit tabs". The only on/off switch for each; at least one stays on.
 */
export type TabId = "chat" | "events" | "posts" | "kliques";
export type Tabs = Record<TabId, boolean>;

export const TABS: { id: TabId; label: string; icon: IconName; hint: string }[] = [
  { id: "chat", label: "Chat", icon: "hash", hint: "Chat rooms, threads and the board" },
  { id: "events", label: "Events", icon: "calendar", hint: "Things to go to, with RSVPs" },
  { id: "posts", label: "Posts", icon: "image", hint: "Pictures and videos, like Instagram" },
  { id: "kliques", label: "Kliques", icon: "pin", hint: "Small groups going out together" },
];

/** a new community: Chat and Events on, Posts and Kliques off */
export const NEW_TABS: Tabs = { chat: true, events: true, posts: false, kliques: false };

export const tabsOf = (c: Pick<CommunityDTO, "chatOn" | "eventsOn" | "feedPolicy" | "kliquesOn">): Tabs => ({ chat: c.chatOn !== false, events: c.eventsOn !== false, posts: c.feedPolicy !== "off", kliques: c.kliquesOn });

/** The four tabs as checks: Chat is always on, and the last of the others on can't be turned off. */
export function TabChecklist({ value, onChange, busy }: { value: Tabs; onChange: (id: TabId, on: boolean) => void; busy?: TabId | null }) {
  // Chat is always on, and one of the others stays on with it (Dec 2026, Jonah: two tabs at least)
  const others = TABS.filter((t) => t.id !== "chat" && value[t.id]).length;
  return (
    <div>
      <ul className="divide-y divide-line overflow-hidden rounded-[10px] border border-line">
        {TABS.map((t) => {
          const on = t.id === "chat" || value[t.id];
          const locked = t.id === "chat" || (on && others === 1);
          return (
            <li key={t.id}>
              <button
                type="button"
                role="checkbox"
                aria-checked={on}
                disabled={locked || busy === t.id}
                title={t.id === "chat" ? "Chat is always on" : locked ? "Keep at least one of Events, Posts and Kliques" : undefined}
                onClick={() => onChange(t.id, !on)}
                className="flex w-full items-center gap-3 px-3.5 py-3 text-left transition hover:bg-raised/60 disabled:cursor-not-allowed"
              >
                <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-raised text-ink">
                  <Icon name={t.icon} size={17} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-semibold">{t.label}</span>
                  <span className="block truncate text-[13px] text-ink-muted">{t.id === "chat" ? `${t.hint} · always on` : t.hint}</span>
                </span>
                <span className={cx("inline-flex size-6 shrink-0 items-center justify-center rounded-full border-2 transition", on ? "border-[#c8f560] bg-[#c8f560] text-[#0a0a0a]" : "border-line")}>
                  {on && <Icon name="check" size={14} />}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-[13px] text-ink-muted">Chat is always on. Keep at least one of Events, Posts and Kliques with it.</p>
    </div>
  );
}

/** What each tab change sends: Posts on comes back as "any member can post" (or what it was before it went off). */
export function tabPatch(id: TabId, on: boolean, before?: GroupPolicy): Partial<{ chatOn: boolean; eventsOn: boolean; kliquesOn: boolean; feedPolicy: GroupPolicy }> {
  if (id === "chat") return { chatOn: on };
  if (id === "events") return { eventsOn: on };
  if (id === "kliques") return { kliquesOn: on };
  return { feedPolicy: on ? (before && before !== "off" ? before : "members") : "off" };
}

/** The tabs of an existing community, saved as they change (owners and admins). */
export function CommunityTabsEditor({ c, onChanged }: { c: CommunityDTO; onChanged: () => void | Promise<void> }) {
  const toast = useToast();
  const [tabs, setTabs] = useState<Tabs>(() => tabsOf(c));
  const [busy, setBusy] = useState<TabId | null>(null);
  const change = async (id: TabId, on: boolean) => {
    const before = tabs;
    setTabs({ ...tabs, [id]: on });
    setBusy(id);
    try {
      await CommunityService.update(c.slug, tabPatch(id, on, c.feedPolicy));
      await onChanged();
    } catch (e) {
      setTabs(before);
      toast(errorMessage(e), "error");
    } finally {
      setBusy(null);
    }
  };
  return <TabChecklist value={tabs} onChange={(id, on) => void change(id, on)} busy={busy} />;
}

/** "Edit tabs" from the community's menu. */
export function EditTabsModal({ c, onClose, onChanged }: { c: CommunityDTO; onClose: () => void; onChanged: () => void | Promise<void> }) {
  return (
    <Modal open onClose={onClose} title="Community tabs" description="What's in this community. Changes save straight away." size="sm">
      <CommunityTabsEditor c={c} onChanged={onChanged} />
    </Modal>
  );
}
