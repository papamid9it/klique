"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { errorMessage } from "@/app/ApiCore";
import { useMediaViewer } from "@/components/providers/MediaViewerProvider";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { Tabs } from "@/components/ui/Tabs";
import { cx } from "@/components/ui/cx";
import { cdn } from "@/lib/cdn";
import { chatFileInfo, chatVideoPoster, isChatFile, isChatVideo } from "@/lib/media-size";
import type { ChatMediaItemDTO, ChatMediaKind, ChatMediaPageDTO, Envelope } from "@/lib/types";

type Load = (q: { kind: ChatMediaKind; before?: string | null }) => Promise<Envelope<ChatMediaPageDTO>>;

/** One shared picture, video or file as a square tile (a video shows its still with ▶; a file its kind). */
function Tile({ item, onOpen }: { item: ChatMediaItemDTO; onOpen: () => void }) {
  if (isChatFile(item.url)) {
    const f = chatFileInfo(item.url);
    return (
      <a href={f.url} target="_blank" rel="noopener noreferrer" download={f.name} title={f.name} className="flex aspect-square flex-col items-center justify-center gap-1 rounded-[10px] bg-raised p-2 text-center text-ink-muted transition hover:bg-line">
        <Icon name="file" size={22} />
        <span className="line-clamp-2 text-[11px] leading-tight break-all text-ink">{f.name}</span>
      </a>
    );
  }
  return <PictureTile item={item} onOpen={onOpen} />;
}

/** pictures already looked at this visit (opened, or swiped past in the viewer): shown sharp, no blur, afterwards */
const seen = new Set<string>();
const markSeen = (urls: string[]) => urls.forEach((u) => seen.add(u));

/** A picture or video square: a blurred tiny copy at once, the sharp one fading in over it (Dec 2026). */
function PictureTile({ item, onOpen }: { item: ChatMediaItemDTO; onOpen: () => void }) {
  const [loaded, setLoaded] = useState(() => seen.has(item.url));
  const video = isChatVideo(item.url);
  const src = video ? chatVideoPoster(item.url) : item.url;
  return (
    <button type="button" onClick={onOpen} aria-label={video ? "Open video" : "Open picture"} className="group relative block aspect-square overflow-hidden rounded-[10px] bg-raised">
      {/* the blur only until the sharp one is in (already in the browser's cache: straight away, no blur) */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {!loaded && <img src={cdn(src, { w: 24, h: 24, fit: "fill" })} alt="" aria-hidden="true" className="absolute inset-0 size-full scale-110 object-cover blur-md" />}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img ref={(el) => void (el?.complete && el.naturalWidth && !loaded && setLoaded(true))} src={cdn(src, { w: 240, h: 240, fit: "fill" })} alt="" loading="lazy" onLoad={() => setLoaded(true)} className={cx("relative size-full object-cover group-hover:brightness-110", loaded ? "opacity-100" : "opacity-0 transition-opacity duration-200")} />
      {video && (
        <span className="absolute inset-0 flex items-center justify-center">
          <span className="flex size-8 items-center justify-center rounded-full bg-black/55 text-white">
            <Icon name="play" size={14} />
          </span>
        </span>
      )}
    </button>
  );
}

/**
 * "Media and links" in a chat's info (as in the app, Dec 2026): how many, the last few pictures, and See all, which
 * opens them all in a window with Media and Links tabs. `load` fetches a page for the chat (a DM, a group, a community).
 */
export function ChatMedia({ load, cacheKey, className }: { load: Load; cacheKey: string; className?: string }) {
  const view = useMediaViewer();
  const [first, setFirst] = useState<ChatMediaPageDTO | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let dead = false;
    void load({ kind: "media" }).then((r) => !dead && setFirst(r.data), () => {});
    return () => {
      dead = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cacheKey]);
  const counts = first?.counts ?? { media: 0, links: 0 };
  if (!first || (!counts.media && !counts.links)) return null;
  const items = first.items.slice(0, 6);
  const pictures = first.items.filter((i) => !isChatFile(i.url) && !isChatVideo(i.url)).map((i) => i.url);
  return (
    <section className={cx("space-y-2.5", className)}>
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-[13.5px] font-extrabold">Media and links</h3>
        <button type="button" onClick={() => setOpen(true)} className="text-[13px] font-bold text-ink-muted hover:text-ink">
          See all {counts.media + counts.links > 0 ? `(${counts.media + counts.links})` : ""}
        </button>
      </div>
      {items.length > 0 ? (
        <div className="grid grid-cols-3 gap-1.5">
          {items.map((it, i) => (
            <Tile key={`${it.messageId}:${i}`} item={it} onOpen={() => (markSeen(isChatVideo(it.url) ? [it.url] : pictures), view(isChatVideo(it.url) ? [it.url] : pictures, Math.max(0, pictures.indexOf(it.url))))} />
          ))}
        </div>
      ) : (
        <button type="button" onClick={() => setOpen(true)} className="w-full rounded-full bg-raised px-4 py-2.5 text-left text-[13.5px] font-bold">
          {counts.links} {counts.links === 1 ? "link" : "links"}
        </button>
      )}
      {/* a clear button under them (Dec 2026: the small "See all" at the top was easy to miss): everything, in a window */}
      <button type="button" onClick={() => setOpen(true)} className="flex h-10 w-full items-center justify-center gap-1.5 rounded-full bg-raised text-[13.5px] font-bold hover:bg-line">
        See more
        <Icon name="chevron-right" size={14} />
      </button>
      {open && <AllMedia load={load} counts={counts} first={first} onClose={() => setOpen(false)} />}
    </section>
  );
}

