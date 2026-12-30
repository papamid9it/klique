"use client";

import { Embeds } from "@/components/domain/chat/Embeds";
import { PostLinkCards } from "@/components/domain/chat/SharedPost";
import { WhoReacted } from "@/components/domain/feed/WhoReacted";
import { PostTag } from "@/components/domain/feed/PostTag";
import { useSearchParams } from "next/navigation";
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { errorMessage } from "@/app/ApiCore";
import { TopicService } from "@/app/services/TopicService";
import { ChatPane } from "@/components/domain/chat/ChatPane";
import { Formatted } from "@/components/ui/Formatted";
import { SpaceError } from "@/components/domain/space/parts";
import { useAuth } from "@/components/providers/AuthProvider";
import { useRealtimeEvent } from "@/components/providers/RealtimeProvider";
import { ProfileTrigger } from "@/components/providers/ProfileCardProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { Avatar } from "@/components/ui/Avatar";
import { Icon } from "@/components/ui/Icon";
import { Skeleton } from "@/components/ui/Skeleton";
import { UserName } from "@/components/ui/UserName";
import { cx } from "@/components/ui/cx";
import { formatDateLong, formatTime, relativeStamp } from "@/lib/format";
import { recallApi, rememberApi, useApi, useNow } from "@/lib/hooks/useApi";
import type { TopicDetailDTO, TopicDTO } from "@/lib/types";
import { Linkified, LikeButton } from "./parts";
import { TopicMedia } from "./TopicMedia";
import { TopicMenu } from "./TopicMenu";

/* ------------------------------------------------------------------ */
/* Keeping the list and the open post in step                          */
/* ------------------------------------------------------------------ */

type TopicEvent = { type: "changed"; topic: TopicDTO } | { type: "removed"; id: string };
const listeners = new Set<(e: TopicEvent) => void>();

/** Tell every post list and the open post that a post changed (an upvote, a reply, an edit) or went away. */
export function emitTopic(e: TopicEvent) {
  for (const fn of listeners) fn(e);
}

/** Listen for emitTopic. */
export function useTopicEvents(handler: (e: TopicEvent) => void) {
  const ref = useRef(handler);
  useEffect(() => {
    ref.current = handler;
  });
  useEffect(() => {
    const fn = (e: TopicEvent) => ref.current(e);
    listeners.add(fn);
    return () => void listeners.delete(fn);
  }, []);
}

/** Posts clicked in a list, so the panel can show the post straight away while its chat loads. */
const seeds = new Map<string, TopicDTO>();
export function seedTopic(t: TopicDTO) {
  seeds.set(t.id, t);
  if (seeds.size > 50) seeds.delete(seeds.keys().next().value!);
}

const detailKey = (slug: string, id: string) => `topic:${slug}:${id}`;

/** Put a post's chat page where its chat looks first (useChat), so the chat opens already filled. */
function seedChat(slug: string, d: TopicDetailDTO) {
  rememberApi(`chat:${slug}::${d.thread.slug}`, { items: d.messages.items, hasOlder: d.messages.hasMore });
}

/** Load a post (and its chat's newest page) before it's opened: pointing at a card is a strong hint. */
const prefetching = new Set<string>();
export function prefetchTopic(slug: string, id: string) {
  const key = detailKey(slug, id);
  if (recallApi(key) || prefetching.has(key)) return;
  prefetching.add(key);
  TopicService.get(slug, id).then(
    (r) => {
      rememberApi(key, r.data);
      seedChat(slug, r.data);
      prefetching.delete(key);
    },
    () => prefetching.delete(key),
  );
}

type DetailState = ReturnType<typeof useApi<TopicDetailDTO>>;
interface Detail extends DetailState {
  slug: string;
  topicId: string;
  /** the post to draw: the loaded one, or the one clicked in the list while it loads */
  preview: TopicDTO | null;
  setTopic: (t: TopicDTO) => void;
}
const DetailCtx = createContext<Detail | null>(null);
const useDetail = () => {
  const d = useContext(DetailCtx);
  if (!d) throw new Error("TopicSide must sit inside <TopicDetailProvider>.");
  return d;
};

/**
 * Loads the open post (and its chat channel) for the right-hand panel while the board stays put in the middle.
 * With `topicId` null it does nothing.
 */
