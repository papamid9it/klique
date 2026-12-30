"use client";

import { giphyOn, giphyStickers, warmGiphy, type GiphySticker, giphyGifs } from "@/lib/giphy";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useAuth } from "@/components/providers/AuthProvider";
import { useMediaViewer } from "@/components/providers/MediaViewerProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { Icon } from "@/components/ui/Icon";
import { cx } from "@/components/ui/cx";
import { compactCount } from "@/lib/format";
import { REACTIONS, STICKERS, reactionEmoji, stickerOf, type ReactionKind } from "@/lib/reactions";
import { stickerThumb, useStickers } from "@/lib/hooks/useStickers";
import type { ReactionDTO } from "@/lib/types";
import { useConfirm } from "@/components/providers/ConfirmProvider";

export const MAX_STICKERS = 200;

/** Closes a popover on outside press or Escape. */
function useDismiss(onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const down = (e: PointerEvent) => ref.current && !ref.current.contains(e.target as Node) && onClose();
    // this Esc is the popover's: without preventDefault the browser also closes the pop-up (post viewer) under it
    const key = (e: KeyboardEvent) => e.key === "Escape" && (e.preventDefault(), onClose());
    document.addEventListener("pointerdown", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", down);
      document.removeEventListener("keydown", key);
    };
  }, [onClose]);
  return ref;
}

/** Nudges a popover sideways so it stays on screen (8px from each edge), whichever way it was anchored. */
export function useKeepOnScreen(ref: React.RefObject<HTMLElement | null>) {
  const [dx, setDx] = useState(0);
  useLayoutEffect(() => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    const vw = document.documentElement.clientWidth;
    setDx(r.left < 8 ? 8 - r.left : r.right > vw - 8 ? Math.max(8 - r.left, vw - 8 - r.right) : 0);
  }, [ref]);
  return dx ? { translate: `${dx}px 0` } : undefined;
}

/** The row of reactions you can pick from. */
export function ReactionPicker({ onPick, onClose, className, style: place }: { onPick: (k: ReactionKind) => void; onClose: () => void; className?: string; style?: React.CSSProperties }) {
  const ref = useDismiss(onClose);
  const keep = useKeepOnScreen(ref);
  return (
    <div ref={ref} data-pill="" role="menu" aria-label="Pick a reaction" style={{ ...place, ...keep }} className={cx("z-30 flex gap-0.5 rounded-full border border-line bg-surface p-1 shadow-2xl animate-pop", className)}>
      {REACTIONS.map((r) => (
        <button
          key={r.id}
          type="button"
          role="menuitem"
          title={r.label}
          aria-label={r.label}
          onClick={() => {
            onPick(r.id);
            onClose();
          }}
          className="inline-flex size-9 items-center justify-center rounded-full text-[21px] transition hover:bg-raised"
        >
          <span className="emoji-hover">{r.emoji}</span>
        </button>
      ))}
    </div>
  );
}

/**
 * Reaction chips under a message or comment (tap one to add yours or take it back). `canReact` false makes them
 * read-only. Adding a new reaction is the one add button next to it (hover toolbar, beside Reply, beside the bubble).
 */
