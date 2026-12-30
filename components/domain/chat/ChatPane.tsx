"use client";

import { PopGlide } from "./Glide";
import { useRoomLive } from "@/components/providers/RealtimeProvider";
import { readThrottle } from "@/lib/readThrottle";
import { ChatNote } from "@/components/domain/chat/ChatNote";
import { JumpToPresent } from "@/components/domain/chat/JumpToPresent";
import { showAutoMod, useAutoModTimeout } from "./AutoModNotice";
import { clipKeepingEmoji, expandEmoji, shortenEmoji } from "@/lib/emoji-tokens";
import { EmojiText } from "@/components/ui/CustomEmoji";
import { EmptyChatCard } from "./EmptyChatCard";
import { useChatBackground } from "@/lib/chatBackground";
import { ChatBackdrop } from "@/components/ui/ChatBgLayer";
import { CHAT_FILE_EXTS } from "@/lib/uploads";
import { albumWord, isChatFile, isChatVideo, isChatVoice } from "@/lib/media-size";
import { useConfirm } from "@/components/providers/ConfirmProvider";
import { SelectBar } from "./SelectBar";
import ApiClient, { errorMessage } from "@/app/ApiCore";
import { FormatButton } from "@/components/ui/FormatButton";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { SpaceRef } from "@/app/services/ChannelService";
import { channelSource, type ChatSource } from "@/app/services/ChatSource";
import { ReportDialog } from "@/components/domain/ReportDialog";
import { ConfirmModal } from "@/components/domain/space/parts";
import { useAuth } from "@/components/providers/AuthProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { MicOrSend, useVoiceRecorder, VoiceRecordBar } from "./VoiceNote";
import { Avatar } from "@/components/ui/Avatar";
import { Button, Spinner } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/States";
import { formatDateShort, formatTime } from "@/lib/format";
import { useApi, useNow } from "@/lib/hooks/useApi";
import { ComposerNote } from "./ComposerNote";
import { cx } from "@/components/ui/cx";
import { LIMITS, slowModeLabel } from "@/lib/constants";
import { cardPreview } from "@/lib/cards";
import { useChat, type SendError } from "@/lib/hooks/useChat";
import { useAttachments } from "@/lib/hooks/useAttachments";
import { useStickers } from "@/lib/hooks/useStickers";
import { useDebounced } from "@/lib/hooks/useApi";
import { activeMention, extractMassMention } from "@/lib/mentions";
import { Modal } from "@/components/ui/Modal";
import type { ChannelDTO, ChannelMessageDTO, Envelope, ReplyRefDTO, UserBrief } from "@/lib/types";
import { AttachmentStrip } from "./AttachmentStrip";
import { Dropdown } from "@/components/ui/Dropdown";
import { Message } from "./Message";
import { ReplyingTo } from "./ReplyQuote";
import { AttachedSticker, StickerPicker, type StickerChoice } from "./Reactions";
import { PollComposer } from "./Polls";
import { EmojiPicker } from "./EmojiPicker";
import { countReaction } from "@/lib/hooks/useQuickReactions";
import { TypingLine } from "./TypingLine";
import { useTyping } from "@/lib/hooks/useTyping";
import { emitAppEvent } from "@/lib/appEvents";
import { draftThread } from "@/app/services/threadStart";
import { shiftHeld } from "@/lib/shiftKey";


const GROUP_GAP_MS = 5 * 60 * 1000;
/** days as the viewer's own device sees them */
const dayKey = (iso: string) => new Date(iso).toLocaleDateString("en-CA");

function dayLabel(iso: string) {
  const today = dayKey(new Date().toISOString());
  const yesterday = dayKey(new Date(Date.now() - 86_400_000).toISOString());
  const k = dayKey(iso);
  if (k === today) return "Today";
  if (k === yesterday) return "Yesterday";
  return new Date(iso).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
}

/**
 * The conversation itself: newest messages at the bottom, scroll UP for history (older pages load
 * automatically as you near the top and your place is kept), a composer pinned underneath.
 * Mount with `key` = space + channel so each channel starts with a clean scroll state.
 *  - `isMember`: the viewer belongs to this space (community or group)
 *  - `gate`: what to show instead of the composer for someone who isn't a member (a join button)
 */
