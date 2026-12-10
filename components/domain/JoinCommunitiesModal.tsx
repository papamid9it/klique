"use client";

import { useEffect, useState } from "react";
import { CommunityService } from "@/app/services/CommunityService";
import { OnboardingService } from "@/app/services/OnboardingService";
import { JoinButton } from "@/components/domain/JoinButton";
import { useAuth } from "@/components/providers/AuthProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { RowSkeleton } from "@/components/ui/Skeleton";
import { emitAppEvent } from "@/lib/appEvents";
import { cdn } from "@/lib/cdn";
import type { CommunityCardDTO } from "@/lib/types";

/**
 * Join a community (Dec 2026, the first-time tour's list, and + → Join a community any time): public communities near
 * you first, a search at the top, Join on each row (a tick once you're in), and Done, which says what you joined.
 */
export function JoinCommunitiesModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { user, refresh } = useAuth();
  const toast = useToast();
  const [list, setList] = useState<CommunityCardDTO[] | null>(null);
  const [q, setQ] = useState("");
  const [found, setFound] = useState<CommunityCardDTO[] | null>(null);
  const [joined, setJoined] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!open) return;
    void OnboardingService.state().then((r) => setList(r.data.suggestions.filter((c) => !c.viewer.isMember)), () => setList([]));
  }, [open]);
  useEffect(() => {
    const words = q.trim();
    if (words.length < 2) return setFound(null);
    const id = window.setTimeout(() => void CommunityService.list({ q: words, scope: "discover" }).then((r) => setFound(r.data.items.filter((c) => !c.viewer.isMember)), () => setFound([])), 300);
    return () => window.clearTimeout(id);
  }, [q]);

  const update = (next: CommunityCardDTO) => {
    const swap = (l: CommunityCardDTO[] | null) => l?.map((c) => (c.id === next.id ? next : c)) ?? l;
    setList(swap);
    setFound(swap);
    if (next.viewer.isMember) setJoined((j) => ({ ...j, [next.slug]: next.name }));
  };
  const done = () => {
    const names = Object.values(joined);
    if (names.length) {
      toast(`You're in: ${names.join(", ")}`, "success");
      emitAppEvent("membership");
    }
    // the tour is over for good (any device)
    if (user?.joinTip) void OnboardingService.joinTip().then(() => refresh(), () => {});
    onClose();
  };

  const rows = found ?? list;
  const count = Object.keys(joined).length;
  return (
    <Modal open={open} onClose={done} title="Join a community" size="md">
      <div className="space-y-3">
        <label className="flex h-11 items-center gap-2 rounded-full bg-raised px-4">
          <Icon name="search" size={16} className="text-ink-muted" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search communities" aria-label="Search communities" className="min-w-0 flex-1 bg-transparent text-[15px] outline-none" />
        </label>
        {!found && <p className="text-[13px] text-ink-muted">Near you first</p>}
        {!rows ? (
          <RowSkeleton rows={4} />
        ) : !rows.length ? (
          <p className="py-6 text-center text-[14px] text-ink-muted">{found ? "No communities match." : "No communities to suggest yet."}</p>
        ) : (
          <ul className="max-h-[50dvh] divide-y divide-line overflow-y-auto">
            {rows.map((c) => (
              <li key={c.id} className="flex items-center gap-3 py-2.5">
                {c.coverImage ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={cdn(c.coverImage, { w: 104 })} alt="" className="size-12 shrink-0 rounded-full object-cover" />
                ) : (
                  <span className="grid size-12 shrink-0 place-items-center rounded-full bg-raised font-bold">{c.name.slice(0, 1).toUpperCase()}</span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-semibold">{c.name}</span>
                  <span className="block truncate text-[13px] text-ink-muted">{c.privacy === "private" ? "Private · " : ""}{c.memberCount != null ? `${c.memberCount.toLocaleString("en-NG")} members` : ""}</span>
                </span>
                {c.viewer.isMember ? (
                  <span aria-label="Joined" className="grid size-9 place-items-center rounded-full bg-accent text-black"><Icon name="check" size={16} /></span>
                ) : (
                  <JoinButton community={c} onChange={update} />
                )}
              </li>
            ))}
          </ul>
        )}
        <Button variant="primary" className="w-full" onClick={done}>{count ? `Done (${count} joined)` : "Done"}</Button>
      </div>
    </Modal>
  );
}
