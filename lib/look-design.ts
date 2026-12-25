/**
 * Shop looks from saved data (Dec 2026, the approved "Shop look editor"): Admin → Shop can change any look's colours,
 * font, front (a picture with the shop's name on it, and up to four moving pieces) and Shop button, and make a new
 * look from a template (one of the drawn looks, for its shapes). The server keeps them in the shop setting and sends
 * them to the website and the app (GET /api/app/looks); `setLookDesigns` puts them into lib/shop-looks, so every place
 * that draws a look draws them, with no app update. Copied to the app's shared/ by `npm run sync`.
 *
 * A drawn look whose price tag, button or accent colours (or button shape) are changed draws those parts the generic
 * way (its template's shapes in the new colours); with only page or card colours, font or front changed it keeps its
 * own hand-drawn parts. A new look always draws its parts the generic way.
 */
import { LOOK_BUTTON_EDGE, LOOK_BUTTON_FONT, LOOK_CARD_EDGE, LOOK_FONT_FILE, LOOK_TAG_COLORS, SHOP_LOOKS, contrastOf, type ShopLook } from "./shop-looks";

export type DesignColors = { page: string; pageInk: string; card: string; cardInk: string; tag: string; tagInk: string; btn: string; btnInk: string; accent: string };
export const DESIGN_COLOR_NAMES: Record<keyof DesignColors, string> = { page: "Page", pageInk: "Page words", card: "Cards", cardInk: "Card words", tag: "Price tag", tagInk: "Tag words", btn: "Shop button", btnInk: "Button words", accent: "Accent (edges, New)" };
export const DESIGN_COLOR_KEYS = Object.keys(DESIGN_COLOR_NAMES) as (keyof DesignColors)[];

export type ButtonShape = "pill" | "rounded" | "square" | "cut" | "ticket" | "arrow";
export type ButtonEdge = "none" | "thin" | "thick" | "dashed";
export type ButtonPattern = "none" | "stripes" | "dots" | "checks";
export interface ButtonDesign {
  shape: ButtonShape;
  edge: ButtonEdge;
  pattern: ButtonPattern;
}
export const BUTTON_SHAPES: { id: ButtonShape; label: string }[] = [{ id: "pill", label: "Pill" }, { id: "rounded", label: "Rounded" }, { id: "square", label: "Square" }, { id: "cut", label: "Cut corners" }, { id: "ticket", label: "Ticket" }, { id: "arrow", label: "Arrow end" }];
export const BUTTON_EDGES: { id: ButtonEdge; label: string }[] = [{ id: "none", label: "None" }, { id: "thin", label: "Thin" }, { id: "thick", label: "Thick" }, { id: "dashed", label: "Dashed" }];
export const BUTTON_PATTERNS: { id: ButtonPattern; label: string }[] = [{ id: "none", label: "None" }, { id: "stripes", label: "Stripes" }, { id: "dots", label: "Dots" }, { id: "checks", label: "Checks" }];

export type PieceKind = "ball" | "spider" | "star" | "heart" | "leaf" | "note" | "gear" | "cloud" | "confetti" | "image";
export type PieceMotion = "still" | "float" | "swing" | "drop" | "roll" | "spin" | "drift" | "blink";
export const PIECE_MOTIONS: { id: PieceMotion; label: string }[] = [{ id: "still", label: "Still" }, { id: "float", label: "Float up and down" }, { id: "swing", label: "Swing" }, { id: "drop", label: "Drop on a thread" }, { id: "roll", label: "Roll across" }, { id: "spin", label: "Spin" }, { id: "drift", label: "Drift across slowly" }, { id: "blink", label: "Blink" }];
export interface LookPiece {
  kind: PieceKind;
  /** an uploaded picture (kind "image"): a small transparent PNG/WebP */
  src?: string | null;
  /** the drawn set's colour */
  color?: string;
  /** its centre on the 360×146 front, and its size there */
  x: number;
  y: number;
  size: number;
  motion: PieceMotion;
  speed: "slow" | "normal" | "quick";
  /** how much it moves, 0.2–1 */
  amount: number;
}
export const MAX_PIECES = 4;

