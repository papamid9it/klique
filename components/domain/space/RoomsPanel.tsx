"use client";

import { useState } from "react";
import { errorMessage } from "@/app/ApiCore";
import { ChannelService } from "@/app/services/ChannelService";
import { CategoryModal, ChannelSettings, CreateChannelModal } from "@/components/domain/chat/ChannelFormModal";
import { useToast } from "@/components/providers/ToastProvider";
import { useConfirm } from "@/components/providers/ConfirmProvider";
import { Dropdown, type MenuEntry } from "@/components/ui/Dropdown";
import { Icon, type IconName } from "@/components/ui/Icon";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/States";
import { useApi } from "@/lib/hooks/useApi";
import { useSubPage } from "@/lib/hooks/useSubPage";
import type { ChannelCategoryDTO, ChannelDTO, Move } from "@/lib/types";
import { AddButton, ListTop, Row, Rows, SubPage } from "./SettingsList";

const slowLabel = (s: number) => (s >= 3600 ? `${s / 3600}h` : s >= 60 ? `${s / 60}m` : `${s}s`);

/** a room's short line: what's special about it */
function roomLine(ch: ChannelDTO, main: boolean) {
  const post = ch.postPolicy ?? (ch.type === "announcement" ? "managers" : "all");
  const bits = [main && "Main room", post === "managers" && "Only admins post", post === "staff" && "Admins and moderators post", post === "roles" && "Some roles post", ch.visibility === "managers" && "Staff only", ch.visibility === "staff" && "Admins and moderators only", ch.visibility === "roles" && "Some roles only", ch.visibility === "invite" && "Chosen people", ch.slowModeSec > 0 && `Slow mode ${slowLabel(ch.slowModeSec)}`, ch.voiceNotes && "Voice notes"].filter(Boolean);
  return bits.length ? bits.join(" · ") : "Everyone can chat";
}
const roomIcon = (ch: ChannelDTO): IconName => (ch.visibility !== "all" ? "lock" : ch.type === "announcement" ? "megaphone" : "hash");

/**
 * Community settings → Chat rooms (Dec 2026, the website had none: rooms were only managed from the room list): first
 * the sections ("+ New section", and "No section" for rooms in none); a section opens its own page (‹ Back, "+ New
 * room"); a room opens its own settings (the same form as the room list's Edit).
 */
