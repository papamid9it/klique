"use client";

import "./shop-looks.css";
import { useEffect, useId, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { cx } from "@/components/ui/cx";
import { cdn } from "@/lib/cdn";
import { LOOK_SCENES } from "@/lib/shop-looks-art";
import { LOOK_BUTTON_FONT, LOOK_SIGN_WIDTH, buttonOutline, lookFontFits, lookPatternSvg, lookSign, shopLook, type LookPart } from "@/lib/shop-looks";
import { LOOK_FONT_VARS, lookFontStack, sceneFonts } from "./lookFonts";
import { MOTION_SECONDS, PIECE_SVG, designsVersion, drawKey, frontDesign, genericParts, inkOn, isGenericLook, lookDesign, setLookDesigns, speedFactor, subscribeDesigns, type LookDesign, type LookPiece } from "@/lib/look-design";

/* ------------------------------ looks made or changed in Admin → Shop ------------------------------ */

let fetched: Promise<void> | null = null;
/**
 * The looks made or changed in Admin → Shop (lib/look-design): fetched once a page, put into the looks, and the
 * component drawn again when they arrive. Every component that draws a look calls it.
 */
export function useLookDesigns() {
  useEffect(() => {
    fetched ??= fetch("/api/app/looks", { credentials: "omit" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { data?: { designs?: Record<string, LookDesign> } } | null) => {
        if (j?.data?.designs) setLookDesigns(j.data.designs);
      })
      .catch(() => void 0);
  }, []);
  return useSyncExternalStore(subscribeDesigns, designsVersion, designsVersion);
}
/** Admin → Shop draws its own list (drafts too): the public one must never replace it */
export const keepAdminLookDesigns = () => void (fetched ??= Promise.resolve());
const isNew = (k: string | null | undefined) => !!lookDesign(k)?.custom;
const fontOf = (name: string | null | undefined) => (name ? lookFontStack(name) : "var(--font-sans), system-ui, sans-serif");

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
  // a new look's cards, and a generic look's price tags: their colours, shapes and font (lib/look-design)
  if (cards && isNew(cards.key)) {
    const g = genericParts(cards.key);
    Object.assign(s, { "--gr": `${g.shapes.radius}px`, "--ge": g.c.accent });
  }
  if (l?.tags && isGenericLook(l.tags)) {
    const g = genericParts(l.tags);
    Object.assign(s, { "--gtb": g.c.tag, "--gti": g.c.tagInk, "--gtf": fontOf(g.font), "--gta": g.c.accent });
  }
  else Object.assign(s, { "--cb": "var(--surface)", "--ci": "var(--ink)" });
  return s as CSSProperties;
}

/** the classes that dress cards and tags (`real`: on the real shop, where photos keep their own shape) */
export const lookClasses = (l: LookOn | null | undefined, real = true) =>
  cx(
    LOOK_FONT_VARS,
    real && "lk-real",
    l?.cards && isNew(l.cards) ? cx("lkc-gen", `lkce-${genericParts(l.cards).shapes.edge}`) : `lkc-${l?.cards || "plain"}`,
    l?.tags ? (isGenericLook(l.tags) ? cx("lkt-gen", `lkts-${genericParts(l.tags).shapes.tag}`, `lkta-${genericParts(l.tags).shapes.at}`) : `lkt-${l.tags}`) : "lkt-none",
  );

