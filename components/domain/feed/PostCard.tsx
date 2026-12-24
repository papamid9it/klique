"use client";

import { useViewOnScreen, viewsText } from "@/lib/views";
import { WhoReacted } from "./WhoReacted";
import { useRealtimeEvent } from "@/components/providers/RealtimeProvider";
import { PostTag } from "./PostTag";
import { checkReels, reelsReady } from "@/lib/reels-ready";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useState, useEffect, useRef } from "react";
import { errorMessage, isApiError } from "@/app/ApiCore";
import { FeedService } from "@/app/services/FeedService";
import { SpaceService } from "@/app/services/SpaceService";
import { OverflowMenu } from "@/components/domain/OverflowMenu";
import { GiftButton } from "@/components/domain/gifts/Gifts";
import { ShareButton, absoluteUrl } from "@/components/domain/ShareButton";
import { FeedMedia } from "./FeedMedia";
import { LongPost, TextCard } from "./TextPost";
import { ExplicitCover } from "./ExplicitCover";
import { ReportDialog } from "@/components/domain/ReportDialog";
import { ConfirmModal } from "@/components/domain/space/parts";
import { download } from "@/components/ui/MediaViewer";
import { Modal } from "@/components/ui/Modal";
import { MediaFitPicker } from "./MediaFitPicker";
import { useAuth } from "@/components/providers/AuthProvider";
import { ProfileTrigger } from "@/components/providers/ProfileCardProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { Cover } from "@/components/ui/Cover";
import { Icon } from "@/components/ui/Icon";
import { UserName } from "@/components/ui/UserName";
import { cx } from "@/components/ui/cx";
import { compactCount, relativeStamp } from "@/lib/format";
import { useNow } from "@/lib/hooks/useApi";
import { textStyleOf } from "@/lib/feedText";
import type { FeedPostDTO } from "@/lib/types";
import { VerifiedCheck } from "@/components/ui/VerifiedCheck";
import { PlanBadge } from "@/components/domain/account/PlanTab";

/** A post's own link: it opens over the feed you're on, and on its own page when opened directly. */
export const postHref = (p: Pick<FeedPostDTO, "id">) => `/p/${p.id}`;

/** Up · score · down, Reddit style. Flips at once; the server's counts follow (rolled back if it fails). */
/** Voting on a post: up, down, or the same again to take it back. Shows at once, then settles on the server's counts. */
/**
 * Save a post for later, or unsave it (Dec 2026): the bookmark fills lime at once, the server is told behind. Only
 * you see your saves; they're on your profile's Saved tab.
 */
export function useSave(p: FeedPostDTO, onChange: (p: FeedPostDTO) => void) {
  const toast = useToast();
  const { requireAuth } = useAuth();
  return async function save() {
    if (!requireAuth()) return;
    const next = !p.saved;
    onChange({ ...p, saved: next });
    try {
      await FeedService.setSaved(p.id, next);
      toast(next ? "Saved · find it on your profile" : "Removed from Saved");
    } catch (e) {
      onChange({ ...p, saved: !next });
      toast(errorMessage(e), "error");
    }
  };
}

/** The bookmark in a post's row of buttons (the feed, a post's page). */
export function SaveButton({ post, onChange }: { post: FeedPostDTO; onChange: (p: FeedPostDTO) => void }) {
  const save = useSave(post, onChange);
  return (
    <button type="button" onClick={() => void save()} aria-pressed={post.saved} aria-label={post.saved ? "Saved. Remove from Saved" : "Save"} title={post.saved ? "Saved" : "Save"} className={cx("inline-flex h-11 min-w-11 items-center justify-center px-1.5 transition", post.saved ? "text-accent-text" : "text-ink hover:text-ink-muted")}>
      <Icon name="bookmark" size={22} className={post.saved ? "fill-current" : undefined} />
    </button>
  );
}