export function ReactionBar({ reactions, onToggle, canReact, mine, className, children, onWho }: { reactions: ReactionDTO[]; onToggle: (k: ReactionKind) => void; canReact: boolean; mine?: boolean; className?: string; /** more chips at the end of the row (a message's awards) */ children?: React.ReactNode; /** a "who" button at the end: who reacted, and with what */ onWho?: () => void }) {
  if (!reactions.length && !children) return null;
  return (
    <div className={cx("relative mt-1 flex flex-wrap items-center gap-1 empty:hidden", mine && "justify-end", className)}>
      {reactions.map((r) => (
        <button
          key={r.kind}
          type="button"
          disabled={!canReact}
          onClick={() => onToggle(r.kind)}
          aria-pressed={r.mine}
          aria-label={`${r.kind}, ${r.count}${r.mine ? ", you reacted" : ""}`}
          style={{ borderRadius: 9999 }}
          className={cx("inline-flex h-6 items-center gap-1 px-2 text-[12px] transition", r.mine ? "bg-[color-mix(in_oklab,var(--accent)_16%,var(--raised))] text-ink ring-1 ring-accent-text ring-inset" : "bg-raised text-ink hover:bg-[color-mix(in_oklab,var(--ink)_10%,var(--raised))]", !canReact && "cursor-default")}
        >
          <span key={`${r.count}-${r.mine}`} className="emoji-pop text-[13px] leading-none">
            {reactionEmoji(r.kind)}
          </span>
          <span className="font-mono text-[12px]">{compactCount(r.count)}</span>
        </button>
      ))}
      {canReact && reactions.length > 0 && <ReactButton pill onPick={onToggle} align="left" />}
      {onWho && reactions.length > 0 && (
        <button type="button" onClick={onWho} title="See who reacted" aria-label="See who reacted" className="inline-flex h-6 items-center rounded-full px-2 text-[12px] font-semibold text-ink-muted hover:bg-raised hover:text-ink">
          Who?
        </button>
      )}
      {children}
    </div>
  );
}

/** A small button that opens the reaction picker (used in a message's hover toolbar). */
export function ReactButton({ onPick, className, align = "right", pill }: { onPick: (k: ReactionKind) => void; className?: string; align?: "left" | "right"; /** the small "+" pill at the end of a message's reactions */ pill?: boolean }) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  // the picker floats over everything (in the page's top layer, or the open pop-up it's in), placed by the button
  // and kept on screen, so no card, panel or scroll area can cut it off or cover it
  const place = (): React.CSSProperties | null => {
    const r = btn.current?.getBoundingClientRect();
    if (!r) return null;
    const above = r.top > 64;
    return { position: "fixed", zIndex: 80, top: above ? r.top - 50 : r.bottom + 6, ...(align === "right" ? { right: document.documentElement.clientWidth - r.right } : { left: r.left }) };
  };
  const [pos, setPos] = useState<React.CSSProperties | null>(null);
  return (
    <span className={cx("relative inline-flex", className)}>
      {/* its own press doesn't count as "outside" (that would close the picker and the click reopen it) */}
      <button ref={btn} type="button" onPointerDown={(e) => open && e.stopPropagation()} onClick={() => (open ? setOpen(false) : (setPos(place()), setOpen(true)))} aria-label="Add reaction" aria-expanded={open} style={pill ? { borderRadius: 9999 } : undefined} className={pill ? "inline-flex h-6 items-center gap-0.5 px-2 text-ink-muted ring-1 ring-line transition ring-inset hover:text-ink" : "inline-flex size-8 items-center justify-center rounded-full text-ink-muted transition hover:bg-raised hover:text-ink"}>
        <Icon name="smile" size={pill ? 13 : 16} />
        {pill && <span className="text-[13px] leading-none font-semibold">+</span>}
      </button>
      {open && pos && createPortal(<ReactionPicker onPick={onPick} onClose={() => setOpen(false)} style={pos} />, btn.current?.closest("dialog") ?? document.body)}
    </span>
  );
}

/** What the sticker tray hands back: a built-in sticker, or one of your saved pictures. */
export type StickerChoice = { sticker?: string; stickerUrl?: string };

/** The sticker waiting in the composer, above the text box: sent with the message, or removed with the x. */
export function AttachedSticker({ choice, onRemove }: { choice: StickerChoice | null; onRemove: () => void }) {
  if (!choice) return null;
  const s = choice.sticker ? stickerOf(choice.sticker) : null;
  return (
    <div className="mb-2 flex">
      <span className="relative inline-flex size-16 items-center justify-center rounded-control border border-line bg-raised">
        {choice.stickerUrl ? (
          // with its loading ring until the picture arrives
          <span role="img" aria-label="Attached sticker" className="size-full p-1">
            <TrayImg src={stickerThumb(choice.stickerUrl)} />
          </span>
        ) : (
          <span role="img" aria-label={`${s?.label ?? "Attached"} sticker`} className="text-[34px] leading-none">
            {s?.emoji}
          </span>
        )}
        <button type="button" onClick={onRemove} aria-label="Remove sticker" className="absolute top-0.5 right-0.5 inline-flex size-5 items-center justify-center rounded-full bg-black/70 text-white hover:bg-black">
          <Icon name="x" size={11} />
        </button>
      </span>
    </div>
  );
}

