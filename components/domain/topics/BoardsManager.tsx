"use client";

import { useState } from "react";
import { TopicService } from "@/app/services/TopicService";
import { ConfirmModal } from "@/components/domain/space/parts";
import { useToast } from "@/components/providers/ToastProvider";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { useApi } from "@/lib/hooks/useApi";
import type { BoardDTO } from "@/lib/types";
import { BoardFormModal } from "./BoardFormModal";

/**
 * Settings → Board → Boards (Dec 2026, like the app's): every board with its name, who posts and how many posts, to
 * edit (name, description, who can post) or delete, plus New board. Same form and checks as the channel list's.
 */
export function BoardsManager({ slug }: { slug: string }) {
  const toast = useToast();
  // the same key as the channel list's, so it updates there too
  const boards = useApi(() => TopicService.boards(slug), [slug], { key: `boards:${slug}` });
  const [editing, setEditing] = useState<{ board?: BoardDTO } | null>(null);
  const [deleting, setDeleting] = useState<BoardDTO | null>(null);
  const list = boards.data ?? [];
  return (
    <div className="space-y-3">
      {boards.loading ? (
        <p className="text-sm text-ink-muted">Loading boards…</p>
      ) : list.length === 0 ? (
        <p className="text-sm text-ink-muted">No boards yet.</p>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-card border border-line">
          {list.map((b) => (
            <li key={b.id} className="flex items-center gap-3 px-3.5 py-3">
              <Icon name="topics" size={18} className="shrink-0 text-ink-muted" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[15px] font-semibold">{b.name}</p>
                <p className="truncate text-[13px] text-ink-muted">
                  {b.postPolicy === "admins" ? "Only owners and admins post · " : ""}
                  {b.topicCount} {b.topicCount === 1 ? "post" : "posts"}
                </p>
              </div>
              <Button size="sm" onClick={() => setEditing({ board: b })}>
                Edit
              </Button>
              <button type="button" onClick={() => setDeleting(b)} aria-label={`Delete ${b.name}`} title="Delete" className="inline-flex size-8 shrink-0 items-center justify-center rounded-full text-ink-muted hover:bg-raised hover:text-danger">
                <Icon name="trash" size={15} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <Button size="sm" variant="primary" onClick={() => setEditing({})}>
        <Icon name="plus" size={14} /> New board
      </Button>
      {editing && (
        <BoardFormModal
          slug={slug}
          board={editing.board}
          onClose={() => setEditing(null)}
          onSaved={() => {
            toast(editing.board ? "Board saved" : "Board created", "success");
            setEditing(null);
            void boards.reload();
          }}
        />
      )}
      <ConfirmModal
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title={`Delete ${deleting?.name}?`}
        description={deleting && deleting.topicCount > 0 ? `Its ${deleting.topicCount} ${deleting.topicCount === 1 ? "post" : "posts"} and all their replies are removed for everyone. This can't be undone.` : "This can't be undone."}
        confirmLabel="Delete board"
        onConfirm={async () => {
          if (!deleting) return;
          await TopicService.removeBoard(slug, deleting.id);
          toast("Board deleted", "success");
          void boards.reload();
        }}
      />
    </div>
  );
}
