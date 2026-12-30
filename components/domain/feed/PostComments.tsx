"use client";

import { PostLinkCards } from "@/components/domain/chat/SharedPost";
import { autoModPopup } from "@/components/domain/chat/AutoModNotice";
import { WhoReacted } from "./WhoReacted";
import { useRealtimeEvent } from "@/components/providers/RealtimeProvider";
import { useEffect, useMemo, useRef, useState } from "react";
import { errorMessage } from "@/app/ApiCore";
import { FeedService, newClientKey } from "@/app/services/FeedService";
import { AttachedSticker, ReactButton, ReactionBar, StickerPicker, StickerView, type StickerChoice } from "@/components/domain/chat/Reactions";
import { EditedTag, MessageEditor } from "@/components/domain/chat/MessageEditor";
import { useAuth } from "@/components/providers/AuthProvider";
import { ProfileTrigger } from "@/components/providers/ProfileCardProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { Avatar } from "@/components/ui/Avatar";
import { Button, Spinner } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { UserName } from "@/components/ui/UserName";
import { cx } from "@/components/ui/cx";
import { LIMITS } from "@/lib/constants";
import { relativeStamp } from "@/lib/format";
import { useApi, useNow } from "@/lib/hooks/useApi";
import { applyReaction, type ReactionKind } from "@/lib/reactions";
import type { FeedCommentDTO, FeedPostDTO, ReactionDTO } from "@/lib/types";
import { sendReaction } from "@/lib/reactQueue";
import { PlanBadge } from "@/components/domain/account/PlanTab";
import { RichText } from "./RichText";
import { useTagSuggest } from "./TagSuggest";
import { useConfirm } from "@/components/providers/ConfirmProvider";
import { shiftHeld } from "@/lib/shiftKey";
import { ReportDialog } from "@/components/domain/ReportDialog";
import { ChatImages } from "@/components/domain/chat/ChatImages";
import { UploadService } from "@/app/services/UploadService";
import { COMMENT_ACTION, COMMENT_ACTION_HOVER, COMMENT_ACTIONS, COMMENT_AVATAR, COMMENT_LIST, COMMENT_META, COMMENT_NAME, COMMENT_TIME, REPLIES_INDENT, REPLIES_LIST, REPLY_AVATAR, RepliesToggle, commentRowClass, CommentsSkeleton, SortChips, type CommentSort } from "./commentLook";

/** the newest this many come first; "See older comments" adds OLDER_COMMENTS at a time (server: feed.service) */
const FIRST_COMMENTS = 500;
const OLDER_COMMENTS = 100;

/** Replies shown each time you open a thread a bit further. */
const BATCH = 3;

type Reply = { c: FeedCommentDTO; to: FeedCommentDTO["author"] | null };
type Thread = { c: FeedCommentDTO; replies: Reply[] };

/**
 * Instagram style: top-level comments, each with every reply under it in one flat list (oldest first), however deep
 * the reply was made. A reply to a reply carries who it answers (`to`), shown as an @mention. A reply whose comment
 * is hidden becomes a top-level comment.
 */
function threads(list: FeedCommentDTO[]): Thread[] {
  const byId = new Map(list.map((c) => [c.id, c]));
  const rootOf = (c: FeedCommentDTO) => {
    let x = c;
    for (let i = 0; x.parentId && byId.has(x.parentId) && i < 100; i++) x = byId.get(x.parentId)!;
    return x;
  };
  const out = new Map<string, Thread>();
  for (const c of list) if (rootOf(c) === c) out.set(c.id, { c, replies: [] });
  for (const c of list) {
    const root = rootOf(c);
    if (root === c) continue;
    const parent = byId.get(c.parentId!)!;
    out.get(root.id)!.replies.push({ c, to: parent === root ? null : parent.author });
  }
  return [...out.values()];
}

const MENTION = /^@([a-z0-9_]+)/i;

