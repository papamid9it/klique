"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { FeedService } from "@/app/services/FeedService";
import { PostDialog } from "@/components/domain/feed/PostDialog";
import { Avatar } from "@/components/ui/Avatar";
import { cx } from "@/components/ui/cx";
import { cdn } from "@/lib/cdn";
import { useDataSaver } from "@/lib/hooks/useDataSaver";
import { postLinksIn, sharedPostIn, type PostLink } from "@/lib/post-link";
import type { FeedPostDTO, SharedPostDTO } from "@/lib/types";
import { viewsText } from "@/lib/views";

/*
 * A Klique post shared in a chat (Dec 2026, the approved "Shared posts in chat" design): the post itself is the
 * message, a tall picture with a play button (several photos: a stack mark), the community's picture and name at the
 * top (never who posted it), one line of its caption and its views at the bottom. No link text, no website box. Tap:
 * the post opens over the chat, and closing it leaves the chat where it was. Only the cover loads here, never the video.
 * What it shows comes from the server for this viewer (server/services/shared-post.service).
 */

const hosts = () => (typeof window === "undefined" ? [] : [window.location.hostname.toLowerCase()]);
/** the post link a message's card is for (the first one; any others stay links) */
export function usePostLink(body: string | null | undefined): PostLink | null {
  return useMemo(() => (body ? sharedPostIn(body, hosts()) : null), [body]);
}

/* cards for messages that came live (a live message never carries one): asked for a few at a time, kept for the visit */
const known = new Map<string, SharedPostDTO>();
const waiting = new Set<string>();
const subs = new Set<() => void>();
let tick = 0;
let timer: ReturnType<typeof setTimeout> | null = null;
function ask(id: string) {
  if (known.has(id) || waiting.has(id)) return;
  waiting.add(id);
  timer ??= setTimeout(() => {
    timer = null;
    const ids = [...waiting].slice(0, 50);
    void FeedService.sharedCards(ids)
      .then((r) => ids.forEach((x) => known.set(x, r.data[x] ?? { id: x, ok: false })))
      .catch(() => ids.forEach((x) => known.set(x, { id: x, ok: false })))
      .finally(() => {
        ids.forEach((x) => waiting.delete(x));
        tick++;
        subs.forEach((f) => f());
        if (waiting.size) ask([...waiting][0]);
      });
  }, 40);
}
const subscribe = (f: () => void) => (subs.add(f), () => void subs.delete(f));

/** the card for a link: the one the message came with, or asked for */
function useCard(link: PostLink, given?: SharedPostDTO): SharedPostDTO | undefined {
  useSyncExternalStore(subscribe, () => tick, () => 0);
  if (given) known.set(link.id, given);
  const card = given ?? known.get(link.id);
  useEffect(() => {
    if (!card) ask(link.id);
  }, [card, link.id]);
  return card;
}

/** the card's size: a video tall, a photo by its own shape within limits, fixed before anything loads */
export function cardSize(p: SharedPostDTO | undefined): { w: number; h: number } {
  if (!p || p.kind === "video") return { w: 206, h: 340 };
  if (!p.ok) return { w: 220, h: 0 };
  if (p.kind === "text") return { w: 206, h: 0 };
  const a = p.aspect && p.aspect > 0 ? p.aspect : 0.8;
  return { w: 180, h: Math.round(Math.min(300, Math.max(150, 180 / a))) };
}

