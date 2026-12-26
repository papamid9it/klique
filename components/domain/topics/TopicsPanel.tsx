"use client";

import { Linkified } from "@/components/ui/Linkified";
import { postTagColor } from "@/lib/postTags";
import { useState } from "react";
import { TopicService } from "@/app/services/TopicService";
import { useAuth } from "@/components/providers/AuthProvider";
import { useRealtimeEvent } from "@/components/providers/RealtimeProvider";
import { Button } from "@/components/ui/Button";
import { MoreOnScroll } from "@/components/ui/MoreOnScroll";
import { Icon } from "@/components/ui/Icon";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { Skeleton } from "@/components/ui/Skeleton";
import { cx } from "@/components/ui/cx";
import { useDebounced, usePaged } from "@/lib/hooks/useApi";
import type { BoardDTO, PostTagDTO, TopicDTO, TopicSort } from "@/lib/types";
import { TopicFormModal } from "./TopicFormModal";
import { TopicRow } from "./TopicRow";
import { emitTopic, seedTopic, useTopicEvents } from "./TopicThread";
import { topicHref } from "./TopicMenu";
import { softNavigate } from "@/lib/nav";

const SORTS: { id: TopicSort; label: string }[] = [
  { id: "active", label: "Active" },
  { id: "hot", label: "Hot" },
  { id: "new", label: "New" },
  { id: "top", label: "Top" },
];

/**
 * A community's board, like a Discord forum channel: post cards (tags, title, a taste of the text, a thumbnail,
 * upvotes, replies, last activity). Opening one (`openId`) shows the post and its chat in the right-hand panel;
 * the list stays here, scrolled where it was. Tags filter the board.
 */
export function TopicsPanel({ slug, communityName, isMember, openId, board, postTags = [] }: { slug: string; communityName: string; isMember: boolean; openId: string | null; board: BoardDTO | null; /** the community's tags (lib/postTags) */ postTags?: PostTagDTO[] }) {
  if (!board) return <EmptyState icon="topics" title="No boards yet">Admins can add boards from the sidebar, like Updates or Projects.</EmptyState>;
  return <Board key={board.slug} slug={slug} communityName={communityName} isMember={isMember} board={board} openId={openId} postTags={postTags} />;
}

