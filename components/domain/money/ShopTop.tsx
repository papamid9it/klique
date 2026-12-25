"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { Icon } from "@/components/ui/Icon";
import { cx } from "@/components/ui/cx";
import { lookTop } from "@/lib/shop-looks";

/*
 * The shop's top (Dec 2026, the approved "Shop top, one after the other"). The sign (a look's front, or the plain
 * shop's picture and name) fills the top with round back and ⋯ on its corners, then the search row (a long pill and
 * "Filter"), then the sort chips, then the products, all scrolling with the page. A ready-made bar (back, the search
 * narrowed between them, Filter as an icon, ⋯, the same chips) waits hidden at the top of the shop's scroll area and
 * appears only once the page's own search row and chips have reached exactly the places they have in it, so nothing is
 * ever seen twice: a 150 ms fade of the whole bar, back and ⋯ sliding in 14 px. One yes/no from the scroll position;
 * nothing follows the scroll frame by frame. Reduce Motion: it simply appears.
 */

/** the colours of the top for a look's backdrop, or the plain shop's from the theme */
export function topVars(back: string | null | undefined): CSSProperties {
  const t = lookTop(back);
  // the bar and the chips: the dimmed page colour, the page's ink; outlines and fills from that ink (the design's)
  const tb = t ? t.dim : "color-mix(in srgb, var(--canvas) 88%, var(--ink))";
  const ti = t ? t.ink : "var(--ink)";
  return { "--tb": tb, "--ti": ti, "--ln": `color-mix(in srgb, ${ti} 55%, transparent)`, "--fill": `color-mix(in srgb, ${ti} 5%, ${tb})`, "--hair": `color-mix(in srgb, ${ti} 22%, transparent)`, "--pg": t ? t.bg : "var(--canvas)" } as CSSProperties;
}

/** the element that scrolls a node (the community's shop panel), or the page */
function scrollerOf(el: HTMLElement | null): HTMLElement | Window {
  for (let n = el?.parentElement ?? null; n; n = n.parentElement) {
    const o = getComputedStyle(n).overflowY;
    if (o === "auto" || o === "scroll") return n;
  }
  return window;
}
const topOf = (s: HTMLElement | Window) => (s instanceof Window ? 0 : s.getBoundingClientRect().top);
const heightOf = (s: HTMLElement | Window) => (s instanceof Window ? window.innerHeight : s.clientHeight);

/** the bar's search row starts 14 px down; the page's starts 12 px under its own top (pt-3) */
const BAR_TOP = 14;
const ROW_TOP = 12;
/** the offset where the page's search row and chips sit exactly where the bar has them */
export const switchPoint = (row: HTMLElement) => row.offsetTop + ROW_TOP - BAR_TOP;
/** what the page can ask of the bar: open the search (from the page's lookalike), or go back to where it appears */
export type ShopBarApi = { open: () => void; hold: () => void };

