"use client";

import { autoModOf, autoModPopup, type AutoModInfo } from "@/components/domain/chat/AutoModNotice";
import { useCallback, useEffect, useRef, useState } from "react";
import { errorMessage, isApiError } from "@/app/ApiCore";
import type { ChatSource } from "@/app/services/ChatSource";
import { useRealtime } from "@/components/providers/RealtimeProvider";
import { useDataSaver } from "@/lib/hooks/useDataSaver";
import { applyReaction, type ReactionKind } from "@/lib/reactions";
import { recallApi, rememberApi } from "./useApi";
import type { ChannelMessageDTO, ReactionDTO, ReplyRefDTO, UserBrief } from "@/lib/types";
import { sendReaction } from "@/lib/reactQueue";

const POLL_MS = 4000;
/** data saver: without a live connection, look for new messages less often */
const SAVER_POLL_MS = 15_000;

/** Why a message didn't go: what to say, and for slow mode how many seconds are left. */
export interface SendError {
  message: string;
  retryAfter?: number;
  /** the server's reason code ("automod": the community's auto-filter stopped it) */
  code?: string;
  /** the auto-filter stopped it: why (for its pop-up) */
  automod?: AutoModInfo | null;
}
const isReal = (m: ChannelMessageDTO) => !m.pending;

/**
 * Live state for one channel's chat. Messages are kept oldest → newest.
 *  - first load: the newest page
 *  - `loadOlder()`: the page before the oldest message on screen (scroll-up history, no "next" button)
 *  - polling: asks only for messages newer than the newest one we have, every few seconds while the tab is visible
 *  - `send()`: optimistic — the message appears at once and is replaced by the server's copy
 * Nothing here decides who may read or post: the server does, and its refusal is shown as an error.
 */
