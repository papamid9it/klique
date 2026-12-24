"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { FeedService } from "@/app/services/FeedService";
import { postHref } from "@/components/domain/feed/PostCard";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/States";
import { cdn, videoPoster } from "@/lib/cdn";
import { usePaged } from "@/lib/hooks/useApi";
import { compactCount } from "@/lib/format";
import type { FeedPostDTO } from "@/lib/types";

/**
 * Your profile's Saved tab (Dec 2026): the posts you saved, newest saved first, three to a row. Only you see it. A post
 * that's gone or that you can't see any more has already dropped out on the server.
 */
export function SavedPosts({ onNavigate }: { onNavigate?: () => void }) {
  const { items, loading, loadingMore, error, hasMore, loadMore, reload } = usePaged<FeedPostDTO>((p) => FeedService.saved(p), [], { key: "saved-posts" });
  // more on its own near the end (Dec 2026, the approved profile design), like Instagram's saved grid; the button
  // stays for keyboards and for when the browser can't watch the scroll
  const end = useRef<HTMLDivElement>(null);
  const more = useRef(loadMore);
  more.current = loadMore;
  const busy = useRef(false);
  busy.current = loadingMore;
  useEffect(() => {
    const el = end.current;
    if (!el || !hasMore || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((seen) => {
      if (seen.some((e) => e.isIntersecting) && !busy.current) void more.current();
    }, { rootMargin: "0px 0px 600px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [hasMore, items.length]);
  return (
    <div>
      <p className="mb-3 flex items-center gap-1.5 text-[13px] text-ink-muted">
        <Icon name="lock" size={13} /> Only you can see what you&apos;ve saved.
      </p>
      {loading && !items.length ? (
        <div className="grid grid-cols-3 gap-1">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="aspect-[3/4] rounded-[6px]" />)}</div>
      ) : error ? (
        <ErrorState message={error} onRetry={reload} />
      ) : !items.length ? (
        <p className="rounded-card border border-dashed border-line p-6 text-center text-[14px] text-ink-muted">Nothing saved yet. Tap the bookmark on a post to keep it here.</p>
      ) : (
        <>
          <ul className="grid grid-cols-3 gap-1">
            {items.map((p) => {
              const first = p.media[0];
              const video = p.media.some((m) => m.kind === "video");
              const pic = first ? (first.kind === "video" ? (first.poster ?? videoPoster(first.url)) : first.url) : null;
              return (
                <li key={p.id}>
                  <Link href={postHref(p)} onClick={onNavigate} aria-label={`${video ? "Video" : first ? "Photo" : "Post"} in ${p.community.name}`} className="relative block aspect-[3/4] overflow-hidden rounded-[6px] bg-raised">
                    {pic ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={cdn(pic, { w: 320 })} alt="" loading="lazy" className="size-full object-cover" />
                    ) : (
                      <span className="line-clamp-5 block p-2 text-[12px] leading-snug text-ink">{p.title || p.caption}</span>
                    )}
                    {video && (
                      <span className="absolute bottom-1.5 left-1.5 inline-flex items-center gap-0.5 rounded-full bg-black/45 px-1.5 py-0.5 text-[11px] font-bold text-white">
                        <Icon name="play" size={10} className="fill-current" /> {compactCount(p.viewCount)}
                      </span>
                    )}
                    <span className="absolute top-1.5 right-1.5 text-accent drop-shadow">
                      <Icon name="bookmark" size={15} className="fill-current" />
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
          {hasMore && (
            <div ref={end} className="mt-3 flex justify-center">
              <Button size="sm" onClick={() => void loadMore()} disabled={loadingMore}>{loadingMore ? "Loading…" : "Show more"}</Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