export function RoomsPanel({ slug }: { slug: string }) {
  const toast = useToast();
  const confirm = useConfirm();
  // the same copy the community's own room list uses, so a change shows there at once
  const { data, loading, error, reload, setData } = useApi(() => ChannelService.list({ slug }), [slug], { key: `channels:${slug}` });
  // saved on a room's page: this list, the section's page and the community's room list show it at once (the same
  // copy), then the server's copy follows
  const showRoom = (room: ChannelDTO | null, goneId?: string) =>
    setData((d) => (d ? { ...d, channels: goneId ? d.channels.filter((c) => c.id !== goneId) : room ? d.channels.map((c) => (c.id === room.id ? { ...c, ...room } : c)) : d.channels } : d));
  const [creating, setCreating] = useState<{ categoryId: string | null } | null>(null);
  // a room's own page (?room=<slug>, over its section's page: Back returns there)
  const roomSub = useSubPage("room");
  const setEditing = (e: { channel: ChannelDTO; tab: "overview" | "permissions" } | null) => (e ? roomSub.open(e.channel.slug) : roomSub.back());
  const [section, setSection] = useState<ChannelCategoryDTO | "new" | null>(null);
  // the section whose rooms are open, as its own page (?page=<id>, "none": rooms in no section; none: the sections)
  const { page: openSection, open: setOpenSection, back } = useSubPage();

  if (loading && !data) return <Skeleton className="h-64 w-full rounded-card" />;
  if (error || !data) return <ErrorState message={error} onRetry={reload} />;
  const rooms = data.channels.filter((c) => !c.thread);
  const loose = rooms.filter((c) => !c.categoryId);
  const move = (ch: ChannelDTO, m: Move) => void ChannelService.move({ slug }, ch.slug, m).then(() => reload(), (e) => toast(errorMessage(e), "error"));
  const removeRoom = async (ch: ChannelDTO) => {
    if (!(await confirm({ title: `Delete #${ch.name}?`, body: "Every message in it is removed for everyone. This can't be undone.", confirmLabel: "Delete room" }))) return;
    try {
      await ChannelService.remove({ slug }, ch.slug);
      showRoom(null, ch.id);
      toast("Room deleted", "success");
      void reload();
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  };
  const removeSection = async (cat: ChannelCategoryDTO) => {
    if (!(await confirm({ title: `Delete ${cat.name}?`, body: "Its rooms move to No section. No messages are lost.", confirmLabel: "Delete section" }))) return;
    try {
      await ChannelService.removeCategory(slug, cat.id);
      // its rooms show under No section at once
      setData((d) => (d ? { ...d, categories: d.categories.filter((c) => c.id !== cat.id), channels: d.channels.map((c) => (c.categoryId === cat.id ? { ...c, categoryId: null } : c)) } : d));
      toast("Section deleted", "success");
      void reload();
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  };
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
            { type: "sep" },
            { label: "Delete", icon: "trash", danger: true, onSelect: () => void removeRoom(ch) },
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

  const modals = (
    <>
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
  const editingRoom = roomSub.page ? rooms.find((c) => c.slug === roomSub.page) ?? null : null;
  if (editingRoom)
    return (
      <>
        <ChannelSettings
          page
          key={editingRoom.id}
          space={{ slug, sub: null }}
          categories={data.categories}
          channel={editingRoom}
          onClose={() => setEditing(null)}
          onSaved={(room) => {
            showRoom(room);
            setEditing(null);
            void reload();
          }}
          onDeleted={() => {
            showRoom(null, editingRoom.id);
            setEditing(null);
            void reload();
          }}
        />
        {modals}
      </>
    );
  // Dec 2026, two levels: the sections first (and "No section" for rooms in none); one opens its rooms
  const opened = openSection === "none" ? null : data.categories.find((c) => c.id === openSection) ?? null;
  if (openSection && (openSection === "none" || opened)) {
    const inIt = rooms.filter((c) => (openSection === "none" ? !c.categoryId : c.categoryId === openSection));
    return (
      <>
        <SubPage
          title={opened ? opened.name : "No section"}
          onBack={back}
          action={<AddButton label="New room" onClick={() => setCreating({ categoryId: opened?.id ?? null })} />}
          line={`${inIt.length} ${inIt.length === 1 ? "room" : "rooms"}`}
        >
          {list(inIt)}
          {/* and at the end of the rooms too, where you look for it */}
          <button type="button" onClick={() => setCreating({ categoryId: opened?.id ?? null })} className="flex min-h-12 w-full items-center gap-2 rounded-card border border-dashed border-line px-4 text-[14px] font-semibold text-ink-muted transition hover:border-ink-muted hover:text-ink">
            <Icon name="plus" size={15} /> New room
          </button>
        </SubPage>
        {modals}
      </>
    );
  }
  return (
    <>
      <ListTop line={`${data.categories.length} ${data.categories.length === 1 ? "section" : "sections"} · ${rooms.length} ${rooms.length === 1 ? "room" : "rooms"}`}>
        <AddButton label="New section" onClick={() => setSection("new")} />
      </ListTop>
      <Rows>
        {loose.length > 0 && <Row icon="hash" title="No section" sub={`${loose.length} ${loose.length === 1 ? "room" : "rooms"} at the top`} onClick={() => setOpenSection("none")} />}
        {data.categories.map((cat, i) => {
          const n = rooms.filter((c) => c.categoryId === cat.id).length;
          return (
            <Row
              key={cat.id}
              icon="folder"
              title={cat.name}
              sub={`${n} ${n === 1 ? "room" : "rooms"}`}
              onClick={() => setOpenSection(cat.id)}
              right={
                <Dropdown
                  items={[
                    { label: "Edit", icon: "edit", onSelect: () => setSection(cat) },
                    ...(i > 0 ? ([{ label: "Move up", icon: "arrowdown", onSelect: () => moveSection(cat, "up") }] as MenuEntry[]) : []),
                    ...(i < data.categories.length - 1 ? ([{ label: "Move down", icon: "arrowdown", onSelect: () => moveSection(cat, "down") }] as MenuEntry[]) : []),
                    { type: "sep" },
                    { label: "Delete", icon: "trash", danger: true, onSelect: () => void removeSection(cat) },
                  ]}
                  align="right"
                  width={190}
                  label={`${cat.name} options`}
                  trigger={({ props }) => (
                    <button {...props} aria-label={`${cat.name} options`} className="inline-flex size-8 shrink-0 items-center justify-center rounded-full text-ink-muted hover:bg-raised hover:text-ink">
                      <Icon name="more" size={16} />
                    </button>
                  )}
                />
              }
            />
          );
        })}
      </Rows>
      {!loose.length && !data.categories.length && <p className="mt-3 text-center text-[13px] text-ink-muted">No sections yet. Rooms you make show under No section.</p>}
      {(!data.categories.length || !loose.length) && (
        <div className="mt-3">
          <button type="button" onClick={() => setCreating({ categoryId: null })} className="text-[13px] font-semibold text-accent-text hover:underline">
            + New room without a section
          </button>
        </div>
      )}
      {modals}
    </>
  );
}