export function ShopBar({ rootRef, rowRef, chipsRef, roomRef, api, left, right, q, setQ, placeholder, filter, chips, owner, blocked, layoutKey, bleed }: {
  /** the shop on its own full-screen page: the bar's colour runs to the window's edges, past the shop's column */
  bleed?: boolean;
  rootRef: RefObject<HTMLElement | null>;
  /** the page's own search row and chips (the bar matches them) */
  rowRef: RefObject<HTMLElement | null>;
  chipsRef: RefObject<HTMLElement | null>;
  /** an empty block at the end of the shop: a short shop's extra room goes in it */
  roomRef: RefObject<HTMLElement | null>;
  api: { current: ShopBarApi | null };
  left: ReactNode;
  right: ReactNode;
  q: string;
  setQ: (v: string) => void;
  placeholder: string;
  filter: { onClick: () => void; count: number; open: boolean };
  chips: ReactNode;
  /** the shop's owner or admins (their + stays; the arrow sits above it) */
  owner?: boolean;
  /** a sheet or the product is open: no arrow over it */
  blocked?: boolean;
  /** changes when the products change (the room a short shop needs is worked out again then, never mid-scroll) */
  layoutKey: string;
}) {
  const [on, setOn] = useState(false);
  const [far, setFar] = useState(false);
  const bar = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const barChips = useRef<HTMLDivElement>(null);
  const focused = useRef(false);
  const recheck = useRef<() => void>(() => {});
  useEffect(() => {
    const root = rootRef.current ?? bar.current?.parentElement?.parentElement ?? null;
    if (!root) return;
    const scroller = scrollerOf(root);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    const T = () => (rowRef.current ? switchPoint(rowRef.current) : Infinity);
    const yNow = () => topOf(scroller) - root.getBoundingClientRect().top;
    const maxScroll = () => (scroller instanceof Window ? document.documentElement.scrollHeight - window.innerHeight : scroller.scrollHeight - scroller.clientHeight);
    // a short shop: a list that scrolls a little (more than 40 px, less than the switch point) gets just the room to
    // reach it; one that fits never scrolls and never shows the bar. Worked out once per change of products.
    const room = (h: number) => roomRef.current && (roomRef.current.style.height = h > 0 ? `${Math.ceil(h)}px` : "");
    // enough room to scroll to the switch point (measured again once set: a list shorter than the screen needs more)
    const roomTo = (t: number) => {
      room(t - maxScroll() + (roomRef.current?.offsetHeight ?? 0));
      if (maxScroll() < t) room(t - maxScroll() + (roomRef.current?.offsetHeight ?? 0));
    };
    room(0);
    const over = maxScroll();
    if (over > 40 && over < T()) roomTo(T());
    let raf = 0;
    let isOn = false;
    let isFar = false;
    const sync = (from: HTMLElement | null, to: HTMLElement | null) => {
      if (from && to) to.scrollLeft = from.scrollLeft;
    };
    const check = () => {
      raf = 0;
      const y = yNow();
      const t = T();
      // on at the switch point, off a little below it (no flicker at the edge); held while you type (with words typed,
      // a search keeps the room to stay at the switch point, so it stays too)
      const next = focused.current || (isOn ? y > t - 4 : y >= t);
      if (next !== isOn) {
        isOn = next;
        // the bar's chips take the page's sideways place, and give it back
        if (next) sync(chipsRef.current, barChips.current);
        else sync(barChips.current, chipsRef.current);
        setOn(next);
      }
      const nextFar = y > t + heightOf(scroller) / 2;
      if (nextFar !== isFar) {
        isFar = nextFar;
        setFar(nextFar);
      }
    };
    recheck.current = check;
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(check);
    };
    const go = (top: number) => scroller.scrollTo({ top: (scroller instanceof Window ? window.scrollY : scroller.scrollTop) + (top - yNow()), behavior: reduce.matches ? "auto" : "smooth" });
    api.current = {
      // the page's lookalike search: up to the switch point, the bar shows, its box gets the cursor
      open: () => {
        const t = T();
        const m = maxScroll();
        if (m < t) roomTo(t);
        focused.current = true;
        go(t);
        check();
        // (the bar can take the cursor now, before React has re-drawn it)
        if (bar.current) bar.current.inert = false;
        input.current?.focus({ preventScroll: true });
      },
      // a new sort, search or filter with the bar showing: back to the switch point, not the top
      hold: () => {
        const t = T();
        if (isOn && yNow() > t + 1) scroller.scrollTo({ top: (scroller instanceof Window ? window.scrollY : scroller.scrollTop) - (yNow() - t), behavior: "auto" });
      },
    };
    check();
    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      scroller.removeEventListener("scroll", onScroll);
      if (raf) cancelAnimationFrame(raf);
      room(0);
    };
  }, [rootRef, rowRef, chipsRef, roomRef, api, layoutKey]);
  return (
    // a zero-height layer at the top of the shop's scroll area; the bar is drawn from there
    <div className="sticky top-0 z-30 h-0">
      <div
        ref={bar}
        inert={!on}
        aria-hidden={!on}
        className={cx("absolute inset-x-0 top-0 border-b border-[var(--hair)] bg-[var(--tb)] text-[var(--ti)] transition-opacity duration-150 motion-reduce:transition-none", bleed && "shadow-[0_0_0_100vmax_var(--tb)] [clip-path:inset(0_-100vmax)]", on ? "opacity-100" : "pointer-events-none opacity-0")}
      >
        {left ? <div className={cx("absolute top-[14px] left-3 transition-transform duration-200 ease-out motion-reduce:transition-none lg:left-6", on ? "translate-x-0" : "-translate-x-[14px]")}>{left}</div> : null}
        {right ? <div className={cx("absolute top-[14px] right-3 transition-transform duration-200 ease-out motion-reduce:transition-none lg:right-6", on ? "translate-x-0" : "translate-x-[14px]")}>{right}</div> : null}
        <div className={cx("flex gap-2 pt-[14px]", left ? "pl-16 lg:pl-[76px]" : "pl-3 lg:pl-6", right ? "pr-16 lg:pr-[76px]" : "pr-3 lg:pr-6")}>
          <label className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-full border-[1.5px] border-[var(--ln)] bg-[var(--fill)] px-3.5">
            <Icon name="search" size={18} className="shrink-0 opacity-80" />
            <input
              ref={input}
              type="search"
              maxLength={60}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onFocus={() => (focused.current = true)}
              onBlur={() => ((focused.current = false), recheck.current())}
              placeholder={placeholder}
              aria-label="Search the shop"
              className="min-w-0 flex-1 bg-transparent text-[15px] text-[var(--ti)] outline-none placeholder:text-[var(--ti)] placeholder:opacity-70"
            />
          </label>
          <FilterButton filter={filter} />
        </div>
        <div ref={barChips} className="flex gap-2 overflow-x-auto px-3 py-[10px] [scrollbar-width:none] lg:px-6">{chips}</div>
      </div>
      <BackToTop show={far && !blocked} rootRef={rootRef} owner={owner} />
    </div>
  );
}