/** Everything shared: the Media tab (a grid) and the Links tab (a list), a page at a time. */
function AllMedia({ load, counts, first, onClose: close }: { load: Load; counts: { media: number; links: number }; first: ChatMediaPageDTO; onClose: () => void }) {
  const view = useMediaViewer();
  // the phone's or browser's Back closes this window first (Dec 2026), not the page behind it
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    window.history.pushState({ ...window.history.state, kqMedia: true }, "", window.location.href);
    // only when Back has gone past this window's own step (not when it only closed a viewer opened over it)
    const onPop = () => {
      if (!window.history.state?.kqMedia) closeRef.current();
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  const onClose = () => (window.history.state?.kqMedia ? window.history.back() : close());
  const [kind, setKind] = useState<ChatMediaKind>(counts.media ? "media" : "links");
  const [pages, setPages] = useState<Record<ChatMediaKind, { items: ChatMediaItemDTO[]; next: string | null } | null>>({ media: { items: first.items, next: first.next }, links: null });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const page = pages[kind];
  useEffect(() => {
    if (pages[kind]) return;
    setBusy(true);
    void load({ kind })
      .then((r) => setPages((p) => ({ ...p, [kind]: { items: r.data.items, next: r.data.next } })), (e) => setError(errorMessage(e)))
      .finally(() => setBusy(false));
  }, [kind, pages, load]);
  // more as you scroll down (Dec 2026): a marker at the end of the list loads the next page when it comes into view
  const endRef = useRef<HTMLDivElement>(null);
  const more = async () => {
    if (!page?.next || busy) return;
    setBusy(true);
    try {
      const r = await load({ kind, before: page.next });
      setPages((p) => ({ ...p, [kind]: { items: [...(p[kind]?.items ?? []), ...r.data.items], next: r.data.next } }));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const pictures = (pages.media?.items ?? []).filter((i) => !isChatFile(i.url) && !isChatVideo(i.url)).map((i) => i.url);
  return (
    <Modal open onClose={onClose} title="Media and links" size="lg">
      <Tabs
        label="Media or links"
        active={kind}
        onChange={(v) => setKind(v as ChatMediaKind)}
        items={[
          { id: "media", label: "Media", count: counts.media },
          { id: "links", label: "Links", count: counts.links },
        ]}
      />
      <div className="mt-4">
        {error && <p role="alert" className="mb-3 text-sm text-danger">{error}</p>}
        {!page ? (
          <p className="py-6 text-center text-sm text-ink-muted">Loading…</p>
        ) : !page.items.length ? (
          <p className="py-6 text-center text-sm text-ink-muted">{kind === "media" ? "No pictures, videos or files yet." : "No links yet."}</p>
        ) : kind === "media" ? (
          <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
            {page.items.map((it, i) => (
              <Tile key={`${it.messageId}:${i}`} item={it} onOpen={() => (markSeen(isChatVideo(it.url) ? [it.url] : pictures), view(isChatVideo(it.url) ? [it.url] : pictures, Math.max(0, pictures.indexOf(it.url))))} />
            ))}
          </div>
        ) : (
          <ul className="divide-y divide-line">
            {page.items.map((it, i) => {
              let host = it.url;
              try {
                host = new URL(it.url).hostname.replace(/^www\./, "");
              } catch {
                /* shown as it is */
              }
              return (
                <li key={`${it.messageId}:${i}`}>
                  <a href={it.url} target="_blank" rel="noopener noreferrer nofollow" className="flex items-center gap-3 py-2.5 hover:opacity-80">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-raised text-ink-muted">
                      <Icon name="link" size={17} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] font-bold">{host}</span>
                      <span className="block truncate text-[12.5px] text-ink-muted">{[it.author?.displayName, it.channelName && `#${it.channelName}`, new Date(it.at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })].filter(Boolean).join(" · ")}</span>
                    </span>
                  </a>
                </li>
              );
            })}
          </ul>
        )}
        <EndOfList target={endRef} onSeen={() => void more()} active={!!page?.next && !busy} />
        {page?.next && (
          <div className="mt-4 flex justify-center">
            <Button size="sm" loading={busy} onClick={() => void more()}>
              Show more
            </Button>
          </div>
        )}
      </div>
    </Modal>
  );
}

/** An invisible line at the end of a list: seen (scrolled to), it asks for the next page. */
function EndOfList({ target, onSeen, active }: { target: RefObject<HTMLDivElement | null>; onSeen: () => void; active: boolean }) {
  const seen = useRef(onSeen);
  seen.current = onSeen;
  useEffect(() => {
    const el = target.current;
    if (!el || !active) return;
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && seen.current(), { rootMargin: "300px" });
    io.observe(el);
    return () => io.disconnect();
  }, [target, active]);
  return <div ref={target} aria-hidden="true" className="h-px" />;
}
