"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { Icon } from "@/components/ui/Icon";
import { cx } from "@/components/ui/cx";
import { lookTop } from "@/lib/shop-looks";

/*
 * The shop's top (Dec 2026, the approved "Simpler shop top"): a bar that never moves or changes shape (back · search ·
 * Filter · ⋯) held at the top of the shop's scroll area; under it the shop's sign (its front, or the plain picture and
 * name), then the sort chips, which rise with the page and stick right under the bar (the browser's own sticky), and
 * the products pass beneath both. Nothing animates; a thin line sits under the bar and under the chips.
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

/** the bar's height (14 + 44 + 10 + its line): the chips stick right under it */
export const SHOP_BAR_H = 69;

/**
 * Sorting or searching with the chips stuck: back to where they're just stuck (the sign isn't shown again, no jump to
 * the top). Nothing happens above that point.
 */
export function holdChips(root: HTMLElement | null, chips: HTMLElement | null) {
  if (!root || !chips) return;
  const scroller = scrollerOf(root);
  const y = topOf(scroller) - root.getBoundingClientRect().top;
  // where the chips sit before sticking: right after what's above them (a stuck element reports where it's stuck)
  const prev = chips.previousElementSibling as HTMLElement | null;
  const natural = prev ? prev.offsetTop + prev.offsetHeight + parseFloat(getComputedStyle(chips).marginTop || "0") : chips.offsetTop;
  const stuckAt = natural - SHOP_BAR_H;
  if (y > stuckAt + 1) {
    const now = scroller instanceof Window ? window.scrollY : scroller.scrollTop;
    scroller.scrollTo({ top: now - (y - stuckAt), behavior: "auto" });
  }
}

export function ShopTop({ rootRef, left, right, search, filter, owner, blocked }: {
  rootRef: RefObject<HTMLElement | null>;
  left: ReactNode;
  right: ReactNode;
  search: ReactNode;
  filter: { onClick: () => void; count: number; open: boolean };
  /** the shop's owner or admins (their + stays; the arrow sits above it) */
  owner?: boolean;
  /** a sheet or the product is open: no arrow over it */
  blocked?: boolean;
}) {
  // about a screen down: the back-to-top arrow shows (the only thing that changes, once each way)
  const [far, setFar] = useState(false);
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = rootRef.current ?? bar.current?.parentElement ?? null;
    if (!root) return;
    const scroller = scrollerOf(root);
    let raf = 0;
    let far = false;
    const check = () => {
      raf = 0;
      const nextFar = topOf(scroller) - root.getBoundingClientRect().top > heightOf(scroller);
      if (nextFar !== far) {
        far = nextFar;
        setFar(far);
      }
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(check);
    };
    check();
    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      scroller.removeEventListener("scroll", onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [rootRef]);
  return (
    <div ref={bar} className="sticky top-0 z-30 flex items-center gap-2 border-b border-[var(--hair)] bg-[var(--tb)] px-3 pt-[14px] pb-[10px] text-[var(--ti)] lg:px-6" style={{ height: SHOP_BAR_H }}>
      {left}
      {search}
      <button
        type="button"
        onClick={filter.onClick}
        aria-label={filter.count ? `Filter, ${filter.count} on` : "Filter"}
        aria-expanded={filter.open}
        className={cx("relative grid size-11 shrink-0 place-items-center rounded-full border-[1.5px]", filter.open ? "border-[var(--ti)] bg-[var(--ti)] text-[var(--tb)]" : "border-[var(--ln)] bg-[var(--fill)]")}
      >
        <Icon name="sliders" size={18} />
        {filter.count ? <span aria-hidden className="absolute -top-0.5 -right-0.5 grid size-[18px] place-items-center rounded-full bg-accent text-[11px] font-extrabold text-accent-ink">{filter.count}</span> : null}
      </button>
      {right}
      <BackToTop show={far && !blocked} rootRef={rootRef} owner={owner} />
    </div>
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
