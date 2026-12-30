"use client";

import { ChatNote } from "@/components/domain/chat/ChatNote";
import { JumpToPresent } from "@/components/domain/chat/JumpToPresent";
import { ComposerNote } from "@/components/domain/chat/ComposerNote";
import { SharedPostCard } from "@/components/domain/chat/SharedPost";
import { sharedPostIn, wordsWithPost } from "@/lib/post-link";
import { clipKeepingEmoji, expandEmoji, shortenEmoji } from "@/lib/emoji-tokens";
import { Embeds } from "@/components/domain/chat/Embeds";
import { useConfirm } from "@/components/providers/ConfirmProvider";
import { SelectBar, SelectTick } from "@/components/domain/chat/SelectBar";
import { HeaderIcons } from "@/components/layout/HeaderIcons";
import { isDataSaver } from "@/lib/data-saver";
import { ProfileTrigger } from "@/components/providers/ProfileCardProvider";
import { useRealtime } from "@/components/providers/RealtimeProvider";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { errorMessage, isApiError } from "@/app/ApiCore";
import { MessageService } from "@/app/services/MessageService";
import { SafetyService } from "@/app/services/SafetyService";
import { OverflowMenu } from "@/components/domain/OverflowMenu";
import { ConversationInfo } from "@/components/domain/messages/ConversationInfo";
import { SlideOver } from "@/components/ui/SlideOver";
import { ReportDialog } from "@/components/domain/ReportDialog";
import { useAuth } from "@/components/providers/AuthProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { Avatar } from "@/components/ui/Avatar";
import { Dropdown } from "@/components/ui/Dropdown";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { ConversationSkeleton } from "@/components/ui/Skeleton";
import { EmojiPicker } from "@/components/domain/chat/EmojiPicker";
import { EmptyChatCard } from "@/components/domain/chat/EmptyChatCard";
import { useChatBackground } from "@/lib/chatBackground";
import { ChatBackdrop } from "@/components/ui/ChatBgLayer";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { cx } from "@/components/ui/cx";
import { LIMITS } from "@/lib/constants";
import { formatClock, formatDayLocal } from "@/lib/format";
import { AttachmentStrip } from "@/components/domain/chat/AttachmentStrip";
import { ChatImages } from "@/components/domain/chat/ChatImages";
import { ReplyingTo, ReplyQuote } from "@/components/domain/chat/ReplyQuote";
import { useAttachments } from "@/lib/hooks/useAttachments";
import { CHAT_FILE_EXTS } from "@/lib/uploads";
import { chatFileInfo, isChatFile, isChatVideo, isChatVoice } from "@/lib/media-size";
import { MicOrSend, useVoiceRecorder, VoiceRecordBar } from "@/components/domain/chat/VoiceNote";
import { mutateApi, recallApi, rememberApi, useApi } from "@/lib/hooks/useApi";
import { PollCard, PollComposer } from "@/components/domain/chat/Polls";
import { ChatBody } from "@/components/domain/chat/Message";
import { activeMention } from "@/lib/mentions";
import { EditedTag, MessageEditor } from "@/components/domain/chat/MessageEditor";
import { ChatGroupInfo } from "@/components/domain/messages/ChatGroup";
import { FormatButton } from "@/components/ui/FormatButton";
import { Formatted } from "@/components/ui/Formatted";
import { ConfirmModal } from "@/components/domain/space/parts";
import { AttachedSticker, StickerPicker, StickerView, ReactButton, ReactionBar, type StickerChoice } from "@/components/domain/chat/Reactions";
import { MessageSheet, PressRow } from "@/components/domain/chat/MessageSheet";
import { useStickers } from "@/lib/hooks/useStickers";
import { applyReaction, type ReactionKind } from "@/lib/reactions";
import type { ConversationDetailDTO, ConversationDTO, MessageDTO, ReactionDTO } from "@/lib/types";
import { sendReaction } from "@/lib/reactQueue";
import { UserName } from "@/components/ui/UserName";
import { TypingLine } from "@/components/domain/chat/TypingLine";
import { useTyping } from "@/lib/hooks/useTyping";
import { RequestActions, useAfterRequest } from "@/components/domain/messages/RequestActions";
import { EmojiText } from "@/components/ui/CustomEmoji";
import { isEmojiOnly } from "@/lib/emoji-tokens";
import { shiftHeld } from "@/lib/shiftKey";
import { ChatSearchBar } from "@/components/domain/chat/ChatSearch";
import { ShopInboxService } from "@/app/services/ShopInboxService";
import { ChatOrders, MakeOrder, OrdersApi } from "@/components/domain/money/ShopOrders";
import { SHOP_ORDER_RECEIVED } from "@/lib/shop";

type Local = MessageDTO & { pending?: boolean; failed?: boolean };
type Snapshot = { detail: ConversationDetailDTO; messages: Local[]; hasMore: boolean };

function merge(prev: Local[], incoming: MessageDTO[]): Local[] {
  const map = new Map<string, Local>();
  for (const m of prev) map.set(m.id, m);
  for (const m of incoming) map.set(m.id, m);
  return [...map.values()].sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
}