function Board({ slug, communityName, isMember, board, openId, postTags }: { slug: string; communityName: string; isMember: boolean; board: BoardDTO; openId: string | null; postTags: PostTagDTO[] }) {
  const { requireAuth } = useAuth();
  const [sort, setSort] = useState<TopicSort>("active");
  const [q, setQ] = useState("");
  const [tag, setTag] = useState<string | null>(null);
  // All posts, or only the ones you follow (yours are followed for you), as in the phone app
  // All posts, the ones you follow, or only your own ("Mine", Dec 2026)
  const [which, setWhich] = useState<"all" | "following" | "mine">("all");
  const following = which === "following";
  const mine = which === "mine";
  const dq = useDebounced(q.trim(), 350);
  const [creating, setCreating] = useState(false);
  const { items, loading, loadingMore, error, hasMore, loadMore, reload, setItems } = usePaged<TopicDTO>((page) => TopicService.list(slug, { board: board.slug, sort, q: dq || undefined, tag: tag ?? undefined, following: following || undefined, mine: mine || undefined, page }), [slug, board.slug, sort, dq, tag, following, mine], {
    keepPrevious: true,
    key: `topics:${slug}:${board.slug}:${sort}:${dq}:${tag ?? ""}:${following ? "f" : mine ? "m" : ""}`,
  });
  // someone else replies to a post on this board: refresh, so in "Active" it moves up
  useRealtimeEvent(() => void reload(), { filter: (e) => sort === "active" && e.type === "topic" && items.some((x) => x.id === e.topicId), debounceMs: 1500 });
  // likes, comments and edits made in the open topic show here too
  useTopicEvents((e) => {
    if (e.type === "changed")
      setItems((prev) => {
        const was = prev.find((x) => x.id === e.topic.id);
        if (!was || was === e.topic) return prev;
        // a new comment bumps the post to the top in "Active" (under the pinned ones)
        if (sort === "active" && e.topic.lastActivityAt > was.lastActivityAt && !e.topic.pinned) {
          const rest = prev.filter((x) => x.id !== e.topic.id);
          const at = rest.findIndex((x) => !x.pinned);
          return at < 0 ? [...rest, e.topic] : [...rest.slice(0, at), e.topic, ...rest.slice(at)];
        }
        return prev.map((x) => (x.id === e.topic.id ? e.topic : x));
      });
    else setItems((prev) => (prev.some((x) => x.id === e.id) ? prev.filter((x) => x.id !== e.id) : prev));
  });

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-bold text-ink">{board.name}</h2>
        {board.description && <p className="text-sm text-ink-muted"><Linkified text={board.description} /></p>}
        {board.postPolicy === "admins" && <p className="eyebrow mt-1">Only owners and admins post here</p>}
      </div>
      {isMember && (
        <div role="tablist" aria-label="Which posts" className="flex border-b border-line">
          {([{ on: "all", label: "All posts" }, { on: "following", label: "Following" }, { on: "mine", label: "Mine" }] as const).map((x) => (
            <button key={x.label} type="button" role="tab" aria-selected={which === x.on} onClick={() => setWhich(x.on)} className={cx("-mb-px h-10 flex-1 border-b-2 text-sm font-semibold transition sm:flex-none sm:px-6", which === x.on ? "border-ink text-ink" : "border-transparent text-ink-muted hover:text-ink")}>
              {x.label}
            </button>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <div role="tablist" aria-label="Sort posts" className="inline-flex rounded-full border border-line bg-surface p-0.5">
          {SORTS.map((s) => (
            <button key={s.id} type="button" role="tab" aria-selected={sort === s.id} onClick={() => setSort(s.id)} className={cx("h-8 rounded-full px-3.5 text-[13px] font-semibold transition", sort === s.id ? "bg-accent text-accent-ink" : "text-ink-muted hover:text-ink")}>
              {s.label}
            </button>
          ))}
        </div>
        <label className="relative min-w-40 flex-1">
          <span className="sr-only">Search posts</span>
          <Icon name="search" size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-muted" />
          <input type="search" maxLength={80} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search posts" className="h-9 w-full rounded-full border border-line bg-surface pr-3 pl-9 text-sm text-ink placeholder:text-ink-muted/70 focus:border-accent-text focus:outline-none" />
        </label>
        {board.canPost ? (
          <Button variant="primary" size="sm" onClick={() => setCreating(true)}>
            <Icon name="plus" size={15} /> New post
          </Button>
        ) : isMember ? null : (
          <Button variant="secondary" size="sm" onClick={() => requireAuth()}>
            Join to post
          </Button>
        )}
      </div>

      {/* the community's tags: All, then each (as on its Posts) */}
      {postTags.length > 0 && (
        <div role="tablist" aria-label="Filter by tag" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-0.5">
          <button type="button" role="tab" aria-selected={!tag} onClick={() => setTag(null)} className={cx("inline-flex h-8 shrink-0 items-center rounded-[6px] border px-3 text-[13.5px] font-semibold", !tag ? "border-ink bg-ink text-canvas" : "border-line text-ink hover:bg-raised")}>
            All
          </button>
          {postTags.map((g) => (
            <button key={g.id} type="button" role="tab" aria-selected={tag === g.id} onClick={() => setTag(tag === g.id ? null : g.id)} className={cx("inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[6px] border px-3 text-[13.5px] font-semibold", tag === g.id ? "border-ink bg-ink text-canvas" : "border-line text-ink hover:bg-raised")}>
              <span aria-hidden="true" className="size-2.5 rounded-[3px]" style={{ background: postTagColor(g.color).bg }} />
              {g.name}
            </button>
          ))}
        </div>
      )}
      {/* an older post's typed tag picked */}
      {tag && !postTags.some((g) => g.id === tag) && (
        <p className="flex items-center gap-2 text-sm text-ink-muted">
          Tagged
          <button type="button" onClick={() => setTag(null)} className="inline-flex items-center gap-1.5 rounded-full bg-accent px-2.5 py-0.5 text-[12.5px] font-semibold text-accent-ink" aria-label={`Clear the tag filter ${tag}`}>
            {tag} <Icon name="x" size={11} />
          </button>
        </p>
      )}
      {loading && items.length === 0 ? (
        <TopicsSkeleton />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void reload()} />
      ) : items.length === 0 && mine && !dq && !tag ? (
        <EmptyState icon="topics" title="You haven’t posted here yet">Your posts on {board.name} show here.</EmptyState>
      ) : items.length === 0 && following && !dq && !tag ? (
        <EmptyState icon="topics" title="You’re not following any posts here">Follow a post to keep it here and hear about new replies. Your own posts show here too.</EmptyState>
      ) : items.length === 0 ? (
        <EmptyState icon="topics" title={dq || tag ? "No posts match" : `Nothing in ${board.name} yet`} action={board.canPost && !dq && !tag ? <Button variant="primary" onClick={() => setCreating(true)}>Write the first post</Button> : undefined}>
          {dq || tag ? "Try different words, or another tag." : `Posts are for longer conversations in ${communityName}: each one gets its own chat for replies.`}
        </EmptyState>
      ) : (
        <ul className={cx("space-y-3 transition-opacity", loading && "opacity-60")} aria-busy={loading || undefined}>
          {items.map((t) => (
            <li key={t.id}>
              <TopicRow topic={t} active={t.id === openId} onTag={setTag} onChange={(n) => emitTopic({ type: "changed", topic: n })} onRemoved={() => emitTopic({ type: "removed", id: t.id })} />
            </li>
          ))}
        </ul>
      )}

      {!loading && <MoreOnScroll hasMore={hasMore} loading={loadingMore} count={items.length} onLoad={loadMore} />}

      {creating && (
        <TopicFormModal
          slug={slug}
          communityName={communityName}
          board={board.slug}
          postTags={postTags}
          onClose={() => setCreating(false)}
          onSaved={(t) => {
            setCreating(false);
            // straight to the top of the list, and open beside it
            setItems((prev) => {
              const rest = prev.filter((x) => x.id !== t.id);
              const at = rest.findIndex((x) => !x.pinned);
              return at < 0 ? [...rest, t] : [...rest.slice(0, at), t, ...rest.slice(at)];
            });
            seedTopic(t);
            softNavigate(topicHref(t));
          }}
        />
      )}
    </div>
  );
}


/** a few widths so the loading cards don't look like copies of each other */
const SKELETON_ROWS = [
  { title: "w-3/5", a: "w-11/12", b: "w-2/5", pic: true },
  { title: "w-1/2", a: "w-4/5", b: "w-3/5", pic: false },
  { title: "w-2/3", a: "w-full", b: "w-1/3", pic: true },
  { title: "w-2/5", a: "w-3/4", b: "w-1/2", pic: true },
  { title: "w-3/4", a: "w-5/6", b: "w-2/5", pic: false },
  { title: "w-1/2", a: "w-2/3", b: "w-1/4", pic: true },
];

/** Board posts while they load, shaped like the cards (TopicRow): the title, two lines of who and what, the counts row, and the picture on the right. */
export function TopicsSkeleton() {
  return (
    <ul className="space-y-3" role="status" aria-label="Loading posts">
      {SKELETON_ROWS.map((r, i) => (
        <li key={i} className="flex gap-4 rounded-card border border-line bg-surface p-4">
          <div className="min-w-0 flex-1">
            <Skeleton className={`h-[18px] ${r.title}`} />
            <div className="mt-2 space-y-1.5">
              <Skeleton className={`h-3.5 ${r.a}`} />
              <Skeleton className={`h-3.5 ${r.b}`} />
            </div>
            <div className="mt-2.5 flex h-7 items-center gap-3">
              <Skeleton className="h-4 w-10 rounded-full" />
              <Skeleton className="h-4 w-10 rounded-full" />
              <Skeleton className="h-3 w-14" />
            </div>
          </div>
          {r.pic && <Skeleton className="size-20 shrink-0 self-center rounded-control sm:size-24" />}
        </li>
      ))}
    </ul>
  );
}
