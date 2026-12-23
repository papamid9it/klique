"use client";

import { useState } from "react";
import { errorMessage } from "@/app/ApiCore";
import { ChannelService } from "@/app/services/ChannelService";
import { CategoryModal, ChannelSettings, CreateChannelModal } from "@/components/domain/chat/ChannelFormModal";
import { useToast } from "@/components/providers/ToastProvider";
import { Dropdown, type MenuEntry } from "@/components/ui/Dropdown";
import { Icon, type IconName } from "@/components/ui/Icon";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/States";
import { useApi } from "@/lib/hooks/useApi";
import type { ChannelCategoryDTO, ChannelDTO, Move } from "@/lib/types";
import { AddButton, ListTop, Row, Rows, RowsHeading } from "./SettingsList";

const slowLabel = (s: number) => (s >= 3600 ? `${s / 3600}h` : s >= 60 ? `${s / 60}m` : `${s}s`);

/** a room's short line: what's special about it */
function roomLine(ch: ChannelDTO, main: boolean) {
  const bits = [main && "Main room", ch.type === "announcement" && "Only admins post", ch.visibility === "managers" && "Staff only", ch.visibility === "invite" && "Chosen people", ch.slowModeSec > 0 && `Slow mode ${slowLabel(ch.slowModeSec)}`, ch.voiceNotes && "Voice notes"].filter(Boolean);
  return bits.length ? bits.join(" · ") : "Everyone can chat";
}
const roomIcon = (ch: ChannelDTO): IconName => (ch.visibility !== "all" ? "lock" : ch.type === "announcement" ? "megaphone" : "hash");

/**
 * Community settings → Chat rooms (Dec 2026, the website had none: rooms were only managed from the room list): the
 * rooms under their sections, "+ New room", and each room's own settings (the same form as the room list's Edit).
 */
export function RoomsPanel({ slug }: { slug: string }) {
  const toast = useToast();
  // the same copy the community's own room list uses, so a change shows there at once
  const { data, loading, error, reload } = useApi(() => ChannelService.list({ slug }), [slug], { key: `channels:${slug}` });
  const [creating, setCreating] = useState<{ categoryId: string | null } | null>(null);
  const [editing, setEditing] = useState<{ channel: ChannelDTO; tab: "overview" | "permissions" } | null>(null);
  const [section, setSection] = useState<ChannelCategoryDTO | "new" | null>(null);

  if (loading && !data) return <Skeleton className="h-64 w-full rounded-card" />;
  if (error || !data) return <ErrorState message={error} onRetry={reload} />;
  const rooms = data.channels.filter((c) => !c.thread);
  const loose = rooms.filter((c) => !c.categoryId);
  const move = (ch: ChannelDTO, m: Move) => void ChannelService.move({ slug }, ch.slug, m).then(() => reload(), (e) => toast(errorMessage(e), "error"));
  const moveSection = (cat: ChannelCategoryDTO, m: Move) => void ChannelService.moveCategory(slug, cat.id, m).then(() => reload(), (e) => toast(errorMessage(e), "error"));

  const list = (items: ChannelDTO[]) =>
    items.length ? (
      <Rows>
        {items.map((ch, i) => {
          const menu: MenuEntry[] = [
            { label: "Edit", icon: "edit", onSelect: () => setEditing({ channel: ch, tab: "overview" }) },
            { label: "Who can see it", icon: "lock", onSelect: () => setEditing({ channel: ch, tab: "permissions" }) },
            { type: "sep" },
            ...(i > 0 ? ([{ label: "Move up", icon: "arrowdown", onSelect: () => move(ch, "up") }] as MenuEntry[]) : []),
            ...(i < items.length - 1 ? ([{ label: "Move down", icon: "arrowdown", onSelect: () => move(ch, "down") }] as MenuEntry[]) : []),
          ];
          return (
            <Row
              key={ch.id}
              icon={roomIcon(ch)}
              title={ch.name}
              sub={roomLine(ch, data.mainChannel === ch.slug)}
              onClick={() => setEditing({ channel: ch, tab: "overview" })}
              right={
                <Dropdown
                  items={menu}
                  align="right"
                  width={190}
                  label={`#${ch.name} options`}
                  trigger={({ props }) => (
                    <button {...props} aria-label={`#${ch.name} options`} className="inline-flex size-8 shrink-0 items-center justify-center rounded-full text-ink-muted hover:bg-raised hover:text-ink">
                      <Icon name="more" size={16} />
                    </button>
                  )}
                />
              }
            />
          );
        })}
      </Rows>
    ) : (
      <p className="rounded-card border border-dashed border-line px-4 py-3 text-[13px] text-ink-muted">No rooms here yet.</p>
    );

  return (
    <>
      <ListTop line={`${rooms.length} ${rooms.length === 1 ? "room" : "rooms"}`}>
        {/* one "+ New": a room, or a section (a heading rooms sit under) */}
        <Dropdown
          items={[
            { label: "Room", icon: "hash", onSelect: () => setCreating({ categoryId: null }) },
            { label: "Section", icon: "folder", onSelect: () => setSection("new") },
          ]}
          align="right"
          width={180}
          label="New"
          trigger={({ props }) => <AddButton label="New" {...props} />}
        />
      </ListTop>
      {loose.length > 0 && list(loose)}
      {data.categories.map((cat, i) => (
        <div key={cat.id}>
          <RowsHeading
            action={
              <Dropdown
                items={[
                  { label: "Edit section", icon: "edit", onSelect: () => setSection(cat) },
                  { label: "New room here", icon: "plus", onSelect: () => setCreating({ categoryId: cat.id }) },
                  ...(i > 0 ? ([{ label: "Move up", icon: "arrowdown", onSelect: () => moveSection(cat, "up") }] as MenuEntry[]) : []),
                  ...(i < data.categories.length - 1 ? ([{ label: "Move down", icon: "arrowdown", onSelect: () => moveSection(cat, "down") }] as MenuEntry[]) : []),
                ]}
                align="right"
                width={190}
                label={`${cat.name} options`}
                trigger={({ props }) => (
                  <button {...props} className="text-[12.5px] font-semibold text-accent-text hover:underline">
                    Edit section
                  </button>
                )}
              />
            }
          >
            {cat.name}
          </RowsHeading>
          {list(rooms.filter((c) => c.categoryId === cat.id))}
        </div>
      ))}

      {creating && (
        <CreateChannelModal
          space={{ slug, sub: null }}
          categories={data.categories}
          defaultCategoryId={creating.categoryId}
          onClose={() => setCreating(null)}
          onSaved={() => {
            setCreating(null);
            void reload();
          }}
        />
      )}
      {editing && (
        <ChannelSettings
          space={{ slug, sub: null }}
          categories={data.categories}
          channel={editing.channel}
          initialTab={editing.tab}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void reload();
          }}
          onDeleted={() => {
            setEditing(null);
            void reload();
          }}
        />
      )}
      {section && (
        <CategoryModal
          slug={slug}
          category={section === "new" ? undefined : section}
          onClose={() => setSection(null)}
          onSaved={() => {
            setSection(null);
            void reload();
          }}
        />
      )}
    </>
  );
}
