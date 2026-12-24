"use client";

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { Icon } from "@/components/ui/Icon";
import { cx } from "@/components/ui/cx";
import { lookTop } from "@/lib/shop-looks";

/*
 * The shop's top (Dec 2026, the approved "Shop top bar" design, the scroll-linked version): ONE set of controls. Back and
 * ⋯ sit fixed at the top corners and never move; the search row rises with the page, narrows on both sides to fit
 * between them (Filter shrinks to its icon as its word fades), then stays there with the sort chips under it while the
 * products scroll beneath. The dimmed page colour fades in behind them over the last part. All of it follows the
 * scroll position (styles set straight on the elements in one requestAnimationFrame, never a React render per frame);
 * scrolling back reverses it exactly. Reduce Motion: it simply pins, without the shrinking in between. Wide screens:
 * room enough, so nothing shrinks; it just pins under the site's header (the shop's own scroll area).
 */

/** the colours of the top for a look's backdrop, or the plain shop's from the theme */
export function topVars(back: string | null | undefined): CSSProperties {
  const t = lookTop(back);
  if (!t) return { "--dim": "color-mix(in srgb, var(--canvas) 88%, var(--ink))", "--ln": "color-mix(in srgb, var(--ink) 42%, transparent)", "--fill": "var(--surface)", "--pg": "var(--canvas)" } as CSSProperties;
  return { "--dim": t.dim, "--ln": t.line, "--fill": t.fill, "--pg": t.bg } as CSSProperties;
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
const cl = (v: number, a: number, b: number) => Math.min(1, Math.max(0, (v - a) / (b - a)));
const ez = (t: number) => t * t * (3 - 2 * t);
/** back and ⋯ are 42 high: the row is narrow by the time it's level with them (the app's lib/shopTop does the same) */
const CIRCLE_BAND = 44;

/** the search row's top when pinned (in line with the round buttons), and the gap between the row and the chips */
const PIN_Y = 9;
const ROW_H = 44;
const GAP = 10;
const CHIPS_H = 40;
/** the room the controls take under the front (the page reserves it, so nothing jumps) */
export const SHOP_CONTROLS_SPACE = 12 + ROW_H + GAP + CHIPS_H + 8;

export function ShopTop({ rootRef, heroRef, left, right, search, filter, chips, owner, blocked, plainHero }: {
  rootRef: RefObject<HTMLElement | null>;
  /** the front (or the plain header) the controls start under */
  heroRef: RefObject<HTMLElement | null>;
  left: ReactNode;
  right: ReactNode;
  search: ReactNode;
  filter: { onClick: () => void; count: number; open: boolean };
  chips: ReactNode;
  /** the shop's owner or admins (their + stays; the arrow sits above it) */
  owner?: boolean;
  /** a sheet or the product is open: no arrow over it */
  blocked?: boolean;
  /** the plain shop's picture and name (not a look's front): it fades as the search rises */
  plainHero?: boolean;
}) {
  // about a screen down: the back-to-top arrow shows. Only this little state changes while scrolling (once each way),
  // so the products never re-render as you scroll
  const [far, setFar] = useState(false);
  const dim = useRef<HTMLDivElement>(null);
  const cc = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLDivElement>(null);
  const fl = useRef<HTMLButtonElement>(null);
  const label = useRef<HTMLSpanElement>(null);
  const circles = useRef<HTMLDivElement>(null);
  const labelW = useRef(0);
  const wrap = useRef<HTMLDivElement>(null);
  // placed before the first paint (no flash of the controls at the wrong height). (The page's own refs aren't set yet
  // at this point on the first paint, so it finds the page and the front from its own place in it.)
  useLayoutEffect(() => {
    const root = rootRef.current ?? wrap.current?.parentElement ?? null;
    if (!root) return;
    const hero = () => heroRef.current ?? (wrap.current?.nextElementSibling as HTMLElement | null) ?? null;
    const scroller = scrollerOf(root);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    let raf = 0;
    let far = false;
    const move = () => {
      raf = 0;
      const y = Math.max(0, topOf(scroller) - root.getBoundingClientRect().top);
      const h = hero();
      const start = (h?.offsetHeight ?? 0) + 12;
      const run = Math.max(1, start - PIN_Y);
      const wide = root.clientWidth >= 640;
      const snap = reduce.matches;
      // one progress, 0 at the top and 1 pinned, for all of it: the row is narrow by the time it's level with back and
      // ⋯, the dimmed colour lands as it pins, the plain shop's name has gone before then
      const narrowEnd = Math.max(1, run - CIRCLE_BAND);
      let p = ez(cl(y, 0, narrowEnd));
      let q = ez(cl(y, 0, run));
      let name = 1 - cl(y, 0, Math.min(run * 0.6, narrowEnd));
      if (snap) {
        p = q = y >= run ? 1 : 0;
        name = 1 - p;
      }
      if (plainHero && h) h.style.opacity = String(name);
      if (cc.current) cc.current.style.transform = `translateY(${Math.max(PIN_Y, start - y)}px)`;
      // wide screens: room for everything, so the row keeps clear of back and ⋯ from the start and nothing shrinks
      if (row.current) row.current.style.paddingLeft = row.current.style.paddingRight = `${wide ? 50 : 50 * p}px`;
      if (fl.current && label.current) {
        // the word's own width (a bigger text size makes it wider), so it's never cut while it shows
        const lw = labelW.current || (labelW.current = label.current.scrollWidth || 44);
        const k = wide ? 0 : p;
        fl.current.style.width = `${44 + (lw + 8) * (1 - k)}px`;
        fl.current.style.gap = `${7 * (1 - k)}px`;
        label.current.style.maxWidth = `${lw * (1 - k)}px`;
        label.current.style.opacity = String(1 - Math.min(1, k * 1.6));
      }
      if (dim.current) dim.current.style.opacity = String(q);
      if (circles.current) circles.current.style.setProperty("--q", `${q * 100}%`);
      const nextFar = y > heightOf(scroller);
      if (nextFar !== far) {
        far = nextFar;
        setFar(far);
      }
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(move);
    };
    // phone width: let go half-way and it settles to the nearer end (browsers without "scrollend" just leave it)
    const onEnd = () => {
      if (root.clientWidth >= 640) return;
      const y = topOf(scroller) - root.getBoundingClientRect().top;
      const run = Math.max(1, (hero()?.offsetHeight ?? 0) + 12 - PIN_Y);
      if (y <= 0.5 || y >= run - 0.5) return;
      const to = y < run / 2 ? 0 : run;
      const now = scroller instanceof Window ? window.scrollY : scroller.scrollTop;
      scroller.scrollTo({ top: now + (to - y), behavior: reduce.matches ? "auto" : "smooth" });
    };
    move();
    scroller.addEventListener("scroll", onScroll, { passive: true });
    scroller.addEventListener("scrollend", onEnd);
    const ro = new ResizeObserver(onScroll);
    ro.observe(root);
    const h0 = hero();
    if (h0) ro.observe(h0);
    reduce.addEventListener("change", onScroll);
    return () => {
      scroller.removeEventListener("scroll", onScroll);
      scroller.removeEventListener("scrollend", onEnd);
      reduce.removeEventListener("change", onScroll);
      ro.disconnect();
      if (raf) cancelAnimationFrame(raf);
    };
  }, [rootRef, heroRef, plainHero]);
  return (
    // a zero-height layer that stays at the top of the shop's scroll area; what's in it is placed from there
    <div ref={wrap} className="sticky top-0 z-30 h-0">
      {/* the dimmed page colour behind the pinned controls (no blur or shadow: cheap to scroll) */}
      <div ref={dim} aria-hidden className="pointer-events-none absolute inset-x-0 top-0 border-b border-[var(--ln)] bg-[var(--dim)] opacity-0" style={{ height: PIN_Y + ROW_H + GAP + CHIPS_H + 10 }} />
      <div ref={cc} className="absolute inset-x-0 top-0 grid grid-cols-[minmax(0,1fr)] gap-[10px] px-3 will-change-transform lg:px-6" style={{ transform: "translateY(188px)" }}>
        <div ref={row} className="flex gap-2">
          {search}
          <button
            ref={fl}
            type="button"
            onClick={filter.onClick}
            aria-label={filter.count ? `Filter, ${filter.count} on` : "Filter"}
            aria-expanded={filter.open}
            className={cx("relative flex h-11 w-24 shrink-0 items-center justify-center gap-[7px] overflow-hidden rounded-full border-[1.5px] text-[15px] font-bold", filter.open ? "border-ink bg-ink text-canvas" : "border-[var(--ln)] bg-[var(--fill)]")}
          >
            <Icon name="sliders" size={18} className="shrink-0" />
            <span ref={label} aria-hidden className="overflow-hidden whitespace-nowrap">Filter</span>
            {filter.count ? <span aria-hidden className="absolute top-0.5 right-0.5 grid size-[18px] place-items-center rounded-full bg-accent text-[11px] font-extrabold text-accent-ink">{filter.count}</span> : null}
          </button>
        </div>
        <div className="-mr-3 flex gap-2 overflow-x-auto pr-3 [scrollbar-width:none] lg:mr-0">{chips}</div>
      </div>
      {/* back and ⋯: at the top corners the whole time; they take the controls' fill as the bar dims in */}
      <div ref={circles} className="pointer-events-none absolute inset-x-0 top-0" style={{ "--q": "0%" } as CSSProperties}>
        <div className="pointer-events-auto absolute top-[10px] left-3">{left}</div>
        <div className="pointer-events-auto absolute top-[10px] right-3">{right}</div>
      </div>
      <BackToTop show={far && !blocked} rootRef={rootRef} owner={owner} />
    </div>
  );
}

/** the round back and ⋯ buttons' look (the page colour, its ink, a thin border), as a class */
export const roundTop = "grid size-[42px] place-items-center rounded-full border-[1.5px] border-[var(--ln)] text-ink [background:color-mix(in_srgb,var(--fill)_var(--q),var(--canvas))]";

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