export function useVote(p: FeedPostDTO, onChange: (p: FeedPostDTO) => void) {
  const toast = useToast();
  const { requireAuth } = useAuth();
  const [busy, setBusy] = useState(false);
  return async function vote(dir: 1 | -1) {
    if (busy || !requireAuth()) return;
    // a public community's posts take anyone's vote (suggested posts on the home feed); a private one needs you in
    if (!p.isMember && p.community.privacy !== "public") return toast(`Join ${p.community.name} to vote.`);
    const value = p.myVote === dir ? 0 : dir;
    const before = p;
    const up = p.upCount - (p.myVote === 1 ? 1 : 0) + (value === 1 ? 1 : 0);
    const down = p.downCount - (p.myVote === -1 ? 1 : 0) + (value === -1 ? 1 : 0);
    onChange({ ...p, myVote: value, upCount: up, downCount: down });
    setBusy(true);
    try {
      const res = await FeedService.vote(p.community.slug, p.id, value);
      onChange({ ...p, ...res.data });
    } catch (e) {
      onChange(before);
      toast(errorMessage(e), "error");
    } finally {
      setBusy(false);
    }
  };
}

export function VoteControl({ post: p, onChange }: { post: FeedPostDTO; onChange: (p: FeedPostDTO) => void }) {
  const vote = useVote(p, onChange);
  const loved = p.myVote === 1;
  const [who, setWho] = useState(false);
  return (
    <span className="inline-flex items-center">
      <button type="button" onClick={() => void vote(1)} aria-pressed={loved} aria-label={loved ? `Take your love back, ${p.upCount} loves` : `Love, ${p.upCount} loves`} title={loved ? "Take your love back" : "Love"} data-vote={p.myVote} className={cx("inline-flex h-11 min-w-11 items-center justify-center px-1.5 transition-colors", loved ? "text-[#ff3040]" : "text-ink hover:text-[#ff3040]")}>
        <Icon name="heart" size={21} className={cx(loved && "fill-current")} />
      </button>
      {/* the count: who loved it */}
      {p.upCount > 0 && (
        <button type="button" onClick={() => setWho(true)} aria-label={`See who loved it, ${p.upCount}`} title="See who loved it" className="-ml-1 h-11 pr-1.5 text-[14px] font-semibold tabular-nums text-ink hover:underline">
          {compactCount(p.upCount)}
        </button>
      )}
      {who && <WhoReacted title="Loved by" load={() => FeedService.loves(p.community.slug, p.id)} onClose={() => setWho(false)} />}
    </span>
  );
}

/**
 * A post as a card, Instagram style: who posted (and where, on the home feed), the pictures or video, votes and
 * comments, then the caption. `trending` marks a post from a public community you're not in, with a Join button.
 */
