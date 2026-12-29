"use client";

import { useState } from "react";
import { errorMessage } from "@/app/ApiCore";
import { TopicService } from "@/app/services/TopicService";
import { absoluteUrl } from "@/components/domain/ShareButton";
import { ConfirmModal } from "@/components/domain/space/parts";
import { useToast } from "@/components/providers/ToastProvider";
import { Dropdown, type MenuEntry } from "@/components/ui/Dropdown";
import { Icon } from "@/components/ui/Icon";
import { cx } from "@/components/ui/cx";
import { whatsappShareUrl } from "@/lib/format";
import type { TopicDTO } from "@/lib/types";
import { TopicFormModal } from "./TopicFormModal";
import { ReportDialog } from "@/components/domain/ReportDialog";
import { useAuth } from "@/components/providers/AuthProvider";

export const topicHref = (t: Pick<TopicDTO, "id" | "community" | "board">) => `/communities/${t.community.slug}?view=topics&b=${t.board.slug}&t=${t.id}`;

/**
 * The "…" menu on a topic: edit (author), pin and lock (owners/admins), copy link, delete.
 * Shows only what you may do; the server re-checks every action.
 */
export function TopicMenu({ topic, onChange, onRemoved, className }: { topic: TopicDTO; onChange: (t: TopicDTO) => void; onRemoved: () => void; className?: string }) {
  const toast = useToast();
  const slug = topic.community.slug;
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [reporting, setReporting] = useState(false);
  const { user } = useAuth();

  async function patch(p: { pinned?: boolean; locked?: boolean }, done: string) {
    try {
      const res = await TopicService.update(slug, topic.id, p);
      onChange(res.data);
      toast(done, "success");
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  }

  const items: MenuEntry[] = [
    ...(topic.canEdit ? ([{ label: "Edit post", icon: "edit", onSelect: () => setEditing(true) }] as MenuEntry[]) : []),
    ...(topic.canModerate
      ? ([
          { label: topic.pinned ? "Unpin from top" : "Pin to top", icon: "pushpin", onSelect: () => void patch({ pinned: !topic.pinned }, topic.pinned ? "Unpinned" : "Pinned to the top") },
          { label: topic.locked ? "Unlock replies" : "Lock replies", icon: "lock", onSelect: () => void patch({ locked: !topic.locked }, topic.locked ? "Replies unlocked" : "Replies locked") },
        ] as MenuEntry[])
      : []),
    {
      label: "Share on WhatsApp",
      icon: "share",
      onSelect: () => void window.open(whatsappShareUrl(`${topic.title} · ${topic.community.name} on klique`, absoluteUrl(topicHref(topic))), "_blank", "noopener,noreferrer"),
    },
    {
      label: "Copy link",
      icon: "link",
      onSelect: () => {
        const url = absoluteUrl(topicHref(topic));
        navigator.clipboard.writeText(url).then(
          () => toast("Link copied", "success"),
          () => toast(`Couldn't copy it. Here's the link: ${url}`, "error"),
        );
      },
    },
    // someone else's post: report it to Klique (Dec 2026)
    ...(user && topic.author && topic.author.id !== user.id ? ([{ label: "Report post", icon: "flag", onSelect: () => setReporting(true) }] as MenuEntry[]) : []),
    ...(topic.canDelete ? ([{ type: "sep" }, { label: "Delete post", icon: "trash", danger: true, onSelect: () => setDeleting(true) }] as MenuEntry[]) : []),
  ];

  return (
    <>
      <Dropdown
        items={items}
        label="Post options"
        align="right"
        trigger={({ open, props }) => (
          <button {...props} aria-label="Post options" title="Topic options" className={cx("inline-flex size-8 items-center justify-center rounded-full text-ink-muted transition hover:bg-raised hover:text-ink", open && "bg-raised text-ink", className)}>
            <Icon name="more" size={17} />
          </button>
        )}
      />
      {editing && (
        <TopicFormModal
          slug={slug}
          communityName={topic.community.name}
          topic={topic}
          onClose={() => setEditing(false)}
          onSaved={(t) => {
            setEditing(false);
            onChange(t);
          }}
        />
      )}
      {reporting && <ReportDialog open onClose={() => setReporting(false)} targetType="topic" targetId={topic.id} subject="this post" />}
      <ConfirmModal
        open={deleting}
        onClose={() => setDeleting(false)}
        title="Delete this post?"
        description="The post and all its replies are removed for everyone. This can't be undone."
        confirmLabel="Delete post"
        onConfirm={async () => {
          await TopicService.remove(slug, topic.id);
          toast("Post deleted", "success");
          onRemoved();
        }}
      />
    </>
  );
}