/** the front: the look's scene with the shop's name on its sign (a long name gets smaller, then cut) */
export function LookFront({ k, name, height = 146, still, className }: { k: string; name: string; height?: number; /** no motion (the picker) */ still?: boolean; className?: string }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  useLookDesigns();
  const look = shopLook(k);
  const fd = frontDesign(k);
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(360);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // a new look draws its template's front (or its own picture)
  const scene = LOOK_SCENES[drawKey(k) ?? k];
  if (!look || (!scene && !fd.image)) return null;
  const sign = lookSign(look.sign);
  // the sign scales with the front's height (the design is 146 high)
  const scale = height / 146;
  // a long name shrinks to fit the sign itself (about half the front's width, as in the approved design), never past it
  const room = Math.max(60, Math.min(w * 0.52, sign.left !== undefined || sign.right !== undefined ? w - ((sign.left ?? 0) + (sign.right ?? 0)) * (w / 360) : w - 32));
  const size = Math.max(11, Math.min(sign.size * scale, room / Math.max(1, name.length * (LOOK_SIGN_WIDTH[sign.family] ?? (sign.upper ? 0.62 : 0.56)))));
  return (
    <div ref={box} className={cx("lk-scene relative overflow-hidden", LOOK_FONT_VARS, (still || fd.still) && "lk-still", className)} style={{ height }}>
      {fd.image ? (
        // the look's own picture, with a soft shade where the name sits so it always reads
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={cdn(fd.image, { w: 640 })} alt="" className="absolute inset-0 size-full object-cover" draggable={false} />
          <div aria-hidden className="absolute inset-0" style={{ background: fd.pos === "top" ? "linear-gradient(#0008,#0000 60%)" : fd.pos === "middle" ? "linear-gradient(#0000 20%,#0006 50%,#0000 80%)" : "linear-gradient(#0000 40%,#0008)" }} />
        </>
      ) : null}
      <div
        aria-hidden
        className="absolute inset-0 [&>svg]:block [&>svg]:size-full"
        // the design's own drawing; ids made unique for this one
        dangerouslySetInnerHTML={{ __html: fd.image || !scene ? "" : `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 146" preserveAspectRatio="xMidYMid slice">${sceneFonts(scene.replaceAll("__U__", `${uid}-`))}</svg>` }}
      />
      {fd.pieces.length ? <LookPieces pieces={fd.pieces} /> : null}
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

/**
 * A front's moving pieces (lib/look-design): each on the 360×146 front at its place and size, in its motion (only
 * transform and opacity; held still with reduced motion, in the picker and when the look says so).
 */
export function LookPieces({ pieces }: { pieces: LookPiece[] }) {
  return (
    <svg aria-hidden viewBox="0 0 360 146" preserveAspectRatio="xMidYMid slice" className="pointer-events-none absolute inset-0 size-full">
      {pieces.map((p, i) => {
        const h = p.size / 2;
        const style = { "--amt": String(Math.max(0.2, Math.min(1, p.amount))), "--dur": `${(MOTION_SECONDS[p.motion] || 1) * speedFactor(p.speed)}s`, color: p.color ?? "#ffffff" } as CSSProperties;
        return (
          <g key={i} className={cx("lkp", p.motion !== "still" && `lkp-${p.motion}`)} style={style}>
            {p.motion === "drop" ? <path d={`M${p.x} -40V${p.y - h}`} stroke="currentColor" strokeOpacity={0.55} strokeWidth={1} /> : null}
            {p.kind === "image" && p.src ? (
              <image href={p.src} x={p.x - h} y={p.y - h} width={p.size} height={p.size} preserveAspectRatio="xMidYMid meet" />
            ) : p.kind !== "image" ? (
              <svg x={p.x - h} y={p.y - h} width={p.size} height={p.size} viewBox="0 0 100 100" dangerouslySetInnerHTML={{ __html: PIECE_SVG[p.kind] }} />
            ) : null}
          </g>
        );
      })}
    </svg>
  );
}

/** the Shop button as a look draws it (the community page; Decorate) */
export function LookButton({ k, children, className, still, paper }: { k: string; children: ReactNode; className?: string; still?: boolean; /** the card paper it sits on: a dashed outline in its ink when the button wouldn't stand out */ paper?: { bg: string; ink: string } | null }) {
  useLookDesigns();
  const outline = buttonOutline(k, paper);
  if (outline) {
    return (
      <span className={cx("block w-full rounded-[14px] p-[3px]", className?.includes("w-full") ? "" : "inline-block w-auto")} style={{ border: `2px dashed ${outline}` }}>
        <LookButton k={k} className={className} still={still}>{children}</LookButton>
      </span>
    );
  }
  // a look made or recoloured in Admin → Shop: the designed button (shape, edge, pattern, its colours and font)
  if (isGenericLook(k)) {
    const g = genericParts(k);
    const b = g.button;
    return (
      <span className={cx("lk-sb lkb-gen", `lkbs-${b.shape}`, `lkbe-${b.edge}`, `lkbp-${b.pattern}`, LOOK_FONT_VARS, still && "lk-still", className)} style={{ "--bb": g.c.btn, "--bi": g.c.btnInk, "--ba": g.c.accent, fontFamily: typeof children === "string" && !lookFontFits(g.font, children) ? undefined : fontOf(g.font) } as CSSProperties}>
        <span className="block max-w-full truncate">{children}</span>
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
  useLookDesigns();
  const key = k && shopLook(k) ? k : "plain";
  if (isGenericLook(key)) {
    const g = genericParts(key);
    return (
      <span className="lk-so" role="img" aria-label="Sold out">
        <span aria-hidden className={cx("lko lko-gen", `lkos-${g.shapes.sold}`, LOOK_FONT_VARS)} style={{ "--sb": g.c.accent, "--si": inkOn(g.c.accent), fontFamily: fontOf(g.font), ...(big ? { scale: "1.4" } : null) } as CSSProperties}>
          Sold out
        </span>
      </span>
    );
  }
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
  useLookDesigns();
  const key = k && shopLook(k) ? k : "plain";
  if (isGenericLook(key)) {
    const g = genericParts(key);
    return (
      <span aria-label="New items" role="img" className={cx("lkn", inline && "lkn-inline", LOOK_FONT_VARS, className)}>
        <span aria-hidden className={cx("lkn-in lkn-gen", `lkns-${g.shapes.newTag}`)} style={{ "--nb": g.c.accent, "--ni": inkOn(g.c.accent), fontFamily: fontOf(g.font) } as CSSProperties}>New</span>
      </span>
    );
  }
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