export function PostCard({ post: p, onChange, onRemoved, onOpenComments, showCommunity, trending }: { post: FeedPostDTO; onChange: (p: FeedPostDTO) => void; onRemoved: () => void; onOpenComments: () => void; showCommunity?: boolean; trending?: boolean }) {
  // a view (Dec 2026): at least half of it on screen for a second (a video: 2), not while scrolling past
  const card = useRef<HTMLElement>(null);
  useViewOnScreen(card, p.id, p.media.some((m) => m.kind === "video") ? 2000 : 1000);
  // someone else loved it or commented: its counts update at once
  useRealtimeEvent(
    () => void FeedService.get(p.community.slug, p.id).then((r) => onChange(r.data), () => {}),
    { filter: (e) => e.type === "post" && e.postId === p.id, debounceMs: 600 },
  )
  const now = useNow();
  const toast = useToast();
  const { requireAuth, user } = useAuth();
  useEffect(() => {
    if (user) checkReels();
  }, [user]);
  const router = useRouter();
  const [deleting, setDeleting] = useState(false);
  const [fitting, setFitting] = useState(false);
  // the picture or video on screen (several in the post), for "Save this one"
  const [shownAt, setShownAt] = useState(0);
  const [reporting, setReporting] = useState(false);
  const [joining, setJoining] = useState(false);
  const vote = useVote(p, onChange);
  // no pictures or video: a coloured card (short text) or a title and text (long), lib/feedText
  const style = textStyleOf(p);

  async function join() {
    if (!requireAuth()) return;
    setJoining(true);
    try {
      const res = await SpaceService.join(p.community.slug);
      toast(res.data.message, "success");
      if (res.data.status === "joined" || res.data.status === "already_member") onChange({ ...p, isMember: true });
    } catch (e) {
      // it asks entry questions: answered on its own page, where they open at once
      if (isApiError(e) && e.code === "screening") return void router.push(`/communities/${p.community.slug}?join=1`);
      toast(errorMessage(e), "error");
    } finally {
      setJoining(false);
    }
  }

  const menu = [
    { label: "Copy link", icon: "link" as const, onSelect: () => void navigator.clipboard?.writeText(absoluteUrl(postHref(p))).then(() => toast("Link copied", "success")) },
    // Download (like TikTok's): when its poster allows it, or it's yours; each picture or video opens to save
    // several: "Save this one" (the one on screen) or all of them, one after another
    ...(p.canDownload !== false && p.media.length > 1
      ? [
          { label: "Save this one", icon: "download" as const, onSelect: () => void download((p.media[shownAt] ?? p.media[0]).url) },
          { label: `Save all ${p.media.length}`, icon: "download" as const, onSelect: () => void p.media.reduce((c, m) => c.then(() => download(m.url)), Promise.resolve()) },
        ]
      : p.canDownload !== false && p.media.length
        ? [{ label: "Download", icon: "download" as const, onSelect: () => void download(p.media[0].url) }]
        : []),
    // its poster: let others save it, or not
    ...(p.canEdit && p.media.length ? [{ label: p.allowDownload === false ? "Allow downloads" : "Turn off downloads", icon: "download" as const, onSelect: () => void FeedService.setDownload(p.community.slug, p.id, p.allowDownload === false).then((r) => (onChange(r.data), toast(r.data.allowDownload === false ? "Only you can download it now" : "People can download it now", "success")), (e) => toast(errorMessage(e), "error")) }] : []),
    { label: "Report post", icon: "flag" as const, danger: true, onSelect: () => setReporting(true) },
    // in a community that allows explicit content: the poster and its owner and admins mark posts explicit (blurred)
    ...(p.community.explicit && p.canDelete
      ? [{ label: p.explicit ? "Not explicit" : "Mark as explicit", icon: "eye" as const, onSelect: () => void FeedService.setExplicit(p.community.slug, p.id, !p.explicit).then((r) => onChange(r.data), (e) => toast(errorMessage(e), "error")) }]
      : []),
    // (spoiler is chosen when the post is made, not changed from here)
    // the poster: change how the picture or video shows in the post (cover, black background, backdrop)
    ...(p.canEdit && p.media.length ? [{ label: "How it shows", icon: "image" as const, onSelect: () => setFitting(true) }] : []),
    ...(p.canDelete ? [{ label: "Delete post", icon: "trash" as const, danger: true, onSelect: () => setDeleting(true) }] : []),
  ];

  return (
    <article ref={card} className="rounded-card border border-line bg-surface p-4" aria-label={`Post by ${p.author.displayName}`}>
      {trending && (
        <p className="mb-2.5 flex items-center gap-1.5 text-[12px] font-medium text-ink-muted">
          <Icon name="asterisk" size={12} className="text-accent-text" /> Suggested · from {p.community.name}
        </p>
      )}
      <header className="flex items-center gap-2.5">
        {showCommunity ? (
          <Link href={`/communities/${p.community.slug}?view=posts`} className="relative block size-8 shrink-0 overflow-hidden rounded-[10px]" aria-label={p.community.name}>
            <Cover src={p.community.coverImage} seed={p.community.id} interest={p.community.interest} className="size-full" />
          </Link>
        ) : (
          <ProfileTrigger handle={p.author.handle} className="shrink-0 rounded-full">
            <Avatar name={p.author.displayName} src={p.author.avatarUrl} frame={p.author.avatarFrame} size={32} badge={!showCommunity && p.roleBadge ? { icon: p.roleBadge.icon, label: p.roleBadge.name } : null} />
          </ProfileTrigger>
        )}
        <div className="min-w-0 flex-1 leading-tight">
          {showCommunity && (
            <Link href={`/communities/${p.community.slug}?view=posts`} className="flex min-w-0 items-center gap-1 text-[13.5px] font-semibold hover:underline">
              <span className="truncate">{p.community.name}</span>
              <VerifiedCheck on={p.community.verified} size={13} />
            </Link>
          )}
          <p className={cx("flex min-w-0 items-center gap-1.5 text-ink-muted", showCommunity ? "text-[12px]" : "text-[13.5px]")}>
            <ProfileTrigger handle={p.author.handle} className={cx("truncate hover:underline", !showCommunity && "font-semibold text-ink")}>
              <UserName name={p.author.displayName} effect={p.author.nameEffect} />
              {p.author.badge && <PlanBadge plan={p.author.badge} size={13} className="ml-[2px]" />}
            </ProfileTrigger>
            <span aria-hidden="true">·</span>
            <time dateTime={p.createdAt} className="shrink-0 text-[12px]">
              {now ? relativeStamp(p.createdAt, now) : ""}
            </time>
            {/* views (Dec 2026, like the reel caption): once there are some */}
            {p.viewCount > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="inline-flex shrink-0 items-center gap-0.5 text-[12px]" title="Views">
                  <Icon name="play" size={10} className="fill-current" /> {viewsText(p.viewCount)}
                </span>
              </>
            )}
          </p>
        </div>
        {trending && !p.isMember && (
          <Button size="sm" variant="primary" loading={joining} onClick={() => void join()}>
            Join
          </Button>
        )}
        <OverflowMenu items={menu} label="Post options" />
      </header>

      {/* the community's tag (Reddit's flair), above the title; it shows the community's posts with that tag */}
      {p.postTag && (
        <div className="mt-2.5 flex">
          <PostTag tag={p.postTag} href={`/communities/${p.community.slug}?view=posts&tag=${p.postTag.id}`} />
        </div>
      )}
      {/* the title leads (every post has one now); the caption shows only when the post is opened. Older posts
          without a title show their caption's start instead */}
      {!style && (p.title || p.caption) && (
        <button type="button" onClick={onOpenComments} className="mt-2.5 block w-full text-left">
          <span className="line-clamp-3 text-[17px] leading-snug font-semibold break-words text-ink">{p.title || p.caption}</span>
        </button>
      )}

      {/* a tap opens the post; a double tap loves it (love is never taken back by a double tap) */}
      {(p.media.length > 0 || style === "card") && (
        <div className="mt-3">
          <ExplicitCover explicit={p.explicit} spoiler={p.spoiler}>
            {p.media.length > 0 ? <FeedMedia media={p.media} fit={p.mediaFit} onIndex={setShownAt} onOpen={p.explicit || !user || !reelsReady() ? onOpenComments : () => router.push(`/reels?start=${p.id}&from=${Date.now()}`)} onDoubleTap={() => p.myVote !== 1 && void vote(1)} /> : <TextCard post={p} onOpen={onOpenComments} onDoubleTap={() => p.myVote !== 1 && void vote(1)} />}
          </ExplicitCover>
        </div>
      )}
      {style === "long" && (
        <div className="mt-2.5">
          <ExplicitCover explicit={p.explicit} spoiler={p.spoiler}>
            <LongPost post={p} clamp onOpen={onOpenComments} />
          </ExplicitCover>
        </div>
      )}

      <div className="mt-1.5 -ml-1.5 flex flex-wrap items-center gap-0.5">
        <VoteControl post={p} onChange={onChange} />
        <button type="button" onClick={onOpenComments} aria-label={`${p.commentCount} comments`} className="inline-flex h-11 min-w-11 items-center justify-center gap-1.5 px-1.5 text-[14px] font-semibold text-ink transition hover:text-ink-muted">
          <Icon name="comments" size={22} />
          {p.commentCount > 0 && <span className="tabular-nums">{compactCount(p.commentCount)}</span>}
        </button>
        <ShareButton path={postHref(p)} text={p.title || p.caption ? `${(p.title || p.caption).slice(0, 80)} · ${p.community.name}` : `A post in ${p.community.name}`} variant="pill" size="sm" iconOnly />
        <GiftButton target={{ type: "post", id: p.id }} authorId={p.author.id} off={!!p.community.explicit} variant="pill" />
        <SaveButton post={p} onChange={onChange} />
      </div>

      {fitting && (
        <Modal open onClose={() => setFitting(false)} title="How it shows" size="sm">
          <MediaFitPicker
            media={p.media}
            value={p.mediaFit}
            onChange={(f) =>
              void FeedService.setMediaFit(p.community.slug, p.id, f).then(
                (r) => {
                  onChange(r.data);
                  setFitting(false);
                  toast("Saved", "success");
                },
                (e) => toast(errorMessage(e), "error"),
              )
            }
          />
        </Modal>
      )}
      <ConfirmModal
        open={deleting}
        onClose={() => setDeleting(false)}
        title="Delete this post?"
        description="The post, its votes and its comments are removed for everyone. This can't be undone."
        confirmLabel="Delete post"
        onConfirm={async () => {
          await FeedService.remove(p.community.slug, p.id);
          toast("Post deleted", "success");
          setDeleting(false);
          onRemoved();
        }}
      />
      <ReportDialog open={reporting} onClose={() => setReporting(false)} targetType="feedPost" targetId={p.id} subject="this post" />
    </article>
  );
}