export function TopicDetailProvider({ slug, topicId, children }: { slug: string; topicId: string | null; children: ReactNode }) {
  const api = useApi(topicId ? () => TopicService.get(slug, topicId) : null, [slug, topicId], { key: topicId ? detailKey(slug, topicId) : undefined });
  const { setData, reload } = api;
  // a reply, upvote or edit somewhere else: refetch the post (what's on screen stays meanwhile)
  useRealtimeEvent(() => void reload(), { filter: (e) => e.type === "topic" && e.topicId === topicId, debounceMs: 500 });
  // an upvote or edit made in the list reaches the open post
  useTopicEvents((e) => {
    if (e.type === "changed" && e.topic.id === topicId) setData((d) => (d && d.topic !== e.topic ? { ...d, topic: e.topic } : d));
  });
  // and the other way round: what changes here (upvotes, reply count) shows in the list
  const loaded = api.data?.topic;
  useEffect(() => {
    if (loaded) emitTopic({ type: "changed", topic: loaded });
  }, [loaded]);

  const seed = topicId ? (seeds.get(topicId) ?? null) : null;
  const value = useMemo<Detail>(
    () => ({
      ...api,
      slug,
      topicId: topicId ?? "",
      preview: api.data?.topic ?? seed,
      setTopic: (next) => setData((d) => (d ? { ...d, topic: next } : d)),
    }),
    [api, slug, topicId, setData, seed],
  );
  return <DetailCtx.Provider value={value}>{children}</DetailCtx.Provider>;
}

/**
 * The open post in the right-hand panel, like a Discord forum post: a header (follow, upvote, ⋯), then the
 * post itself (picture, then text) at the start of its chat, then the replies, live, with the community's
 * normal chat (pictures, stickers, reactions, @mentions, "Jump to present").
 * `onClose` puts the board's sidebar back; `bare` leaves the close button to the drawer it sits in.
 */
/** `full`: the post fills the page (opened from your posts in the sidebar), with no board list beside it */
export function TopicSide({ onClose, bare, full }: { onClose: () => void; bare?: boolean; full?: boolean }) {
  // from a notification: ?m=<message id> opens on that message
  const focus = useSearchParams().get("m");
  const { preview: t, data: loaded, error, status, reload, slug, setTopic, topicId } = useDetail();
  const [who, setWho] = useState(false);
  // the post and its replies appear together: until both are in, one placeholder (no half-drawn post first).
  // A post loaded ahead (hovered in the list) is in the cache: use it straight away rather than a frame later.
  const data = loaded && loaded.topic.id === topicId ? loaded : topicId ? (recallApi<TopicDetailDTO>(detailKey(slug, topicId)) ?? null) : null;
  const threadId = data?.thread.id;
  useMemo(() => {
    if (data) seedChat(slug, data);
  }, [threadId]); // eslint-disable-line react-hooks/exhaustive-deps
  // deleted from the list beside it: nothing left to reply to
  useTopicEvents((e) => {
    if (e.type === "removed" && e.id === t?.id) onClose();
  });
  const update = (next: TopicDTO) => {
    setTopic(next);
    emitTopic({ type: "changed", topic: next });
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className={cx("flex min-h-14 shrink-0 items-center gap-1.5 border-b border-line pl-4", bare ? "pr-14" : "pr-2")}>
        <Icon name="topics" size={17} className="shrink-0 text-ink-muted" />
        <h2 className="min-w-0 flex-1 truncate text-[15px] font-semibold tracking-[-0.01em]" title={t?.title}>
          {t?.title ?? "Post"}
        </h2>
        {t && (
          <>
            <FollowButton topic={t} slug={slug} onChange={update} />
            <LikeButton upvote liked={t.liked} count={t.likeCount} canLike={t.canLike} onToggle={async () => (await TopicService.like(slug, t.id)).data} onChange={(n) => update({ ...t, liked: n.liked, likeCount: n.likeCount })} onWho={() => setWho(true)} />
            {who && <WhoReacted title="Upvoted by" load={() => TopicService.likers(slug, t.id)} onClose={() => setWho(false)} />}
            <TopicMenu
              topic={t}
              onChange={update}
              onRemoved={() => {
                emitTopic({ type: "removed", id: t.id });
                onClose();
              }}
            />
          </>
        )}
        {!bare && (
          <button type="button" onClick={onClose} aria-label="Close post" title="Close" className="inline-flex size-9 shrink-0 items-center justify-center rounded-full text-ink-muted transition hover:bg-raised hover:text-ink">
            <Icon name="x" size={18} />
          </button>
        )}
      </header>
      {!t && error ? (
        <div className="p-4">
          <SpaceError status={status} message={error} onRetry={reload} />
        </div>
      ) : !data || !t ? (
        <div className="relative min-h-0 flex-1 overflow-y-auto">
          <PostSkeleton t={t} full={full} />
        </div>
      ) : (
        <ChatPane focus={focus}
          fromTop
          look="rail"
          comments
          key={data.thread.id}
          space={{ slug }}
          channel={data.thread}
          isMember={t.canLike}
          gate={null}
          gateText="Join the community to comment."
          onRead={() => undefined}
          placeholder="Add a comment…"
          closedNote={t.locked ? "This post is locked. Only owners and admins can comment." : undefined}
          intro={(empty, count) => <PostIntro t={t} empty={empty} count={count} full={full} />}
        />
      )}
    </div>
  );
}