export interface LookDesign {
  /** the drawn look it's built on (its shapes, its front drawing unless a picture replaces it) */
  base: string;
  /** a new look (not one of the drawn ones): its own name, line and price live with it */
  custom?: boolean;
  name?: string;
  desc?: string;
  /** a new look not yet in the store (only Admin sees it) */
  draft?: boolean;
  colors?: Partial<DesignColors>;
  /** the font for the name on the front, the button, the tags (one the looks already have) */
  font?: string;
  front?: { image?: string | null; pos?: "top" | "middle" | "bottom"; ink?: string } | null;
  pieces?: LookPiece[];
  /** hold the whole front still */
  still?: boolean;
  button?: ButtonDesign | null;
}

/* ------------------------------ the drawn set of pieces (100×100, in currentColor) ------------------------------ */

export const PIECE_SVG: Record<Exclude<PieceKind, "image">, string> = {
  ball: '<circle cx="50" cy="50" r="46" fill="#fff" stroke="currentColor" stroke-width="5"/><path d="M50 28l20 15-8 24H38l-8-24z" fill="currentColor"/><path d="M50 28V6M70 43l22-7M62 67l13 20M38 67L25 87M30 43L8 36" stroke="currentColor" stroke-width="5"/>',
  spider: '<path d="M50 0v34" stroke="currentColor" stroke-width="2" opacity=".6"/><g stroke="currentColor" stroke-width="5" fill="none" stroke-linecap="round"><path d="M38 52L14 36M38 60L8 58M38 68L14 84M40 74L26 96M62 52l24-16M62 60l30-2M62 68l24 16M60 74l14 22"/></g><ellipse cx="50" cy="64" rx="17" ry="20" fill="currentColor"/><circle cx="50" cy="40" r="11" fill="currentColor"/>',
  star: '<path d="M50 4l13 29 32 3-24 21 7 31-28-16-28 16 7-31L5 36l32-3z" fill="currentColor"/>',
  heart: '<path d="M50 92C18 70 4 54 4 34 4 18 16 6 31 6c8 0 15 4 19 11 4-7 11-11 19-11 15 0 27 12 27 28 0 20-14 36-46 58z" fill="currentColor"/>',
  leaf: '<path d="M14 86C10 46 38 14 90 10c2 50-26 82-68 80" fill="currentColor"/><path d="M14 86C34 62 54 44 80 24" stroke="#fff" stroke-opacity=".5" stroke-width="4" fill="none"/>',
  note: '<path d="M34 76V18l50-10v58" stroke="currentColor" stroke-width="8" fill="none"/><ellipse cx="24" cy="78" rx="16" ry="12" fill="currentColor"/><ellipse cx="74" cy="68" rx="16" ry="12" fill="currentColor"/>',
  gear: '<path d="M44 4h12l3 14 10 4 12-8 8 8-8 12 4 10 14 3v12l-14 3-4 10 8 12-8 8-12-8-10 4-3 14H44l-3-14-10-4-12 8-8-8 8-12-4-10-14-3V44l14-3 4-10-8-12 8-8 12 8 10-4z" fill="currentColor"/><circle cx="50" cy="50" r="15" fill="#fff" fill-opacity=".85"/>',
  cloud: '<path d="M24 78C10 78 4 68 4 58s8-20 20-20c2-16 14-26 28-26 16 0 26 12 28 26 10 0 18 8 18 20s-8 20-20 20z" fill="currentColor"/>',
  confetti: '<rect x="8" y="14" width="14" height="8" rx="2" fill="currentColor" transform="rotate(-20 15 18)"/><rect x="60" y="6" width="14" height="8" rx="2" fill="#ffd23c" transform="rotate(30 67 10)"/><rect x="36" y="44" width="14" height="8" rx="2" fill="#3d8bff" transform="rotate(10 43 48)"/><rect x="76" y="54" width="14" height="8" rx="2" fill="currentColor" transform="rotate(-40 83 58)"/><rect x="14" y="76" width="14" height="8" rx="2" fill="#3dc27a" transform="rotate(25 21 80)"/><rect x="58" y="84" width="14" height="8" rx="2" fill="#ff4d3d" transform="rotate(-10 65 88)"/>',
};
export const PIECE_NAMES: Record<PieceKind, string> = { ball: "Ball", spider: "Spider", star: "Star", heart: "Heart", leaf: "Leaf", note: "Music note", gear: "Gear", cloud: "Cloud", confetti: "Confetti", image: "Your picture" };
/** one motion's loop in seconds at each speed */
export const MOTION_SECONDS: Record<PieceMotion, number> = { still: 0, float: 4, swing: 3, drop: 4, roll: 9, spin: 6, drift: 18, blink: 2.4 };
export const speedFactor = (s: LookPiece["speed"]) => (s === "slow" ? 1.6 : s === "quick" ? 0.6 : 1);