/** A comment's text, its leading @mention (typed, or the person a reply answers) as a link to them. */
function CommentText({ text, to, refs }: { text: string; to: FeedCommentDTO["author"] | null; refs?: FeedCommentDTO["refs"] }) {
  const m = MENTION.exec(text);
  const at = (handle: string) => (
    <ProfileTrigger handle={handle} className="font-semibold text-accent-text hover:underline">
      @{handle}
    </ProfileTrigger>
  );
  return (
    <>
    <p className="mt-0.5 text-[14px] leading-relaxed break-words whitespace-pre-wrap">
      {m ? (
        <>
          {at(m[1])}
          <RichText text={text.slice(m[0].length)} refs={refs} />
        </>
      ) : (
        <>
          {to && <>{at(to.handle)} </>}
          <RichText text={text} refs={refs} />
        </>
      )}
    </p>
    {/* a Klique post linked in the comment: its card (one) */}
    <PostLinkCards text={text} max={1} className="mt-1.5" />
    </>
  );
}

/** what a comment sends: words, and a sticker or one picture / GIF (`image`, Dec 2026) */
type Draft = { body: string; image?: string } & StickerChoice;

/**
 * The comment bar, with a sticker tray like chat (the picked sticker waits above the box until Post). Its text is
 * held outside so Reply can fill it with "@name "; `above` is the "Replying to" strip.
 */
function Composer({ body, setBody, onSend, placeholder, inputRef, above }: { body: string; setBody: (v: string) => void; onSend: (draft: Draft) => Promise<boolean>; placeholder: string; inputRef?: React.Ref<HTMLTextAreaElement>; above?: React.ReactNode }) {
  // @people and @communities as you type
  const own = useRef<HTMLTextAreaElement | null>(null);
  const suggest = useTagSuggest(own, body, setBody);
  const [sticker, setSticker] = useState<StickerChoice | null>(null);
  // one picture or GIF (Dec 2026, Jonah; no video): a sticker or a picture, not both
  const [image, setImage] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const toast = useToast();
  const [tray, setTray] = useState(false);
  const [busy, setBusy] = useState(false);
  async function pickFile(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    try {
      // resized and checked like every upload; the comment keeps only our link
      const up = await UploadService.upload("photo", file);
      setSticker(null);
      setImage(up.url);
    } catch (e) {
      toast(errorMessage(e), "error");
    }
    setUploading(false);
  }
  async function send() {
    const text = body.trim();
    if ((!text && !sticker && !image) || busy || uploading) return;
    setBusy(true);
    if (await onSend({ body: text, ...(image ? { image } : sticker) })) {
      setBody("");
      setSticker(null);
      setImage(null);
    }
    setBusy(false);
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      {above}
      <AttachedSticker choice={sticker} onRemove={() => setSticker(null)} />
      {(image || uploading) && (
        // the picture or GIF waiting to go: a small tile with ✕, like a picked sticker
        <div className="relative mb-2 inline-block">
          {image ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={image} alt="" className="size-16 rounded-control border border-line object-cover" />
          ) : (
            <span className="flex size-16 items-center justify-center rounded-control border border-line bg-raised" role="status" aria-label="Uploading the picture">
              <Spinner />
            </span>
          )}
          {image && (
            <button type="button" onClick={() => setImage(null)} aria-label="Remove the picture" className="absolute -top-2 -right-2 inline-flex size-6 items-center justify-center rounded-full bg-ink text-canvas">
              <Icon name="x" size={12} />
            </button>
          )}
        </div>
      )}
      {/* in the flow, as wide as the box: a popover would be cut off by the scrolling comment list */}
      {tray && <StickerPicker onPick={(s) => (setImage(null), setSticker(s))} onGif={(url) => (setSticker(null), setImage(url))} onClose={() => setTray(false)} className="mb-2 w-full! max-w-md!" />}
      {suggest.panel}
      <div className="flex items-end gap-2">
        <textarea
          ref={(el) => {
            own.current = el;
            if (typeof inputRef === "function") inputRef(el);
            else if (inputRef) (inputRef as React.MutableRefObject<HTMLTextAreaElement | null>).current = el;
          }}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => {
            if (suggest.onKeyDown(e)) return;
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void send();
            }
          }}
          rows={1}
          maxLength={LIMITS.feedComment}
          placeholder={placeholder}
          aria-label={placeholder}
          className="max-h-32 min-h-10 flex-1 resize-none rounded-control border border-line bg-raised px-3 py-2.5 text-[14px] text-ink placeholder:text-ink-muted/70 focus:border-accent-text focus:outline-none"
          style={{ fieldSizing: "content" } as React.CSSProperties}
        />
        {/* a picture (one), beside the stickers and GIFs */}
        <input ref={fileInput} type="file" hidden accept=".jpg,.jpeg,.png,.webp,.gif,.avif,.heic,.heif" onChange={(e) => (void pickFile(e.target.files?.[0]), (e.target.value = ""))} aria-label="Choose a picture" />
        <button type="button" onClick={() => fileInput.current?.click()} disabled={uploading} aria-label="Add a picture" title="Add a picture" className="inline-flex size-10 shrink-0 items-center justify-center rounded-full text-ink-muted transition hover:bg-raised hover:text-ink disabled:opacity-40">
          <Icon name="image" size={19} />
        </button>
        <button type="button" onClick={() => setTray((o) => !o)} aria-label="Stickers and GIFs" aria-expanded={tray} title="Stickers and GIFs" className="inline-flex size-10 shrink-0 items-center justify-center rounded-full text-ink-muted transition hover:bg-raised hover:text-ink">
          <Icon name="sticker" size={19} />
        </button>
        <Button type="submit" size="sm" variant="primary" loading={busy} disabled={uploading || (!body.trim() && !sticker && !image)}>
          Post
        </Button>
      </div>
    </form>
  );
}