/** a reply in the rail look while it loads: the coloured line, the name and time, then one or two lines of words */
function ReplySkeleton({ name, lines, head = true }: { name: string; lines: string[]; head?: boolean }) {
  return (
    <div className={cx("px-4 sm:px-6", head && "mt-3")}>
      <div className="space-y-2 border-l-[3px] border-line py-1 pl-3">
        {head && (
          <div className="flex items-center gap-2">
            <Skeleton className={cx("h-3.5", name)} />
            <Skeleton className="h-3 w-10" />
          </div>
        )}
        {lines.map((w, i) => (
          <Skeleton key={i} className={cx("h-3.5", w)} />
        ))}
      </div>
    </div>
  );
}

/** the replies while they load: a few people, runs of different lengths, so it reads like a chat and not a grid */
function RepliesSkeleton() {
  return (
    <div className="pb-6" aria-hidden="true">
      <ReplySkeleton name="w-24" lines={["w-3/4"]} />
      <ReplySkeleton name="w-16" lines={["w-1/2", "w-2/3"]} />
      <ReplySkeleton name="w-24" head={false} lines={["w-2/5"]} />
      <ReplySkeleton name="w-28" lines={["w-5/6", "w-1/3"]} />
      <ReplySkeleton name="w-20" lines={["w-3/5"]} />
      <ReplySkeleton name="w-16" lines={["w-1/2"]} />
    </div>
  );
}

/**
 * The open post while it loads, shaped like the real one (Dec 2026): who and when, the title, the picture, the text,
 * the "replies" line, then replies in the rail look. With the post already known (opened from the list), the real
 * post shows straight away and only the replies wait.
 */
function PostSkeleton({ t, full }: { t?: TopicDTO | null; full?: boolean }) {
  return (
    <div role="status" aria-busy="true" aria-label="Loading the post">
      {t ? (
        <PostIntro t={t} empty={false} count={t.commentCount} full={full} />
      ) : (
        <div className="px-4 pt-5 pb-2 sm:px-5">
          <div className="flex items-center gap-2">
            <Skeleton className="size-[26px] rounded-full" />
            <Skeleton className="h-3.5 w-24" />
            <Skeleton className="h-3 w-12" />
          </div>
          <Skeleton className="mt-3 h-6 w-3/4" />
          <Skeleton className={cx("mt-3 aspect-[16/9] w-full rounded-control", full && "max-w-2xl")} />
          <div className="mt-3 space-y-2">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-11/12" />
            <Skeleton className="h-4 w-2/5" />
          </div>
          <div className="mt-5 flex items-center gap-3">
            <span className="h-px flex-1 bg-line" />
            <Skeleton className="h-3 w-16" />
            <span className="h-px flex-1 bg-line" />
          </div>
        </div>
      )}
      <RepliesSkeleton />
    </div>
  );
}