export function ChatPane({
  space,
  source,
  channel,
  isMember,
  gate,
  gateText,
  onRead,
  intro,
  fromTop = false,
  placeholder,
  closedNote,
  reportAs,
  focus,
  onOpenThread,
  look = "rows",
  comments = false,
}: {
  /** a board post's replies, drawn as comments (Dec 2026, Jonah): threads by what each answers, Top or New, the first
   *  reply showing under each comment and "View N more replies" for the rest. Still the post's chat underneath (the same
   *  box, reactions, reports, mentions), just laid out like Instagram's comments; no polls, bot commands or typing line */
  comments?: boolean;
  /** how messages are drawn (Dec 2026): Bubbles for rooms and threads, a coloured line for board post replies */
  look?: "rows" | "bubbles" | "rail";
  /** open a thread (by slug) in the side panel; with it, messages offer "Start thread" */
  onOpenThread?: (slug: string) => void;
  /** a message to jump to (from search): older pages load until it's found, then it scrolls into view and flashes */
  focus?: string | null;
  /** a community or group channel (or pass `source` for any other chat, like a crew's) */
  space?: SpaceRef;
  source?: ChatSource;
  channel: ChannelDTO;
  isMember: boolean;
  gate: ReactNode;
  /** the words beside `gate` in the message box's place ("Join Lagos Runners to chat.") */
  gateText?: string;
  onRead: () => void;
  /** replaces the "Welcome to #channel" start of the conversation */
  /** `count`: the replies loaded so far, for a live count right after someone replies */
  /** opens at the top (a board post: its pictures and words first, the replies under them), not at the latest reply */
  fromTop?: boolean;
  intro?: (empty: boolean, count: number) => ReactNode;
  /** composer hint (default "Message #channel") */
  placeholder?: string;
  /** what a message here is when it's reported (a klique's chat: "crewMessage"; default: a room's "channelMessage") */
  reportAs?: "channelMessage" | "crewMessage";
  /** what a member who can't post here is told (default: the announcement / no-posting line) */
  closedNote?: string;
}) {
  const chatBg = useChatBackground();
  const bg = look === "rail" ? null : chatBg;
  const { user } = useAuth();
  const toast = useToast();
  const [src] = useState(() => source ?? channelSource(space!, channel.slug, channel.id));
  // a community room (not a klique's chat): its own live channel while it's open (Dec 2026)
  useRoomLive(src.key.startsWith("chat:") ? channel.id : null);
  const chat = useChat(src);
  // Select mode (like WhatsApp): messages ticked to delete together; null when not selecting
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const [deletingMany, setDeletingMany] = useState(false);
  const ask = useConfirm();
  const togglePick = useCallback((m: ChannelMessageDTO) => setPicked((p) => { const n = new Set(p ?? []); if (n.has(m.id)) n.delete(m.id); else n.add(m.id); return n; }), []);
  const startPick = useCallback((m: ChannelMessageDTO) => setPicked(new Set([m.id])), []);
  const deletePicked = async () => {
    const ids = [...(picked ?? [])];
    if (!ids.length) return;
    if (!(await ask({ title: ids.length === 1 ? "Delete this message?" : `Delete ${ids.length} messages?`, body: "They're removed for everyone.", confirmLabel: "Delete" }))) return;
    setDeletingMany(true);
    const res = await chat.removeMany(ids);
    setDeletingMany(false);
    if (res.error) toast(res.error, "error");
    else if (res.kept) toast(`Deleted ${ids.length - res.kept} · ${res.kept} couldn't be deleted (not yours, or above your rank). They're still ticked.`, "error");
    // the ones that couldn't go stay ticked; done when all went
    setPicked(res.kept ? new Set(res.keptIds) : null);
  };
  const pressCard = async (m: ChannelMessageDTO, buttonId: string) => {
    try {
      const res = await src.pressButton!(m.id, buttonId);
      if (res.data.notice) toast(res.data.notice);
      // only that message changes in place (it used to reload the whole chat); a new message from the bot arrives live
      if (res.data.changed) chat.patch(m.id, res.data.changed);
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  };
  const { items, hasOlder, loading, loadingOlder, loadOlder } = chat;
  // comments: every page comes in by itself (Top needs them all; at most 40 pages)
  const pages = useRef(0);
  useEffect(() => {
    if (!comments || !hasOlder || loading || loadingOlder || pages.current >= 40) return;
    pages.current++;
    void loadOlder();
  }, [comments, hasOlder, loading, loadingOlder, loadOlder]);
  const [sort, setSort] = useState<"top" | "oldest">("top");
  // how many more replies each comment shows past its first (0: just the first)
  const [opened, setOpened] = useState<Map<string, number>>(new Map());
  // Top goes by the reactions as they were once every comment was in (taken again when the sort is picked): a
  // reaction, yours or one arriving live, never moves a comment from under your finger. New ones go to the end.
  const allIn = comments && !loading && !hasOlder;
  const [scores, setScores] = useState<Map<string, number> | null>(null);
  useEffect(() => {
    if (allIn) setScores(new Map(items.map((m) => [m.id, reactionTotal(m)])));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allIn, sort]);
  const tree = useMemo(() => (comments ? commentThreads(items, sort, scores) : []), [comments, items, sort, scores]);
  const rootOfId = useCallback((id: string) => tree.find((t) => t.c.id === id || t.replies.some((r) => r.id === id))?.c.id ?? null, [tree]);
  const openAll = (root: string | null) => void (root && setOpened((o) => new Map(o).set(root, Number.MAX_SAFE_INTEGER)));

  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLUListElement>(null);
  const atBottom = useRef(!fromTop);
  const restore = useRef<{ h: number; t: number } | null>(null);
  const prevLast = useRef<string | null>(null);
  const [unseen, setUnseen] = useState(0);
  // scrolled well up into the history: offer the way back down ("Jump to present")
  const [away, setAway] = useState(false);
  const [deleting, setDeleting] = useState<ChannelMessageDTO | null>(null);
  const [reporting, setReporting] = useState<ChannelMessageDTO | null>(null);
  const [replyTo, setReplyTo] = useState<ChannelMessageDTO | null>(null);
  // the message being answered was deleted meanwhile: the "Replying to" bar goes with it
  const replyGone = !!replyTo && items.some((m) => m.id === replyTo.id && m.deleted);
  useEffect(() => {
    if (replyGone) setReplyTo(null);
  }, [replyGone]);
  const [pinTick, setPinTick] = useState(0);
  const stickers = useStickers();
  const saveSticker = (url: string) => void stickers.save(url).then((err) => toast(err ?? "Saved to your stickers.", err ? "error" : "success"));

  /** Scroll to a message that is already loaded and flash it. */
  const jump = useCallback(
    (id: string) => {
      const el = document.getElementById(`msg-${id}`);
      if (!el) return toast("That message is further back. Scroll up to find it.");
      el.scrollIntoView({ block: "center", behavior: "smooth" });
      el.classList.add("bg-accent/20");
      setTimeout(() => el.classList.remove("bg-accent/20"), 1400);
    },
    [toast],
  );

  // Jump to a message from search: load older pages until it's there (at most 20), then scroll to it and flash it.
  const focused = useRef<string | null>(null);
  const tries = useRef(0);
  useEffect(() => {
    if (!focus || focused.current === focus || loading || loadingOlder) return;
    if (items.some((m) => m.id === focus)) {
      focused.current = focus;
      atBottom.current = false;
      if (comments) openAll(rootOfId(focus));
      requestAnimationFrame(() => jump(focus));
      return;
    }
    if (hasOlder && tries.current < 20) {
      tries.current++;
      void loadOlder();
    } else {
      focused.current = focus;
      toast(comments ? "That comment isn't here any more." : "That message is too far back to jump to.");
    }
  }, [focus, items, loading, loadingOlder, hasOlder, loadOlder, jump, toast, comments, rootOfId]);

  // Keep the viewport sensible whenever messages change.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    if (restore.current) {
      // Older messages were prepended: hold the user's place instead of jumping.
      el.scrollTop = el.scrollHeight - restore.current.h + restore.current.t;
      restore.current = null;
      return;
    }
    const last = items[items.length - 1];
    const lastId = last?.id ?? null;
    if (lastId === prevLast.current) return;
    const first = prevLast.current === null;
    const idx = prevLast.current ? items.findIndex((m) => m.id === prevLast.current) : -1;
    const added = idx >= 0 ? items.length - 1 - idx : 1;
    const mine = !!last && !!user && last.author.id === user.id;
    prevLast.current = lastId;
    if (comments) {
      if (first && !focus) el.scrollTop = 0;
      else if (!first && mine && lastId) requestAnimationFrame(() => document.getElementById(`msg-${lastId}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
      return;
    }
    if (first && fromTop && !focus) {
      // a board post: start at the post itself
      el.scrollTop = 0;
      setUnseen(0);
    } else if (first || atBottom.current || mine) {
      el.scrollTop = el.scrollHeight;
      setUnseen(0);
    } else {
      setUnseen((n) => n + added);
    }
  }, [items, user, fromTop, focus, comments]);

  // Link previews and images load after the text: stay glued to the bottom if that's where you were.
  useEffect(() => {
    const list = content.current;
    const el = scroller.current;
    if (!list || !el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      if (atBottom.current && !restore.current && !comments) el.scrollTop = el.scrollHeight;
    });
    ro.observe(list);
    return () => ro.disconnect();
  }, [loading, comments]);

  // the server's read mark: at most every 10 seconds in a busy room, and once more on leaving (lib/readThrottle)
  const reads = useMemo(() => readThrottle(() => void src.markRead().catch(() => undefined)), [src]);
  useEffect(() => {
    // the tab hidden or closed mid-wait: what's owed goes now, so a room read and left ends at zero
    const hide = () => document.visibilityState === "hidden" && reads.flush();
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", reads.flush);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", reads.flush);
      reads.flush();
    };
  }, [reads]);
  // Mark read when the conversation is on screen and the tab is visible.
  const newestId = items.length ? items[items.length - 1].id : null;
  const lastMarked = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (!isMember || loading || !newestId || newestId.startsWith("pending-") || lastMarked.current === newestId) return;
    if (document.visibilityState !== "visible" || !atBottom.current) return;
    lastMarked.current = newestId;
    // the counts here and on the rail drop as soon as it's on screen, not when the server answers (the rail's next
    // refresh corrects it if saving the read failed)
    onRead();
    reads.mark();
  }, [newestId, loading, isMember, src, onRead, reads]);

  const onScroll = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    const fromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    atBottom.current = fromBottom < 80;
    // a little give either side (Dec 2026): the pill comes at 600 and only goes again under 300, so it never flickers
    if (!comments) setAway((was) => fromBottom > (was ? 300 : 600));
    if (atBottom.current) setUnseen(0);
    if (!comments && el.scrollTop < 200 && hasOlder && !loadingOlder && !loading) {
      restore.current = { h: el.scrollHeight, t: el.scrollTop };
      void loadOlder().then((ok) => {
        if (!ok) restore.current = null;
      });
    }
  }, [hasOlder, loadingOlder, loading, loadOlder, comments]);

  // a /command's bot "is thinking" (Dec 2026, like Discord), at the bottom where its answer will come; it goes once the
  // answer is in, or says it didn't answer (and then goes by itself)
  const [thinking, setThinking] = useState<{ bot: string; avatarUrl: string | null; failed?: string } | null>(null);
  const thinkTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showThinking = (t: { bot: string; avatarUrl: string | null; failed?: string; answered?: boolean } | null) => {
    if (thinkTimer.current) clearTimeout(thinkTimer.current);
    setThinking(t);
    if (t?.failed) thinkTimer.current = setTimeout(() => setThinking(null), 6000);
    else if (t?.answered) thinkTimer.current = setTimeout(() => setThinking(null), 3000);
  };
  // the bot's answer showed up: it takes the row's place at once
  const lastItem = chat.items[chat.items.length - 1];
  useEffect(() => {
    if (thinking && !thinking.failed && lastItem?.author.bot && lastItem.author.displayName === thinking.bot) setThinking(null);
  }, [lastItem, thinking]);
  // you sent something (a message, or a /command whose answer is on its way): down to the newest at once, and kept
  // there while the answer and its pictures come in (the ResizeObserver above follows `atBottom`)
  const pinToBottom = () => {
    atBottom.current = true;
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
    setUnseen(0);
  };
  const jumpToLatest = () => {
    const el = scroller.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    setUnseen(0);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {picked && <SelectBar count={picked.size} busy={deletingMany} onCancel={() => setPicked(null)} onDelete={() => void deletePicked()} />}
      {!comments && <PinnedBar source={src} tick={pinTick} items={items} onJump={jump} onUnpin={(id) => void chat.pin(id, false).then((err) => (err ? toast(err, "error") : setPinTick((n) => n + 1)))} />}
      {/* your chat background (Settings → Chat background, this browser only), never behind a board post's replies */}
      <div className="relative min-h-0 flex-1">
        {bg ? <ChatBackdrop bg={bg} /> : null}
        <div ref={scroller} onScroll={onScroll} className="kq-calm relative flex h-full flex-col overflow-y-auto overscroll-contain pb-3" role="log" aria-live="polite" aria-relevant="additions" aria-label={`Messages in ${channel.name}`}>
          {/* a short chat sits at the bottom, by the box, like the app and every messenger (Dec 2026) */}
          <div aria-hidden="true" className="min-h-0 flex-1" />
          {loading ? (
            look === "bubbles" ? (
              // the Bubbles look (design C): others grey on the left with a face by the last of a run, yours lime on the right
              <div className="kq-delay-in flex h-full flex-col justify-end gap-1.5 px-4 py-6 sm:px-6" role="status" aria-label="Loading messages">
                {[
                  { mine: false, w: "w-48", h: "h-10" },
                  { mine: false, w: "w-64", h: "h-16" },
                  { mine: true, w: "w-40", h: "h-10" },
                  { mine: false, w: "w-32", h: "h-10" },
                  { mine: true, w: "w-60", h: "h-16" },
                  { mine: true, w: "w-28", h: "h-10" },
                ].map((b, i, all) => {
                  const last = i === all.length - 1 || all[i + 1].mine !== b.mine;
                  return (
                    <div key={i} className={cx("flex items-end gap-2", b.mine ? "justify-end" : "justify-start", i > 0 && all[i - 1].mine !== b.mine && "mt-2")}>
                      {!b.mine && <span className="size-7 shrink-0">{last && <Skeleton className="size-7 rounded-full" />}</span>}
                      {b.mine ? <span className={cx("max-w-[70%] animate-pulse rounded-[20px] bg-accent/25", b.w, b.h, last && "rounded-br-md")} /> : <Skeleton className={cx("max-w-[70%] rounded-[20px]", b.w, b.h, last && "rounded-bl-md")} />}
                    </div>
                  );
                })}
              </div>
            ) : look === "rail" ? (
              // board post replies (design B): no faces, a bar down each person's run with their name on top
              <div className="space-y-4 px-6 py-6" role="status" aria-label="Loading replies">
                {Array.from({ length: 5 }).map((_, i) => (
                  <div key={i} className="flex gap-3">
                    <span className="w-[3px] shrink-0 rounded-full bg-line" />
                    <div className="flex-1 space-y-2">
                      <Skeleton className="h-3.5 w-28" />
                      <Skeleton className={cx("h-3.5", i % 2 ? "w-2/3" : "w-1/2")} />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
            <div className="kq-delay-in space-y-5 px-6 py-6" role="status" aria-label="Loading messages">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="flex gap-3">
                  <Skeleton className="size-10 shrink-0 rounded-full" />
                  <div className="flex-1 space-y-2">
                    <Skeleton className="h-3.5 w-32" />
                    <Skeleton className={cx("h-3.5", i % 2 ? "w-2/3" : "w-1/2")} />
                  </div>
                </div>
              ))}
            </div>
            )
          ) : chat.error && !items.length ? (
            <div className="p-6">
              <ErrorState title="Couldn't load this channel" message={chat.error} onRetry={chat.reload} />
            </div>
          ) : comments ? (
            <>
              {intro?.(!items.length, items.filter((m) => !m.deleted).length)}
              {tree.length > 1 && (
                <div role="group" aria-label="Sort comments" className="flex gap-1.5 px-4 pt-1 pb-2 sm:px-6">
                  {(["top", "oldest"] as const).map((s) => (
                    <button key={s} type="button" aria-pressed={sort === s} onClick={() => setSort(s)} title={s === "top" ? "Most reactions first" : "Oldest first, newest at the bottom"} className={cx("h-8 rounded-full px-3.5 text-[13px] font-semibold transition", sort === s ? "bg-ink text-canvas" : "bg-raised text-ink-muted hover:text-ink")}>
                      {s === "top" ? "Top" : "Oldest"}
                    </button>
                  ))}
                </div>
              )}
              <ul ref={content} className="space-y-2">
                {tree.map((t) => {
                  const replies = t.replies;
                  const n = replies.length;
                  const showing = Math.min(n, 1 + (opened.get(t.c.id) ?? 0));
                  const left = n - showing;
                  const one = (m: ChannelMessageDTO, reply: boolean) => (
                    <Message key={m.id} m={m} look="rows" showHead ago quote={!reply || m.replyTo?.id !== t.c.id} tail mine={!!user && m.author.id === user.id} meId={user?.id ?? null} canStartThread={false} nextVoice={null} selecting={!!picked} picked={!!picked?.has(m.id)} onPick={togglePick} onSelectStart={startPick} onDelete={(msg) => (shiftHeld() ? void chat.remove(msg.id).then((err) => err && toast(err, "error")) : setDeleting(msg))} onEdit={(msg, body) => chat.edit(msg.id, body)} onReport={user ? setReporting : undefined} onReply={isMember && channel.canPost ? setReplyTo : undefined} onJump={jump} canReact={isMember && !!user} onReact={(msg, kind) => (countReaction(kind), void chat.react(msg.id, kind).then((err) => err && toast(err, "error")))} onSaveSticker={user ? saveSticker : undefined} onCardPress={src.pressButton && isMember ? pressCard : undefined} />
                  );
                  return (
                    <li key={t.c.id} className="list-none">
                      <ul>{one(t.c, false)}</ul>
                      {n > 0 && (
                        <div className="pl-[52px]">
                          <ul className="mt-1">{replies.slice(0, showing).map((m) => one(m, true))}</ul>
                          {n > 1 && (
                            <button type="button" onClick={() => setOpened((o) => new Map(o).set(t.c.id, left ? (o.get(t.c.id) ?? 0) + COMMENT_BATCH : 0))} aria-expanded={!left} className="mt-1 ml-4 inline-flex h-7 items-center gap-3 text-[12.5px] font-semibold text-ink-muted hover:text-ink sm:ml-6">
                              <span aria-hidden="true" className="h-px w-6 bg-ink-muted/50" />
                              {left ? `View ${left} more ${left === 1 ? "reply" : "replies"}` : "Hide replies"}
                            </button>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
              {hasOlder && (
                <p className="flex justify-center gap-2 py-4 text-xs text-ink-muted" aria-live="polite">
                  <Spinner /> Loading more comments…
                </p>
              )}
            </>
          ) : (
            <>
              {hasOlder ? (
                <div className="flex justify-center py-4 text-xs text-ink-muted" aria-live="polite">
                  {loadingOlder ? (
                    <span className="inline-flex items-center gap-2">
                      <Spinner /> Loading earlier messages…
                    </span>
                  ) : (
                    <button type="button" onClick={onScroll} className="underline underline-offset-2 hover:text-ink">
                      Scroll up for earlier messages
                    </button>
                  )}
                </div>
              ) : (
                // the big room welcome at the top is gone (Dec 2026): an empty room gets the small card instead
                intro ? intro(!items.length, items.length) : !items.length ? (
                  // a room you can't write in just says there's nothing yet; announcement and admins-only rooms get no 👋
                  <EmptyChatCard text={isMember && channel.canPost ? `Be the first to say something in #${channel.name}.` : null} onWave={isMember && channel.canPost && user && channel.type !== "announcement" && channel.visibility !== "managers" ? () => void chat.send({ body: "👋" }, user) : undefined} />
                ) : null
              )}
              <ul ref={content}>
                {items.map((m, i) => {
                  const prev = items[i - 1];
                  const newDay = !prev || dayKey(prev.createdAt) !== dayKey(m.createdAt);
                  const showHead = newDay || prev.author.id !== m.author.id || +new Date(m.createdAt) - +new Date(prev.createdAt) > GROUP_GAP_MS;
                  // the last of a run (bubbles: the face and the time go there)
                  const next = items[i + 1];
                  const tail = !next || dayKey(next.createdAt) !== dayKey(m.createdAt) || next.author.id !== m.author.id || +new Date(next.createdAt) - +new Date(m.createdAt) > GROUP_GAP_MS;
                  return (
                    <div key={m.id} role="presentation">
                      {newDay && (
                        bg ? (
                          // on a picture: a small dark pill, so it reads
                          <li role="separator" aria-label={dayLabel(m.createdAt)} className="mt-5 flex justify-center">
                            <span className="rounded-full bg-black/55 px-3 py-0.5 text-[12px] font-semibold text-white">{dayLabel(m.createdAt)}</span>
                          </li>
                        ) : (
                        <li role="separator" aria-label={dayLabel(m.createdAt)} className="mx-4 mt-5 flex items-center gap-3 text-[12px] font-semibold tracking-wide text-ink-muted uppercase sm:mx-6">
                          <span className="h-px flex-1 bg-line" />
                          {dayLabel(m.createdAt)}
                          <span className="h-px flex-1 bg-line" />
                        </li>
                        )
                      )}
                      <Message nextVoice={next && !next.deleted && next.images?.length === 1 && isChatVoice(next.images[0]) ? next.images[0] : null} look={look} tail={tail} m={m} canStartThread={channel.canPost} selecting={!!picked} picked={!!picked?.has(m.id)} onPick={togglePick} onSelectStart={startPick} showHead={showHead} mine={!!user && m.author.id === user.id} meId={user?.id ?? null} onDelete={(msg) => (shiftHeld() ? void chat.remove(msg.id).then((err) => err && toast(err, "error")) : setDeleting(msg))} onEdit={(msg, body) => chat.edit(msg.id, body)} onReport={user ? setReporting : undefined} onReply={isMember && channel.canPost ? setReplyTo : undefined} onPin={(msg, pinned) => void chat.pin(msg.id, pinned).then((err) => (err ? toast(err, "error") : setPinTick((n) => n + 1)))} onJump={jump} canReact={isMember && !!user} onReact={(msg, kind) => (countReaction(kind), void chat.react(msg.id, kind).then((err) => err && toast(err, "error")))} onSaveSticker={user ? saveSticker : undefined} onOpenThread={onOpenThread} onCardPress={src.pressButton && isMember ? pressCard : undefined} onThread={onOpenThread && space && !space.sub && isMember && !channel.thread ? (msg) => onOpenThread(msg.thread ? msg.thread.slug : draftThread({ space, channelSlug: channel.slug, messageId: msg.id, author: msg.author.displayName, body: msg.body })) : undefined} />
                    </div>
                  );
                })}
              </ul>
              {thinking && <ThinkingRow t={thinking} />}
            </>
          )}
        </div>

        {/* scrolled up (or new messages below): one solid pill, centred above the box (Dec 2026, Jonah): ↓ Jump to
            present, no number. It fades and lifts in, and glides you to the newest */}
        {!comments && (unseen > 0 || away) && <JumpToPresent onClick={jumpToLatest} />}
      </div>

      <Composer onThinking={showThinking} source={src} placeholder={placeholder} closedNote={closedNote} channel={channel} isMember={isMember} gate={gate} gateText={gateText} send={chat.send} onSent={comments ? () => replyTo && openAll(rootOfId(replyTo.id)) : pinToBottom} onPolled={() => void chat.reload()} replyTo={replyTo} onClearReply={() => setReplyTo(null)} emojiCommunity={space?.slug} group={space?.sub ?? null} comments={comments} onReplyBack={(m) => setReplyTo((r) => r ?? m)} />

      <ConfirmModal
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title="Delete this message?"
        description="It will be removed for everyone."
        confirmLabel="Delete"
        onConfirm={async () => {
          if (!deleting) return;
          // gone at once; the server is told behind (it comes back with a note if that fails)
          void chat.remove(deleting.id).then((err) => err && toast(err, "error"));
        }}
      />
      {reporting && <ReportDialog open onClose={() => setReporting(null)} targetType={reportAs ?? "channelMessage"} targetId={reporting.id} subject={`this message from ${reporting.author.displayName}`} />}
      {chat.error && items.length > 0 && (
        <p role="alert" className="sr-only">
          {chat.error}
        </p>
      )}
    </div>
  );
}