/* ------------------------------ each drawn look as a template: its shapes ------------------------------ */

export type TagShape = "pill" | "box" | "hang" | "circle" | "arrow" | "burst" | "torn" | "ribbon";
export type TagAt = "tr" | "tl" | "bl" | "bc" | "br";
export type CardEdge = "none" | "thin" | "thick" | "dashed";
export type BadgeShape = "pill" | "box" | "stamp" | "burst" | "circle" | "star" | "heart";
export interface TemplateShapes {
  radius: number;
  edge: CardEdge;
  tag: TagShape;
  at: TagAt;
  sold: BadgeShape;
  newTag: BadgeShape;
  btn: ButtonShape;
}
// radius, edge, tag shape, where, sold out, New, button
const T = (s: string): TemplateShapes => {
  const [r, edge, tag, at, sold, newTag, btn] = s.split(" ");
  return { radius: +r, edge: edge as CardEdge, tag: tag as TagShape, at: at as TagAt, sold: sold as BadgeShape, newTag: newTag as BadgeShape, btn: btn as ButtonShape };
};
export const TEMPLATE_SHAPES: Record<string, TemplateShapes> = {
  plain: T("16 none pill tr pill pill pill"), market: T("6 thick hang tr box box rounded"), adire: T("2 dashed pill tl pill circle square"), drop: T("0 none arrow tl box box cut"),
  boutique: T("14 thin box bc box box rounded"), receipt: T("0 dashed box tr stamp box square"), sunset: T("24 none circle tr pill star pill"), snow: T("14 thick hang tr box circle rounded"),
  tape: T("8 thick box tl box box rounded"), chalk: T("10 thick box tr stamp pill square"), picnic: T("14 thin pill bc box box rounded"), note: T("0 none box tr stamp box arrow"),
  danfo: T("10 thick box tl box box rounded"), kente: T("0 none arrow bl box box square"), cinema: T("0 dashed box tr box box ticket"), green: T("24 none ribbon tr box box rounded"),
  comic: T("0 thick burst tr burst star square"), moon: T("24 thin pill tl pill circle pill"), court: T("10 thin box tr box box pill"), cobweb: T("4 thin hang tr stamp pill square"),
  clockwork: T("6 thick box bl box star pill"), neon: T("2 thin arrow tl box box cut"), matchday: T("10 none box tr box box rounded"), love: T("4 none circle tr stamp heart pill"),
  bubblegum: T("22 thick pill bc pill pill pill"), boardroom: T("4 thin box br box box rounded"), terminal: T("2 thin box tl box box square"), darkroom: T("2 none box tr stamp circle rounded"),
  paint: T("14 thick torn tl pill circle pill"), vinyl: T("6 none pill tr box box rounded"), papercut: T("12 none box tr pill pill rounded"),
};
export const templateShapes = (k: string | null | undefined): TemplateShapes => TEMPLATE_SHAPES[k ?? ""] ?? TEMPLATE_SHAPES.plain;

/* ------------------------------ the saved designs, put into the looks ------------------------------ */