/**
 * A sticker as it appears in a conversation, without a bubble: a big, gently animated emoji, or a saved picture
 * (tap it to see it full size and save it to your own stickers).
 */
/** stickers already shown once on this page: drawn at once after that, never a ring again (a chat redraws its rows) */
const shownStickers = new Set<string>();

export function StickerView({ id, url, size = 72 }: { id?: string | null; url?: string | null; size?: number }) {
  const view = useMediaViewer();
  const [broken, setBroken] = useState(false);
  // while it downloads, a turning ring holds its place (the box keeps its size, so nothing jumps when it arrives)
  const thumb = url ? stickerThumb(url) : "";
  const [loaded, setLoadedState] = useState(() => !!thumb && shownStickers.has(thumb));
  const setLoaded = (v: boolean) => {
    if (v && thumb) shownStickers.add(thumb);
    setLoadedState(v);
  };
  const quick = useQuickSave(url ?? "");
  if (url) {
    if (broken) return <span className="text-sm text-ink-muted italic">Sticker unavailable</span>;
    const box = Math.round(size * 2);
    return (
      <span className="group/stk relative inline-block" {...quick.handlers}>
        <button type="button" onClick={() => view([url])} aria-label="Sticker. Open it to save it" className="relative block cursor-zoom-in rounded-control transition active:scale-95">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={thumb} alt="" loading="lazy" decoding="async" draggable={false} onError={() => setBroken(true)} onLoad={() => setLoaded(true)} ref={(el) => { if (el?.complete && el.naturalWidth && !loaded) setLoaded(true); }} style={{ width: box, height: box }} className={cx("block object-contain drop-shadow-sm transition-opacity select-none [-webkit-touch-callout:none]", loaded ? "opacity-100" : "opacity-0")} />
          {/* loading: a soft square the sticker's size with a turning ring (seen on any background), then it fades in */}
          {!loaded && (
            <span role="status" aria-label="Loading sticker" className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-[18px] bg-raised/80">
              <span className="size-8 animate-spin rounded-full border-[3px] border-ink-muted/25 border-t-ink-muted" />
            </span>
          )}
        </button>
        {quick.enabled && (
          <button
            type="button"
            onClick={quick.save}
            aria-label={quick.saved ? "Already saved to your stickers" : "Save sticker"}
            className={cx(
              "absolute -top-2 -right-2 inline-flex h-7 items-center gap-1 rounded-full border border-line bg-surface px-2 text-[12px] font-semibold shadow-md transition",
              "pointer-events-none opacity-0 group-hover/stk:pointer-events-auto group-hover/stk:opacity-100 focus-visible:pointer-events-auto focus-visible:opacity-100",
              quick.saved ? "text-ink-muted" : "text-accent-text",
            )}
          >
            <Icon name={quick.saved ? "check" : "sticker"} size={13} /> {quick.saved ? "Saved" : "Save"}
          </button>
        )}
      </span>
    );
  }
  const s = stickerOf(id);
  if (!s) return <span className="text-sm text-ink-muted italic">Sticker</span>;
  const idx = STICKERS.findIndex((x) => x.id === id);
  return (
    <span role="img" aria-label={`${s.label} sticker`} className="emoji-live leading-none select-none" style={{ fontSize: size, animationDuration: `${2.2 + (idx % 5) * 0.35}s` }}>
      {s.emoji}
    </span>
  );
}

/**
 * "Save sticker" right on a picture sticker: a button on hover (desktop), right-click, or a long press (phones).
 * Says "Saved" once it's in your tray. Nothing when signed out.
 */