/** A thin strip under the channel header listing pinned messages (owners and admins can unpin). */
function PinnedBar({ source, tick, items, onJump, onUnpin }: { source: ChatSource; tick: number; items: ChannelMessageDTO[]; onJump: (id: string) => void; onUnpin: (id: string) => void }) {
  const [saved, setPins] = useState<ChannelMessageDTO[]>([]);
  // what's pinned right now: the server's list, with any pin or unpin made on screen since (they show at once)
  const pins = useMemo(() => {
    const here = new Map(items.map((m) => [m.id, m]));
    const list = saved.filter((p) => here.get(p.id)?.pinned !== false);
    for (const m of items) if (m.pinned && !m.deleted && !list.some((p) => p.id === m.id)) list.unshift(m);
    return list;
  }, [saved, items]);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!source.pins) return;
    let live = true;
    source.pins().then(
      (r) => live && setPins(r.data),
      () => live && setPins([]),
    );
    return () => {
      live = false;
    };
  }, [source, tick]);
  if (!pins.length) return null;
  const top = pins[0];
  return (
    <div className="shrink-0 border-b border-line bg-canvas">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-center gap-2 px-4 py-2 text-left text-[13px] sm:px-6">
        <Icon name="pushpin" size={14} className="shrink-0 text-accent-text" />
        <span className="shrink-0 font-semibold">{pins.length} pinned</span>
        <span className="min-w-0 flex-1 truncate text-ink-muted">{top.author.displayName}: {top.body ? <EmojiText text={top.body} size={16} /> : cardPreview(top.cards) || (top.sticker || top.stickerUrl ? "Sticker" : "Photo")}</span>
        <Icon name="chevron-down" size={14} className={cx("shrink-0 text-ink-muted transition", open && "rotate-180")} />
      </button>
      {open && (
        <ul className="max-h-64 overflow-y-auto border-t border-line px-2 py-1.5">
          {pins.map((p) => (
            <li key={p.id} className="flex items-center gap-2 rounded-control px-2 py-1.5 hover:bg-raised">
              <button type="button" onClick={() => (setOpen(false), onJump(p.id))} className="flex min-w-0 flex-1 items-center gap-2 text-left text-[13px]">
                <Avatar name={p.author.displayName} src={p.author.avatarUrl} frame={p.author.avatarFrame} size={22} />
                <span className="shrink-0 font-semibold">{p.author.displayName}</span>
                <span className="truncate text-ink-muted">{p.body ? <EmojiText text={p.body} size={16} /> : cardPreview(p.cards) || (p.sticker || p.stickerUrl ? "Sticker" : "Photo")}</span>
              </button>
              {p.canPin && (
                <button type="button" onClick={() => onUnpin(p.id)} className="shrink-0 rounded-full px-2 py-1 text-[12px] font-semibold text-ink-muted hover:bg-line hover:text-ink">
                  Unpin
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}


/* ----------------------------- comments ----------------------------- */

/** a board post's comments: more replies each time "View N more replies" is pressed */
const COMMENT_BATCH = 3;
const reactionTotal = (m: ChannelMessageDTO) => m.reactions.reduce((n, r) => n + r.count, 0);
type CommentThread = { c: ChannelMessageDTO; replies: ChannelMessageDTO[] };

/**
 * The replies as comments: each one answering nothing starts a comment, and everything under it (however deep the reply
 * was made) sits under it, oldest first. Top: most reactions first (a tie keeps the oldest first); Oldest: oldest first, newest at the bottom.
 * A reply whose message isn't loaded or is gone becomes a comment of its own.
 */
function commentThreads(all: ChannelMessageDTO[], sort: "top" | "oldest", scores: Map<string, number> | null): CommentThread[] {
  // a deleted one stays ("Message deleted") only while something not deleted answers it
  const answered = new Set(all.filter((m) => !m.deleted && m.replyTo).map((m) => m.replyTo!.id));
  const items = all.filter((m) => !m.deleted || answered.has(m.id));
  const score = (m: ChannelMessageDTO) => (scores ? (scores.get(m.id) ?? -1) : reactionTotal(m));
  const byId = new Map(items.map((m) => [m.id, m]));
  const rootOf = (m: ChannelMessageDTO) => {
    let x = m;
    for (let i = 0; x.replyTo && byId.has(x.replyTo.id) && i < 100; i++) x = byId.get(x.replyTo.id)!;
    return x;
  };
  const out = new Map<string, CommentThread>();
  for (const m of items) if (rootOf(m) === m) out.set(m.id, { c: m, replies: [] });
  for (const m of items) {
    const root = rootOf(m);
    if (root !== m) out.get(root.id)?.replies.push(m);
  }
  const list = [...out.values()].map((t) => ({ ...t, replies: firstReplyFirst(t.replies, score) }));
  // Oldest (Dec 2026, Jonah): oldest at the top, newest at the bottom, so a new one arrives at the end
  return sort === "oldest" ? list : list.sort((a, b) => score(b.c) - score(a.c));
}

/** the reply shown before "View more": the one with the most reactions (the oldest when none have any), then the rest oldest first */
function firstReplyFirst(replies: ChannelMessageDTO[], score: (m: ChannelMessageDTO) => number): ChannelMessageDTO[] {
  if (replies.length < 2) return replies;
  const best = replies.reduce((b, r) => (score(r) > score(b) ? r : b), replies[0]);
  return [best, ...replies.filter((r) => r !== best)];
}

/* ----------------------------- composer ----------------------------- */

/**
 * Some of the message box's buttons, folding away as you type and coming back (Dec 2026): width and opacity glide
 * together, so the text box grows and shrinks in step. Clipped only while it moves or is folded, so the emoji and
 * sticker pickers that open from it are never cut off. `side`: which way its gap in the row goes with it.
 */
function Glide({ shown, side, children }: { shown: boolean; side: "left" | "right"; children: ReactNode }) {
  const [settled, setSettled] = useState(shown);
  useEffect(() => {
    if (!shown) return setSettled(false);
    const t = window.setTimeout(() => setSettled(true), 220);
    return () => window.clearTimeout(t);
  }, [shown]);
  return (
    <span aria-hidden={!shown || undefined} inert={!shown} className={cx("grid shrink-0 transition-[grid-template-columns,opacity,margin] duration-200 ease-out motion-reduce:transition-none", shown ? "grid-cols-[1fr] opacity-100" : cx("grid-cols-[0fr] opacity-0", side === "left" ? "-mr-2" : "-ml-2"))}>
      <span className={cx("inline-flex min-w-0 items-end gap-2", shown && settled ? "overflow-visible" : "overflow-hidden")}>{children}</span>
    </span>
  );
}

function Composer({
  source,
  placeholder,
  channel,
  isMember,
  gate,
  gateText,
  send,
  onSent,
  replyTo,
  onClearReply,
  closedNote,
  onPolled,
  emojiCommunity,
  group,
  onThinking,
  comments = false,
  onReplyBack,
}: {
  /** a send failed: the message it answered, put back in the "Replying to" bar */
  onReplyBack?: (m: ChannelMessageDTO) => void;
  /** writing a comment on a board post (Dec 2026, Jonah): no polls, no bot /commands, no "is typing" */
  comments?: boolean;
  /** a /command was sent: the bot's "is thinking" row shows until its answer is in (null: take it away) */
  onThinking?: (t: { bot: string; avatarUrl: string | null; failed?: string; answered?: boolean } | null) => void;
  /** the community whose custom emoji the picker offers first */
  emojiCommunity?: string;
  /** a group's room: the group (its bots' commands work there too, Dec 2026) */
  group?: string | null;
  /** a poll was posted: fetch the chat so it shows */
  onPolled: () => void;
  source: ChatSource;
  placeholder?: string;
  closedNote?: string;
  channel: ChannelDTO;
  isMember: boolean;
  gate: ReactNode;
  gateText?: string;
  send: (input: { body: string; sticker?: string; stickerUrl?: string; images?: string[]; replyTo?: ReplyRefDTO | null }, me: NonNullable<ReturnType<typeof useAuth>["user"]>) => Promise<SendError | null>;
  onSent: () => void;
  replyTo: ChannelMessageDTO | null;
  onClearReply: () => void;
}) {
  const now = useNow(15_000);
  const attach = useAttachments();
  const fileInput = useRef<HTMLInputElement>(null);
  const docInput = useRef<HTMLInputElement>(null);
  const { user, status } = useAuth();
  const toast = useToast();
  // a timeout the auto-filter just gave: the box locks at once
  const autoModUntil = useAutoModTimeout();
  const [text, setText] = useState("");
  const area = useRef<HTMLTextAreaElement>(null);
  // "X is typing…": only where you could type yourself
  const typing = useTyping(status === "authed" && isMember && channel.canPost && !comments ? (source.typing ?? null) : null);
  const [stickers, setStickers] = useState(false);
  const [emoji, setEmoji] = useState(false);
  // more room to type (Dec 2026, as in the app): while there's text, +, Aa, emoji and stickers fold into one small ›;
  // clicked, they open in a row above the box, so the words keep the full width. A picker that's open stays put
  const [toolsOpen, setToolsOpen] = useState(false);
  const fold = !!text.trim() && !emoji && !stickers;
  // slash commands from the community's bots: loaded quietly as soon as you start typing (or as you type "/"), so
  // the "/" menu is ready when you get there; while it's still on its way, two placeholder rows show (Dec 2026)
  const [primed, setPrimed] = useState(false);
  useEffect(() => {
    if (text && !primed) setPrimed(true);
  }, [text, primed]);
  const wantsCommands = !!emojiCommunity && isMember && !comments && (primed || text.startsWith("/"));
  const allCommands = useApi(wantsCommands ? () => new ApiClient().get<Envelope<{ botId: string; bot: string; avatarUrl: string | null; name: string; description: string; options: { name: string; description: string; required: boolean }[]; channelIds?: string[] }[]>>(`/api/communities/${emojiCommunity}/commands`, { channel: channel.slug, ...(group ? { sub: group } : {}) }) : null, [wantsCommands, emojiCommunity, channel.slug, group], { key: `commands:${emojiCommunity ?? ""}:${group ?? ""}:${channel.slug}` });
  // the ones the community allows in this channel (the server checks again when it's used)
  const commands = { data: allCommands.data?.filter((c) => !c.channelIds?.length || c.channelIds.includes(channel.id)) };
  // the "/" menu: the community's bots' commands matching what's typed so far
  const slashTyping = /^\/([a-z0-9_-]*)$/i.exec(text);
  const slashOptions = slashTyping ? (commands.data ?? []).filter((c) => c.name.startsWith(slashTyping[1].toLowerCase())).slice(0, 50) : [];
  // the highlighted command (arrow keys move it, Enter or Tab picks it), back to the top as what's typed changes
  const [slashActive, setSlashActive] = useState(0);
  const slashKey = slashTyping ? slashTyping[1] : null;
  useEffect(() => setSlashActive(0), [slashKey]);
  const slashList = useRef<HTMLUListElement>(null);
  useEffect(() => {
    slashList.current?.querySelector(`[data-i="${slashActive}"]`)?.scrollIntoView({ block: "nearest" });
  }, [slashActive]);
  const pickSlash = (name: string) => {
    setText(`/${name} `);
    area.current?.focus();
  };
  // put a custom emoji in at the cursor
  const insertEmoji = (t: string) => {
    const el = area.current;
    const at = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? at;
    const pad = at > 0 && !/\s$/.test(text.slice(0, at)) ? " " : "";
    setText(text.slice(0, at) + pad + shortenEmoji(t) + " " + text.slice(end));
    setEmoji(false);
    requestAnimationFrame(() => el?.focus());
  };
  const [sticker, setSticker] = useState<StickerChoice | null>(null);
  const [polling, setPolling] = useState(false);
  const [mention, setMention] = useState<{ start: number; query: string } | null>(null);
  const [options, setOptions] = useState<UserBrief[]>([]);
  const [active, setActive] = useState(0);
  const query = useDebounced(mention?.query ?? null, 150);
  const ticket = useRef(0);
  const slow = useSlowMode(channel);
  // voice notes (Dec 2026): where they're on (kliques always, a room when its owner switched them on), the mic takes
  // the send button's place while the box is empty, and the recorder takes the box's place while recording
  const voiceOn = !!channel.voiceNotes && attach.enabled;
  const voice = useVoiceRecorder({
    notify: toast,
    send: async (url) => {
      if (!user) return false;
      const reply = replyTo ? { id: replyTo.id, authorName: replyTo.author.displayName, snippet: clipKeepingEmoji(replyTo.body, 120) || cardPreview(replyTo.cards).slice(0, 120) || (replyTo.sticker || replyTo.stickerUrl ? "Sticker" : replyTo.images.length ? (isChatVoice(replyTo.images[0]) ? "Voice note" : (albumWord(replyTo.images) ?? (isChatVideo(replyTo.images[0]) ? "Video" : "Photo"))) : "Message"), deleted: false } : null;
      onClearReply();
      onSent();
      slow.sent();
      const err = await send({ body: "", images: [url], replyTo: reply }, user);
      if (err) {
        slow.failed(err.retryAfter);
        if (err.automod) showAutoMod(err.automod);
        else if (!err.retryAfter) toast(err.message, "error");
        return false;
      }
      return true;
    },
  });

  // Fetch tag suggestions for "@que" as you type (the server only returns people who can read this channel).
  useEffect(() => {
    if (query === null || !channel.canPost) {
      setOptions([]);
      return;
    }
    const mine = ++ticket.current;
    // @everyone / @here first, when you may use them (Discord shows them at the top)
    const q = query.toLowerCase();
    const mass: UserBrief[] = channel.canMassMention
      ? (["everyone", "here"] as const)
          .filter((w) => w.startsWith(q))
          .map((w) => ({ id: `@${w}`, handle: w, displayName: w === "everyone" ? "Notify everyone who can see this channel" : "Notify everyone online here", avatarUrl: null, country: "", city: "" }))
      : [];
    source.mentionable(query).then(
      (r) => {
        if (mine !== ticket.current) return;
        setOptions([...mass, ...r.data]);
        setActive(0);
      },
      () => mine === ticket.current && setOptions([]),
    );
  }, [query, source, channel.canPost, channel.canMassMention]);
  // a mass mention in the box: Discord's hint when you can't use it, and a check before notifying a crowd
  const mass = extractMassMention(text);
  const [confirmMass, setConfirmMass] = useState(false);

  const resize = () => {
    const el = area.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
    // only a message taller than the box scrolls; a short one (or the hint) never shows a scrollbar
    el.style.overflowY = el.scrollHeight > 180 ? "auto" : "hidden";
  };

  const trackMention = (value: string, caret: number) => setMention(activeMention(value, caret));

  function pick(u: UserBrief) {
    if (!mention || !area.current) return;
    const caret = area.current.selectionStart ?? text.length;
    const next = `${text.slice(0, mention.start)}@${u.handle} ${text.slice(caret)}`;
    const pos = mention.start + u.handle.length + 2;
    setText(next);
    setMention(null);
    setOptions([]);
    requestAnimationFrame(() => {
      area.current?.focus();
      area.current?.setSelectionRange(pos, pos);
      resize();
    });
  }

  async function submit(confirmed = false) {
    // a picked custom emoji shows as :name: in the box: it goes out as the emoji itself
    const body = expandEmoji(text.trim());
    // a slash command for one of the community's bots: ask the bot instead of sending a message
    const slash = /^\/([a-z0-9_-]{1,32})(?:\s+([\s\S]*))?$/i.exec(body);
    const cmd = slash ? (commands.data ?? []).find((c) => c.name === slash[1].toLowerCase()) : null;
    if (cmd && emojiCommunity) {
      const rest = (slash![2] ?? "").trim();
      const options: Record<string, string> = {};
      if (cmd.options.length === 1) options[cmd.options[0].name] = rest;
      else for (const m of rest.matchAll(/([a-z0-9_-]+):\s*("([^"]*)"|\S+)/gi)) options[m[1].toLowerCase()] = m[3] ?? m[2];
      setText("");
      requestAnimationFrame(resize);
      // like sending a message: straight down, with the bot "thinking" where its answer will appear (like Discord)
      onSent();
      onThinking?.({ bot: cmd.bot, avatarUrl: cmd.avatarUrl });
      try {
        const res = await new ApiClient().post<{ data: { answered: boolean; message?: string } }>(`/api/communities/${emojiCommunity}/channels/${channel.slug}/interactions${group ? `?sub=${encodeURIComponent(group)}` : ""}`, { botId: cmd.botId, command: cmd.name, options, text: rest });
        onSent();
        // answered: its message goes out as this comes back, and takes the row's place when it shows (or in a moment);
        // not answered: the row says so
        onThinking?.(res.data.answered ? { bot: cmd.bot, avatarUrl: cmd.avatarUrl, answered: true } : { bot: cmd.bot, avatarUrl: cmd.avatarUrl, failed: res.data.message ?? `${cmd.bot} didn't answer. Try again.` });
      } catch (e) {
        onThinking?.(null);
        setText(body);
        toast(errorMessage(e), "error");
      }
      return;
    }
    if (!confirmed && channel.canMassMention && extractMassMention(body) && (channel.audience ?? 0) > 10) {
      setConfirmMass(true);
      return;
    }
    const images = attach.urls;
    const chosen = sticker;
    if ((!body && !images.length && !chosen) || !user || attach.uploading || slow.left > 0) return;
    const reply = replyTo ? { id: replyTo.id, authorName: replyTo.author.displayName, snippet: clipKeepingEmoji(replyTo.body, 120) || cardPreview(replyTo.cards).slice(0, 120) || (replyTo.sticker || replyTo.stickerUrl ? "Sticker" : replyTo.images.length ? (isChatVoice(replyTo.images[0]) ? "Voice note" : (albumWord(replyTo.images) ?? (isChatVideo(replyTo.images[0]) ? "Video" : "Photo"))) : "Message"), deleted: false } : null;
    setText("");
    typing.stopped();
    attach.clear();
    setSticker(null);
    onClearReply();
    setMention(null);
    requestAnimationFrame(resize);
    onSent();
    slow.sent();
    const answering = replyTo;
    const err = await send({ body, images, replyTo: reply, ...chosen }, user);
    if (err) {
      setText((t) => t || body); // never lose what they typed
      // and who it answered (unless they've picked someone else since)
      if (answering) onReplyBack?.(answering);
      attach.restore(images);
      setSticker((s) => s ?? chosen);
      slow.failed(err.retryAfter);
      // the auto-filter stopped it: a pop-up with why (its words stay in the box, to fix)
      if (err.automod) showAutoMod(err.automod, { text: body, onEdit: () => requestAnimationFrame(() => area.current?.focus()) });
      else if (!err.retryAfter) toast(err.message, "error");
      requestAnimationFrame(resize);
    }
  }

  function pickSticker(choice: StickerChoice) {
    setSticker(choice);
    requestAnimationFrame(() => area.current?.focus());
  }

  const bar = "border-t border-line bg-canvas px-4 py-3 sm:px-6";
  // can't post here: the shared panel the shape of the message box (ComposerNote), in place of it
  const note = (n: ReactNode) => <div className={bar}>{n}</div>;

  if (status === "anon") {
    return note(
      <ComposerNote
        text="Sign in to join the conversation."
        action={
          <Button href={`/login?next=${encodeURIComponent(typeof window === "undefined" ? "/" : window.location.pathname + window.location.search)}`} variant="primary" size="sm">
            Sign in
          </Button>
        }
      />,
    );
  }
  if (!isMember) return note(<ComposerNote text={gateText ?? "Join to chat here."} action={gate ?? undefined} />);
  // timed out (on open, or just now by the auto-filter): the box is locked until then
  const lockedUntil = [channel.timedOutUntil, autoModUntil].filter((x): x is string => !!x).sort().pop() ?? null;
  if (lockedUntil && now && +new Date(lockedUntil) > +now) {
    return note(<ComposerNote icon="clock" text={`Timed out · you can chat again at ${formatTime(lockedUntil)}${+new Date(lockedUntil) - +now > 20 * 3600_000 ? `, ${formatDateShort(lockedUntil)}` : ""}`} />);
  }
  if (channel.needsRules) {
    return note(
      <ComposerNote
        icon="info"
        text="Accept the rules to chat."
        action={
          <Button size="sm" variant="primary" onClick={() => emitAppEvent("welcome")}>
            Read the rules
          </Button>
        }
      />,
    );
  }
  if (!channel.canPost) {
    return note(<ComposerNote icon={channel.type === "announcement" ? "megaphone" : "lock"} text={closedNote ?? channel.postNote ?? (channel.type === "announcement" ? "Only owners and admins can post in this channel." : "You can't post in this channel.")} />);
  }

  const open = !!mention && options.length > 0;
  const left = LIMITS.messageBody - text.length;
  return (
    <>
    <Modal open={confirmMass} onClose={() => setConfirmMass(false)} title={mass === "here" ? "Notify everyone online?" : "Notify everyone?"} description={`This will notify ${mass === "here" ? "everyone online among" : "all"} ${(channel.audience ?? 0).toLocaleString("en-NG")} people who can see #${channel.name}. Are you sure?`} size="sm">
      <div className="flex justify-end gap-2">
        <Button onClick={() => setConfirmMass(false)}>Cancel</Button>
        <Button variant="primary" onClick={() => (setConfirmMass(false), void submit(true))}>
          Send
        </Button>
      </div>
    </Modal>
    {/* outside the form: the poll's own form must not sit inside this one */}
    {polling && (
      <PollComposer
        onClose={() => setPolling(false)}
        onCreate={async (poll) => {
          try {
            await source.send({ body: "", poll });
            onSent();
            onPolled();
            return null;
          } catch (e) {
            return errorMessage(e);
          }
        }}
      />
    )}
    <form
      className={cx(bar, "relative")}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      {/* over the chat's bottom edge, so nothing moves when someone starts or stops typing */}
      {!open && <TypingLine names={typing.names} className="pointer-events-none absolute right-4 bottom-full left-4 bg-gradient-to-t from-canvas to-transparent pt-2 sm:right-6 sm:left-6" />}
      {!open && /^\/[a-z0-9_-]*$/i.test(text) && !allCommands.data && allCommands.loading && (
        <div role="status" aria-label="Loading commands" className="absolute right-4 bottom-full left-4 z-20 mb-1 space-y-1 rounded-card border border-line bg-surface p-1.5 shadow-2xl sm:right-6 sm:left-6">
          {[0, 1].map((i) => (
            <div key={i} className="flex items-center gap-3 rounded-control px-2.5 py-2">
              <Skeleton className="size-[26px] shrink-0 rounded-full" />
              <span className="min-w-0 flex-1 space-y-1.5">
                <Skeleton className={i ? "h-3.5 w-16" : "h-3.5 w-24"} />
                <Skeleton className={i ? "h-3 w-40" : "h-3 w-32"} />
              </span>
            </div>
          ))}
        </div>
      )}
      <PopGlide open={!open && slashOptions.length > 0}>
        <ul ref={slashList} role="listbox" aria-label="Commands" className="absolute right-4 bottom-full left-4 z-20 mb-1 max-h-[292px] overflow-y-auto rounded-card border border-line bg-surface p-1.5 shadow-2xl sm:right-6 sm:left-6">
          {slashOptions.map((c, i) => (
            <li
              key={`${c.botId}-${c.name}`}
              data-i={i}
              role="option"
              aria-selected={i === slashActive}
              onMouseEnter={() => setSlashActive(i)}
              onMouseDown={(e) => {
                e.preventDefault();
                pickSlash(c.name);
              }}
              className={cx("flex cursor-pointer items-center gap-2.5 rounded-control px-2.5 py-1.5", i === slashActive ? "bg-raised" : "hover:bg-raised")}
            >
              <Avatar name={c.bot} src={c.avatarUrl} size={24} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px]">
                  <span className="font-mono font-semibold">/{c.name}</span>
                  {c.options.map((o) => (
                    <span key={o.name} className="ml-1.5 font-mono text-[11px] text-ink-muted">
                      {o.required ? `<${o.name}>` : `[${o.name}]`}
                    </span>
                  ))}
                </span>
                <span className="block truncate text-[12px] text-ink-muted">{c.description || c.bot}</span>
              </span>
              <span className="shrink-0 text-[11px] text-ink-muted">{c.bot}</span>
            </li>
          ))}
        </ul>
      </PopGlide>
      <PopGlide open={open}>
        <ul id="mention-list" role="listbox" aria-label="Tag someone" className="absolute right-4 bottom-full left-4 z-20 mb-1 max-h-64 overflow-y-auto rounded-card border border-line bg-surface p-1.5 shadow-2xl sm:right-6 sm:left-6">
          {options.map((o, i) => (
            <li
              key={o.id}
              id={`mention-${o.id}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(o);
              }}
              onMouseEnter={() => setActive(i)}
              className={cx("flex cursor-pointer items-center gap-2.5 rounded-control px-2.5 py-1.5", i === active ? "bg-raised" : "")}
            >
              {o.id.startsWith("@") ? (
                <>
                  <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-raised font-mono text-[13px] font-bold">@</span>
                  <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">@{o.handle}</span>
                  <span className="truncate text-[11px] text-ink-muted">{o.displayName}</span>
                </>
              ) : (
                <>
                  <Avatar name={o.displayName} src={o.avatarUrl} frame={o.avatarFrame} size={24} />
                  <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">{o.displayName}</span>
                  <span className="font-mono text-[11px] text-ink-muted">@{o.handle}</span>
                </>
              )}
            </li>
          ))}
        </ul>
      </PopGlide>
      {slow.on && (
        <ChatNote icon="timer" className="mb-1.5">
          {slow.left > 0 ? (
            <>
              Slow mode is on. You can send again in <span className="font-mono font-semibold text-ink">{formatWait(slow.left)}</span>
            </>
          ) : (
            <>Slow mode is on: one message every {slowModeLabel(channel.slowModeSec)}{channel.slowModeExempt ? ". You're exempt as an owner or admin." : "."}</>
          )}
        </ChatNote>
      )}
      {replyTo && <ReplyingTo name={replyTo.author.displayName} snippet={clipKeepingEmoji(replyTo.body, 80) || cardPreview(replyTo.cards).slice(0, 80) || (replyTo.sticker || replyTo.stickerUrl ? "Sticker" : replyTo.images[0] && isChatVoice(replyTo.images[0]) ? "Voice note" : "Photo")} onCancel={onClearReply} />}
      <AttachedSticker choice={sticker} onRemove={() => setSticker(null)} />
      <AttachmentStrip urls={attach.urls} progress={attach.progress} error={attach.error} onRemove={attach.remove} />
      {voice.active ? (
        <VoiceRecordBar rec={voice} />
      ) : (
      <>
      {/* @everyone typed by someone who can't ping everyone here: say so, before it goes as plain words */}
      {mass && !channel.canMassMention && channel.pingNote && (
        <ChatNote icon="info" className="mb-1.5">{channel.pingNote}</ChatNote>
      )}
      {fold && toolsOpen && (
        // on the same solid panel as the box under it (Dec 2026, Jonah: on a chat background the bare icons were hard to see)
        <div className="mb-2 flex w-fit animate-rise items-center gap-1 rounded-card border border-line bg-surface p-1 motion-reduce:animate-none">
        {/* + : add pictures, or start a poll */}
        <Dropdown
          label="Add to your message"
          width={200}
          items={[
            ...(attach.enabled ? [{ label: "Photos and videos", icon: "image" as const, disabled: attach.full || attach.uploading || attach.urls.some((u) => isChatFile(u) || isChatVoice(u)), onSelect: () => fileInput.current?.click() }, { label: "Upload a file", icon: "folder" as const, disabled: attach.urls.length > 0 || attach.uploading, onSelect: () => docInput.current?.click() }] : []),
            ...(comments ? [] : [{ label: "Create a poll", icon: "topics" as const, onSelect: () => setPolling(true) }]),
          ]}
          trigger={({ props }) => (
            <button {...props} disabled={slow.left > 0} aria-label={comments ? "Add pictures" : "Add pictures or a poll"} title={comments ? "Add pictures" : "Add pictures or a poll"} className="inline-flex size-10 shrink-0 items-center justify-center rounded-full text-ink-muted transition hover:bg-raised hover:text-ink disabled:opacity-40">
              <Icon name="plus" size={20} />
            </button>
          )}
        />
        <FormatButton area={area} value={text} onChange={(v) => { setText(v); requestAnimationFrame(resize); }} />
        <span className="relative">
          <button type="button" onClick={() => setEmoji((o) => !o)} disabled={slow.left > 0} aria-label="Custom emoji" aria-expanded={emoji} title="Custom emoji" className="inline-flex size-10 shrink-0 items-center justify-center rounded-full text-ink-muted transition hover:bg-raised hover:text-ink disabled:opacity-40">
            <Icon name="smile" size={20} />
          </button>
          {emoji && <EmojiPicker community={emojiCommunity} onPick={insertEmoji} onClose={() => setEmoji(false)} className="absolute right-0 bottom-full mb-2" />}
        </span>
        <span className="relative">
          <button type="button" onClick={() => setStickers((o) => !o)} disabled={slow.left > 0} aria-label="Stickers" aria-expanded={stickers} title="Stickers" className="inline-flex size-10 shrink-0 items-center justify-center rounded-full text-ink-muted transition hover:bg-raised hover:text-ink disabled:opacity-40">
            <Icon name="sticker" size={20} />
          </button>
          {stickers && <StickerPicker onPick={pickSticker} onClose={() => setStickers(false)} className="absolute right-0 bottom-full mb-2" />}
        </span>
        </div>
      )}
      <div className="flex items-end gap-2 rounded-card border border-line bg-surface p-2 focus-within:border-accent-text">
        {/* photos and videos together, up to 10: one message, shown as an album (Dec 2026) */}
        {attach.enabled && <input ref={fileInput} type="file" hidden multiple accept=".jpg,.jpeg,.png,.webp,.gif,.avif,.heic,.heif,video/*" onChange={(e) => (void attach.add(e.target.files), (e.target.value = ""))} aria-label="Choose photos and videos" />}
        {attach.enabled && <input ref={docInput} type="file" hidden accept={CHAT_FILE_EXTS.map((x) => `.${x}`).join(",")} onChange={(e) => (void attach.addFile(e.target.files?.[0]), (e.target.value = ""))} aria-label="Choose a file" />}
        {/* typing: the extras fold away and › comes in, gliding (Glide: width and opacity together, the box growing in step) */}
        <Glide shown={fold} side="left">
          <button type="button" onClick={() => setToolsOpen((o) => !o)} aria-expanded={toolsOpen} aria-label={toolsOpen ? "Hide photos, formatting, emoji and stickers" : "Show photos, formatting, emoji and stickers"} className="inline-flex h-10 w-7 shrink-0 animate-pop items-center justify-center rounded-full text-ink-muted transition hover:text-ink motion-reduce:animate-none">
            <Icon name="chevron-right" size={18} className={cx("transition-transform duration-200 motion-reduce:transition-none", toolsOpen && "-rotate-90")} />
          </button>
        </Glide>
        <Glide shown={!fold} side="left">
        {/* + : add pictures, or start a poll */}
        <Dropdown
          label="Add to your message"
          width={200}
          items={[
            ...(attach.enabled ? [{ label: "Photos and videos", icon: "image" as const, disabled: attach.full || attach.uploading || attach.urls.some((u) => isChatFile(u) || isChatVoice(u)), onSelect: () => fileInput.current?.click() }, { label: "Upload a file", icon: "folder" as const, disabled: attach.urls.length > 0 || attach.uploading, onSelect: () => docInput.current?.click() }] : []),
            ...(comments ? [] : [{ label: "Create a poll", icon: "topics" as const, onSelect: () => setPolling(true) }]),
          ]}
          trigger={({ props }) => (
            <button {...props} disabled={slow.left > 0} aria-label={comments ? "Add pictures" : "Add pictures or a poll"} title={comments ? "Add pictures" : "Add pictures or a poll"} className="inline-flex size-10 shrink-0 items-center justify-center rounded-full text-ink-muted transition hover:bg-raised hover:text-ink disabled:opacity-40">
              <Icon name="plus" size={20} />
            </button>
          )}
        />
        <FormatButton area={area} value={text} onChange={(v) => { setText(v); requestAnimationFrame(resize); }} />
        </Glide>
        <label htmlFor="chat-composer" className="sr-only">
          Message #{channel.name}. Type @ to tag someone.
        </label>
        <textarea
          id="chat-composer"
          ref={area}
          rows={1}
          role="combobox"
          aria-expanded={open}
          aria-controls="mention-list"
          aria-autocomplete="list"
          aria-activedescendant={open ? `mention-${options[active]?.id}` : undefined}
          value={text}
          maxLength={LIMITS.messageBody}
          placeholder={placeholder ?? "Message"}
          onChange={(e) => {
            setText(e.target.value);
            if (!e.target.value.trim()) setToolsOpen(false);
            if (e.target.value.trim()) typing.typed();
            else typing.stopped();
            trackMention(e.target.value, e.target.selectionStart ?? e.target.value.length);
            resize();
          }}
          onPaste={(e) => {
            const files = Array.from(e.clipboardData.files).filter((f) => f.type.startsWith("image/"));
            if (files.length && attach.enabled) {
              e.preventDefault();
              void attach.add(files);
            }
          }}
          onClick={(e) => trackMention(e.currentTarget.value, e.currentTarget.selectionStart ?? 0)}
          onBlur={() => {
            typing.stopped();
            setTimeout(() => setMention(null), 120);
          }}
          onKeyDown={(e) => {
            // the "/" menu: up and down to move, Enter or Tab to pick, Esc to close it
            if (!open && slashOptions.length > 0) {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                setSlashActive((a) => (a + (e.key === "ArrowDown" ? 1 : slashOptions.length - 1)) % slashOptions.length);
                return;
              }
              if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing)) {
                e.preventDefault();
                pickSlash(slashOptions[Math.min(slashActive, slashOptions.length - 1)].name);
                return;
              }
              if (e.key === "Escape") {
                e.preventDefault();
                setText("");
                return;
              }
            }
            if (open) {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                setActive((a) => (a + (e.key === "ArrowDown" ? 1 : options.length - 1)) % options.length);
                return;
              }
              if (e.key === "Enter" || e.key === "Tab") {
                e.preventDefault();
                pick(options[active]);
                return;
              }
              if (e.key === "Escape") {
                e.preventDefault();
                setMention(null);
                return;
              }
            }
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void submit();
            }
          }}
          className="max-h-[180px] min-h-10 flex-1 resize-none bg-transparent px-2.5 py-2 text-[15px] leading-relaxed text-ink placeholder:text-ink-muted/70 focus:outline-none"
        />
        <Glide shown={!fold} side="right">
        <span className="relative">
          <button type="button" onClick={() => setEmoji((o) => !o)} disabled={slow.left > 0} aria-label="Custom emoji" aria-expanded={emoji} title="Custom emoji" className="inline-flex size-10 shrink-0 items-center justify-center rounded-full text-ink-muted transition hover:bg-raised hover:text-ink disabled:opacity-40">
            <Icon name="smile" size={20} />
          </button>
          {emoji && <EmojiPicker community={emojiCommunity} onPick={insertEmoji} onClose={() => setEmoji(false)} className="absolute right-0 bottom-full mb-2" />}
        </span>
        <span className="relative">
          <button type="button" onClick={() => setStickers((o) => !o)} disabled={slow.left > 0} aria-label="Stickers" aria-expanded={stickers} title="Stickers" className="inline-flex size-10 shrink-0 items-center justify-center rounded-full text-ink-muted transition hover:bg-raised hover:text-ink disabled:opacity-40">
            <Icon name="sticker" size={20} />
          </button>
          {stickers && <StickerPicker onPick={pickSticker} onClose={() => setStickers(false)} className="absolute right-0 bottom-full mb-2" />}
        </span>
        </Glide>
        {left < 200 && <span className={cx("pb-2.5 font-mono text-[12px]", left < 0 ? "text-danger" : "text-ink-muted")}>{left}</span>}
        {slow.left > 0 ? (
          <span role="timer" aria-label={`You can send again in ${formatWait(slow.left)}`} className="inline-flex h-10 min-w-10 shrink-0 items-center justify-center rounded-full bg-raised px-2.5 font-mono text-[12px] font-semibold text-ink-muted">
            {formatWait(slow.left)}
          </span>
        ) : voiceOn ? (
          <MicOrSend
            showMic={!text.trim() && !attach.urls.length && !sticker && !attach.uploading}
            onMic={() => void voice.start()}
            send={
              <button type="submit" disabled={(!text.trim() && !attach.urls.length && !sticker) || attach.uploading} aria-label="Send message" className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-accent text-accent-ink transition active:scale-95 disabled:opacity-40">
                <Icon name="send" size={17} />
              </button>
            }
          />
        ) : (
          <button type="submit" disabled={(!text.trim() && !attach.urls.length && !sticker) || attach.uploading} aria-label="Send message" className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-accent text-accent-ink transition active:scale-95 disabled:opacity-40">
            <Icon name="send" size={17} />
          </button>
        )}
      </div>
      </>
      )}
    </form>
    </>
  );
}

/** "0:42", "4:05", "1:00:00" */
function formatWait(sec: number) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = String(sec % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

/**
 * Slow mode in the composer: after you send, the countdown runs and sending waits until it ends. The server is
 * the judge (it refuses early messages and says how long is left); this only mirrors it. A change to the
 * channel's setting applies at once: turned off, the wait ends; shortened, it never runs past the new interval.
 */
function useSlowMode(channel: ChannelDTO) {
  const sec = channel.slowModeExempt ? 0 : (channel.slowModeSec ?? 0);
  const [from, setFrom] = useState<{ at: number; wait: number } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const until = from && sec ? from.at + Math.min(from.wait, sec) * 1000 : 0;
  useEffect(() => {
    if (!until) return;
    setNow(Date.now());
    const t = setInterval(() => {
      const n = Date.now();
      setNow(n);
      if (n >= until) clearInterval(t);
    }, 250);
    return () => clearInterval(t);
  }, [until]);
  return {
    /** the channel has slow mode (shown to everyone who can post, exempt or not) */
    on: (channel.slowModeSec ?? 0) > 0,
    /** whole seconds left before you can send (0: go ahead) */
    left: until ? Math.max(0, Math.ceil((until - now) / 1000)) : 0,
    sent: () => {
      if (sec) setFrom({ at: Date.now(), wait: sec });
    },
    /** the server said no: wait what it says (or nothing, if it refused for another reason) */
    failed: (retryAfter?: number) => setFrom(retryAfter ? { at: Date.now(), wait: retryAfter } : null),
  };
}

/** a bot "is thinking" after a /command (or that it didn't answer), in the shape of a bot's message */
function ThinkingRow({ t }: { t: { bot: string; avatarUrl: string | null; failed?: string } }) {
  return (
    <div role="status" aria-live="polite" className="flex items-start gap-3 px-4 py-2 sm:px-6">
      <Avatar name={t.bot} src={t.avatarUrl} size={36} />
      <div className="min-w-0 pt-0.5">
        <p className="flex items-center gap-1.5 text-[14px] font-semibold">
          {t.bot} <span className="rounded bg-accent px-1 py-px font-mono text-[9.5px] leading-none font-bold tracking-wide text-accent-ink">BOT</span>
        </p>
        {t.failed ? (
          <p className="text-[14px] text-ink-muted italic">{t.failed}</p>
        ) : (
          <p className="flex items-center gap-1.5 text-[14px] text-ink-muted">
            is thinking
            <span className="inline-flex gap-1" aria-hidden>
              {[0, 1, 2].map((i) => (
                <span key={i} className="size-1.5 animate-pulse rounded-full bg-ink-muted" style={{ animationDelay: `${i * 180}ms` }} />
              ))}
            </span>
          </p>
        )}
      </div>
    </div>
  );
}