const hex = (c: string | undefined | null) => (c && /^#[0-9a-f]{6}$/i.test(c) ? c : null);
const ink = (bg: string) => (contrastOf(bg, "#ffffff") >= contrastOf(bg, "#111111") ? "#ffffff" : "#111111");
const mixHex = (a: string, b: string, t: number) => {
  const p = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [x, y] = [p(a), p(b)];
  return `#${x.map((v, i) => Math.round(v * t + y[i] * (1 - t)).toString(16).padStart(2, "0")).join("")}`;
};

/** the drawn looks as they ship, before any design (so a change can always be put back) */
const ORIGINAL = new Map<string, { look: ShopLook; font?: string; tag?: [string, string]; edge?: string | null; btn?: string }>(
  SHOP_LOOKS.map((l) => [l.key, { look: JSON.parse(JSON.stringify(l)) as ShopLook, font: LOOK_BUTTON_FONT[l.key], tag: LOOK_TAG_COLORS[l.key], edge: LOOK_CARD_EDGE[l.key], btn: LOOK_BUTTON_EDGE[l.key] }]),
);
export const isDrawnLook = (k: string) => ORIGINAL.has(k);

/** a look's eight colours as it stands (its design's, else the drawn look's own) */
export function designColors(k: string): DesignColors {
  const d = DESIGNS.get(k);
  const o = ORIGINAL.get(d?.base ?? k) ?? ORIGINAL.get(k);
  const back = o?.look.back ?? { bg: "#111210", ink: "#ffffff" };
  const card = o?.look.card ?? { bg: "#1d1f1b", ink: "#ffffff" };
  const tag = o?.tag ?? ["#ffffff", "#111111"];
  const btn = o?.btn ?? "#c8f560";
  const base: DesignColors = { page: back.bg, pageInk: back.ink, card: card.bg, cardInk: card.ink, tag: tag[0], tagInk: tag[1], btn, btnInk: ink(btn), accent: o?.edge ?? tag[1] };
  const c = d?.colors ?? {};
  return Object.fromEntries(DESIGN_COLOR_KEYS.map((key) => [key, hex(c[key]) ?? base[key]])) as DesignColors;
}

const DESIGNS = new Map<string, LookDesign>();
let version = 0;
const listeners = new Set<() => void>();
/** a design by look key (a new look's, or a drawn look's changes) */
export const lookDesign = (k: string | null | undefined) => (k ? (DESIGNS.get(k) ?? null) : null);
/** the drawn look whose drawings and shapes a look uses */
export const drawKey = (k: string | null | undefined) => (k ? (DESIGNS.get(k)?.custom ? DESIGNS.get(k)!.base : k) : k);
/** does it draw its tag, button, Sold out and New the generic way (a new look, or a drawn one recoloured there) */
export function isGenericLook(k: string | null | undefined): boolean {
  const d = lookDesign(k);
  if (!d) return false;
  if (d.custom || d.button) return true;
  const c = d.colors ?? {};
  return !!(hex(c.tag) || hex(c.tagInk) || hex(c.btn) || hex(c.btnInk) || hex(c.accent));
}
export const designsVersion = () => version;
export const subscribeDesigns = (f: () => void) => (listeners.add(f), () => void listeners.delete(f));

/** a key a new look can have: "my-" and up to 26 letters, numbers or dashes */
export const isCustomLookKey = (k: string) => /^my-[a-z0-9-]{1,26}$/.test(k);

/** put the saved designs into the looks (replacing the last ones): every place that draws a look then draws them */
export function setLookDesigns(designs: Record<string, LookDesign>) {
  // back to the drawn looks as they ship, and no new looks
  for (let i = SHOP_LOOKS.length - 1; i >= 0; i--) {
    const k = SHOP_LOOKS[i].key;
    if (ORIGINAL.has(k)) continue;
    SHOP_LOOKS.splice(i, 1);
    for (const m of [LOOK_BUTTON_FONT, LOOK_TAG_COLORS, LOOK_CARD_EDGE, LOOK_BUTTON_EDGE] as Record<string, unknown>[]) delete m[k];
  }
  for (const l of SHOP_LOOKS) {
    const o = ORIGINAL.get(l.key)!;
    Object.assign(l, JSON.parse(JSON.stringify(o.look)));
    if (!o.look.back.pat) delete l.back.pat;
    const put = <V,>(m: Record<string, V>, v: V | undefined) => (v === undefined ? delete m[l.key] : (m[l.key] = v));
    put(LOOK_BUTTON_FONT, o.font);
    put(LOOK_TAG_COLORS, o.tag);
    put(LOOK_CARD_EDGE, o.edge);
    put(LOOK_BUTTON_EDGE, o.btn);
  }
  DESIGNS.clear();
  for (const [k, d] of Object.entries(designs ?? {})) {
    if (!d || typeof d !== "object" || !ORIGINAL.has(d.base) || (d.custom ? !isCustomLookKey(k) : d.base !== k)) continue;
    DESIGNS.set(k, d);
  }
  for (const [k, d] of DESIGNS) {
    const c = designColors(k);
    const base = ORIGINAL.get(d.base)!;
    const font = d.font && LOOK_FONT_FILE[d.font] ? d.font : undefined;
    const pageChanged = !!hex(d.colors?.page);
    const back: ShopLook["back"] = { bg: c.page, ink: c.pageInk, fld: mixHex(c.page, c.pageInk, 0.86), mut: mixHex(c.pageInk, c.page, 0.72), ...(!pageChanged && base.look.back.pat ? { pat: base.look.back.pat } : {}) };
    const sign = signCss(d, base.look.sign, font);
    const look: ShopLook = { key: k, name: d.custom ? (d.name || "New look") : base.look.name, desc: d.custom ? (d.desc ?? "") : base.look.desc, price: d.custom ? 0 : base.look.price, sign, back, card: { bg: c.card, ink: c.cardInk } };
    const at = SHOP_LOOKS.findIndex((l) => l.key === k);
    if (at >= 0) Object.assign(SHOP_LOOKS[at], look);
    else SHOP_LOOKS.push(look);
    const f = font ?? base.font;
    if (f) LOOK_BUTTON_FONT[k] = f;
    LOOK_TAG_COLORS[k] = [c.tag, c.tagInk];
    LOOK_CARD_EDGE[k] = d.custom ? (templateShapes(d.base).edge === "none" ? null : c.accent) : (base.edge ?? null);
    LOOK_BUTTON_EDGE[k] = c.btn;
  }
  version++;
  listeners.forEach((f) => f());
}

/** the sign's lettering: on a picture at the top, middle or bottom in its own colour; else the drawing's, in the font */
function signCss(d: LookDesign, baseSign: string, font: string | undefined): string {
  const family = font ? `'${font}',sans-serif` : null;
  if (d.front?.image) {
    const top = d.front.pos === "top" ? 18 : d.front.pos === "middle" ? 58 : 96;
    const f = family ?? baseSign.match(/font:\d+ \d+px ([^;]+)/)?.[1] ?? "Figtree";
    return `top:${top}px;left:20px;right:20px;text-align:left;padding:0;font:400 28px ${f};color:${hex(d.front.ink) ?? "#ffffff"}`;
  }
  if (!family) return baseSign;
  return baseSign.replace(/font:(italic\s+)?(\d+)\s+(\d+)px\s+[^;]+/, (_m, it: string | undefined, w: string, s: string) => `font:${it ?? ""}${w} ${s}px ${family}`);
}

/** a colour pair's contrast warning for the editor (under 4.5:1 is hard to read) */
export function contrastWarnings(c: DesignColors): string[] {
  const pairs: [keyof DesignColors, keyof DesignColors][] = [["page", "pageInk"], ["card", "cardInk"], ["tag", "tagInk"], ["btn", "btnInk"]];
  return pairs.filter(([a, b]) => contrastOf(c[a], c[b]) < 4.5).map(([a, b]) => `${DESIGN_COLOR_NAMES[b]} on ${DESIGN_COLOR_NAMES[a]} is ${contrastOf(c[a], c[b]).toFixed(1)}:1, hard to read. Try a ${contrastOf(c[a], "#ffffff") > contrastOf(c[a], "#111111") ? "lighter" : "darker"} one.`);
}

/* ------------------------------ what each part draws with, for a generic look ------------------------------ */

/** words that read on a colour: white or near-black */
export const inkOn = (bg: string) => ink(bg);
/** a look's Shop button as designed: the saved one, else its template's shape with a thin edge */
export function buttonDesign(k: string): ButtonDesign {
  const d = lookDesign(k);
  return d?.button ?? { shape: templateShapes(drawKey(k)).btn, edge: "thin", pattern: "none" };
}
/** the four things a generic look's parts are drawn from: its colours, its template's shapes, and its font */
export function genericParts(k: string) {
  const c = designColors(k);
  return { c, shapes: templateShapes(drawKey(k)), font: LOOK_BUTTON_FONT[k] ?? null, button: buttonDesign(k) };
}
/** the front's own design: a picture, the pieces, held still */
export function frontDesign(k: string | null | undefined) {
  const d = lookDesign(k);
  return { image: d?.front?.image ?? null, pos: d?.front?.pos ?? "bottom", pieces: (d?.pieces ?? []).slice(0, MAX_PIECES), still: !!d?.still };
}

/** the drawn looks whose price tag sits low on the photo (the sale badge goes to the top then) */
const LOW_TAGS = new Set(["kente", "picnic", "boutique", "clockwork", "bubblegum"]);
/** does a look's price tag sit low on the photo: a drawn look's own, or a generic look's template position */
export function tagSitsLow(k: string | null | undefined): boolean {
  if (!k) return false;
  if (isGenericLook(k)) return ["bl", "bc"].includes(genericParts(k).shapes.at);
  return LOW_TAGS.has(k);
}
