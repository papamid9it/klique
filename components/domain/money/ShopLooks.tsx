"use client";

import "./shop-looks.css";
import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { cx } from "@/components/ui/cx";
import { LOOK_SCENES } from "@/lib/shop-looks-art";
import { LOOK_BUTTON_FONT, LOOK_SIGN_WIDTH, buttonOutline, lookFontFits, lookPatternSvg, lookSign, shopLook, type LookPart } from "@/lib/shop-looks";
import { LOOK_FONT_VARS, lookFontStack, sceneFonts } from "./lookFonts";

/*
 * Shop looks on the website (Dec 2026, the approved "Shop looks" design): the front (scene and sign), the backdrop's
 * colours and pattern, and the class names that dress the product cards, price tags and Shop button (shop-looks.css).
 * The art comes from lib/shop-looks-art exactly as designed.
 */

export type LookOn = Partial<Record<LookPart, string | null | undefined>>;

/** does the shop wear anything at all */
export const hasLook = (l: LookOn | null | undefined) => !!l && Object.values(l).some(Boolean);

/** the wrapper's colours: the backdrop sets the page (canvas, words, fields), the cards their paper and words */
export function lookStyle(l: LookOn | null | undefined): CSSProperties {
  const back = shopLook(l?.back);
  const cards = shopLook(l?.cards);
  const s: Record<string, string> = {};
  if (back) {
    Object.assign(s, { "--canvas": back.back.bg, "--surface": back.back.fld, "--raised": back.back.fld, "--line": back.back.fld, "--ink": back.back.ink, "--ink-muted": back.back.mut, background: back.back.bg, color: back.back.ink });
    const pat = lookPatternSvg(back.key);
    if (pat) Object.assign(s, { backgroundImage: `url("data:image/svg+xml,${encodeURIComponent(pat)}")`, backgroundSize: back.back.pat?.size ?? `${back.back.pat?.w}px` });
  }
  if (cards) Object.assign(s, { "--cb": cards.card.bg, "--ci": cards.card.ink });
  else Object.assign(s, { "--cb": "var(--surface)", "--ci": "var(--ink)" });
  return s as CSSProperties;
}

/** the classes that dress cards and tags (`real`: on the real shop, where photos keep their own shape) */
export const lookClasses = (l: LookOn | null | undefined, real = true) => cx(LOOK_FONT_VARS, real && "lk-real", `lkc-${l?.cards || "plain"}`, l?.tags ? `lkt-${l.tags}` : "lkt-none");