/**
 * A post's comments, Instagram style: top-level comments, their replies folded behind "View replies (N)" (a few at a
 * time), and one comment bar: Reply fills it with "@name " and a "Replying to" strip, and the reply lands in that
 * thread, opened. Comments take emoji reactions and stickers.
 * `pinned` (the post viewer): `top` and the comments scroll together and the comment bar stays at the bottom.
 * `focus`: a comment to open its thread at and point out (from a notification).
 */
export function PostComments({ post, onCount, pinned, top, focus }: { post: FeedPostDTO; onCount: (n: number) => void; pinned?: boolean; top?: React.ReactNode; focus?: string | null }) {
  const { user, requireAuth } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const now = useNow();
  const slug = post.community.slug;
  const { data, loading, setData, reload } = useApi(() => FeedService.comments(slug, post.id), [slug, post.id]);
  // someone else commented or reacted: the comments catch up at once
  useRealtimeEvent(() => void reload(), { filter: (e) => e.type === "post" && e.postId === post.id, debounceMs: 600 });
  // reactions you've tapped that are still saving (Dec 2026): they win over a refreshed copy of the comments (your
  // own reaction sets off a live reload mid-save, which used to flash the old state back), and the next fast tap
  // builds on them, not on a screen that hasn't redrawn yet
  const held = useRef(new Map<string, ReactionDTO[]>());
  // older comments (Dec 2026): the newest 500 come first; "See older comments" adds 100 at a time above them, kept
  // across live reloads (which only bring the newest again)
  const [older, setOlder] = useState<FeedCommentDTO[]>([]);
  const [olderMore, setOlderMore] = useState<boolean | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  useEffect(() => (setOlder([]), setOlderMore(null)), [slug, post.id]);
  const list = useMemo(() => {
    const have = new Set((data ?? []).map((x) => x.id));
    return [...older.filter((x) => !have.has(x.id)), ...(data ?? [])].map((x) => (held.current.has(x.id) ? { ...x, reactions: held.current.get(x.id)! } : x));
  }, [data, older]);
  const hasOlder = olderMore ?? (data?.length ?? 0) >= FIRST_COMMENTS;
  async function loadOlder() {
    const oldest = [...older, ...(data ?? [])].reduce<string | null>((m, x) => (!m || x.id < m ? x.id : m), null);
    if (!oldest || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const r = (await FeedService.comments(slug, post.id, oldest)).data;
      setOlder((o) => [...r.filter((x) => !o.some((y) => y.id === x.id)), ...o]);
      setOlderMore(r.length >= OLDER_COMMENTS);
    } catch (e) {
      toast(errorMessage(e), "error");
    }
    setLoadingOlder(false);
  }
  // a change to one comment: wherever it is, the newest ones or the older ones
  const patch = (f: (list: FeedCommentDTO[]) => FeedCommentDTO[]) => {
    setData((d) => f(d ?? []));
    setOlder((o) => f(o));
  };
  // your comments on their way: shown at once, sent behind (a failed one waits for "Not sent · Resend")
  type Outgoing = { c: FeedCommentDTO; input: Draft & { parentId?: string; clientKey: string }; state: "sending" | "failed" };
  const [outbox, setOutbox] = useState<Outgoing[]>([]);
  // Top / Oldest (Dec 2026, as on board posts). A post opens on Oldest, as it always has (Lite and Pro members' comments
  // first, then oldest at the top). Top: most reactions first, a tie oldest first, no paid places; it goes by the
  // reactions as they were when the comments came in (taken again when Top is picked), so a reaction never moves a
  // comment from under your finger, and a new one goes to the end
  const [sort, setSort] = useState<CommentSort>("oldest");
  const [scores, setScores] = useState<Map<string, number> | null>(null);
  useEffect(() => {
    if (sort === "top" && !loading) setScores(new Map(list.map((x) => [x.id, x.reactions.reduce((n, r) => n + r.count, 0)])));
    // (and again when older ones are loaded, so they take their place by their reactions too)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sort, loading, older.length]);
  const all = useMemo(() => {
    const have = new Set(list.map((x) => x.id));
    const out = threads([...list, ...outbox.map((o) => o.c).filter((c) => !have.has(c.id))]);
    if (sort !== "top") return out;
    const score = (c: FeedCommentDTO) => scores?.get(c.id) ?? -1;
    // oldest first, then most reactions first (a stable sort keeps that order for ties)
    return [...out].sort((a, b) => (a.c.createdAt < b.c.createdAt ? -1 : a.c.createdAt > b.c.createdAt ? 1 : 0)).sort((a, b) => score(b.c) - score(a.c));
  }, [list, outbox, sort, scores]);
  const stateOf = (id: string) => outbox.find((o) => o.c.id === id)?.state;
  const [editing, setEditing] = useState<string | null>(null);
  // editing a comment with a picture: take it off when the edit saves
  const [dropImage, setDropImage] = useState(false);
  const [reportingComment, setReportingComment] = useState<string | null>(null);
  // "Who?" on a comment's reactions
  const [whoFor, setWhoFor] = useState<string | null>(null);
  // how many replies each thread shows (none until opened)
  const [shown, setShown] = useState<Map<string, number>>(new Map());
  const show = (root: string, n: number) => setShown((m) => new Map(m).set(root, n));
  const [body, setBody] = useState("");
  // handle: what the "@name " tag uses; name: what the strip and placeholder show (display names, as everywhere on a post)
  const [replyTo, setReplyTo] = useState<{ id: string; root: string; handle: string; name: string } | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  // a comment pointed out for a moment (yours just posted, or the one a notification is about)
  const [flash, setFlash] = useState<string | null>(null);
  const canWrite = post.isMember;

  useEffect(() => {
    if (!flash) return;
    document.getElementById(`comment-${flash}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    const t = setTimeout(() => setFlash(null), 2500);
    return () => clearTimeout(t);
  }, [flash]);

  // opened from a notification: open the thread that comment is in, and point it out
  const focused = useRef<string | null>(null);
  useEffect(() => {
    if (!focus || focused.current === focus || !data) return;
    focused.current = focus;
    const t = all.find((x) => x.c.id === focus || x.replies.some((r) => r.c.id === focus));
    if (!t) return;
    if (t.c.id !== focus) show(t.c.id, t.replies.length);
    setFlash(focus);
  }, [focus, data, all]);

  function startReply(c: FeedCommentDTO, root: string) {
    if (!requireAuth()) return;
    setReplyTo({ id: c.id, root, handle: c.author.handle, name: c.author.displayName });
    setBody(`@${c.author.handle} `);
    requestAnimationFrame(() => {
      const el = input.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    });
  }
  // clearing the @mention turns it back into a plain comment
  const typed = (v: string) => {
    setBody(v);
    if (replyTo && !v.startsWith(`@${replyTo.handle}`)) setReplyTo(null);
  };

  const commentKey = useRef(newClientKey());
  async function deliver(tempId: string, input: Outgoing["input"]) {
    setOutbox((o) => o.map((x) => (x.c.id === tempId ? { ...x, state: "sending" } : x)));
    try {
      // the same key on a resend: it's never posted twice
      const res = await FeedService.comment(slug, post.id, input);
      setData((d) => [...(d ?? []).filter((x) => x.id !== res.data.id), res.data]);
      setOutbox((o) => o.filter((x) => x.c.id !== tempId));
      onCount(post.commentCount + 1);
    } catch (e) {
      setOutbox((o) => o.map((x) => (x.c.id === tempId ? { ...x, state: "failed" } : x)));
      if (!autoModPopup(e, input.body)) toast(errorMessage(e), "error");
    }
  }
  async function add(draft: Draft): Promise<boolean> {
    if (!requireAuth() || !user) return false;
    const to = replyTo && draft.body.startsWith(`@${replyTo.handle}`) ? replyTo : null;
    const input = { ...draft, parentId: to?.id, clientKey: commentKey.current };
    commentKey.current = newClientKey();
    const temp: FeedCommentDTO = { id: `local-${input.clientKey}`, postId: post.id, parentId: to?.id ?? null, body: draft.body, sticker: draft.sticker ?? null, stickerUrl: draft.stickerUrl ?? null, image: draft.image ?? null, deleted: false, createdAt: new Date().toISOString(), editedAt: null, author: user, reactions: [], canDelete: false, canEdit: false };
    setOutbox((o) => [...o, { c: temp, input, state: "sending" }]);
    setReplyTo(null);
    // your reply shows in its thread, opened all the way
    if (to) show(to.root, Number.MAX_SAFE_INTEGER);
    void deliver(temp.id, input);
    return true;
  }

  /** Your comment's new text: shown at once (with "edited"), saved behind; the old text comes back if that fails. */
  async function saveEdit(c: FeedCommentDTO, body: string): Promise<string | null> {
    const text = body.trim();
    // "Remove picture" ticked while editing: it goes when this saves (never before; Cancel leaves it)
    const drop = dropImage && !!c.image;
    if (!text && !c.sticker && !c.stickerUrl && !(c.image && !drop)) return drop ? "Write something to keep the comment, or delete it." : "Write something, or delete the comment.";
    patch((d) => d.map((x) => (x.id === c.id ? { ...x, body: text, editedAt: new Date().toISOString(), ...(drop ? { image: null } : {}) } : x)));
    setEditing(null);
    setDropImage(false);
    try {
      await FeedService.editComment(slug, post.id, c.id, text, drop);
    } catch (e) {
      patch((d) => d.map((x) => (x.id === c.id ? c : x)));
      if (!autoModPopup(e, text)) toast(errorMessage(e), "error");
    }
    return null;
  }

  /** Gone at once ("Comment deleted"); the server is told behind, and it comes back with a note if that fails. */
  async function remove(c: FeedCommentDTO) {
    // Shift+click skips the question (like Discord)
    if (!shiftHeld() && !(await confirm({ title: "Delete comment?" }))) return;
    // with replies under it, it stays as "Comment deleted"; with none, it goes altogether (as the server keeps it)
    const before = data ?? [];
    const olderBefore = older;
    const hasReplies = [...older, ...before].some((x) => x.parentId === c.id && !x.deleted);
    patch((d) => (hasReplies ? d.map((x) => (x.id === c.id ? { ...x, body: "", sticker: null, stickerUrl: null, image: null, deleted: true, reactions: [], canDelete: false } : x)) : d.filter((x) => x.id !== c.id)));
    onCount(Math.max(0, post.commentCount - 1));
    try {
      await FeedService.removeComment(slug, post.id, c.id);
    } catch (e) {
      setData(before);
      setOlder(olderBefore);
      onCount(post.commentCount);
      toast(errorMessage(e), "error");
    }
  }

  /** Shown at once; the server's counts land when the last request for this comment answers (rolled back on failure). */
  async function react(c: FeedCommentDTO, kind: ReactionKind) {
    if (!requireAuth()) return;
    const set = (reactions: ReactionDTO[]) => patch((d) => d.map((x) => (x.id === c.id ? { ...x, reactions } : x)));
    // the answer (or the put-back on failure) is the truth again: nothing held any more
    const settle = (reactions: ReactionDTO[]) => {
      held.current.delete(c.id);
      set(reactions);
    };
    const before = held.current.get(c.id) ?? list.find((x) => x.id === c.id)?.reactions ?? c.reactions;
    const next = applyReaction(before, kind);
    held.current.set(c.id, next);
    set(next);
    const err = await sendReaction(`feed-comment:${c.id}`, before, async () => (await FeedService.react(slug, post.id, c.id, kind)).data, settle, settle);
    if (err) toast(errorMessage(err), "error");
  }

  const row = (c: FeedCommentDTO, root: string, to: Reply["to"], reply: boolean) => (
    <li key={c.id} id={`comment-${c.id}`} className={commentRowClass(flash === c.id)}>
      <ProfileTrigger handle={c.author.handle} className="shrink-0 self-start rounded-full">
        <Avatar name={c.author.displayName} src={c.author.avatarUrl} frame={c.author.avatarFrame} size={reply ? REPLY_AVATAR : COMMENT_AVATAR} badge={c.roleBadge ? { icon: c.roleBadge.icon, label: c.roleBadge.name } : null} />
      </ProfileTrigger>
      <div className="group min-w-0 flex-1">
        {/* one line: a long name gives way (…), its badge, the date and "edited" always stay beside it */}
        <p className={COMMENT_META}>
          <ProfileTrigger handle={c.author.handle} className={COMMENT_NAME}>
            <span className="min-w-0 truncate"><UserName name={c.author.displayName} effect={c.author.nameEffect} /></span>
            {c.author.badge && <PlanBadge plan={c.author.badge} size={13} className="ml-[2px] shrink-0" />}
          </ProfileTrigger>
          {/* the date beside the name (Dec 2026), as on the post's own caption */}
          <time dateTime={c.createdAt} className={COMMENT_TIME}>{now ? relativeStamp(c.createdAt, now) : ""}</time>
          <span className="shrink-0"><EditedTag at={c.editedAt} /></span>
        </p>
        {c.deleted ? (
          <p className="mt-0.5 text-[14px] text-ink-muted italic">Comment deleted</p>
        ) : editing === c.id ? (
          <>
            <MessageEditor className="mt-1" initial={c.body} max={LIMITS.feedComment} onCancel={() => (setEditing(null), setDropImage(false))} onSave={(body) => saveEdit(c, body)} />
            {c.image && (
              // the picture while editing: it can be taken off (the words stay); it goes when the edit saves
              <div className="mt-1.5 flex items-center gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={c.image} alt="" className={cx("size-12 rounded-control border border-line object-cover transition-opacity", dropImage && "opacity-30")} />
                <button type="button" onClick={() => setDropImage((v) => !v)} className="text-[12.5px] font-semibold text-ink-muted hover:text-ink">
                  {dropImage ? "Picture will be removed · Undo" : "Remove picture"}
                </button>
              </div>
            )}
          </>
        ) : (
          <>
            {c.body && <CommentText text={c.body} to={to} refs={c.refs} />}
            {c.image && <ChatImages images={[c.image]} className={cx("max-w-[248px] transition-opacity", stateOf(c.id) === "sending" && "opacity-45")} />}
            {(c.sticker || c.stickerUrl) && (
              // sending: dimmed until it's posted, as in chats
              <div className={cx("mt-1 transition-opacity", stateOf(c.id) === "sending" && "opacity-45")}>
                <StickerView id={c.sticker} url={c.stickerUrl} size={52} />
              </div>
            )}
          </>
        )}
        {stateOf(c.id) === "sending" && (
          <span className="mt-1 inline-flex text-ink-muted" title="Sending">
            <Icon name="clock" size={12} />
            <span className="sr-only">Sending</span>
          </span>
        )}
        {stateOf(c.id) === "failed" && (
          <button type="button" onClick={() => { const o = outbox.find((x) => x.c.id === c.id); if (o) void deliver(c.id, o.input); }} className="mt-1 text-[12.5px] font-semibold text-danger hover:underline">
            Not sent · Resend
          </button>
        )}
        {!c.deleted && !stateOf(c.id) && <ReactionBar reactions={c.reactions} canReact={canWrite && !!user} onToggle={(k) => void react(c, k)} className="mt-1" onWho={() => setWhoFor(c.id)} />}
        {/* the line under the comment: Reply · react · Edit (the date moved up beside the name, Dec 2026) */}
        {!stateOf(c.id) && <div className={COMMENT_ACTIONS}>
          {canWrite && !c.deleted && (
            <button type="button" onClick={() => startReply(c, root)} className={COMMENT_ACTION}>
              Reply
            </button>
          )}
          {canWrite && !c.deleted && <ReactButton onPick={(k) => void react(c, k)} align="left" className="[&>button]:size-7" />}
          {c.canEdit && editing !== c.id && (
            <button type="button" onClick={() => (setEditing(c.id), setDropImage(false))} className={cx(COMMENT_ACTION_HOVER, "hover:text-ink")}>
              <Icon name="edit" size={13} /> Edit
            </button>
          )}
          {c.canDelete && (
            <button type="button" onClick={() => void remove(c)} className={cx(COMMENT_ACTION_HOVER, "hover:text-danger")}>
              <Icon name="trash" size={13} /> Delete
            </button>
          )}
          {/* someone else's comment: report it to Klique (Dec 2026) */}
          {user && !c.deleted && c.author.id !== user.id && !c.id.startsWith("local-") && (
            <button type="button" onClick={() => setReportingComment(c.id)} className={cx(COMMENT_ACTION_HOVER, "hover:text-ink")}>
              <Icon name="flag" size={13} /> Report
            </button>
          )}
        </div>}
      </div>
    </li>
  );

  const threadOf = (t: Thread) => {
    const n = t.replies.length;
    const open = Math.min(shown.get(t.c.id) ?? 0, n);
    const left = n - open;
    return (
      <li key={t.c.id}>
        <ul>{row(t.c, t.c.id, null, false)}</ul>
        {n > 0 && (
          <div className={REPLIES_INDENT}>
            {open > 0 && <ul className={REPLIES_LIST}>{t.replies.slice(0, open).map((r) => row(r.c, t.c.id, r.to, true))}</ul>}
            {/* Instagram's "—— View replies (N)" */}
            <RepliesToggle left={left} open={open > 0} onClick={() => show(t.c.id, left ? open + BATCH : 0)} />
          </div>
        )}
      </li>
    );
  };

  const strip = replyTo && (
    <div className="mb-2 flex items-center justify-between gap-2 rounded-control bg-raised px-3 py-1.5 text-[12.5px] text-ink-muted">
      <span>
        Replying to <span className="font-semibold text-ink">{replyTo.name}</span>
      </span>
      <button
        type="button"
        onClick={() => {
          setReplyTo(null);
          setBody((b) => b.replace(MENTION, "").trimStart());
        }}
        aria-label="Cancel the reply"
        className="inline-flex size-6 items-center justify-center rounded-full hover:bg-surface hover:text-ink"
      >
        <Icon name="x" size={13} />
      </button>
    </div>
  );
  const box = canWrite ? (
    <Composer body={body} setBody={typed} inputRef={input} above={strip} placeholder={replyTo ? `Reply to ${replyTo.name}…` : "Add a comment…"} onSend={add} />
  ) : !user ? (
    // signed out: the comments are there to read; writing asks them to log in or sign up
    <button type="button" onClick={() => requireAuth()} className="flex h-10 w-full items-center rounded-control border border-line bg-raised/50 px-3 text-left text-[13px] text-ink-muted transition hover:text-ink">
      <span className="flex-1">Log in to comment…</span>
      <span className="font-semibold text-ink">Log in</span>
    </button>
  ) : <p className="rounded-control border border-line bg-raised/50 px-3 py-2.5 text-[13px] text-ink-muted">Join {post.community.name} to comment.</p>;
  // (the browser keeps the reader's place when older ones load above: they land above this button, out of view)
  const seeOlder = hasOlder && !loading ? (
    <button type="button" onClick={() => void loadOlder()} disabled={loadingOlder} className="mb-3 text-[13px] font-semibold text-ink-muted hover:text-ink">
      {loadingOlder ? "Loading…" : "See older comments"}
    </button>
  ) : null;
  const thread = loading ? <CommentsSkeleton /> : all.length ? <>{all.length > 1 && <SortChips sort={sort} onSort={setSort} className="mb-3" />}{seeOlder}<ul className={COMMENT_LIST}>{all.map(threadOf)}</ul>{reportingComment ? <ReportDialog open onClose={() => setReportingComment(null)} targetType="feedComment" targetId={reportingComment} subject="this comment" /> : null}</> : <p className="py-6 text-center text-sm text-ink-muted">No comments yet.</p>;

  if (pinned) {
    return (
      <section aria-label="Comments" className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4">
          {top}
          {thread}
        </div>
        <div className="border-t border-line px-4 py-3">{box}</div>
      </section>
    );
  }
  return (
    <section aria-label="Comments" className="space-y-4">
      {whoFor && <WhoReacted title="Reactions" load={() => FeedService.reactors(slug, post.id, whoFor)} onClose={() => setWhoFor(null)} />}
      {box}
      {thread}
    </section>
  );
}