/** The post at the start of its chat: who and when, the title, tags, the picture, then the text. */
function PostIntro({ t, empty, count, full }: { t: TopicDTO; empty: boolean; /** replies in the chat below (the post's own count lags a moment after you reply) */ count: number; full?: boolean }) {
  const replies = Math.max(t.commentCount, count);
  const { user } = useAuth();
  const now = useNow();
  return (
    <article className="px-4 pt-5 pb-2 sm:px-5" aria-label={t.title}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-ink-muted">
        <ProfileTrigger handle={t.author.handle} className="inline-flex items-center gap-2 text-ink hover:underline">
          <Avatar name={t.author.displayName} src={t.author.avatarUrl} frame={t.author.avatarFrame} size={26} />
          <span className="text-[13px] font-semibold">
            <UserName name={t.author.displayName} effect={t.author.nameEffect} />
          </span>
        </ProfileTrigger>
        <span aria-hidden="true">·</span>
        <time dateTime={t.createdAt} title={`${formatDateLong(t.createdAt)} ${formatTime(t.createdAt)}`}>
          {now ? relativeStamp(t.createdAt, now) : ""}
        </time>
        {t.editedAt && <span>(edited)</span>}
        {t.pinned && (
          <span className="inline-flex items-center gap-1 font-semibold text-accent-text">
            <Icon name="pushpin" size={12} /> Pinned
          </span>
        )}
        {t.locked && (
          <span className="inline-flex items-center gap-1 font-semibold">
            <Icon name="lock" size={12} /> Locked
          </span>
        )}
      </div>
      <h1 className="mt-2.5 text-xl leading-snug font-bold tracking-[-0.02em] break-words">{t.title}</h1>
      {(t.postTag || t.tags.length > 0) && (
        <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Tags">
          {t.postTag && (
            <li className="flex">
              <PostTag tag={t.postTag} />
            </li>
          )}
          {t.tags.map((tag) => (
            <li key={tag} className="inline-flex h-6 items-center rounded-[6px] bg-raised px-2 text-[12px] font-medium text-ink-muted">
              {tag}
            </li>
          ))}
        </ul>
      )}
      <TopicMedia media={t.media} tall className={full ? "mt-3 max-w-2xl" : "mt-3"} mine={!!user && t.author.handle === user.handle} />
      {t.body && (
        <p className="mt-3 text-[15px] leading-relaxed break-words whitespace-pre-wrap">
          <Formatted text={t.body} plain={(words) => <Linkified text={words} />} />
        </p>
      )}
      {/* a Klique post linked in it: that post's card */}
      <PostLinkCards text={t.body} className="mt-3" />
      {/* its links' previews, as in chat (Dec 2026) */}
      {t.body ? <div className="mt-3 max-w-xl"><Embeds body={t.body} embeds={t.embeds} pending={t.embedsPending} /></div> : null}
      <div className="mt-5 flex items-center gap-3 text-[12px] font-semibold tracking-wide text-ink-muted uppercase">
        <span className="h-px flex-1 bg-line" />
        {empty ? "No comments yet" : `${replies} ${replies === 1 ? "comment" : "comments"}`}
        <span className="h-px flex-1 bg-line" />
      </div>
      {empty && t.canComment && <p className="mt-3 text-center text-sm text-ink-muted">Start the conversation.</p>}
    </article>
  );
}

/** Follow a post to hear about new replies (posting or replying follows it for you). */
function FollowButton({ topic: t, slug, onChange }: { topic: TopicDTO; slug: string; onChange: (t: TopicDTO) => void }) {
  const { requireAuth, user } = useAuth();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  async function toggle() {
    if (busy || !requireAuth()) return;
    setBusy(true);
    const next = !t.following;
    onChange({ ...t, following: next });
    try {
      await TopicService.follow(slug, t.id, next);
      toast(next ? "Following. You'll hear about new replies." : "Unfollowed", "success");
    } catch (e) {
      onChange({ ...t, following: !next });
      toast(errorMessage(e), "error");
    } finally {
      setBusy(false);
    }
  }
  // your own post: you always follow it, so a quiet "Following" label, nothing to press (Dec 2026)
  if (user && t.author.id === user.id) {
    return (
      <span title="You hear about every reply to your own post" className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-accent/15 px-2.5 text-[13px] font-semibold text-accent-text">
        <Icon name="bell" size={14} /> Following
      </span>
    );
  }
  return (
    <button
      type="button"
      onClick={() => void toggle()}
      aria-pressed={t.following}
      title={t.following ? "Following: you hear about new replies. Click to stop." : "Follow to hear about new replies"}
      className={cx("inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[13px] font-semibold transition", t.following ? "bg-accent/15 text-accent-text" : "text-ink-muted hover:bg-raised hover:text-ink")}
    >
      <Icon name="bell" size={15} /> {t.following ? "Following" : "Follow"}
    </button>
  );
}
