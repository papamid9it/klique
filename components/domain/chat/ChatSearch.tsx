"use client";

import { useEffect, useRef, useState } from "react";
import ApiClient from "@/app/ApiCore";
import { Icon } from "@/components/ui/Icon";
import { useApi, useDebounced } from "@/lib/hooks/useApi";
import type { Envelope, SearchHitDTO } from "@/lib/types";

const api = new ApiClient();

/**
 * Search inside one chat (Dec 2026), like WhatsApp and Telegram: a bar under the chat's header, "3 of 12", and ↑ ↓ to
 * step through the matches from the newest back. Each match is scrolled to and lit in the chat (`onGo` loads older
 * messages first when it's further back). Works in shop chats too (the server checks who may open it).
 */
export function ChatSearchBar({ conversationId, onGo, onClose }: { conversationId: string; onGo: (messageId: string) => void | Promise<void>; onClose: () => void }) {
  const [q, setQ] = useState("");
  const dq = useDebounced(q.trim());
  const [at, setAt] = useState(0);
  const box = useRef<HTMLInputElement>(null);
  const found = useApi(dq.length >= 2 ? () => api.get<Envelope<{ hits: SearchHitDTO[] }>>(`/api/conversations/search?q=${encodeURIComponent(dq)}&c=${conversationId}`) : null, [dq, conversationId], { key: `chat-search:${conversationId}:${dq}` });
  const hits = dq.length >= 2 ? (found.data?.hits ?? []) : [];
  useEffect(() => box.current?.focus(), []);
  // a new search starts at the newest match
  const [seen, setSeen] = useState("");
  // whether the chat is on a match yet (the first Enter goes to the newest, the next ones further back)
  const [started, setStarted] = useState(false);
  if (seen !== dq) {
    setSeen(dq);
    setAt(0);
    setStarted(false);
  }
  const go = (i: number) => {
    if (!hits.length) return;
    const next = (i + hits.length) % hits.length;
    setAt(next);
    setStarted(true);
    void onGo(hits[next].id);
  };
  return (
    <div className="flex items-center gap-2 border-b border-line bg-surface px-3 py-2 sm:px-5">
      <div className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-control bg-raised px-3 focus-within:ring-1 focus-within:ring-accent-text">
        <Icon name="search" size={14} className="shrink-0 text-ink-muted" />
        <input
          ref={box}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") onClose();
            // Enter: the next match back in time; Shift+Enter: forward
            if (e.key === "Enter") go(!started ? 0 : e.shiftKey ? at - 1 : at + 1);
          }}
          placeholder="Search this chat"
          aria-label="Search this chat"
          className="min-w-0 flex-1 bg-transparent text-[15px] text-ink placeholder:text-ink-muted/80 focus:outline-none"
        />
      </div>
      <span className="shrink-0 font-mono text-[12px] text-ink-muted" aria-live="polite">
        {dq.length < 2 ? "" : found.loading && !found.data ? "…" : hits.length ? `${at + 1} of ${hits.length}` : "No matches"}
      </span>
      <button type="button" aria-label="Older match" disabled={!hits.length} onClick={() => go(at + 1)} className="inline-flex size-8 items-center justify-center rounded-full text-ink-muted hover:bg-raised hover:text-ink disabled:opacity-40">
        <Icon name="chevron-up" size={16} />
      </button>
      <button type="button" aria-label="Newer match" disabled={!hits.length} onClick={() => go(at - 1)} className="inline-flex size-8 items-center justify-center rounded-full text-ink-muted hover:bg-raised hover:text-ink disabled:opacity-40">
        <Icon name="chevron-down" size={16} />
      </button>
      <button type="button" aria-label="Close search" onClick={onClose} className="inline-flex size-8 items-center justify-center rounded-full text-ink-muted hover:bg-raised hover:text-ink">
        <Icon name="x" size={16} />
      </button>
    </div>
  );
}