export function SharedPostCard({ link, given, className }: { link: PostLink; given?: SharedPostDTO; className?: string }) {
  const p = useCard(link, given);
  const saver = useDataSaver().on;
  const [shown, setShown] = useState(false);
  const [open, setOpen] = useState<FeedPostDTO | null>(null);
  const [busy, setBusy] = useState(false);
  const size = cardSize(p);
  const openIt = async () => {
    if (!p?.ok || busy) return;
    if (saver && !shown && p.cover) return setShown(true);
    setBusy(true);
    try {
      setOpen((await FeedService.byId(p.id)).data);
    } catch {
      known.set(p.id, { id: p.id, ok: false });
      tick++;
      subs.forEach((f) => f());
    }
    setBusy(false);
  };
  if (p && !p.ok) {
    return (
      <div className={cx("w-[220px] rounded-[22px] border border-line bg-surface px-4 py-4 text-[14px] text-ink-muted", className)}>
        <b className="block text-[15px] text-ink">Post unavailable</b>
        It was deleted, or it&apos;s in a private community you&apos;re not in.
      </div>
    );
  }
  const views = p?.views ? viewsText(p.views) : "";
  const top = p?.community ? (
    <span className="absolute top-2.5 right-11 left-2.5 z-[2] flex items-center gap-2 text-[14px] font-bold text-white">
      <span className="shrink-0 rounded-full ring-[1.5px] ring-white"><Avatar name={p.community.name} src={p.community.picture} size={28} /></span>
      <span className="truncate [text-shadow:0_1px_2px_rgba(0,0,0,.5)]">{p.community.name}</span>
    </span>
  ) : null;
  if (p?.kind === "text") {
    return (
      <>
        <button type="button" onClick={() => void openIt()} aria-label={`Open post in ${p.community?.name ?? "Klique"}`} className={cx("relative block w-[206px] overflow-hidden rounded-[22px] p-3.5 pt-12 text-left", p.textBg ? "text-white" : "bg-raised text-ink", className)} style={p.textBg ? { background: p.textBg } : undefined}>
          {p.community ? (
            <span className="absolute top-2.5 right-3 left-2.5 flex items-center gap-2 text-[14px] font-bold">
              <Avatar name={p.community.name} src={p.community.picture} size={28} />
              <span className="truncate">{p.community.name}</span>
            </span>
          ) : null}
          <span className="line-clamp-5 text-[15px] leading-snug font-semibold">{p.caption}</span>
          {views ? <small className="mt-2 block text-[13px] opacity-75">{views}</small> : null}
        </button>
        {open ? <PostDialog post={open} onChange={setOpen} onClose={() => setOpen(null)} /> : null}
      </>
    );
  }
  const cover = p?.cover && (!saver || shown) ? cdn(p.cover, { w: 420 }) : "";
  return (
    <>
      <button
        type="button"
        onClick={() => void openIt()}
        aria-label={p ? `Open ${p.kind === "video" ? "video" : "post"} in ${p.community?.name ?? "Klique"}${p.caption ? `: ${p.caption}` : ""}` : "Shared post"}
        className={cx("relative block shrink-0 overflow-hidden rounded-[22px] bg-raised text-left", !p && "animate-pulse", className)}
        style={{ width: size.w, height: size.h }}
      >
        {cover ? <img src={cover} alt="" loading="lazy" decoding="async" className="absolute inset-0 size-full object-cover" /> : null}
        {p?.spoiler ? <span className="absolute inset-0 grid place-items-center text-[13px] font-bold text-white/80">Spoiler</span> : null}
        {saver && !shown && p?.cover ? <span className="absolute inset-x-0 top-1/2 mt-9 text-center text-[12px] font-semibold text-white/80">Tap to load</span> : null}
        {p ? <span aria-hidden className="pointer-events-none absolute inset-0 bg-[linear-gradient(#0009,#0000_24%,#0000_64%,#000b)]" /> : null}
        {top}
        {p?.kind === "video" ? (
          <span aria-hidden className="absolute top-1/2 left-1/2 z-[2] -mt-[29px] -ml-[29px] grid size-[58px] place-items-center rounded-full bg-black/65">
            <svg viewBox="0 0 24 24" className="ml-1 w-6"><path d="M5 3.5v17q0 1.5 1.4.8l14-8q1.2-.8 0-1.6l-14-8Q5 2 5 3.5z" fill="#fff" /></svg>
          </span>
        ) : null}
        {p && (p.count ?? 0) > 1 ? (
          <svg aria-hidden viewBox="0 0 24 24" className="absolute top-3 right-2.5 z-[2] size-6"><rect x="7" y="3" width="14" height="14" rx="3" fill="#fff" /><path d="M4 8v9q0 3 3 3h9" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" /></svg>
        ) : null}
        {p ? (
          <span className="absolute right-3 bottom-[11px] left-3 z-[2] text-[14px] leading-[1.3] text-white">
            {p.caption ? <span className="block truncate">{p.caption}</span> : null}
            {views ? <small className="block text-[13px] text-[#e6e7e2]">{views}</small> : null}
          </span>
        ) : null}
      </button>
      {open ? <PostDialog post={open} onChange={setOpen} onClose={() => setOpen(null)} /> : null}
    </>
  );
}

/**
 * Klique post links typed or pasted in a caption, a comment or a board post (Dec 2026, Jonah: "it should show like
 * this too"): each one's card under the words, the same card a chat shows (the community's name, never who posted;
 * a private one stays "unavailable"). At most `max`; the links stay in the words as links.
 */
export function PostLinkCards({ text, max = 2, className }: { text: string | null | undefined; max?: number; className?: string }) {
  const links = useMemo(() => {
    if (!text) return [];
    const seen = new Set<string>();
    return postLinksIn(text, hosts()).filter((l) => (seen.has(l.id) ? false : (seen.add(l.id), true))).slice(0, max);
  }, [text, max]);
  if (!links.length) return null;
  return (
    <div className={cx("flex flex-wrap gap-2", className)}>
      {links.map((l) => <SharedPostCard key={l.id} link={l} />)}
    </div>
  );
}