/** Filter: in the bar, its icon; in the page, its icon and the word */
export function FilterButton({ filter, word }: { filter: { onClick: () => void; count: number; open: boolean }; word?: boolean }) {
  return (
    <button
      type="button"
      onClick={filter.onClick}
      aria-label={filter.count ? `Filter, ${filter.count} on` : "Filter"}
      aria-expanded={filter.open}
      className={cx("relative flex h-11 shrink-0 items-center justify-center gap-2 rounded-full border-[1.5px] text-[15px] font-semibold", word ? "px-4" : "w-11", filter.open ? "border-[var(--ti)] bg-[var(--ti)] text-[var(--tb)]" : "border-[var(--ln)] bg-[var(--fill)] text-[var(--ti)]")}
    >
      <Icon name="sliders" size={18} />
      {word ? <span aria-hidden>Filter</span> : null}
      {filter.count ? <span aria-hidden className="absolute -top-0.5 -right-0.5 grid size-[18px] place-items-center rounded-full bg-accent text-[11px] font-extrabold text-accent-ink">{filter.count}</span> : null}
    </button>
  );
}

/** the round back and ⋯ buttons' look (the page colour, its ink, a thin border), as a class */
export const roundTop = "grid size-11 shrink-0 place-items-center rounded-full border-[1.5px] border-[var(--ln)] bg-[var(--fill)] text-[var(--ti)]";

/**
 * Back to top (Dec 2026, the approved design): about a screen down, a round arrow at the bottom right. Buyers: 48
 * round, filled in the page's ink. The shop's owner and admins: their + stays put and the arrow sits just above it,
 * outlined. A smooth scroll up (a long way down: a jump near the top first, so it never crawls); Reduce Motion jumps.
 */
export function BackToTop({ show, rootRef, owner }: { show: boolean; rootRef: RefObject<HTMLElement | null>; owner?: boolean }) {
  const [hidden, setHidden] = useState(!show);
  useEffect(() => {
    if (show) setHidden(false);
    else {
      const t = setTimeout(() => setHidden(true), 180);
      return () => clearTimeout(t);
    }
  }, [show]);
  const go = (fromKeys: boolean) => {
    const root = rootRef.current;
    if (!root) return;
    const s = scrollerOf(root);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const now = s instanceof Window ? window.scrollY : s.scrollTop;
    const h = heightOf(s);
    if (!reduce && now > h * 3) s.scrollTo({ top: h, behavior: "auto" });
    s.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
    // keyboard users land on the search box (a tap doesn't: that would open a phone's keyboard)
    if (fromKeys) (root.querySelector("input[type=search]") as HTMLInputElement | null)?.focus({ preventScroll: true });
  };
  if (hidden && !show) return null;
  return (
    <button
      type="button"
      onClick={(e) => go(e.detail === 0)}
      aria-label="Back to top"
      className={cx(
        "fixed z-30 grid place-items-center rounded-full transition-[opacity,transform] duration-150 motion-reduce:transition-none",
        owner ? "right-7 bottom-[calc(92px+env(safe-area-inset-bottom))] size-12 border-[1.5px] border-ink bg-canvas text-ink" : "right-6 bottom-[calc(24px+env(safe-area-inset-bottom))] size-12 border-2 border-canvas bg-ink text-canvas",
        show ? "opacity-100" : "pointer-events-none translate-y-3 opacity-0",
      )}
    >
      <Icon name="chevron-up" size={22} />
    </button>
  );
}