function useQuickSave(url: string) {
  const { user } = useAuth();
  const stickers = useStickers();
  const toast = useToast();
  const timer = useRef<number | undefined>(undefined);
  const saved = stickers.has(url);
  const save = () => {
    if (saved) return toast("Already in your stickers.");
    void stickers.save(url).then((err) => toast(err ?? "Saved to your stickers.", err ? "error" : "success"));
  };
  const cancel = () => window.clearTimeout(timer.current);
  return {
    enabled: !!user,
    saved,
    save,
    handlers: user
      ? {
          onContextMenu: (e: React.MouseEvent) => (e.preventDefault(), save()),
          onTouchStart: () => (cancel(), (timer.current = window.setTimeout(save, 550))),
          onTouchEnd: cancel,
          onTouchMove: cancel,
          onTouchCancel: cancel,
        }
      : {},
  };
}

/**
 * The sticker tray: your saved stickers (on your account, so the same on every device) and the built-in animated
 * ones. Picking one attaches it to the message being written (Send sends it). Upload your own with +, and use
 * Edit to reorder or remove.
 */
/** A sticker in the picker: a small turning ring in its square until its picture has loaded. */
function TrayImg({ src }: { src: string }) {
  const [loaded, setLoaded] = useState(false);
  // couldn't load (GIPHY took it down, or no connection): a quiet sticker mark instead of a ring turning for ever
  const [broken, setBroken] = useState(false);
  if (broken) return <span aria-label="Sticker unavailable" className="flex size-full items-center justify-center text-ink-muted/50"><Icon name="sticker" size={18} /></span>;
  return (
    <span className="relative flex size-full items-center justify-center">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="" loading="lazy" decoding="async" onError={() => setBroken(true)} onLoad={() => setLoaded(true)} ref={(el) => { if (el?.complete && el.naturalWidth && !loaded) setLoaded(true); }} className={cx("max-h-full max-w-full object-contain transition-opacity", loaded ? "opacity-100" : "opacity-0")} />
      {!loaded && <span aria-hidden="true" className="absolute size-5 animate-spin rounded-full border-2 border-line border-t-ink-muted" />}
    </span>
  );
}