export default function ConversationPage() {
  const { id } = useParams<{ id: string }>();
  const { user, status, requireAuth, refresh } = useAuth();
  const toast = useToast();
  /** mute this chat for yourself (8 hours, a week, always), or unmute it (null) */
  const mute = async (span: "8h" | "week" | "always" | null) => {
    try {
      const r = (await MessageService.mute(id, span)).data;
      setDetail((d) => (d ? { ...d, conversation: { ...d.conversation, muted: r.muted, mutedUntil: r.mutedUntil } } : d));
      toast(r.muted ? "Muted. No notifications from this chat." : "Notifications are back on", "success");
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  };
  const authed = status === "authed";

  // the conversation as you last saw it paints at once; the server's copy merges in behind it
  const cacheKey = `dm:${id}`;
  const [initial] = useState(() => recallApi<Snapshot>(cacheKey));
  const [detail, setDetail] = useState<ConversationDetailDTO | null>(initial?.detail ?? null);
  const [messages, setMessages] = useState<Local[]>(initial?.messages ?? []);
  const [hasMore, setHasMore] = useState(initial?.hasMore ?? false);
  const [loading, setLoading] = useState(!initial);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [draft, setDraft] = useState("");
  // the shop chat's paying warning, once per chat (remembered on this device)
  const [shopWarned, setShopWarned] = useState(() => {
    try {
      return typeof window !== "undefined" && localStorage.getItem(`kq:shop-warned:${id}`) === "1";
    } catch {
      return false;
    }
  });
  const draftArea = useRef<HTMLTextAreaElement>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [reportMsg, setReportMsg] = useState<string | null>(null);
  const [reportUser, setReportUser] = useState(false);
  const [blockOpen, setBlockOpen] = useState(false);
  const [blockBusy, setBlockBusy] = useState(false);
  const [stickerOpen, setStickerOpen] = useState(false);
  const [sticker, setSticker] = useState<StickerChoice | null>(null);
  // "X is typing…" in this conversation
  const afterRequest = useAfterRequest(id);
  const typing = useTyping(detail?.canSend ? { kind: "dm", id } : null);
  // a group's members: who @ can tag (shared with the group info panel)
  const members = useApi(detail?.conversation.group ? () => MessageService.group(id) : null, [id, !!detail?.conversation.group], { key: `chat-group:${id}` });
  const [infoOpen, setInfoOpen] = useState(false);
  // the profile on the right (wide screens): shown unless they hid it, remembered (Dec 2026, the desktop polish)
  const [sidePanel, setSidePanel] = useState(true);
  const chatBg = useChatBackground();
  const [emojiOpen, setEmojiOpen] = useState(false);
  const insertEmoji = (t: string) => {
    const el = draftArea.current;
    const at = el?.selectionStart ?? draft.length;
    const end = el?.selectionEnd ?? at;
    const pad = at > 0 && !/\s$/.test(draft.slice(0, at)) ? " " : "";
    setDraft(draft.slice(0, at) + pad + shortenEmoji(t) + " " + draft.slice(end));
    setEmojiOpen(false);
    requestAnimationFrame(() => el?.focus());
  };
  useEffect(() => {
    try {
      if (localStorage.getItem("klique.dmPanel") === "off") setSidePanel(false);
    } catch {
      /* private window: shown */
    }
  }, []);
  const toggleSidePanel = () =>
    setSidePanel((on) => {
      try {
        localStorage.setItem("klique.dmPanel", on ? "off" : "on");
      } catch {
        /* not kept */
      }
      return !on;
    });
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleteMsg, setDeleteMsg] = useState<Local | null>(null);
  // Select mode (like WhatsApp): your messages ticked for deleting together; null when not selecting
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const [deletingMany, setDeletingMany] = useState(false);
  const ask = useConfirm();
  const togglePick = (mid: string) => setPicked((p) => { const n = new Set(p ?? []); if (n.has(mid)) n.delete(mid); else n.add(mid); return n; });
  const [replyTo, setReplyTo] = useState<Local | null>(null);
  // group chats: a poll being made, which pinned message the bar shows, and @ suggestions while typing
  const [polling, setPolling] = useState(false);
  const [pinAt, setPinAt] = useState(0);
  const [mention, setMention] = useState<{ start: number; query: string } | null>(null);
  const [mentionAt, setMentionAt] = useState(0);
  const attach = useAttachments();
  // voice notes (Dec 2026): the mic while the box is empty, the recorder in the box's place while recording
  const voice = useVoiceRecorder({ notify: toast, send: (url) => sendVoice(url) });
  const fileInput = useRef<HTMLInputElement>(null);
  // a file (a PDF, a sheet, a zip…), sent on its own
  const docInput = useRef<HTMLInputElement>(null);
  const videoInput = useRef<HTMLInputElement>(null);
  const stickers = useStickers();
  /** "Save sticker" for a sticker someone sent (stickers come from GIPHY: a picture can't be turned into one) */
  const saveItem = (m: Local) => {
    const url = m.stickerUrl ?? null;
    return url ? [{ label: "Save sticker", icon: "sticker" as const, onSelect: () => void stickers.save(url).then((err) => toast(err ?? "Saved to your stickers.", err ? "error" : "success")) }] : [];
  };
  /** a message's actions: the ⋯ menu (mouse) and the press-and-hold sheet (touch) */
  const actionsFor = (m: Local) => [
    ...(detail?.canSend ? [{ label: "Reply", icon: "reply" as const, onSelect: () => setReplyTo(m) }] : []),
    ...(m.mine && !m.byOther && !(m.sticker || m.stickerUrl) ? [{ label: "Edit message", icon: "edit" as const, onSelect: () => setEditingId(m.id) }] : []),
    ...saveItem(m),
    ...(m.mine && !m.byOther ? [{ label: "Select", icon: "check" as const, onSelect: () => setPicked(new Set([m.id])) }] : []),
    // group chats: pin it at the top (whoever may edit the group)
    ...(detail?.conversation.group?.canEdit && !m.pending && !m.failed ? [{ label: detail.pins?.some((p) => p.id === m.id) ? "Unpin" : "Pin", icon: "pushpin" as const, onSelect: () => void pin(m.id, !detail.pins?.some((p) => p.id === m.id)) }] : []),
    // a group chat's owner may remove anyone's message (it shows as "Deleted by an admin")
    ...(!m.mine && detail?.conversation.group?.mine ? [{ label: "Delete message", icon: "trash" as const, danger: true, onSelect: () => (shiftHeld() ? deleteNow(m) : setDeleteMsg(m)) }] : []),
    ...(m.mine && !m.byOther ? [{ label: "Delete message", icon: "trash" as const, danger: true, onSelect: () => (shiftHeld() ? deleteNow(m) : setDeleteMsg(m)) }] : m.mine ? [] : [{ label: "Report message", icon: "flag" as const, danger: true, onSelect: () => setReportMsg(m.id) }]),
  ];
  const [sheetFor, setSheetFor] = useState<Local | null>(null);
  async function pin(messageId: string, on: boolean) {
    try {
      const res = await MessageService.pin(id, messageId, on);
      setDetail((d) => (d ? { ...d, pins: res.data.pins } : d));
      setPinAt(0);
      toast(on ? "Pinned" : "Unpinned", "success");
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  }
  /** gone at once; the server is told behind (put back with a note if that fails) */
  const deleteNow = (before: Local) => {
    setMessages((prev) => prev.map((x) => (x.id === before.id ? { ...x, body: "", sticker: null, stickerUrl: null, images: [], replyTo: null, deleted: true, ...(before.mine ? {} : { deletedByAdmin: true }) } : x)));
    void MessageService.remove(id, before.id).catch((e) => {
      setMessages((prev) => prev.map((x) => (x.id === before.id ? before : x)));
      toast(errorMessage(e), "error");
    });
  };

  /** Select mode's Delete: the ticked messages go at once; any the server keeps come back with a note */
  const deletePicked = async () => {
    const ids = [...(picked ?? [])];
    if (!ids.length) return;
    if (!(await ask({ title: ids.length === 1 ? "Delete this message?" : `Delete ${ids.length} messages?`, body: "They're removed for everyone in this chat.", confirmLabel: "Delete" }))) return;
    const before = messages;
    // only messages the server has (one still sending has no id there yet: sent along, it failed the whole batch)
    const real = ids.filter((x) => /^[a-f0-9]{24}$/i.test(x));
    const want = new Set(real);
    setDeletingMany(true);
    setMessages((prev) => prev.map((x) => (want.has(x.id) ? { ...x, body: "", sticker: null, stickerUrl: null, images: [], replyTo: null, deleted: true } : x)));
    const gone = new Set<string>();
    let error: string | null = null;
    // in batches of up to 100 (the server's limit), each on its own: a batch that fails doesn't undo the others
    for (let i = 0; i < real.length; i += 100) {
      try {
        for (const x of (await MessageService.removeMany(id, real.slice(i, i + 100))).data.deleted) gone.add(x);
      } catch (e) {
        error = errorMessage(e);
      }
    }
    const kept = ids.filter((x) => !gone.has(x));
    // the ones that didn't go come back, and stay ticked
    if (kept.length) {
      const back = new Set(kept);
      setMessages((prev) => prev.map((x) => (back.has(x.id) ? (before.find((b) => b.id === x.id) ?? x) : x)));
      toast(error && !gone.size ? error : `Deleted ${gone.size} · ${kept.length} couldn't be deleted. They're still ticked.`, "error");
    }
    setPicked(kept.length ? new Set(kept) : null);
    setDeletingMany(false);
  };

  const jump = (mid: string) => {
    const el = document.getElementById(`msg-${mid}`);
    if (!el) return toast("That message is further back. Load earlier messages to find it.");
    el.scrollIntoView({ block: "center", behavior: "smooth" });
    el.classList.add("bg-accent/15");
    setTimeout(() => el.classList.remove("bg-accent/15"), 1400);
  };

  // search inside this chat (Dec 2026): a match further back loads the older pages first, then it's shown
  const [finding, setFinding] = useState(false);
  // the shop's quick replies: the buyer message they were used on (they come back when the buyer writes again)
  const [quickUsed, setQuickUsed] = useState<string | null>(null);
  // the shop's side: making an order from this chat (Dec 2026)
  const [makingOrder, setMakingOrder] = useState(false);
  // the Orders pop-up (the button at the top, both sides)
  const [ordersOpen, setOrdersOpen] = useState(false);
  const [receiving, setReceiving] = useState(false);
  const findMessage = async (mid: string) => {
    if (document.getElementById(`msg-${mid}`)) return jump(mid);
    let oldest = messages.find((m) => !m.pending && !m.failed)?.id;
    let more = hasMore;
    let got: MessageDTO[] = [];
    try {
      for (let i = 0; i < 30 && more && oldest; i++) {
        const r = await MessageService.open(id, oldest);
        got = [...r.data.messages, ...got];
        more = r.data.hasMore;
        oldest = r.data.messages[0]?.id;
        if (r.data.messages.some((m) => m.id === mid)) break;
      }
    } catch (e) {
      toast(errorMessage(e), "error");
    }
    if (got.length) {
      setMessages((prev) => merge(prev, got));
      setHasMore(more);
    }
    setTimeout(() => jump(mid), 200);
  };

  // ?m=<message id> (from message search): jump to it once it's on screen
  const sp = useSearchParams();
  const focusId = sp.get("m");
  // from a product's Buy (Dec 2026): "I'm interested in …" waits in the box (only an empty box: their own words
  // stay), and the product goes with the next message they send; ✕ takes it off
  const buyItem = sp.get("buyItem");
  const [product, setProduct] = useState<{ id: string; name: string } | null>(buyItem ? { id: buyItem, name: sp.get("buyName") ?? "This product" } : null);
  const buyName = sp.get("buyName");
  // a later Buy while this chat stays open (another product): its tag replaces the old one
  useEffect(() => {
    if (buyItem) setProduct({ id: buyItem, name: buyName ?? "This product" });
  }, [buyItem, buyName]);
  const buyText = sp.get("buyText");
  const filledWith = useRef<string | null>(null);
  useEffect(() => {
    if (!buyText || !detail?.canSend || filledWith.current === buyText) return;
    filledWith.current = buyText;
    // an empty box, or one still holding an earlier unsent Buy line (asked about A, came back for B)
    setDraft((d) => (!d || d.startsWith("Hi, I'm interested in “") ? buyText : d));
  }, [buyText, detail?.canSend]);
  const jumped = useRef<string | null>(null);
  useEffect(() => {
    if (!focusId || jumped.current === focusId || !messages.some((x) => x.id === focusId)) return;
    jumped.current = focusId;
    const t = setTimeout(() => jump(focusId), 250);
    return () => clearTimeout(t);
  });

  const bottomRef = useRef<HTMLDivElement>(null);
  // about a screen up from the newest: offer the way back down ("Jump to present", as in rooms)
  const [away, setAway] = useState(false);
  const onScrollList = (e: React.UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    // it comes a screen up and only goes again under half a screen, so it never flickers at the edge
    const up = el.scrollHeight - el.scrollTop - el.clientHeight > (away ? el.clientHeight / 2 : el.clientHeight);
    if (up !== away) setAway(up);
  };
  const lastKey = useRef<string | null>(null);
  const tmp = useRef(0);
  const touched = useRef(new Map<string, number>());
  const clock = useRef(0); // ticks on every local reaction change; a poll that began before a tick must not overwrite it

  /** this chat is read now: clear its count in the conversation list (true when there was one) */
  const seenHere = useCallback(() => {
    let had = false;
    mutateApi<ConversationDTO[] | null>("dm-inbox", (list) => (list ? list.map((c) => (c.id === id && c.unreadCount > 0 ? ((had = true), { ...c, unreadCount: 0 }) : c)) : list));
    return had;
  }, [id]);

  const load = useCallback(async () => {
    try {
      const res = await MessageService.open(id);
      seenHere();
      setDetail(res.data);
      setMessages((prev) => merge(prev.filter((m) => m.pending || m.failed), res.data.messages));
      setHasMore((h) => h || res.data.hasMore);
      setLoadError(null);
      return true;
    } catch (e) {
      if (isApiError(e) && e.status === 404) setNotFound(true);
      else setLoadError(errorMessage(e));
      return false;
    }
  }, [id, seenHere]);

  // Initial load.
  useEffect(() => {
    if (!authed) return;
    let live = true;
    setNotFound(false);
    const cached = recallApi<Snapshot>(cacheKey);
    if (cached) {
      setDetail(cached.detail);
      setMessages(cached.messages);
      setHasMore(cached.hasMore);
      setLoading(false);
    } else {
      setLoading(true);
      setMessages([]);
      setHasMore(false);
    }
    void load().then((ok) => {
      if (!live) return;
      setLoading(false);
      if (ok) void refresh(); // server marked it read: refresh the unread badge
    });
    return () => {
      live = false;
    };
  }, [authed, load, refresh, cacheKey]);
  useEffect(() => {
    if (loading || !detail) return;
    const real = messages.filter((m) => !m.pending && !m.failed);
    rememberApi(cacheKey, { detail, messages: real.slice(-60), hasMore: hasMore || real.length > 60 });
  }, [loading, detail, messages, hasMore, cacheKey]);

  // New messages arrive as live pings; polling (8s, or 45s while the live connection is up) is the safety net. It merges, never replaces.
  const { connected, on } = useRealtime();
  useEffect(() => {
    if (!authed || notFound) return;
    const tick = async () => {
      if (document.visibilityState !== "visible") return;
      const startedAt = clock.current;
      try {
        const res = await MessageService.open(id);
        // opening it marks it read on the server: the list and the unread badge say so too
        if (seenHere()) void refresh();
        setDetail((d) => (d ? { ...d, conversation: res.data.conversation, canSend: res.data.canSend, cannotSendReason: res.data.cannotSendReason, waiting: res.data.waiting, pins: res.data.pins } : res.data));
        // keep reactions you changed after this poll began (it would show the old counts for a moment)
        setMessages((prev) => {
          const keep = new Map(prev.filter((m) => (touched.current.get(m.id) ?? 0) > startedAt).map((m) => [m.id, m.reactions]));
          return merge(prev, res.data.messages.map((m) => (keep.has(m.id) ? { ...m, reactions: keep.get(m.id)! } : m)));
        });
      } catch (e) {
        if (isApiError(e) && e.status === 404) setNotFound(true);
      }
    };
    const off = on((e) => {
      if (e.type === "resync" || (e.type === "dm" && e.conversationId === id)) void tick();
    });
    // data saver: without a live connection, check less often
    const t = setInterval(() => void tick(), connected ? 45_000 : isDataSaver() ? 20_000 : 8000);
    return () => {
      off();
      clearInterval(t);
    };
  }, [authed, id, notFound, connected, on]);

  // Scroll to bottom when the newest message changes (not when older ones load).
  const newest = messages.length ? messages[messages.length - 1].id : null;
  useEffect(() => {
    if (newest && newest !== lastKey.current) {
      bottomRef.current?.scrollIntoView({ block: "end", behavior: lastKey.current ? "smooth" : "auto" });
      lastKey.current = newest;
    }
  }, [newest]);

  async function loadEarlier() {
    const oldest = messages.find((m) => !m.pending && !m.failed);
    if (!oldest) return;
    setLoadingMore(true);
    try {
      const res = await MessageService.open(id, oldest.id);
      setMessages((prev) => merge(prev, res.data.messages));
      setHasMore(res.data.hasMore);
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setLoadingMore(false);
    }
  }

  async function react(m: Local, kind: ReactionKind) {
    const before = m.reactions;
    const optimistic = applyReaction(before, kind);
    touched.current.set(m.id, ++clock.current);
    setMessages((prev) => prev.map((x) => (x.id === m.id ? { ...x, reactions: optimistic } : x)));
    // one request at a time per message; the server's counts land when the last one answers
    const set = (reactions: ReactionDTO[]) => {
      touched.current.set(m.id, ++clock.current);
      setMessages((prev) => prev.map((x) => (x.id === m.id ? { ...x, reactions } : x)));
    };
    const err = await sendReaction(`dm:${m.id}`, before, async () => (await MessageService.react(id, m.id, kind)).data, set, set);
    if (err) toast(errorMessage(err), "error");
  }

  /** Returns an error message on failure; the editor stays open with the text intact. */
  async function saveEdit(m: Local, body: string): Promise<string | null> {
    try {
      const res = await MessageService.edit(id, m.id, body);
      setMessages((prev) => prev.map((x) => (x.id === m.id ? { ...x, body: res.data.body, editedAt: res.data.editedAt } : x)));
      setEditingId(null);
      return null;
    } catch (e) {
      return errorMessage(e);
    }
  }

  async function send(retry?: Local) {
    // a picked custom emoji shows as :name: in the box: it goes out as the emoji itself
    const body = (retry?.body ?? expandEmoji(draft)).trim();
    const images = retry?.images ?? attach.urls;
    const chosen: StickerChoice | null = retry ? (retry.sticker || retry.stickerUrl ? { sticker: retry.sticker ?? undefined, stickerUrl: retry.stickerUrl ?? undefined } : null) : sticker;
    if ((!body && !images.length && !chosen) || !user || attach.uploading) return;
    const reply = retry?.replyTo ?? (replyTo ? { id: replyTo.id, authorName: replyTo.mine ? "You" : detail?.conversation.other.displayName ?? "Them", snippet: clipKeepingEmoji(replyTo.body, 120) || (replyTo.sticker || replyTo.stickerUrl ? "Sticker" : replyTo.images.length ? (isChatVoice(replyTo.images[0]) ? "Voice note" : "Photo") : "Message"), deleted: false } : null);
    if (body.length > LIMITS.messageBody) {
      setSendError(`Messages can be up to ${LIMITS.messageBody} characters.`);
      return;
    }
    const tempId = retry?.id ?? `tmp-${++tmp.current}`;
    setSendError(null);
    if (!retry) {
      setDraft("");
      typing.stopped();
      attach.clear();
      setSticker(null);
      setReplyTo(null);
    }
    setMessages((prev) => merge(prev.filter((m) => m.id !== tempId), [{ id: tempId, conversationId: id, senderId: user.id, body, sticker: chosen?.sticker ?? null, stickerUrl: chosen?.stickerUrl ?? null, images, replyTo: reply, reactions: [], createdAt: new Date().toISOString(), mine: true, editedAt: null, deleted: false, pending: true } as Local]));
    try {
      const res = await MessageService.send(id, { body, images, replyToId: reply?.id, ...chosen, ...(product && !retry ? { shopItemId: product.id } : {}) });
      if (product && !retry) setProduct(null);
      setMessages((prev) => merge(prev.filter((m) => m.id !== tempId), [res.data]));
    } catch (e) {
      setMessages((prev) => prev.map((m) => (m.id === tempId ? { ...m, pending: false, failed: true } : m)));
      setSendError(errorMessage(e));
    }
  }

  /** a recorded voice note, uploaded: shown at once, like any message (a failed one offers Retry on its bubble) */
  async function sendVoice(url: string): Promise<boolean> {
    if (!user) return false;
    const reply = replyTo ? { id: replyTo.id, authorName: replyTo.mine ? "You" : detail?.conversation.other.displayName ?? "Them", snippet: clipKeepingEmoji(replyTo.body, 120) || (replyTo.sticker || replyTo.stickerUrl ? "Sticker" : replyTo.images.length ? (isChatVoice(replyTo.images[0]) ? "Voice note" : "Photo") : "Message"), deleted: false } : null;
    const tempId = `tmp-${++tmp.current}`;
    setSendError(null);
    setReplyTo(null);
    setMessages((prev) => merge(prev, [{ id: tempId, conversationId: id, senderId: user.id, body: "", sticker: null, stickerUrl: null, images: [url], replyTo: reply, reactions: [], createdAt: new Date().toISOString(), mine: true, editedAt: null, deleted: false, pending: true } as Local]));
    try {
      const res = await MessageService.send(id, { body: "", images: [url], replyToId: reply?.id });
      setMessages((prev) => merge(prev.filter((m) => m.id !== tempId), [res.data]));
    } catch (e) {
      setMessages((prev) => prev.map((m) => (m.id === tempId ? { ...m, pending: false, failed: true } : m)));
      setSendError(errorMessage(e));
    }
    return true;
  }

  async function toggleBlock() {
    if (!detail) return;
    const { other, blockedByMe } = detail.conversation;
    setBlockBusy(true);
    try {
      if (blockedByMe) await SafetyService.unblock(other.handle);
      else await SafetyService.block(other.handle);
      toast(blockedByMe ? `Unblocked @${other.handle}` : `Blocked @${other.handle}`, "success");
      setBlockOpen(false);
      await load();
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setBlockBusy(false);
    }
  }

  if (status === "loading") return <ConversationSkeleton panel={sidePanel} />;
  if (!authed) {
    return (
      <div className="p-6">
        <EmptyState icon="message" title="Sign in to read this conversation" action={<Button variant="primary" onClick={() => requireAuth()}>Sign in</Button>} />
      </div>
    );
  }
  if (notFound) {
    return (
      <div className="p-6">
        <EmptyState icon="message" title="Conversation not found" action={<Button href="/messages">Back to messages</Button>}>
          It may not exist, or it isn&apos;t one of yours.
        </EmptyState>
      </div>
    );
  }
  if (loading) return <ConversationSkeleton panel={sidePanel} />;
  if (loadError && !detail) return <div className="p-6"><ErrorState message={loadError} onRetry={() => void load()} /></div>;
  if (!detail) return null;

  const { other, blockedByMe, group: chatGroup } = detail.conversation;
  // a chat with a shop (Dec 2026): the buyer sees the shop; the shop's people see the buyer and answer as the shop
  const shopChat = detail.conversation.shop ?? null;
  const shopSide = shopChat?.side === "shop";
  // its orders still going (the Orders button's number), and the one on its way the buyer is asked about
  // (from the server, whatever page of the pop-up is loaded; Dec 2026)
  const openOrders = { length: detail.ordersOpen ?? (detail.orders ?? []).filter((o) => o.stage === "new" || o.stage === "packed" || o.stage === "sent").length };
  const arriving = !shopSide ? (detail.orderArriving !== undefined ? (detail.orderArriving ?? undefined) : (detail.orders ?? []).find((o) => o.canConfirm)) : undefined;
  const shopBuyer = shopChat?.side === "buyer";
  // quick replies answer the buyer's last message: shown while the newest message is theirs
  const lastShown = shopSide ? [...messages].reverse().find((m) => !m.deleted && !m.failed) : undefined;
  const quickFor = lastShown && !lastShown.mine ? lastShown.id : null;
  const shopAct = async (what: "done" | "block") => {
    if (!shopChat) return;
    try {
      if (what === "done") await ShopInboxService.done(shopChat.slug, id, !shopChat.done);
      else await ShopInboxService.block(shopChat.slug, other.id, !shopChat.blocked);
      toast(what === "done" ? (shopChat.done ? "Opened again" : "Marked as done") : shopChat.blocked ? "Unblocked from the shop" : "Blocked from the shop. They can't message it now.", "success");
      void load();
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  };
  let lastDay = "";
  const pins = detail.pins ?? [];
  const shownPin = pins.length ? pins[Math.min(pinAt, pins.length - 1)] : null;
  const q = mention?.query.toLowerCase() ?? "";
  const tagOptions = chatGroup && mention ? (members.data?.members ?? []).filter((x) => !x.me && (x.user.handle.toLowerCase().startsWith(q) || x.user.displayName.toLowerCase().includes(q))).slice(0, 8) : [];
  const pickTag = (handle: string) => {
    const el = draftArea.current;
    if (!mention || !el) return;
    const caret = el.selectionStart ?? draft.length;
    const next = `${draft.slice(0, mention.start)}@${handle} ${draft.slice(caret)}`;
    const pos = mention.start + handle.length + 2;
    setDraft(next);
    setMention(null);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(pos, pos);
    });
  };

  return (
    <div className="flex min-h-0 flex-1">
      <section className="flex min-w-0 flex-1 flex-col" aria-label={`Conversation with ${other.displayName}`}>
      <header className="flex min-h-14 items-center gap-3 border-b border-line px-3 sm:px-5">
        <Link href="/messages" aria-label="Back to messages" className="inline-flex size-9 items-center justify-center rounded-full text-ink-muted hover:bg-raised hover:text-ink lg:hidden">
          <Icon name="arrow-left" size={18} />
        </Link>
        {chatGroup ? (
          <button type="button" onClick={() => setInfoOpen(true)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
            {other.avatarUrl ? <Avatar name={other.displayName} src={other.avatarUrl} size={40} /> : <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-raised text-ink-muted"><Icon name="users" size={18} /></span>}
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold">{other.displayName}</span>
              <span className="block truncate text-[12px] text-ink-muted">{chatGroup.memberCount} people</span>
            </span>
          </button>
        ) : shopBuyer && shopChat ? (
          <Link href={`/communities/${shopChat.slug}/shop`} className="flex min-w-0 flex-1 items-center gap-3 text-left">
            <Avatar name={shopChat.name} src={shopChat.avatarUrl} size={40} />
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold">{shopChat.name}</span>
              <span className="block truncate text-[12px] text-ink-muted">{shopChat.closed ? "Shop closed" : "Shop · visit the shop"}</span>
            </span>
          </Link>
        ) : (
        <ProfileTrigger handle={other.handle} className="flex min-w-0 flex-1 items-center gap-3 text-left">
          <Avatar name={other.displayName} src={other.avatarUrl} frame={other.avatarFrame} size={40} />
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold"><UserName name={other.displayName} effect={other.nameEffect} /></span>
            <span className="block truncate font-mono text-[12px] text-ink-muted">{shopSide && shopChat ? `Shop chat · ${shopChat.name}` : `@${other.handle}`}</span>
          </span>
        </ProfileTrigger>
        )}
        {/* a shop chat's orders (Dec 2026, Jonah): up here for both sides, never cards in the chat. The number is how
            many are still going; the shop with none makes one straight away */}
        {shopChat && (shopSide ? detail.canSend : !!detail.orders?.length) ? (
          <button type="button" onClick={() => (detail.orders?.length || !shopSide ? setOrdersOpen(true) : setMakingOrder(true))} aria-label={openOrders.length ? `Orders, ${openOrders.length} going` : shopSide && !detail.orders?.length ? "Make an order" : "Orders"} className="relative inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border-[1.5px] border-ink px-3 text-[13px] font-extrabold hover:bg-raised">
            <Icon name="bag" size={15} /> {shopSide ? "Order" : "Orders"}
            {openOrders.length ? <span className="absolute -top-1.5 -right-1.5 grid min-w-5 place-items-center rounded-full bg-ink px-1 text-[11px] font-bold text-canvas ring-2 ring-canvas">{openOrders.length}</span> : null}
          </button>
        ) : null}
        {ordersOpen && shopChat ? <ChatOrders conversationId={id} more={!!detail.ordersMore} orders={detail.orders ?? []} side={shopSide ? "shop" : "buyer"} onClose={() => setOrdersOpen(false)} onChanged={() => void load()} onNew={shopSide && detail.canSend ? () => (setOrdersOpen(false), setMakingOrder(true)) : undefined} /> : null}
        <button type="button" onClick={() => setFinding((f) => !f)} aria-pressed={finding} aria-label="Search this chat" title="Search this chat" className={cx("inline-flex size-9 items-center justify-center rounded-full hover:bg-raised", finding ? "bg-raised text-ink" : "text-ink-muted")}>
          <Icon name="search" size={17} />
        </button>
        <OverflowMenu
          label="Conversation options"
          items={[
            // mute it for yourself, like the app: 8 hours, a week, always (no notifications; unread still counts)
            ...(detail?.conversation.muted
              ? [{ label: "Unmute", icon: "bell" as const, onSelect: () => void mute(null) }]
              : [
                  { label: "Mute for 8 hours", icon: "bell" as const, onSelect: () => void mute("8h") },
                  { label: "Mute for a week", icon: "bell" as const, onSelect: () => void mute("week") },
                  { label: "Mute always", icon: "bell" as const, onSelect: () => void mute("always") },
                ]),
            ...(shopSide && shopChat
              ? [
                  // the shop's side (Dec 2026): done, block from the shop (not the community), report to Klique
                  { label: shopChat.done ? "Open again" : "Mark as done", icon: "check" as const, onSelect: () => void shopAct("done") },
                  { label: shopChat.blocked ? "Unblock from the shop" : "Block from the shop", icon: "ban" as const, danger: !shopChat.blocked, onSelect: () => void shopAct("block") },
                  { label: "Report", icon: "flag" as const, danger: true, onSelect: () => setReportUser(true) },
                ]
              : shopBuyer
                ? []
                : !chatGroup
              ? [
                  { label: blockedByMe ? "Unblock" : "Block", icon: "ban" as const, danger: !blockedByMe, onSelect: () => setBlockOpen(true) },
                  { label: "Report user", icon: "flag" as const, danger: true, onSelect: () => setReportUser(true) },
                ]
              : []),
          ]}
        />
        <button type="button" onClick={() => setInfoOpen(true)} aria-label={chatGroup ? "About this group" : "About this person"} className={cx("size-9 items-center justify-center rounded-full text-ink hover:bg-raised xl:hidden", shopBuyer ? "hidden" : "inline-flex")}>
          <Icon name="info" size={19} />
        </button>
        <button type="button" onClick={toggleSidePanel} aria-pressed={sidePanel} aria-label={sidePanel ? "Hide the profile" : "Show the profile"} title={sidePanel ? "Hide the profile" : "Show the profile"} className={cx("hidden size-9 items-center justify-center rounded-full hover:bg-raised", !shopBuyer && "xl:inline-flex", sidePanel ? "bg-raised text-ink" : "text-ink-muted")}>
          <Icon name={chatGroup ? "users" : "user"} size={18} />
        </button>
        <HeaderIcons className="ml-auto" />
      </header>
      {/* the buyer, once the shop has sent an order: fixed at the top until they confirm it arrived (Dec 2026, Jonah) */}
      {arriving ? (
        <div className="flex items-center gap-3 border-b border-line bg-raised px-4 py-2.5 sm:px-5">
          <Icon name="bag" size={17} className="shrink-0" />
          <p className="min-w-0 flex-1 text-[14px] leading-snug"><span className="font-bold">Order #{arriving.number} is on its way.</span> <span className="text-ink-muted">Did it arrive?</span></p>
          <Button size="sm" variant="primary" loading={receiving} onClick={() => { setReceiving(true); void OrdersApi.confirm(arriving.id).then(() => load(), (e) => toast(errorMessage(e), "error")).finally(() => setReceiving(false)); }}>{SHOP_ORDER_RECEIVED}</Button>
        </div>
      ) : null}

      {finding ? <ChatSearchBar conversationId={id} onGo={findMessage} onClose={() => setFinding(false)} /> : null}
      {/* pinned messages: the newest shows; click jumps to it and moves on to the next */}
      {shownPin && (
        <div className="flex items-center gap-2 border-b border-line bg-surface px-3 sm:px-5">
          <button type="button" onClick={() => { jump(shownPin.id); setPinAt((i) => (i + 1) % pins.length); }} className="flex min-h-12 min-w-0 flex-1 items-center gap-3 text-left">
            <span className="flex shrink-0 flex-col gap-0.5" aria-hidden="true">
              {pins.map((p, i) => <span key={p.id} className={cx("h-2.5 w-[3px] rounded-full", i === Math.min(pinAt, pins.length - 1) ? "bg-ink" : "bg-line")} />)}
            </span>
            <Icon name="pushpin" size={15} className="shrink-0 text-ink-muted" />
            <span className="min-w-0">
              <span className="block text-[12px] font-semibold text-ink-muted">{pins.length > 1 ? `Pinned message ${Math.min(pinAt, pins.length - 1) + 1} of ${pins.length}` : "Pinned message"}</span>
              <span className="block truncate text-sm"><span className="font-semibold">{shownPin.sender}:</span> {shownPin.text}</span>
            </span>
          </button>
          {chatGroup?.canEdit && (
            <button type="button" onClick={() => void pin(shownPin.id, false)} aria-label="Unpin" title="Unpin" className="inline-flex size-8 shrink-0 items-center justify-center rounded-full text-ink-muted hover:bg-raised hover:text-ink">
              <Icon name="x" size={15} />
            </button>
          )}
        </div>
      )}
      {picked && <SelectBar count={picked.size} busy={deletingMany} onCancel={() => setPicked(null)} onDelete={() => void deletePicked()} />}
      {/* your chat background (Settings → Chat background, this browser only) */}
      <div className="relative flex min-h-0 flex-1 flex-col">
      {chatBg ? <ChatBackdrop bg={chatBg} /> : null}
      <div onScroll={onScrollList} className="kq-calm relative min-h-0 flex-1 space-y-1.5 overflow-y-auto px-4 py-5 sm:px-6 [&>*]:[overflow-anchor:none]" aria-live="polite">
        {hasMore && (
          <div className="mb-3 flex justify-center">
            <Button size="sm" onClick={() => void loadEarlier()} loading={loadingMore}>
              Load earlier
            </Button>
          </div>
        )}
        {/* nothing yet: the small card with a 👋 (it goes in the box, ready to send) */}
        {messages.length === 0 && <EmptyChatCard text={`Say hi to ${other.displayName.split(" ")[0]} to start the conversation.`} onWave={detail.canSend ? () => (setDraft("👋"), requestAnimationFrame(() => draftArea.current?.focus())) : undefined} />}
        {/* a chat about a shop product (Dec 2026): one plain line about paying, once per chat */}
        {/* the buyer only (Dec 2026): whoever asked about the product, never the shop */}
        {messages.some((m) => m.fromShop && m.mine) && !shopSide && !shopWarned ? (
          <div className="mx-auto mb-3 flex max-w-md items-start gap-2 rounded-[16px] bg-raised px-3.5 py-2.5 text-[13px] text-ink-muted">
            <Icon name="info" size={15} className="mt-0.5 shrink-0" />
            <span className="flex-1">Never pay before you&apos;ve agreed on delivery. Klique doesn&apos;t hold your money.</span>
            <button type="button" aria-label="Got it" onClick={() => { try { localStorage.setItem(`kq:shop-warned:${id}`, "1"); } catch {} setShopWarned(true); }} className="font-semibold text-ink">Got it</button>
          </div>
        ) : null}
        {messages.map((m, i) => {
          const day = formatDayLocal(m.createdAt);
          const showDay = day !== lastDay;
          lastDay = day;
          // a run from one person (design C "Bubbles", Dec 2026): their name over the first, their face by the last (groups)
          const who = (x?: (typeof messages)[number]) => (x ? (x.mine ? "me" : (x.sender?.id ?? "them")) : null);
          const near = (a?: (typeof messages)[number], b?: (typeof messages)[number]) => !!a && !!b && who(a) === who(b) && formatDayLocal(a.createdAt) === formatDayLocal(b.createdAt) && Math.abs(+new Date(a.createdAt) - +new Date(b.createdAt)) < 5 * 60_000;
          const first = !near(messages[i - 1], m);
          const tail = !near(m, messages[i + 1]);
          return (
            <div key={m.id} className="kq-live">
              {showDay && (chatBg ? <p className="my-4 flex justify-center"><span className="rounded-full bg-black/55 px-3 py-0.5 text-[12px] font-semibold text-white">{day}</span></p> : <p className="eyebrow my-4 text-center">{day}</p>)}
              <PressRow
                onLong={() => !picked && !m.pending && !m.failed && !m.deleted && editingId !== m.id && setSheetFor(m)}
                // selecting: a tap ticks or unticks your message (and nothing else happens)
                onClickCapture={picked ? (e: React.MouseEvent) => { e.preventDefault(); e.stopPropagation(); if (m.mine && !m.deleted && !m.pending) togglePick(m.id); } : undefined}
                className={cx("group flex gap-1.5", chatGroup && !m.mine ? "items-start" : "items-end", m.mine ? "flex-row-reverse" : "flex-row", first ? "mt-2.5" : "mt-0.5", picked && "cursor-pointer rounded-xl px-1", picked?.has(m.id) && "bg-accent/10", picked && (!m.mine || m.deleted) && "opacity-50")}
              >
                {picked && m.mine && !m.deleted && !m.pending && <SelectTick on={picked.has(m.id)} className="mb-2" />}
                {/* a group: the person's face at the top of their run, beside their name (a one-to-one needs no faces) */}
                {chatGroup && !m.mine ? <div className="w-[30px] shrink-0">{first && m.sender ? <ProfileTrigger handle={m.sender.handle} aria-label={`${m.sender.displayName}'s profile`}><Avatar name={m.sender.displayName} src={m.sender.avatarUrl} size={30} /></ProfileTrigger> : null}</div> : null}
                <div className={cx("flex min-w-0 max-w-[min(460px,78%)] flex-col", m.mine ? "items-end" : "items-start")}>
                  {chatGroup && !m.mine && m.sender && first && <ProfileTrigger handle={m.sender.handle} className="mb-1 px-1 text-left text-[13px] font-semibold text-ink-muted hover:underline">{m.sender.displayName}</ProfileTrigger>}
                  {/* a shop chat: "Auto-reply" on the shop's own messages; for the shop's people, which of them replied */}
                  {shopChat && !m.deleted && (m.auto || (shopSide && m.shopBy && (first || messages[i - 1]?.shopBy !== m.shopBy))) ? <span className="mb-1 px-1 text-[12px] font-semibold text-ink-muted">{m.auto ? (m.auto === "thanks" ? "Thank-you from the shop" : m.auto === "away" ? "Away message" : "Auto-reply") : `${m.shopBy === user?.displayName ? "You" : m.shopBy} replied`}</span> : null}
                  {/* an order's card (Dec 2026), as the order is now: both sides see its stage */}
                  {m.deleted ? (
                    <div className="rounded-2xl border border-dashed border-line px-3.5 py-2 text-sm text-ink-muted italic">{m.deletedByAdmin ? "Deleted by an admin" : m.mine ? "You deleted this message" : "This message was deleted"}</div>
                  ) : m.pollId ? (
                    <div id={`msg-${m.id}`} className="w-[min(24rem,80vw)]">
                      <PollCard id={m.pollId} />
                    </div>
                  ) : editingId === m.id ? (
                    <MessageEditor className="w-[min(32rem,80vw)]" initial={m.body} onCancel={() => setEditingId(null)} onSave={(body) => saveEdit(m, body)} />
                  ) : postLinkOf(m.body) && !wordsWithPost(m.body, postLinkOf(m.body)!) && !m.replyTo && !m.images?.length && !m.sticker && !m.stickerUrl ? (
                    // a shared Klique post on its own: its card, no bubble, the time beside it (Dec 2026)
                    <div id={`msg-${m.id}`} className={cx("flex items-end gap-1.5", m.mine && "flex-row-reverse", m.pending && "opacity-60")}>
                      <SharedPostCard link={postLinkOf(m.body)!} given={m.sharedPost} />
                      <BareTime m={m} onResend={() => void send(m)} />
                    </div>
                  ) : (m.sticker || m.stickerUrl) && !m.body && !m.images?.length ? (
                    // a sticker on its own, no bubble: lined up with the bubbles' edge, its time tucked beside it (WhatsApp-style)
                    <div id={`msg-${m.id}`} className={cx("flex items-end gap-1.5", m.mine && "flex-row-reverse")}>
                      {/* sending: the sticker shows at once, dimmed, then solid once it's sent */}
                      <span className={cx("transition-opacity", m.pending && "opacity-45")}><StickerView id={m.sticker} url={m.stickerUrl} size={84} /></span>
                      <BareTime m={m} onResend={() => void send(m)} />
                    </div>
                  ) : !m.replyTo && !m.images?.length && !m.mentions?.length && m.body && isEmojiOnly(m.body) ? (
                    // only emoji: big, no bubble (like WhatsApp and Discord), the time tucked beside it
                    <div id={`msg-${m.id}`} className={cx("flex items-end gap-1.5", m.mine && "flex-row-reverse")}>
                      <span className={cx("inline-block text-[3.25rem] leading-[1.1] transition-opacity", m.pending && "opacity-45")}>
                        <EmojiText text={m.body} jumbo />
                      </span>
                      <BareTime m={m} onResend={() => void send(m)} />
                    </div>
                  ) : (
                    <>
                    {/* a shared post with words: the card, then the words in their bubble */}
                    {postLinkOf(m.body) ? <SharedPostCard link={postLinkOf(m.body)!} given={m.sharedPost} className="mb-1" /> : null}
                    {(m.sticker || m.stickerUrl) && (
                      <div className={cx("mb-1 px-1")}>
                        <span className={cx("transition-opacity", m.pending && "opacity-45")}><StickerView id={m.sticker} url={m.stickerUrl} size={84} /></span>
                      </div>
                    )}
                    <div id={`msg-${m.id}`} className={cx("rounded-[20px] px-3.5 py-2 text-[15px] break-words whitespace-pre-wrap transition-colors", m.mine ? "bg-accent text-accent-ink" : m.mentions?.some((x) => x.id === user?.id) ? "bg-accent/15 text-ink ring-1 ring-accent/50" : "bg-raised text-ink", tail && (m.mine ? "rounded-br-md" : "rounded-bl-md"))}>
                      {m.replyTo && <ReplyQuote boxed onAccent={m.mine} reply={m.replyTo} onJump={jump} />}
                      {/* links (bare ones too) and @tags in every message, not only ones that tag someone (Dec 2026) */}
                      <ChatBody text={bodyWords(m.body)} mentions={m.mentions ?? []} meId={user?.id ?? null} onAccent={m.mine} />
                      {!m.body && !m.images?.length && <span className="italic opacity-70">Sticker unavailable</span>}
                      <ChatImages images={m.images ?? []} mine={m.mine} onAccent={m.mine} nextVoice={messages[i + 1] && !messages[i + 1].deleted && messages[i + 1].images?.length === 1 && isChatVoice(messages[i + 1].images[0]) ? messages[i + 1].images[0] : null} className={m.body ? "mt-1.5" : ""} />
                      <span className={cx("mt-0.5 flex items-baseline justify-end gap-1.5 font-mono text-[12px]", m.mine ? "text-accent-ink/70" : "text-ink-muted")}>
                        {m.editedAt && <EditedTag at={m.editedAt} />}
                        {/* "Not sent" itself resends too (Dec 2026), not only the Resend beside the bubble */}
                        {m.failed ? <button type="button" onClick={() => void send(m)} className="cursor-pointer font-sans font-semibold text-danger underline-offset-2 hover:underline">Not sent · Tap to resend</button> : formatClock(m.createdAt)}
                        {m.pending && <Icon name="clock" size={11} aria-label="Sending" />}
                      </span>
                    </div>
                    {/* link previews under the bubble, saved with the message (no fetching, no jumping) */}
                    {!m.pending && !m.failed && m.body && <div className="w-full max-w-md"><Embeds body={m.body} embeds={m.embeds} pending={m.embedsPending} /></div>}
                    </>
                  )}
                  {!m.pending && !m.failed && !m.deleted && editingId !== m.id && <ReactionBar reactions={m.reactions ?? []} canReact={detail.canSend} onToggle={(k) => void react(m, k)} mine={m.mine} />}
                </div>
                {/* touch screens: press and hold the message instead (MessageSheet) */}
                {!m.pending && !m.failed && !m.deleted && editingId !== m.id && detail.canSend && <ReactButton onPick={(k) => void react(m, k)} align={m.mine ? "right" : "left"} className="opacity-0 transition group-hover:opacity-100 focus-within:opacity-100 [@media(pointer:coarse)]:hidden" />}
                {m.failed && (
                  <button type="button" onClick={() => void send(m)} className="text-xs font-medium text-danger underline underline-offset-2">
                    Resend
                  </button>
                )}
                {m.mine && !m.pending && !m.failed && !m.deleted && editingId !== m.id && (
                  <OverflowMenu label="Message options" className="opacity-0 transition group-hover:opacity-100 focus-within:opacity-100 [@media(pointer:coarse)]:hidden [&>button]:size-8 [&>button]:border-transparent [&>button]:bg-transparent" align="right" items={actionsFor(m)} />
                )}
                {!m.mine && !m.pending && !m.deleted && <OverflowMenu label="Message options" className="opacity-0 transition group-hover:opacity-100 focus-within:opacity-100 [@media(pointer:coarse)]:hidden [&>button]:size-8 [&>button]:border-transparent [&>button]:bg-transparent" align="left" items={actionsFor(m)} />}
              </PressRow>
            </div>
          );
        })}
        {/* the browser keeps this in view while you're at the bottom, so a link preview or picture arriving never hides the newest message */}
        <div ref={bottomRef} style={{ overflowAnchor: "auto", height: 1 }} />
      </div>
      {/* the same pill as the rooms' (ChatPane): ↓ Jump to present */}
      {away && (
        <JumpToPresent onClick={() => bottomRef.current?.scrollIntoView({ block: "end", behavior: "smooth" })} />
      )}
      </div>

      {/* a message request for you: accept, delete or block (replying accepts it too) */}
      {detail.conversation.request && !detail.conversation.request.fromMe && (
        <div className="border-t border-line bg-surface px-4 py-3 sm:px-6">
          <p className="mb-2 text-sm">
            <span className="font-semibold">{detail.conversation.other.displayName}</span> wants to message you. Accept to chat, or delete it (they won&apos;t be told).
          </p>
          <RequestActions id={id} name={detail.conversation.other.displayName} onDone={(action) => (action === "accept" ? setDetail((d) => (d ? { ...d, conversation: { ...d.conversation, request: null } } : d)) : afterRequest(action))} />
        </div>
      )}
      <div className="relative border-t border-line bg-canvas px-4 py-3 sm:px-6">
        {/* over the chat's bottom edge, so nothing moves when they start or stop typing */}
        {tagOptions.length > 0 && (
          <ul role="listbox" aria-label="Tag someone" className="absolute right-4 bottom-full left-4 z-20 mb-1 max-h-64 overflow-y-auto rounded-card border border-line bg-surface p-1.5 shadow-2xl sm:right-6 sm:left-6">
            {tagOptions.map((o, i) => (
              <li key={o.user.id} role="option" aria-selected={i === mentionAt} onMouseDown={(e) => { e.preventDefault(); pickTag(o.user.handle); }} onMouseEnter={() => setMentionAt(i)} className={cx("flex cursor-pointer items-center gap-3 rounded-control px-2.5 py-2", i === mentionAt ? "bg-raised" : "")}>
                <Avatar name={o.user.displayName} src={o.user.avatarUrl} size={28} />
                <span className="min-w-0 flex-1 truncate text-sm font-semibold">{o.user.displayName}</span>
                <span className="truncate font-mono text-[12px] text-ink-muted">@{o.user.handle}</span>
              </li>
            ))}
          </ul>
        )}
        {detail.canSend && <TypingLine names={typing.names} className="pointer-events-none absolute right-4 bottom-full left-4 bg-gradient-to-t from-canvas to-transparent pt-2 sm:right-6 sm:left-6" />}
        {detail.shopNoReply ? (
          <p className="mb-2.5 flex items-start gap-2 rounded-[14px] bg-raised px-3 py-2 text-[13px] text-ink-muted">
            <Icon name="clock" size={15} className="mt-0.5 shrink-0" />
            <span>The shop hasn&apos;t replied yet. {detail.shopNoReply.phone ? <>You can call them on <a href={`tel:${detail.shopNoReply.phone}`} className="font-semibold text-ink underline">{detail.shopNoReply.phone}</a>, or try again later.</> : "Try again later."}</span>
          </p>
        ) : null}
        {makingOrder && shopChat ? <MakeOrder slug={shopChat.slug} conversationId={id} onClose={() => setMakingOrder(false)} onMade={() => (setMakingOrder(false), void load())} /> : null}
        {product && detail.canSend ? (
          // the product their message will be about (Buy): it goes with what they send next
          <div className="mb-2 flex items-center gap-2 rounded-full border-[0.5px] border-line bg-surface py-1 pr-1 pl-3 text-[13px]">
            <Icon name="bag" size={14} className="shrink-0 text-ink-muted" />
            <span className="min-w-0 flex-1 truncate">About: {product.name}</span>
            <button type="button" aria-label="Don't attach the product" onClick={() => setProduct(null)} className="grid size-7 place-items-center rounded-full text-ink-muted hover:bg-raised">
              <Icon name="x" size={13} />
            </button>
          </div>
        ) : null}
        {detail.canSend && shopSide && detail.quickReplies?.length && quickFor && quickUsed !== quickFor ? (
          <div className="mb-2 flex gap-2 overflow-x-auto pb-0.5" aria-label="Quick replies">
            {detail.quickReplies.map((qr) => (
              <button key={qr} type="button" onClick={() => (setDraft(qr), setQuickUsed(quickFor), requestAnimationFrame(() => draftArea.current?.focus()))} className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border-[1.5px] border-ink bg-surface px-3.5 text-[14px] font-bold text-ink hover:bg-raised">
                <Icon name="reply" size={13} /> {qr}
              </button>
            ))}
          </div>
        ) : null}
        {detail.canSend ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
            {replyTo && <ReplyingTo name={replyTo.mine ? "yourself" : other.displayName} snippet={clipKeepingEmoji(replyTo.body, 80) || (replyTo.sticker || replyTo.stickerUrl ? "Sticker" : replyTo.images?.[0] && isChatVoice(replyTo.images[0]) ? "Voice note" : replyTo.images?.[0] && isChatFile(replyTo.images[0]) ? chatFileInfo(replyTo.images[0]).name : replyTo.images?.[0] && isChatVideo(replyTo.images[0]) ? "Video" : "Photo")} onCancel={() => setReplyTo(null)} />}
            <AttachedSticker choice={sticker} onRemove={() => setSticker(null)} />
            <AttachmentStrip urls={attach.urls} progress={attach.progress} error={attach.error} onRemove={attach.remove} />
            {/* the same box as a community chat's (Dec 2026): + for pictures, a video, a file or a poll; the words; stickers; lime send */}
            {voice.active ? (
              <VoiceRecordBar rec={voice} />
            ) : (
            <div className="flex items-end gap-2 rounded-card border border-line bg-surface p-2 focus-within:border-accent-text">
            {attach.enabled && (
              <>
                <input ref={fileInput} type="file" hidden multiple accept=".jpg,.jpeg,.png,.webp,.gif,.avif,.heic,.heif" onChange={(e) => (void attach.add(e.target.files), (e.target.value = ""))} aria-label="Choose pictures" />
                <input ref={videoInput} type="file" hidden accept="video/*" onChange={(e) => (void attach.addVideo(e.target.files?.[0]), (e.target.value = ""))} aria-label="Choose a video" />
                <input ref={docInput} type="file" hidden accept={CHAT_FILE_EXTS.map((x) => `.${x}`).join(",")} onChange={(e) => (void attach.addFile(e.target.files?.[0]), (e.target.value = ""))} aria-label="Choose a file" />
              </>
            )}
            {attach.enabled || chatGroup ? (
              <Dropdown
                label="Add to your message"
                width={200}
                items={[
                  ...(attach.enabled ? [
                    { label: "Upload pictures", icon: "image" as const, disabled: attach.full || attach.uploading || attach.urls.some((u) => isChatFile(u) || isChatVideo(u)), onSelect: () => fileInput.current?.click() },
                    { label: "Upload a video", icon: "video" as const, disabled: attach.urls.length > 0 || attach.uploading, onSelect: () => videoInput.current?.click() },
                    { label: "Upload a file", icon: "folder" as const, disabled: attach.urls.length > 0 || attach.uploading, onSelect: () => docInput.current?.click() },
                  ] : []),
                  ...(chatGroup ? [{ label: "Create a poll", icon: "topics" as const, onSelect: () => setPolling(true) }] : []),
                ]}
                trigger={({ props }) => (
                  <button {...props} aria-label="Add pictures, a video, a file or a poll" title="Add" className="inline-flex size-10 shrink-0 items-center justify-center rounded-full text-ink-muted transition hover:bg-raised hover:text-ink">
                    <Icon name="plus" size={20} />
                  </button>
                )}
              />
            ) : null}
            <FormatButton area={draftArea} value={draft} onChange={setDraft} />
            <textarea
              ref={draftArea}
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                if (chatGroup) {
                  setMention(activeMention(e.target.value, e.target.selectionStart ?? e.target.value.length));
                  setMentionAt(0);
                }
                if (e.target.value.trim()) typing.typed();
                else typing.stopped();
              }}
              onBlur={() => {
                typing.stopped();
                setMention(null);
              }}
              onKeyDown={(e) => {
                // @ suggestions open: arrows move, Enter or Tab picks, Escape closes
                if (tagOptions.length) {
                  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                    e.preventDefault();
                    setMentionAt((i) => (i + (e.key === "ArrowDown" ? 1 : tagOptions.length - 1)) % tagOptions.length);
                    return;
                  }
                  if (e.key === "Enter" || e.key === "Tab") {
                    e.preventDefault();
                    pickTag(tagOptions[Math.min(mentionAt, tagOptions.length - 1)].user.handle);
                    return;
                  }
                  if (e.key === "Escape") {
                    setMention(null);
                    return;
                  }
                }
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void send();
                }
              }}
              onPaste={(e) => {
                const files = Array.from(e.clipboardData.files).filter((f) => f.type.startsWith("image/"));
                if (files.length && attach.enabled) {
                  e.preventDefault();
                  void attach.add(files);
                }
              }}
              rows={1}
              maxLength={LIMITS.messageBody}
              placeholder="Message"
              aria-label="Message"
              className="max-h-[180px] min-h-10 flex-1 resize-none bg-transparent px-2.5 py-2 text-[15px] leading-relaxed text-ink placeholder:text-ink-muted/70 focus:outline-none"
              style={{ fieldSizing: "content" } as React.CSSProperties}
            />
            {/* custom emoji, as in community chats (yours from your communities, Pro) */}
            <span className="relative">
              <button type="button" onClick={() => setEmojiOpen((o) => !o)} aria-label="Custom emoji" aria-expanded={emojiOpen} title="Custom emoji" className="inline-flex size-10 shrink-0 items-center justify-center rounded-full text-ink-muted transition hover:bg-raised hover:text-ink">
                <Icon name="smile" size={20} />
              </button>
              {emojiOpen && <EmojiPicker onPick={insertEmoji} onClose={() => setEmojiOpen(false)} className="absolute right-0 bottom-full mb-2" />}
            </span>
            <span className="relative">
              <button type="button" onClick={() => setStickerOpen((o) => !o)} aria-label="Stickers" aria-expanded={stickerOpen} title="Stickers" className="inline-flex size-10 shrink-0 items-center justify-center rounded-full text-ink-muted transition hover:bg-raised hover:text-ink">
                <Icon name="sticker" size={20} />
              </button>
              {stickerOpen && <StickerPicker onPick={setSticker} onClose={() => setStickerOpen(false)} className="absolute right-0 bottom-full mb-2" />}
            </span>
            {attach.enabled ? (
              <MicOrSend
                showMic={!draft.trim() && !attach.urls.length && !sticker && !attach.uploading}
                onMic={() => void voice.start()}
                send={
                  <button type="submit" disabled={(!draft.trim() && !attach.urls.length && !sticker) || attach.uploading} aria-label="Send" className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-accent text-accent-ink transition active:scale-95 disabled:opacity-40">
                    <Icon name="send" size={17} />
                  </button>
                }
              />
            ) : (
              <button type="submit" disabled={(!draft.trim() && !attach.urls.length && !sticker) || attach.uploading} aria-label="Send" className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-accent text-accent-ink transition active:scale-95 disabled:opacity-40">
                <Icon name="send" size={17} />
              </button>
            )}
            </div>
            )}
          </form>
        ) : detail.waiting ? (
          // your message request waits: one wave until they accept (Dec 2026)
          <ComposerNote
            text={`Waiting for ${other.displayName} to accept.`}
            action={
            <button
              type="button"
              disabled={!!detail.waiting.wavedAt}
              onClick={() =>
                void MessageService.wave(other.handle).then(
                  (r) => {
                    toast("Wave sent", "success");
                    setDetail((d) => (d ? { ...d, waiting: { wavedAt: r.data.wavedAt ?? new Date().toISOString() } } : d));
                    void load();
                  },
                  (e) => toast(errorMessage(e), "error"),
                )
              }
              className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full bg-[#c8f560] px-4 text-sm font-bold text-[#0a0a0a] transition hover:opacity-90 disabled:bg-raised disabled:text-ink-muted"
            >
              <Icon name="wave" size={16} /> {detail.waiting.wavedAt ? "Waved" : "Wave"}
            </button>
            }
          />
        ) : (
          <ComposerNote icon="lock" text={detail.cannotSendReason ?? "You can't send messages in this conversation."} />
        )}
        {sendError && (
          <ChatNote icon="info" tone="danger" className="mt-2">
            {sendError}
          </ChatNote>
        )}
      </div>

      </section>

      <aside className={cx("hidden w-80 shrink-0 overflow-y-auto border-l border-line", sidePanel && !shopBuyer && "xl:block")} aria-label="About this person">
        {/* a buyer's chat with a shop has no person to show (the shop has no profile): nothing here, not a lookup of "" */}
        {chatGroup ? <ChatGroupInfo id={id} onChanged={() => void load()} /> : shopBuyer ? null : <ConversationInfo handle={other.handle} blockedByMe={blockedByMe} onBlock={() => setBlockOpen(true)} onReport={() => setReportUser(true)} />}
      </aside>
      <SlideOver open={infoOpen} onClose={() => setInfoOpen(false)} side="right" title={chatGroup ? "About this group" : "About this person"}>
        {chatGroup ? <ChatGroupInfo id={id} onChanged={() => void load()} /> : shopBuyer ? null : <ConversationInfo handle={other.handle} blockedByMe={blockedByMe} onBlock={() => { setInfoOpen(false); setBlockOpen(true); }} onReport={() => { setInfoOpen(false); setReportUser(true); }} onNavigate={() => setInfoOpen(false)} />}
      </SlideOver>

      <Modal open={blockOpen} onClose={() => setBlockOpen(false)} size="sm" title={blockedByMe ? `Unblock @${other.handle}?` : `Block @${other.handle}?`} description={blockedByMe ? "You'll be able to message each other again." : "You won't be able to message each other. You can unblock them any time."}>
        <div className="flex justify-end gap-2">
          <Button onClick={() => setBlockOpen(false)}>Cancel</Button>
          <Button variant={blockedByMe ? "primary" : "danger"} loading={blockBusy} onClick={() => void toggleBlock()}>
            {blockedByMe ? "Unblock" : "Block"}
          </Button>
        </div>
      </Modal>
      <ConfirmModal
        open={!!deleteMsg}
        onClose={() => setDeleteMsg(null)}
        title="Delete this message?"
        description={`It disappears for you and ${other.displayName}. This can't be undone.`}
        confirmLabel="Delete"
        onConfirm={async () => {
          if (!deleteMsg) return;
          // gone at once; the server is told behind (put back with a note if that fails)
          deleteNow(deleteMsg);
        }}
      />
      {polling && (
        <PollComposer
          onClose={() => setPolling(false)}
          onCreate={async (poll) => {
            try {
              await MessageService.send(id, { body: "", poll });
              await load();
              return null;
            } catch (e) {
              return errorMessage(e);
            }
          }}
        />
      )}
      <ReportDialog open={reportUser} onClose={() => setReportUser(false)} targetType="user" targetId={other.id} subject={`@${other.handle}`} />
      <ReportDialog open={reportMsg !== null} onClose={() => setReportMsg(null)} targetType="message" targetId={reportMsg ?? ""} subject="this message" />
      {sheetFor && <MessageSheet open onClose={() => setSheetFor(null)} onReact={detail.canSend ? (k) => void react(sheetFor, k) : undefined} items={actionsFor(sheetFor)} copyText={sheetFor.body || undefined} />}
    </div>
  );
}

/** The time beside a sticker or big emoji (no bubble around it): small, at its foot, "Not sent" or a clock while sending. */
function BareTime({ m, onResend }: { m: { failed?: boolean; pending?: boolean; createdAt: string; editedAt?: string | null }; onResend?: () => void }) {
  return (
    <span className="mb-1 flex shrink-0 items-center gap-1 text-[12px] text-ink-muted tabular-nums">
      {m.editedAt && <EditedTag at={m.editedAt} />}
      {m.failed ? <button type="button" onClick={onResend} className="cursor-pointer font-semibold text-danger hover:underline">Not sent · Tap to resend</button> : formatClock(m.createdAt)}
      {m.pending && <Icon name="clock" size={11} aria-label="Sending" />}
    </span>
  );
}

/** a shared Klique post's link in a message (the first one), and the words typed with it */
const postLinkOf = (body: string | null | undefined) => (body ? sharedPostIn(body, typeof window === "undefined" ? [] : [window.location.hostname.toLowerCase()]) : null);
const bodyWords = (body: string) => {
  const l = postLinkOf(body);
  return l ? wordsWithPost(body, l) : body;
};