/** the front: the look's scene with the shop's name on its sign (a long name gets smaller, then cut) */
export function LookFront({ k, name, height = 146, still, className }: { k: string; name: string; height?: number; /** no motion (the picker) */ still?: boolean; className?: string }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const look = shopLook(k);
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(360);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const scene = LOOK_SCENES[k];
  if (!look || !scene) return null;
  const sign = lookSign(look.sign);
  // the sign scales with the front's height (the design is 146 high)
  const scale = height / 146;
  // a long name shrinks to fit the sign itself (about half the front's width, as in the approved design), never past it
  const room = Math.max(60, Math.min(w * 0.52, sign.left !== undefined || sign.right !== undefined ? w - ((sign.left ?? 0) + (sign.right ?? 0)) * (w / 360) : w - 32));
  const size = Math.max(11, Math.min(sign.size * scale, room / Math.max(1, name.length * (LOOK_SIGN_WIDTH[sign.family] ?? (sign.upper ? 0.62 : 0.56)))));
  return (
    <div ref={box} className={cx("lk-scene relative overflow-hidden", LOOK_FONT_VARS, still && "lk-still", className)} style={{ height }}>
      <div
        aria-hidden
        className="absolute inset-0 [&>svg]:block [&>svg]:size-full"
        // the design's own drawing; ids made unique for this one
        dangerouslySetInnerHTML={{ __html: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 146" preserveAspectRatio="xMidYMid slice">${sceneFonts(scene.replaceAll("__U__", `${uid}-`))}</svg>` }}
      />
      <div
        className="absolute truncate leading-[1.1] whitespace-nowrap"
        style={{
          top: sign.top * scale,
          left: sign.left !== undefined ? sign.left * (w / 360) : 16,
          right: sign.right !== undefined ? sign.right * (w / 360) : 16,
          textAlign: sign.align,
          // a name with letters the sign font lacks: wholly in the site's font, never half and half
          fontFamily: lookFontFits(sign.family, name) ? lookFontStack(sign.family) : "var(--font-sans), system-ui, sans-serif",
          fontSize: size,
          fontWeight: sign.weight,
          fontStyle: sign.italic ? "italic" : "normal",
          color: sign.color,
          textTransform: sign.upper ? "uppercase" : "none",
          textShadow: sign.shadow ? `${sign.shadow.x}px ${sign.shadow.y}px 0 ${sign.shadow.color}` : undefined,
        }}
      >
        {name}
      </div>
    </div>
  );
}

/** the Shop button as a look draws it (the community page; Decorate) */
export function LookButton({ k, children, className, still, paper }: { k: string; children: ReactNode; className?: string; still?: boolean; /** the card paper it sits on: a dashed outline in its ink when the button wouldn't stand out */ paper?: { bg: string; ink: string } | null }) {
  const outline = buttonOutline(k, paper);
  if (outline) {
    return (
      <span className={cx("block w-full rounded-[14px] p-[3px]", className?.includes("w-full") ? "" : "inline-block w-auto")} style={{ border: `2px dashed ${outline}` }}>
        <LookButton k={k} className={className} still={still}>{children}</LookButton>
      </span>
    );
  }
  return (
    <span className={cx("lk-sb", `lkb-${k}`, LOOK_FONT_VARS, still && "lk-still", className)}>
      <span className="block max-w-full truncate" style={typeof children === "string" && !lookFontFits(LOOK_BUTTON_FONT[k], children) ? { fontFamily: "var(--font-sans), system-ui, sans-serif", fontStyle: "normal" } : undefined}>{children}</span>
    </span>
  );
}

/** "Sold out" in each look's own label (some shout it) */
const SOLD_WORD: Record<string, string> = { drop: "SOLD OUT", receipt: "SOLD OUT", danfo: "SOLD OUT", court: "SOLD OUT", comic: "SOLD\nOUT!", neon: "SOLD OUT", matchday: "SOLD OUT", boardroom: "SOLD OUT", terminal: "ACCESS DENIED", vinyl: "SOLD OUT" };
/**
 * Sold out (Dec 2026, the approved "Sold out and join cards"): the price tags part's own label (the plain one
 * without), centred over the photo, which the card greys and fades (lk-out-ph). Read out once as "Sold out".
 */
export function SoldOutMark({ k, big }: { k: string | null | undefined; big?: boolean }) {
  const key = k && shopLook(k) ? k : "plain";
  const word = SOLD_WORD[key] ?? "Sold out";
  return (
    <span className="lk-so" role="img" aria-label="Sold out">
      <span aria-hidden className={cx("lko", `lko-${key}`, LOOK_FONT_VARS)} style={big ? { scale: "1.4" } : undefined}>
        {word.split("\n").map((w, i) => (i ? <span key={i} className="block">{w}</span> : <span key={i} className="block">{w}</span>))}
      </span>
    </span>
  );
}

/** the word on each look's "New" tag (the approved design): some looks shout it */
/** the "New" tags drawn with a thin edge in their own ink (the rest have their own border) */
const EDGED = new Set(["plain", "market", "adire", "drop", "boutique", "sunset", "tape", "picnic", "note", "kente", "cinema", "green", "comic", "moon", "cobweb", "clockwork", "matchday", "love", "bubblegum", "boardroom", "terminal", "vinyl", "papercut"]);
const NEW_WORD: Record<string, string> = { drop: "NEW", receipt: "NEW", danfo: "NEW", comic: "NEW!", court: "NEW", tape: "NEW", cobweb: "NEW", clockwork: "NEW", neon: "NEW", matchday: "NEW", boardroom: "NEW", terminal: "NEW", darkroom: "NEW", vinyl: "NEW" };
/**
 * "New" on the Shop button (Dec 2026): something added since you last opened the shop. Each look's own tag (the Shop
 * BUTTON part's look, when parts are mixed), the plain shop's a small white one. On the button's top-right corner,
 * outside its clipped shape, ringed in the page colour; `inline`: beside a word instead (the side panel's Shop row).
 */
export function LookNewTag({ k, inline, className }: { k: string | null | undefined; inline?: boolean; className?: string }) {
  const key = k && shopLook(k) ? k : "plain";
  return (
    <span aria-label="New items" role="img" className={cx("lkn", inline && "lkn-inline", key === "picnic" && "lkn-pk", key === "comic" && "lkn-cm", key === "moon" && "lkn-pl", LOOK_FONT_VARS, className)}>
      {EDGED.has(key) ? (
        <span aria-hidden className={cx("lkn-ed", `lke-${key}`)}>
          <span className={cx("lkn-in", `lkn-${key}`)}>{NEW_WORD[key] ?? "New"}</span>
        </span>
      ) : (
        <span aria-hidden className={cx("lkn-in", `lkn-${key}`)}>{NEW_WORD[key] ?? "New"}</span>
      )}
    </span>
  );
}

/** the shop's backdrop colours alone, for a picker thumbnail */
export function LookBackdrop({ k, className }: { k: string; className?: string }) {
  return <div className={cx("absolute inset-0", className)} style={lookStyle({ back: k })} />;
}

/**
 * Loading a shop that wears a look (Dec 2026): its own front and backdrop at once, and empty cards in its card shape
 * and colours with the soft pulse, the same sizes as the loaded page, so the plain shop never shows first.
 */
export function LookShopSkeleton({ look, name }: { look: LookOn; name: string }) {
  return (
    <div aria-busy="true" className={cx("mx-auto flex min-h-[calc(100dvh-4rem)] w-full max-w-6xl flex-col gap-4 p-4 lg:px-6", lookClasses(look))} style={lookStyle(look)}>
      {look.front ? (
        <div className="relative -mx-4 -mt-4 overflow-hidden lg:-mx-6">
          <LookFront k={look.front} name={name} height={176} />
        </div>
      ) : (
        <div className="h-12 w-48 animate-pulse rounded-full bg-raised" />
      )}
      <div className="h-11 w-full animate-pulse rounded-full bg-raised" />
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
        {Array.from({ length: 6 }, (_, i) => (
          <li key={i}>
            <div className="lk-card block w-full animate-pulse">
              <div className="lk-ph aspect-[4/5] bg-raised" />
              <div className="lk-ti">
                <span className="block h-3.5 w-3/4 rounded-full bg-current opacity-20" />
                <span className="mt-2 block h-3 w-1/3 rounded-full bg-current opacity-15" />
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
