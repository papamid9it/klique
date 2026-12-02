"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { FeedService } from "@/app/services/FeedService";
import { useAuth } from "@/components/providers/AuthProvider";
import { pointsNote } from "@/lib/points";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { RowSkeleton } from "@/components/ui/Skeleton";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { softNavigate } from "@/lib/nav";
import type { CommunityDTO, FeedPostDTO } from "@/lib/types";
import { PostCard } from "./PostCard";
import { PostComposer } from "./PostComposer";
import { PostDialog } from "./PostDialog";
import { BackToTop } from "./BackToTop";
import { NewPostsPill, useNewerPosts, useRefreshKeys } from "./NewPosts";
import { FeedFooter, scrollerOf, useInfiniteFeed } from "./useInfiniteFeed";
import { useInDesktopApp } from "@/lib/hooks/useInDesktopApp";
import { postTagColor } from "@/lib/postTags";
import { cx } from "@/components/ui/cx";
import type { UserBrief } from "@/lib/types";

/**
 * A community's Posts section: pictures and videos with captions, newest first, one column, loading more as you
 * scroll (Back returns to the same spot). A post opens big (?p=<id>) with its comments.
 */
export function FeedPanel({ c }: { c: CommunityDTO }) {
  const sp = useSearchParams();
  const { user } = useAuth();
  const openId = sp.get("p");
  const [composing, setComposing] = useState(false);
  // a community tag picked (?tag=<id>, from the row below or a post's tag): only its posts
  const tags = c.postTags ?? [];
  const tagId = tags.some((g) => g.id === sp.get("tag")) ? sp.get("tag") : null;
  // New or Popular (most love and comments), and how far back
  const [order, setOrder] = useState<"new" | "popular">("new");
  const [since, setSince] = useState<"any" | "today" | "week" | "month" | "year">("any");
  // all of them behind one filter button, in a pop-up (Dec 2026); the button counts the ones on
  const [filtering, setFiltering] = useState(false);
  const activeFilters = [order !== "new", since !== "any", !!tagId].filter(Boolean).length;
  const pickTag = (id: string | null) => softNavigate(`/communities/${c.slug}?view=posts${id ? `&tag=${id}` : ""}`, { replace: true });
  const feed = useInfiniteFeed<FeedPostDTO>(`feed:${c.slug}:${tagId ?? ""}:${order}:${since}`, async (page, at) => (await FeedService.list(c.slug, page, at, tagId, order, since)).data, (p) => p.id);
  const items = feed.items ?? [];
  const setItems = feed.setItems;
  const [opened, setOpened] = useState<FeedPostDTO | null>(null);
  const patch = (p: FeedPostDTO) => {
    setItems((list) => list.map((x) => (x.id === p.id ? p : x)));
    setOpened((o) => (o && o.id === p.id ? p : o));
  };

  // the address says which post is open: from the list when it's there, else fetched (a shared link)
  useEffect(() => {
    if (!openId) return setOpened(null);
    const here = items.find((x) => x.id === openId);
    if (here) return setOpened(here);
    let live = true;
    FeedService.get(c.slug, openId).then(
      (r) => live && setOpened(r.data),
      () => live && setOpened(null),
    );
    return () => {
      live = false;
    };
  }, [openId, c.slug]); // eslint-disable-line react-hooks/exhaustive-deps

  // Refreshing, Reddit-style: the "New posts" pill, Posts clicked again while you're on it, and F5 / Ctrl+R in the
  // desktop app. The newest posts again, in place, then back to the top.
  const inApp = useInDesktopApp();
  const [newer, setNewer] = useState<UserBrief[]>([]);
  const busy = useRef(false);
  const toTop = () => scrollerOf(feed.anchor.current).scrollTo({ top: 0, behavior: "smooth" });
  const refresh = async () => {
    if (busy.current) return;
    busy.current = true;
    setNewer([]);
    toTop();
    try {
      await feed.load(true);
      toTop();
    } finally {
      busy.current = false;
    }
  };
  // "↑ New posts" only makes sense sorted by New over any time (Popular or a past range don't change with new posts)
  useNewerPosts(feed.items, async () => (await FeedService.list(c.slug, 1, undefined, tagId)).data.items, setNewer, order === "new" && since === "any");
  useRefreshKeys(() => void refresh(), {
    inApp,
    // the Posts link of this community, while Posts is what's on screen (and no post is open over it)
    isHere: (a) => {
      const here = new URLSearchParams(window.location.search);
      const to = new URLSearchParams(a.search);
      return a.pathname === window.location.pathname && to.get("view") === "posts" && !to.get("p") && here.get("view") === "posts" && !here.get("p");
    },
  });

  const tagQ = tagId ? `&tag=${tagId}` : "";
  const open = (p: FeedPostDTO) => softNavigate(`/communities/${c.slug}?view=posts${tagQ}&p=${p.id}`);
  const close = () => softNavigate(`/communities/${c.slug}?view=posts${tagQ}`);

  return (
    <div ref={feed.anchor as React.RefObject<HTMLDivElement>} className="mx-auto max-w-[730px] space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-ink">
            {/* the title is a link to this page: clicking it while here refreshes (useRefreshKeys) */}
            <Link href={`/communities/${c.slug}?view=posts`} scroll={false} className="hover:underline">
              Posts
            </Link>
          </h2>
          <p className="text-sm text-ink-muted">{c.feedPolicy === "admins" ? "Pictures and videos from the organisers." : `Pictures and videos from ${c.name}.`}</p>
        </div>
        <div className="flex items-center gap-2">
        {/* the filters: sort, how far back, a tag */}
        <button type="button" onClick={() => setFiltering(true)} aria-label={activeFilters ? `Filters, ${activeFilters} on` : "Filters"} title="Filters" className={cx("relative inline-flex size-9 items-center justify-center rounded-full transition", activeFilters ? "bg-ink text-canvas" : "bg-raised text-ink hover:bg-line")}>
          <Icon name="sliders" size={17} />
          {activeFilters > 0 && <span className="absolute -top-1 -right-1 flex size-[18px] items-center justify-center rounded-full bg-accent text-[11px] font-extrabold text-accent-ink">{activeFilters}</span>}
        </button>
        {c.canPostToFeed ? (
          <Button variant="primary" size="sm" onClick={() => setComposing(true)}>
            <Icon name="plus" size={15} /> New post
          </Button>
        ) : c.feedPolicy === "members" && c.viewer.pointsToPost ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-raised px-3 py-1.5 text-[12.5px] font-semibold text-ink-muted" title={pointsNote(c.viewer.pointsToPost, user?.points ?? 0)}>
            <Icon name="lock" size={13} /> Posting needs {c.viewer.pointsToPost.toLocaleString("en-NG")} points · you have {(user?.points ?? 0).toLocaleString("en-NG")}
          </span>
        ) : null}
        </div>
      </div>

      <Modal open={filtering} onClose={() => setFiltering(false)} title="Filter posts" size="sm">
        <div className="space-y-5">
          <FilterGroup title="Sort">
            <Pick on={order === "new"} onClick={() => setOrder("new")}>New</Pick>
            <Pick on={order === "popular"} onClick={() => setOrder("popular")}>Popular</Pick>
          </FilterGroup>
          <FilterGroup title="From">
            {([["any", "Any time"], ["today", "Today"], ["week", "This week"], ["month", "This month"], ["year", "This year"]] as const).map(([id, label]) => (
              <Pick key={id} on={since === id} onClick={() => setSince(id)}>{label}</Pick>
            ))}
          </FilterGroup>
          {tags.length > 0 && (
            <FilterGroup title="Tag">
              <Pick on={!tagId} onClick={() => pickTag(null)}>All</Pick>
              {tags.map((g) => (
                <Pick key={g.id} on={tagId === g.id} onClick={() => pickTag(g.id)}>
                  <span aria-hidden="true" className="size-2.5 rounded-full" style={{ background: postTagColor(g.color).bg }} />
                  {g.name}
                </Pick>
              ))}
            </FilterGroup>
          )}
          <div className="flex gap-2 pt-1">
            {activeFilters > 0 && (
              <Button className="flex-1" onClick={() => (setOrder("new"), setSince("any"), pickTag(null))}>
                Clear filters
              </Button>
            )}
            <Button variant="primary" className="flex-1" onClick={() => setFiltering(false)}>
              Done
            </Button>
          </div>
        </div>
      </Modal>

      {/* new posts since the newest one on screen: a pill that stays at the top as you scroll, like Reddit */}
      {newer.length > 0 && (
        <div className="pointer-events-none sticky top-3 z-20 -my-2.5 flex h-0 justify-center">
          <NewPostsPill authors={newer} onClick={() => void refresh()} className="pointer-events-auto" />
        </div>
      )}

      {!feed.items ? (
        feed.error ? <ErrorState message={feed.error} onRetry={() => void feed.load(true)} /> : <RowSkeleton rows={3} />
      ) : !items.length ? (
        <EmptyState icon="image" title={tagId ? "No posts with this tag yet" : "No posts yet"} action={c.canPostToFeed ? <Button variant="primary" onClick={() => setComposing(true)}>Share the first one</Button> : undefined}>
          {c.feedPolicy === "admins" ? "The organisers' pictures and videos will show up here." : "Pictures and videos from members will show up here."}
        </EmptyState>
      ) : (
        <ul className="space-y-5">
          {items.filter((p) => p.media.length > 0).map((p) => (
            <li key={p.id}>
              <PostCard post={p} onChange={patch} onRemoved={() => setItems((list) => list.filter((x) => x.id !== p.id))} onOpenComments={() => open(p)} />
            </li>
          ))}
        </ul>
      )}
      {items.length > 0 && <FeedFooter hasMore={feed.hasMore} error={feed.error} onRetry={() => void feed.load(false)} sentinel={feed.sentinel} end={`That's every post in ${c.name}.`} />}
      <BackToTop hidden={newer.length > 0} />

      {composing && (
        <PostComposer
          slug={c.slug}
          communityName={c.name}
          explicitAllowed={c.explicit}
          postTags={tags}
          onClose={() => setComposing(false)}
          onPosted={(p) => {
            setComposing(false);
            setItems((list) => [p, ...list.filter((x) => x.id !== p.id)]); // once, even if it was already there
          }}
        />
      )}
      <PostDialog post={opened} onChange={patch} onClose={close} focusComment={sp.get("c")} />
    </div>
  );
}

/** A titled row of choices in the filter pop-up. */
function FilterGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="mb-2 text-[13.5px] font-extrabold">{title}</p>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  );
}

/** One choice: a round pill, filled when it's the one on. */
function Pick({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} className={cx("inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-[13.5px] font-bold transition", on ? "bg-ink text-canvas" : "bg-raised text-ink hover:bg-line")}>
      {children}
    </button>
  );
}