export function useChat(source: ChatSource) {
  const { connected, on } = useRealtime();
  const saver = useDataSaver().on;
  // the caller may rebuild the source each render: hold on to the first one for this chat (ChatPane is keyed per chat)
  const [src] = useState(source);
  // the last messages seen in this chat paint at once when you come back; the newest page refreshes behind them
  const cacheKey = src.key;
  const [initial] = useState(() => recallApi<{ items: ChannelMessageDTO[]; hasOlder: boolean }>(cacheKey));
  const [items, setItems] = useState<ChannelMessageDTO[]>(initial?.items ?? []);
  const [hasOlder, setHasOlder] = useState(initial?.hasOlder ?? false);
  const [loading, setLoading] = useState(!initial);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<number | null>(null);
  const itemsRef = useRef<ChannelMessageDTO[]>(initial?.items ?? []);
  const busyOlder = useRef(false);
  /** when each message was last reacted to locally: a poll that started earlier must not overwrite it */
  const touched = useRef(new Map<string, number>());
  const ticket = useRef(0);

  const commit = useCallback((next: ChannelMessageDTO[] | ((p: ChannelMessageDTO[]) => ChannelMessageDTO[])) => {
    const value = typeof next === "function" ? next(itemsRef.current) : next;
    itemsRef.current = value;
    setItems(value);
  }, []);
  // keep only the newest stretch: enough to fill the screen on return
  useEffect(() => {
    const real = items.filter(isReal);
    if (!loading && !error) rememberApi(cacheKey, { items: real.slice(-60), hasOlder: hasOlder || real.length > 60 });
  }, [items, hasOlder, loading, error, cacheKey]);

  const load = useCallback(async (quiet = false) => {
    const mine = ++ticket.current;
    if (!quiet) setLoading(true);
    setError(null);
    try {
      const res = await src.messages();
      if (mine !== ticket.current) return;
      // keep messages still sending; everything else comes from the server's newest page
      commit((prev) => [...res.data.items, ...prev.filter((m) => m.pending)]);
      setHasOlder(res.data.hasMore);
    } catch (e) {
      if (mine !== ticket.current) return;
      setError(errorMessage(e));
      setStatus(isApiError(e) ? e.status : 0);
    } finally {
      if (mine === ticket.current) setLoading(false);
    }
  }, [src, commit]);

  useEffect(() => {
    const cached = recallApi<{ items: ChannelMessageDTO[]; hasOlder: boolean }>(cacheKey);
    if (cached) {
      commit(cached.items);
      setHasOlder(cached.hasOlder);
      setLoading(false);
      void load(true);
    } else {
      commit([]);
      setHasOlder(false);
      void load();
    }
    return () => {
      ticket.current++;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load, commit]);

  const loadOlder = useCallback(async () => {
    const oldest = itemsRef.current.find(isReal);
    if (!oldest || busyOlder.current) return false;
    busyOlder.current = true;
    setLoadingOlder(true);
    const mine = ticket.current;
    try {
      const res = await src.messages({ before: oldest.id });
      if (mine !== ticket.current) return false;
      const have = new Set(itemsRef.current.map((m) => m.id));
      commit((prev) => [...res.data.items.filter((m) => !have.has(m.id)), ...prev]);
      setHasOlder(res.data.hasMore);
      return true;
    } catch (e) {
      setError(errorMessage(e));
      return false;
    } finally {
      busyOlder.current = false;
      setLoadingOlder(false);
    }
  }, [src, commit]);

  // Poll for new messages.
  useEffect(() => {
    if (loading || error) return;
    let stopped = false;
    let running = false;
    let again = false;
    let n = 0;
    // a ping that's only a new message (Dec 2026, big rooms): just what's after the newest here, one small request;
    // anything else (an edit, a deletion, reactions, the timer) also refreshes what's on screen
    let full = true;
    async function tick(lite = false) {
      if (!lite) full = true;
      if (stopped || document.visibilityState !== "visible") return;
      if (running) {
        again = true; // a ping arrived mid-fetch: go round once more so nothing is missed
        return;
      }
      const whole = full;
      full = false;
      const newest = [...itemsRef.current].reverse().find(isReal);
      if (!newest) return;
      running = true;
      const mine = ticket.current;
      const startedAt = Date.now();
      try {
        const res = await src.messages({ after: newest.id });
        if (stopped || mine !== ticket.current) return;
        const have = new Set(itemsRef.current.map((m) => m.id));
        const fresh = res.data.items.filter((m) => !have.has(m.id));
        if (fresh.length) commit((prev) => [...prev, ...fresh]);
        // more than a page came in (back from sleep, a busy room): go round again for the rest, in order
        if (res.data.hasMore) again = true;
        // only a new message: done (edits, reactions and threads come with their own pings, and the timer)
        if (!whole) return;
        // Every few ticks, pick up edits and deletions made by other people in the newest page.
        if (n++ % 3 === 0) {
          const latest = await src.messages();
          if (stopped || mine !== ticket.current) return;
          const byId = new Map(latest.data.items.map((m) => [m.id, m]));
          commit((prev) =>
            prev.map((m) => {
              const f = byId.get(m.id);
              // edits, deletions, pins, and a thread's reply count and last reply
              if (!f || (f.editedAt === m.editedAt && f.deleted === m.deleted && f.pinned === m.pinned && JSON.stringify(f.thread ?? null) === JSON.stringify(m.thread ?? null) && JSON.stringify(f.cards ?? null) === JSON.stringify(m.cards ?? null))) return m;
              return { ...m, body: f.body, mentions: f.mentions, mentionsMe: f.mentionsMe, editedAt: f.editedAt, deleted: f.deleted, pinned: f.pinned, canEdit: f.canEdit, canDelete: f.canDelete, canPin: f.canPin, thread: f.thread, cards: f.cards };
            }),
          );
        }
        // threads: a new one or a reply anywhere in the channel updates its message's "N replies", however old
        if (n === 1 && src.threads) {
          const th = await src.threads();
          if (stopped || mine !== ticket.current) return;
          const byStart = new Map(th.data.map((t) => [t.startMessageId, { slug: t.slug, name: t.name, count: t.count, lastAt: t.lastAt, lastBy: t.lastBy }]));
          commit((prev) =>
            prev.map((m) => {
              const t = byStart.get(m.id);
              return t && JSON.stringify(t) !== JSON.stringify(m.thread ?? null) ? { ...m, thread: t } : m;
            }),
          );
        }
        // Other people's reactions on messages already on screen (the newest 60).
        const ids = itemsRef.current.filter((m) => isReal(m) && !m.deleted).slice(-60).map((m) => m.id);
        if (ids.length) {
          const rx = await src.reactions(ids);
          if (stopped || mine !== ticket.current) return;
          commit((prev) =>
            prev.map((m) => {
              const fresh = rx.data[m.id];
              if (!fresh || (touched.current.get(m.id) ?? 0) >= startedAt) return m; // you changed it after this poll began
              return JSON.stringify(fresh) !== JSON.stringify(m.reactions) ? { ...m, reactions: fresh } : m;
            }),
          );
        }
      } catch {
        /* transient: try again on the next tick */
      } finally {
        running = false;
        if (again && !stopped) {
          again = false;
          void tick(!full);
        }
      }
    }
    // With the live connection up, pings trigger the fetch and the timer is only a safety net.
    const off = on((e) => {
      if (e.type === "resync" || src.isLive(e)) {
        const lite = e.type === "channel" && !!e.messageId;
        if (!lite) n = 0; // also pick up edits, deletions and reactions
        void tick(lite);
      }
    });
    const t = setInterval(tick, connected ? (saver ? 60_000 : 30_000) : saver ? SAVER_POLL_MS : POLL_MS);
    const onVis = () => document.visibilityState === "visible" && void tick();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      stopped = true;
      off();
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [src, loading, error, commit, connected, on, saver]);

  /** Returns an error message on failure (the text is NOT lost: the caller restores it to the composer). */
  const send = useCallback(
    async (input: { body: string; sticker?: string; stickerUrl?: string; images?: string[]; replyTo?: ReplyRefDTO | null }, me: UserBrief): Promise<SendError | null> => {
      const { body, sticker, stickerUrl, images = [], replyTo = null } = input;
      const tempId = `pending-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const temp: ChannelMessageDTO = { id: tempId, channelId: "", body, sticker: sticker ?? null, stickerUrl: stickerUrl ?? null, images, replyTo, pinned: false, canPin: false, reactions: [], deleted: false, createdAt: new Date().toISOString(), author: me, canDelete: false, canEdit: false, editedAt: null, mentions: [], mentionsMe: false, pending: true };
      commit((prev) => [...prev, temp]);
      try {
        const res = await src.send({ body, sticker, stickerUrl, images, replyToId: replyTo?.id });
        commit((prev) => {
          const has = prev.some((m) => m.id === res.data.id); // the poll may have fetched it first
          return has ? prev.filter((m) => m.id !== tempId) : prev.map((m) => (m.id === tempId ? res.data : m));
        });
        return null;
      } catch (e) {
        commit((prev) => prev.filter((m) => m.id !== tempId));
        const wait = isApiError(e) && e.code === "slow_mode" ? Number(e.errors?.retryAfter) : NaN;
        return { message: errorMessage(e), ...(wait > 0 ? { retryAfter: wait } : {}), ...(isApiError(e) && e.code ? { code: e.code } : {}), automod: autoModOf(e) };
      }
    },
    [src, commit],
  );

  /** Delete a message: gone from the screen at once, the server told behind (put back if it says no). */
  const remove = useCallback(
    async (id: string): Promise<string | null> => {
      const before = itemsRef.current.find((m) => m.id === id);
      commit((prev) => prev.map((m) => (m.id === id ? { ...m, body: "", images: [], pinned: false, deleted: true, canDelete: false, canEdit: false } : m)));
      try {
        await src.remove(id);
        return null;
      } catch (e) {
        if (before) commit((prev) => prev.map((m) => (m.id === id ? before : m)));
        return errorMessage(e);
      }
    },
    [src, commit],
  );

  /**
   * Select mode's Delete: the messages go at once, the server is told behind. Any it kept (not allowed, or an error)
   * come back. Returns how many couldn't be deleted, and an error message if the whole thing failed.
   */
  const removeMany = useCallback(
    async (ids: string[]): Promise<{ kept: number; keptIds: string[]; error: string | null }> => {
      // only messages the server has (one still sending has no id there yet: sent along, it failed the whole batch)
      const real = ids.filter((id) => /^[a-f0-9]{24}$/i.test(id));
      const want = new Set(real);
      const before = itemsRef.current.filter((m) => want.has(m.id));
      commit((prev) => prev.map((m) => (want.has(m.id) ? { ...m, body: "", images: [], pinned: false, deleted: true, canDelete: false, canEdit: false } : m)));
      const putBack = (keep: Set<string>) => commit((prev) => prev.map((m) => (keep.has(m.id) ? (before.find((b) => b.id === m.id) ?? m) : m)));
      const gone = new Set<string>();
      let error: string | null = null;
      // in batches of up to 100 (the server's limit: more in one went wholly unanswered), each on its own, so a
      // batch that fails doesn't undo the others
      for (let i = 0; i < real.length; i += 100) {
        const batch = real.slice(i, i + 100);
        try {
          if (src.removeMany) for (const id of (await src.removeMany(batch)).data.deleted) gone.add(id);
          else for (const id of batch) await src.remove(id).then(() => gone.add(id), () => undefined);
        } catch (e) {
          error = errorMessage(e);
        }
      }
      const keptIds = ids.filter((id) => !gone.has(id));
      const back = new Set(keptIds.filter((id) => want.has(id)));
      if (back.size) putBack(back);
      return { kept: keptIds.length, keptIds, error: gone.size ? null : error };
    },
    [src, commit],
  );

  /** Save a new text for one of your messages. Returns an error message on failure (the editor stays open). */
  const edit = useCallback(
    async (id: string, body: string): Promise<string | null> => {
      try {
        const res = await src.edit(id, body);
        // keep reactions as they are on screen; take the new text, mentions and edited time from the server
        commit((prev) => prev.map((m) => (m.id === id ? { ...m, body: res.data.body, mentions: res.data.mentions, mentionsMe: res.data.mentionsMe, editedAt: res.data.editedAt } : m)));
        return null;
      } catch (e) {
        // the community's auto-filter: its pop-up too
        autoModPopup(e, body);
        return errorMessage(e);
      }
    },
    [src, commit],
  );

  /** Pin or unpin a message (owners and admins): shown at once, saved behind. Returns an error message on failure (rolled back). */
  const pin = useCallback(
    async (id: string, pinned: boolean): Promise<string | null> => {
      if (!src.pin) return "Pinning isn't available here.";
      commit((prev) => prev.map((m) => (m.id === id ? { ...m, pinned } : m)));
      try {
        const res = await src.pin(id, pinned);
        commit((prev) => prev.map((m) => (m.id === id ? { ...m, pinned: res.data.pinned } : m)));
        return null;
      } catch (e) {
        commit((prev) => prev.map((m) => (m.id === id ? { ...m, pinned: !pinned } : m)));
        return errorMessage(e);
      }
    },
    [src, commit],
  );

  /**
   * Toggle a reaction. Shown at once; requests go one at a time per message (fast taps never cross) and the
   * server's counts land when the last one answers (rolled back if it fails).
   */
  const react = useCallback(
    async (id: string, kind: ReactionKind): Promise<string | null> => {
      const before = itemsRef.current.find((m) => m.id === id)?.reactions ?? [];
      touched.current.set(id, Date.now());
      commit((prev) => prev.map((m) => (m.id === id ? { ...m, reactions: applyReaction(m.reactions, kind) } : m)));
      const set = (reactions: ReactionDTO[]) => {
        touched.current.set(id, Date.now());
        commit((prev) => prev.map((m) => (m.id === id ? { ...m, reactions } : m)));
      };
      const err = await sendReaction(`chat:${id}`, before, async () => (await src.react(id, kind)).data, set, set);
      return err ? errorMessage(err) : null;
    },
    [src, commit],
  );

  const reload = useCallback(() => load(), [load]);
  /** change one message on screen in place (a bot's card after a button press), nothing else reloads */
  const patch = useCallback((id: string, fields: Partial<ChannelMessageDTO>) => commit((prev) => prev.map((m) => (m.id === id ? { ...m, ...fields } : m))), [commit]);
  return { react, edit, pin, patch, items, hasOlder, loading, loadingOlder, error, status, reload, loadOlder, send, remove, removeMany };
}