/** GIPHY's stickers (or GIFs): trending, or what you search, loading more as you scroll. */
function GiphyTab({ onPick, gifs = false }: { onPick: (url: string) => void; gifs?: boolean }) {
  const ask = gifs ? giphyGifs : giphyStickers;
  const [q, setQ] = useState("");
  const [term, setTerm] = useState("");
  const [items, setItems] = useState<GiphySticker[]>([]);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    const id = setTimeout(() => setTerm(q.trim()), 350);
    return () => clearTimeout(id);
  }, [q]);
  useEffect(() => {
    let on = true;
    setBusy(true);
    setError("");
    ask(term).then(
      (r) => on && (setItems(r.items), setMore(r.more), setBusy(false)),
      (e: unknown) => on && (setError((e as Error).message), setBusy(false)),
    );
    return () => void (on = false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [term]);
  const loadMore = () => {
    if (busy || !more) return;
    setBusy(true);
    ask(term, items.length).then(
      (r) => (setItems((l) => [...l, ...r.items.filter((x) => !l.some((y) => y.id === x.id))]), setMore(r.more), setBusy(false)),
      () => setBusy(false),
    );
  };
  return (
    <div>
      <input type="search" maxLength={80} autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search GIPHY" aria-label={gifs ? "Search GIPHY GIFs" : "Search GIPHY stickers"} className="mb-2 h-9 w-full rounded-full border border-line bg-raised px-3.5 text-sm text-ink placeholder:text-ink-muted/70 focus:border-accent-text focus:outline-none" />
      <div className="max-h-64 overflow-y-auto overscroll-contain" onScroll={(e) => { const el = e.currentTarget; if (el.scrollHeight - el.scrollTop - el.clientHeight < 120) loadMore(); }}>
        {error ? (
          <p className="py-6 text-center text-sm text-ink-muted">{error}</p>
        ) : !items.length ? (
          <p className="py-6 text-center text-sm text-ink-muted">{busy ? "Loading…" : `No ${gifs ? "GIFs" : "stickers"} for “${term}”.`}</p>
        ) : (
          <ul className="grid grid-cols-3 gap-1">
            {items.map((g) => (
              <li key={g.id}>
                <button type="button" onClick={() => onPick(g.url)} title={g.title} aria-label={g.title || (gifs ? "GIPHY GIF" : "GIPHY sticker")} className={cx("flex aspect-square w-full items-center justify-center overflow-hidden rounded-control transition hover:bg-raised", gifs ? "p-0" : "p-1")}>
                  <TrayImg src={g.thumb} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {/* GIPHY's own badge, which they ask for wherever their stickers show */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/giphy-powered.gif" alt="Powered by GIPHY" width={96} height={20} className="mx-auto mt-1.5 block h-5 w-auto" />
    </div>
  );
}

export function StickerPicker({ onPick, onClose, className, onGif }: { onPick: (s: StickerChoice) => void; onClose: () => void; className?: string; /** a post comment (Dec 2026): a "GIFs" tab too; a GIF picked comes here, not as a sticker */ onGif?: (url: string) => void }) {
  const ref = useDismiss(onClose);
  const keep = useKeepOnScreen(ref);
  const saved = useStickers();
  const toast = useToast();
  const confirm = useConfirm();
  const [tab, setTab] = useState<"saved" | "emoji" | "giphy" | "gifs">(() => (saved.list.length ? "saved" : "emoji"));
  const [editing, setEditing] = useState(false);

  // the tray may be stale on this device (counts change as you send): refresh when it opens
  useEffect(() => void saved.refresh(), []); // eslint-disable-line react-hooks/exhaustive-deps
  // GIPHY's trending, ready before its tab is picked
  useEffect(() => warmGiphy(), []);
  const top = editing ? [] : saved.mostUsed;
  function attach(url: string) {
    saved.bump(url);
    onPick({ stickerUrl: url });
    onClose();
  }

  function move(id: string, by: number) {
    const ids = saved.list.map((x) => x.id);
    const at = ids.indexOf(id);
    const to = at + by;
    if (at < 0 || to < 0 || to >= ids.length) return;
    [ids[at], ids[to]] = [ids[to], ids[at]];
    void saved.reorder(ids).then((err) => err && toast(err, "error"));
  }

  const tabBtn = (id: "saved" | "emoji" | "giphy" | "gifs", label: string) => (
    <button type="button" role="tab" aria-selected={tab === id} onClick={() => (setTab(id), setEditing(false))} className={cx("rounded-full px-3 py-1 text-[13px] font-semibold transition", tab === id ? "bg-ink text-canvas" : "text-ink-muted hover:bg-raised hover:text-ink")}>
      {label}
    </button>
  );

  return (
    <div ref={ref} role="dialog" aria-label="Stickers" style={keep} className={cx("z-30 w-[20rem] max-w-[calc(100vw-2rem)] rounded-card border border-line bg-surface p-2.5 shadow-2xl animate-pop", className)}>
      <div className="mb-2 flex items-center gap-1" role="tablist">
        {tabBtn("saved", "Saved")}
        {tabBtn("emoji", "Animated")}
        {giphyOn && tabBtn("giphy", "GIPHY")}
        {giphyOn && onGif && tabBtn("gifs", "GIFs")}
        <span className="flex-1" />
        {tab === "saved" && saved.list.length > 0 && (
          <button type="button" onClick={() => setEditing((e) => !e)} aria-pressed={editing} className="rounded-full px-2.5 py-1 text-[12px] font-semibold text-accent-text hover:bg-raised">
            {editing ? "Done" : "Edit"}
          </button>
        )}
      </div>

      {tab === "gifs" && onGif ? (
        <GiphyTab gifs onPick={(url) => (onGif(url), onClose())} />
      ) : tab === "giphy" ? (
        <GiphyTab onPick={(url) => (onPick({ stickerUrl: url }), onClose())} />
      ) : tab === "emoji" ? (
        // compact like a phone keyboard's sticker tray: small cells, as many as fit, scrolling inside
        <div className="grid max-h-64 grid-cols-[repeat(auto-fill,minmax(44px,1fr))] gap-0.5 overflow-y-auto overscroll-contain">
          {STICKERS.map((s, i) => (
            <button
              key={s.id}
              type="button"
              title={s.label}
              aria-label={`Add ${s.label} sticker`}
              onClick={() => {
                onPick({ sticker: s.id });
                onClose();
              }}
              className="inline-flex aspect-square items-center justify-center rounded-control text-[26px] transition hover:bg-raised"
            >
              <span className="emoji-live" style={{ animationDuration: `${2.2 + (i % 5) * 0.35}s`, animationDelay: `${(i % 7) * -0.3}s` }}>
                {s.emoji}
              </span>
            </button>
          ))}
        </div>
      ) : (
        <>
          <div className="max-h-64 overflow-y-auto overscroll-contain">
          {top.length > 0 && (
            <>
              <p className="eyebrow mb-1.5 px-1">Most used</p>
              <ul className="mb-3 grid grid-cols-[repeat(auto-fill,minmax(56px,1fr))] gap-1">
                {top.map((s) => (
                  <li key={s.id}>
                    <button type="button" onClick={() => attach(s.url)} aria-label="Add this sticker (one of your most used)" className="flex aspect-square w-full items-center justify-center overflow-hidden rounded-control p-1 transition hover:bg-raised">
                      <TrayImg src={stickerThumb(s.url)} />
                    </button>
                  </li>
                ))}
              </ul>
              {saved.list.length > top.length && <p className="eyebrow mb-1.5 px-1">More stickers</p>}
            </>
          )}
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(56px,1fr))] gap-1">
            {saved.list.map((s, i) => (
              <li key={s.id} className={cx("relative", top.some((x) => x.id === s.id) && "hidden")}>
                <button
                  type="button"
                  disabled={editing}
                  aria-label={editing ? `Sticker ${i + 1}` : `Add sticker ${i + 1}`}
                  onClick={() => attach(s.url)}
                  className={cx("flex aspect-square w-full items-center justify-center overflow-hidden rounded-control p-1 transition hover:bg-raised", editing && "bg-raised/60")}
                >
                  <TrayImg src={stickerThumb(s.url)} />
                </button>
                {editing && (
                  <>
                    <button type="button" onClick={async () => (await confirm({ title: "Remove this sticker?", body: "It comes out of your saved stickers.", confirmLabel: "Remove" })) && void saved.remove(s.id).then((err) => err && toast(err, "error"))} aria-label={`Remove sticker ${i + 1}`} className="absolute -top-1 -right-1 inline-flex size-6 items-center justify-center rounded-full bg-danger text-white shadow">
                      <Icon name="x" size={12} />
                    </button>
                    <span className="absolute inset-x-0 bottom-0 flex justify-between">
                      <button type="button" onClick={() => move(s.id, -1)} disabled={i === 0} aria-label="Move earlier" className="inline-flex size-6 items-center justify-center rounded-full bg-black/60 text-white disabled:opacity-0">
                        <Icon name="chevron-left" size={13} />
                      </button>
                      <button type="button" onClick={() => move(s.id, 1)} disabled={i === saved.list.length - 1} aria-label="Move later" className="inline-flex size-6 items-center justify-center rounded-full bg-black/60 text-white disabled:opacity-0">
                        <Icon name="chevron-right" size={13} />
                      </button>
                    </span>
                  </>
                )}
              </li>
            ))}
          </ul>
          </div>
          {saved.list.length === 0 ? (
            <p className="px-1 py-6 text-center text-[13px] text-ink-muted">No stickers</p>
          ) : (
            <p className="px-1 pt-2 font-mono text-[12px] text-ink-muted">
              {saved.list.length}/{MAX_STICKERS}
            </p>
          )}
        </>
      )}
    </div>
  );
}
