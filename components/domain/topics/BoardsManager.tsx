"use client";

import { useState } from "react";
import { TopicService } from "@/app/services/TopicService";
import { ConfirmModal } from "@/components/domain/space/parts";
import { AddButton, ListTop, Row, RowMenu, Rows } from "@/components/domain/space/SettingsList";
import { useToast } from "@/components/providers/ToastProvider";
import { Switch } from "@/components/ui/Field";
import { useApi } from "@/lib/hooks/useApi";
import { useSubPage } from "@/lib/hooks/useSubPage";
import type { BoardDTO } from "@/lib/types";
import type { SaveStatus } from "@/lib/hooks/useAutoSave";
import { BoardFormModal } from "./BoardFormModal";

/**
 * Settings → Board (Dec 2026, like Groups): whether the Board shows in this community, then its boards (who posts,
 * how many posts) and "+ New board". A board opens its own form: name, description, who can post, rules, delete.
 */
export function BoardsManager({ slug, on, onToggle, saving }: { slug: string; /** the Board is shown in this community */ on: boolean; onToggle: (on: boolean) => void; saving?: SaveStatus }) {
  const toast = useToast();
  // the same key as the channel list's, so it updates there too
  const boards = useApi(() => TopicService.boards(slug), [slug], { key: `boards:${slug}` });
  // a board's own page (?page=<id>, or "new")
  const sub = useSubPage();
  const editing = sub.page === "new" ? {} : sub.page ? (boards.data?.find((b) => b.id === sub.page) ? { board: boards.data.find((b) => b.id === sub.page) } : null) : null;
  const setEditing = (e: { board?: BoardDTO } | null) => (e ? sub.open(e.board?.id ?? "new") : sub.back());
  const [deleting, setDeleting] = useState<BoardDTO | null>(null);
  const list = boards.data ?? [];
  const confirmDelete = (
      <ConfirmModal
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title={`Delete ${deleting?.name}?`}
        description={deleting && deleting.topicCount > 0 ? `Its ${deleting.topicCount} ${deleting.topicCount === 1 ? "post" : "posts"} and all their replies go too. This can't be undone.` : "This can't be undone."}
        confirmLabel="Delete board"
        onConfirm={async () => {
          if (!deleting) return;
          await TopicService.removeBoard(slug, deleting.id);
          const gone = deleting.id;
          boards.setData((all) => (all ? all.filter((x) => x.id !== gone) : all));
          toast("Board deleted", "success");
          void boards.reload();
          sub.back();
        }}
      />
  );
  if (editing)
    return (
      <>
        <BoardFormModal
          page
          key={editing.board?.id ?? "new"}
          slug={slug}
          board={editing.board}
          onClose={() => setEditing(null)}
          onDelete={editing.board ? () => setDeleting(editing.board!) : undefined}
          onSaved={(saved) => {
            // the list (and the community's board list: the same copy) shows it now; the server's copy follows
            boards.setData((all) => (all ? (all.some((x) => x.id === saved.id) ? all.map((x) => (x.id === saved.id ? saved : x)) : [...all, saved]) : all));
            toast(editing.board ? "Board saved" : "Board made", "success");
            setEditing(null);
            void boards.reload();
          }}
        />
        {confirmDelete}
      </>
    );
  return (
    <div className="space-y-4">
      <Rows>
        <li className="px-4 py-3">
          <Switch checked={on} onChange={onToggle} status={saving} label="Show Board in this community" />
        </li>
      </Rows>
      {on && (
        <>
          <ListTop line={`${list.length} ${list.length === 1 ? "board" : "boards"}`}>
            <AddButton label="New board" onClick={() => setEditing({})} />
          </ListTop>
          {boards.loading && !boards.data ? (
            <p className="text-sm text-ink-muted">Loading…</p>
          ) : list.length ? (
            <Rows>
              {list.map((b) => (
                <Row key={b.id} icon="topics" title={b.name} sub={`${b.postPolicy === "admins" ? "Admins post" : "Everyone posts"} · ${b.topicCount} ${b.topicCount === 1 ? "post" : "posts"}`} onClick={() => setEditing({ board: b })} right={<RowMenu label={`${b.name} options`} items={[{ label: "Edit", icon: "edit", onSelect: () => setEditing({ board: b }) }, { type: "sep" }, { label: "Delete", icon: "trash", danger: true, onSelect: () => setDeleting(b) }]} />} />
              ))}
            </Rows>
          ) : (
            <p className="rounded-card border border-dashed border-line px-4 py-6 text-center text-[14px] text-ink-muted">No boards yet. Make one, like Updates or Questions.</p>
          )}
        </>
      )}
    </div>
  );
}
