/**
 * A community's Shop (Dec 2026): the rules shared by the site, the server and the apps (copied to the app by
 * `npm run sync`). Items have up to 8 photos (the first is the cover), a kind (physical or digital), an optional
 * discount (a sale price, until a date or for good), sold out, and a category. Buyers message, WhatsApp or call the
 * seller: nothing is paid on Klique. Digital items are listed the same way for now (bought with Hype later).
 *
 * Decorations: something seasonal on the Shop button's edge (a Christmas hat), bought by the owner with Hype for
 * 30 days at a time. Admin → Plans → Shop sets each one's price and turns it on or off.
 */

export const SHOP_MAX_PHOTOS = 8;
export const SHOP_MAX_ITEMS = 60;
export const SHOP_DECOR_DAYS = 30;

/** a decoration's id (lib/shop SHOP_DECORATIONS) */
export type ShopDecorKey = string;

/**
 * The decorations on sale (Dec 2026): these six are drawn on the lime Shop button (`place: "button"`); decorations for
 * the shop's own page will come later (`place: "page"`). Bought by
 * the owner with Hype for 30 days; Admin → Plans → Shop sets each one's price and turns it on or off. The art is drawn
 * by each app (components/ShopDecor on the phone, ShopHeaderDecor on the website), by key. A shop still holding a key
 * that's no longer here shows nothing for it.
 */
export const SHOP_DECORATIONS: { key: ShopDecorKey; name: string; art: string; season: string; price: number; /** where it's drawn: on the Shop button (page decorations come later) */ place: "button" | "page" }[] = [
  { key: "santa", name: "Santa hat", art: "santa", season: "Christmas", price: 300, place: "button" },
  { key: "snow", name: "Snow cap", art: "snow", season: "Christmas", price: 200, place: "button" },
  { key: "lights", name: "Fairy lights", art: "lights", season: "December", price: 200, place: "button" },
  { key: "bow", name: "Gift bow", art: "bow", season: "Any time", price: 200, place: "button" },
  { key: "crown", name: "Crown", art: "crown", season: "Any time", price: 400, place: "button" },
  { key: "sale", name: "Sale tag", art: "sale", season: "On sale", price: 150, place: "button" },
  // the shop's own page (its header, and sometimes its product cards): shopPageDecorSvg below
  { key: "bunting", name: "Bunting", art: "bunting", season: "Any time", price: 250, place: "page" },
  { key: "snowfall", name: "Snowfall", art: "snowfall", season: "Christmas", price: 250, place: "page" },
  { key: "pine", name: "Pine and berries", art: "pine", season: "Christmas", price: 250, place: "page" },
  { key: "confetti", name: "Confetti", art: "confetti", season: "Any time", price: 250, place: "page" },
  { key: "balloons", name: "Balloons", art: "balloons", season: "Any time", price: 250, place: "page" },
  { key: "goldframe", name: "Gold frame", art: "goldframe", season: "Any time", price: 500, place: "page" },
  { key: "ribbon", name: "Opening ribbon", art: "ribbon", season: "New shop", price: 300, place: "page" },
  { key: "starry", name: "Starry night", art: "starry", season: "Any time", price: 300, place: "page" },
  { key: "saletape", name: "Sale tape", art: "saletape", season: "On sale", price: 200, place: "page" },
];

export const isShopDecorKey = (k: string): k is ShopDecorKey => SHOP_DECORATIONS.some((d) => d.key === k);
export const shopDecor = (k: string | null | undefined) => SHOP_DECORATIONS.find((d) => d.key === k) ?? null;

/** What an item costs now: its sale price while the sale runs, else its price. */
export function priceNow(x: { price: number; salePrice?: number | null; saleEndsAt?: string | null }, now = Date.now()): number {
  return onSale(x, now) ? (x.salePrice as number) : x.price;
}

export function onSale(x: { price: number; salePrice?: number | null; saleEndsAt?: string | null }, now = Date.now()): boolean {
  return x.salePrice != null && x.salePrice < x.price && (!x.saleEndsAt || +new Date(x.saleEndsAt) > now);
}

/** "-20%" for the badge (rounded, never 0) */
export function discountPct(price: number, sale: number): number {
  if (!price || sale >= price) return 0;
  return Math.max(1, Math.round((1 - sale / price) * 100));
}

export const naira = (n: number) => (n ? `₦${n.toLocaleString("en-NG")}` : "Free");

export type ShopSort = "new" | "low" | "high" | "sale";
export const SHOP_SORTS: { id: ShopSort; label: string }[] = [
  { id: "new", label: "Newest" },
  { id: "low", label: "Price: low to high" },
  { id: "high", label: "Price: high to low" },
  { id: "sale", label: "On sale" },
];

/** The buyers' search: by name (or category or words), a price range (naira, either end optional), and a sort. */
export function searchShop<T extends { name: string; description: string; category?: string | null; price: number; salePrice?: number | null; saleEndsAt?: string | null; createdAt: string }>(
  items: T[],
  q: { text?: string; min?: number | null; max?: number | null; sort?: ShopSort; kind?: "all" | "physical" | "digital"; /** one category's (any case) */ category?: string | null },
  now = Date.now(),
): T[] {
  const words = (q.text ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  const out = items.filter((x) => {
    if (q.kind && q.kind !== "all" && (x as unknown as { kind?: string }).kind !== q.kind) return false;
    if (q.category && (x.category ?? "").trim().toLowerCase() !== q.category.trim().toLowerCase()) return false;
    const p = priceNow(x, now);
    if (q.min != null && p < q.min) return false;
    if (q.max != null && p > q.max) return false;
    if (q.sort === "sale" && !onSale(x, now)) return false;
    if (!words.length) return true;
    const hay = `${x.name} ${x.category ?? ""} ${x.description}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
  const sort = q.sort ?? "new";
  return out.sort((a, b) =>
    sort === "low" ? priceNow(a, now) - priceNow(b, now) : sort === "high" ? priceNow(b, now) - priceNow(a, now) : sort === "sale" ? discountPct(b.price, priceNow(b, now)) - discountPct(a.price, priceNow(a, now)) : +new Date(b.createdAt) - +new Date(a.createdAt),
  );
}

/** Seller dashboard filter */
export type ShopStatus = "all" | "live" | "hidden" | "soldOut" | "sale";
export const SHOP_STATUSES: { id: ShopStatus; label: string }[] = [
  { id: "all", label: "All" },
  { id: "live", label: "Live" },
  { id: "hidden", label: "Hidden" },
  { id: "soldOut", label: "Sold out" },
  { id: "sale", label: "On sale" },
];
export function statusMatch(x: { hidden: boolean; soldOut: boolean; price: number; salePrice?: number | null; saleEndsAt?: string | null }, s: ShopStatus): boolean {
  return s === "all" ? true : s === "live" ? !x.hidden && !x.soldOut : s === "hidden" ? x.hidden : s === "soldOut" ? x.soldOut : onSale(x);
}

/** Why a buyer reports an item to the community's owner (not to Klique). */
export const SHOP_REPORT_REASONS: { id: string; label: string }[] = [
  { id: "wrong", label: "Wrong price or details" },
  { id: "fake", label: "Fake or not as described" },
  { id: "scam", label: "Looks like a scam" },
  { id: "seller", label: "Seller didn't deliver" },
  { id: "offensive", label: "Offensive or not allowed" },
  { id: "other", label: "Something else" },
];
/**
 * The Seller Terms (Dec 2026), the short version shown when a shop is set up (a box must be ticked to open it; the
 * full terms are at /terms#shops). Kept here so the website and the app say the same.
 */
export const SHOP_SELLER_TERMS: string[] = [
  "You sell only things you own or are allowed to sell. Nothing illegal, fake or 18+.",
  "Physical items: payment and delivery are between you and the buyer. Klique doesn’t hold money or handle refunds.",
  "Digital items: what you upload must be yours to share. Buyers get it the moment they unlock it.",
  "Be honest in photos, prices and descriptions. Reviews are public and you can’t delete them.",
  "Klique can hide items or close a shop that breaks these rules or gets repeated reports.",
];

/** Reviews (Dec 2026): 1–5 stars, words up to this long, a seller's reply up to this long, a page this big. */
export const SHOP_REVIEW_MAX = 600;
export const SHOP_REPLY_MAX = 400;
export const SHOP_REVIEWS_PAGE = 20;
/** "4.8" (one decimal), or "New" with no reviews */
export const ratingLabel = (r: { avg: number; count: number } | null | undefined) => (r && r.count ? r.avg.toFixed(1) : "New");

export const shopReportLabel = (id: string) => SHOP_REPORT_REASONS.find((r) => r.id === id)?.label ?? "Something else";

/* Digital items (Dec 2026): files the seller uploads (kept private), unlocked with Hype */

/** each shop's room for digital files, all its items together: the old single limit (kept for older code) */
export const SHOP_STORAGE_BYTES = 2 * 1024 * 1024 * 1024;

const MB = 1024 * 1024;
/**
 * A shop's room for digital files by its community owner's plan (Dec 2026; Admin → Plans → Shop can change them):
 * 500 MB free, 2 GB on Lite, 10 GB on Pro. Over it (a plan that ended): no new uploads, 30 days' notice, then the
 * newest digital items over the limit are hidden from buyers (never deleted) until files are removed or the plan's back.
 */
export const SHOP_STORAGE_DEFAULTS: Record<"free" | "lite" | "pro", number> = { free: 500 * MB, lite: 2048 * MB, pro: 10240 * MB };
export const SHOP_STORAGE_GRACE_DAYS = 30;

/**
 * Sellers type prices in their own currency (Dec 2026, from their country in Settings). Physical items show in it;
 * digital ones are sold in Hype, worked out at these naira-per-unit rates (Admin → Plans → Shop can change them; no
 * live exchange rates), rounded up to a whole Hype.
 */
export type ShopCurrency = "NGN" | "GHS" | "KES" | "ZAR" | "UGX" | "TZS" | "RWF" | "XOF" | "XAF" | "EGP" | "USD" | "GBP" | "EUR" | "CAD";
export const SHOP_CURRENCIES: { id: ShopCurrency; symbol: string; name: string; naira: number }[] = [
  { id: "NGN", symbol: "₦", name: "Naira", naira: 1 },
  { id: "GHS", symbol: "GH₵", name: "Ghana cedi", naira: 110 },
  { id: "KES", symbol: "KSh", name: "Kenyan shilling", naira: 12 },
  { id: "ZAR", symbol: "R", name: "South African rand", naira: 85 },
  { id: "UGX", symbol: "USh", name: "Ugandan shilling", naira: 0.42 },
  { id: "TZS", symbol: "TSh", name: "Tanzanian shilling", naira: 0.6 },
  { id: "RWF", symbol: "FRw", name: "Rwandan franc", naira: 1.1 },
  { id: "XOF", symbol: "CFA", name: "West African CFA franc", naira: 2.6 },
  { id: "XAF", symbol: "FCFA", name: "Central African CFA franc", naira: 2.6 },
  { id: "EGP", symbol: "E£", name: "Egyptian pound", naira: 31 },
  { id: "USD", symbol: "$", name: "US dollar", naira: 1550 },
  { id: "GBP", symbol: "£", name: "British pound", naira: 1950 },
  { id: "EUR", symbol: "€", name: "Euro", naira: 1700 },
  { id: "CAD", symbol: "CA$", name: "Canadian dollar", naira: 1120 },
];
const COUNTRY_CURRENCY: Record<string, ShopCurrency> = {
  NG: "NGN", GH: "GHS", KE: "KES", ZA: "ZAR", UG: "UGX", TZ: "TZS", RW: "RWF", EG: "EGP", US: "USD", GB: "GBP", CA: "CAD",
  SN: "XOF", CI: "XOF", BJ: "XOF", TG: "XOF", BF: "XOF", ML: "XOF", NE: "XOF", GW: "XOF",
  CM: "XAF", GA: "XAF", CG: "XAF", TD: "XAF", CF: "XAF", GQ: "XAF",
  IE: "EUR", FR: "EUR", DE: "EUR", ES: "EUR", IT: "EUR", NL: "EUR", BE: "EUR", PT: "EUR", AT: "EUR", FI: "EUR", GR: "EUR",
};
/**
 * the currency someone sells in (Dec 2026, lib/fx): naira in Nigeria, US dollars anywhere else. Items priced before in
 * another currency keep showing in it (`money`), but nobody picks one now.
 */
export const currencyOf = (country?: string | null): ShopCurrency => (!country || country.toUpperCase() === "NG" ? "NGN" : "USD");
/** the old country table, for anything still asking which local currency a country had */
export const localCurrencyOf = (country?: string | null): ShopCurrency => COUNTRY_CURRENCY[(country ?? "").toUpperCase()] ?? "NGN";
export const isShopCurrency = (c: string): c is ShopCurrency => SHOP_CURRENCIES.some((x) => x.id === c);
/** "GH₵1,200", "$15", "₦8,000" (0 is "Free") */
export function money(n: number, currency: string | null | undefined = "NGN"): string {
  if (!n) return "Free";
  const c = SHOP_CURRENCIES.find((x) => x.id === currency) ?? SHOP_CURRENCIES[0];
  const big = c.naira >= 100;
  return `${c.symbol}${n.toLocaleString("en-NG", big ? { maximumFractionDigits: 2 } : { maximumFractionDigits: 0 })}`;
}
/** a price in some currency as Hype, at naira-per-unit `rate` (from the admin's table, else the default), rounded up */
export const hypeFromLocal = (amount: number, rate: number) => Math.ceil((amount * rate) / 10);
/** one file at most */
export const SHOP_FILE_BYTES = 500 * 1024 * 1024;
/** files on one item at most */
export const SHOP_FILES_PER_ITEM = 5;
/** Klique's share of a digital sale; the community gets the rest (paid out through Payouts) */
export const SHOP_FEE_PERCENT = 10;
/** Paid groups (Dec 2026): Klique keeps the same share as on a shop's digital items; the community gets the rest. */
export const PAID_GROUP_FEE_PERCENT = SHOP_FEE_PERCENT;
/** the most a paid group can cost to join, in Hype */
export const PAID_GROUP_MAX_HYPE = 1_000_000;
/** naira per Hype (lib/gifts HYPE_NAIRA): a digital item's Hype price comes from its naira price */
const NAIRA_PER_HYPE = 10;
/** what unlocking a digital item costs in Hype right now (its sale price while on sale); 0 is free */
export const hypeFor = (x: { price: number; salePrice?: number | null; saleEndsAt?: string | null }, now = Date.now()) => Math.ceil(priceNow(x, now) / NAIRA_PER_HYPE);

export function fileSize(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(bytes >= 100 * 1024 ** 2 ? 0 : 1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/* Shop page decorations (Dec 2026): drawn as one SVG over the shop page's header, 104 high and `w` wide, shared by
   the website and the app (react-native-svg's SvgXml), so both show exactly the same. Shapes keep their size; only
   where they sit across the width follows it. Flat, no glow; they leave the shop's picture and name alone (the photo
   sits at x 38, y 62 and the name from x 66 at y 58, in a 250-wide header). */

/** a page decoration with a dark backdrop of its own: the header's words turn white over it */
export const pageDecorDark = (key: string | null | undefined) => key === "snowfall" || key === "starry";
/** a page decoration that also touches the product cards: "frame" gives them a gold edge, "sale" a red % pill */
export const pageDecorCards = (key: string | null | undefined): "frame" | "sale" | null => (key === "goldframe" ? "frame" : key === "saletape" ? "sale" : null);

export function shopPageDecorSvg(key: string | null | undefined, w: number, h = 104): string | null {
  if (!key || w <= 0) return null;
  const k = w / 250;
  const X = (x: number) => +(x * k).toFixed(1);
  const colours = ["#FF5A5A", "#FFD43B", "#4DABF7", "#c8f560"];
  let body = "";
  if (key === "bunting") {
    body += `<path d="M0 8 Q${X(125)} 34 ${w} 8" stroke="#5a5a5a" stroke-width="1.5" fill="none"/>`;
    const n = Math.max(6, Math.round(11 * k));
    for (let i = 0; i < n; i++) {
      const x = 6 + (i * (w - 20)) / (n - 1);
      const y = 8 + 19.5 * Math.sin((Math.PI * x) / w);
      body += `<path d="M${x.toFixed(1)} ${y.toFixed(1)} l14 1 l-7 14Z" fill="${colours[i % 4]}"/>`;
    }
  } else if (key === "snowfall") {
    body += `<rect width="${w}" height="${h}" fill="#0f1724"/>`;
    for (const [x, y, r] of [[20, 14, 2], [60, 28, 3], [100, 10, 2], [140, 30, 3], [180, 16, 2], [225, 26, 3], [200, 88, 2], [120, 92, 3], [85, 20, 2], [240, 60, 3], [160, 50, 2], [12, 92, 3]]) body += `<circle cx="${X(x)}" cy="${y}" r="${r}" fill="#fff"/>`;
    body += `<path d="M0 96 Q${X(20)} 88 ${X(40)} 95 T${X(80)} 94 T${X(120)} 96 T${X(160)} 93 T${X(200)} 96 T${w} 92 V${h} H0Z" fill="#fff"/>`;
  } else if (key === "pine") {
    const corner = (mirror: boolean) => {
      let g = `<path d="M0 4 Q30 10 58 30" stroke="#6b4a2b" stroke-width="3" fill="none" stroke-linecap="round"/>`;
      for (const [a, b] of [[10, 6], [20, 9], [30, 13], [40, 19], [50, 25]]) g += `<path d="M${a} ${b} l-6 -10 M${a} ${b} l2 -12 M${a} ${b} l8 -6 M${a} ${b} l-8 8 M${a} ${b} l2 12" stroke="#2f8f46" stroke-width="3" stroke-linecap="round" fill="none"/>`;
      g += `<circle cx="56" cy="34" r="4" fill="#E23B3B"/><circle cx="62" cy="28" r="3.5" fill="#E23B3B"/><circle cx="50" cy="37" r="3" fill="#E23B3B"/>`;
      return mirror ? `<g transform="translate(${w} 0) scale(-1 1)">${g}</g>` : `<g>${g}</g>`;
    };
    body += corner(false) + corner(true);
  } else if (key === "confetti") {
    for (const [x, y, c, r] of [[20, 14, "#FF5A5A", 30], [48, 34, "#4DABF7", -20], [90, 12, "#FFD43B", 60], [130, 24, "#c8f560", 10], [170, 10, "#FF5A5A", -40], [200, 36, "#9B5CFF", 25], [232, 16, "#FFD43B", -15], [214, 84, "#4DABF7", 40], [180, 92, "#c8f560", -30], [12, 96, "#FFD43B", 20], [150, 40, "#4DABF7", 70]] as [number, number, string, number][]) {
      body += `<rect x="${X(x) - 4}" y="${y - 2}" width="8" height="4" rx="1" fill="${c}" transform="rotate(${r} ${X(x)} ${y})"/>`;
    }
    for (const [x, y, c] of [[110, 30, "#FF5A5A"], [64, 18, "#c8f560"], [240, 60, "#FF5A5A"]] as [number, number, string][]) body += `<circle cx="${X(x)}" cy="${y}" r="2.5" fill="${c}"/>`;
  } else if (key === "balloons") {
    for (const [x0, y, c, r] of [[196, 34, "#FF5A5A", 16], [220, 26, "#FFD43B", 14], [238, 46, "#4DABF7", 13]] as [number, number, string, number][]) {
      const x = w - (250 - x0);
      body += `<path d="M${x} ${y + r + 2} Q${x - 6} ${y + 40} ${x - 2} ${y + 64}" stroke="#6a6a6a" stroke-width="1" fill="none"/>`;
      body += `<ellipse cx="${x}" cy="${y}" rx="${r * 0.85}" ry="${r}" fill="${c}"/>`;
      body += `<path d="M${x - 3} ${y + r + 3} l3 -4 3 4Z" fill="${c}"/>`;
      body += `<ellipse cx="${x - r * 0.35}" cy="${y - r * 0.4}" rx="2.5" ry="4" fill="#fff" fill-opacity="0.45"/>`;
    }
  } else if (key === "goldframe") {
    body += `<path d="M8 30V8h22 M${w - 30} 8h22v22 M8 76v20h22 M${w - 30} 96h22V76" stroke="#E0B83A" stroke-width="3" stroke-linecap="round" fill="none"/>`;
    body += `<path d="M14 14l6 6 M${w - 14} 14l-6 6" stroke="#E0B83A" stroke-width="2" stroke-linecap="round"/>`;
  } else if (key === "ribbon") {
    const cx = w / 2;
    body += `<rect x="0" y="94" width="${w}" height="10" fill="#E23B3B"/>`;
    body += `<path d="M${cx} 99c-16-18-38-12-28 2 5 6 18 4 28-2Z" fill="#E23B3B"/><path d="M${cx} 99c16-18 38-12 28 2-5 6-18 4-28-2Z" fill="#E23B3B"/>`;
    body += `<path d="M${cx} 99l-10 20M${cx} 99l10 20" stroke="#B82828" stroke-width="6" stroke-linecap="round"/><circle cx="${cx}" cy="99" r="6" fill="#B82828"/>`;
    body += `<rect x="${w - 58}" y="8" width="46" height="18" rx="9" fill="#E23B3B"/><text x="${w - 35}" y="21" text-anchor="middle" font-family="Figtree, sans-serif" font-weight="800" font-size="10" fill="#fff">OPEN</text>`;
  } else if (key === "starry") {
    body += `<rect width="${w}" height="${h}" fill="#141a3a"/>`;
    const mx = w - 28;
    body += `<path d="M${mx} 20a14 14 0 1 0 12 22 12 12 0 1 1-12-22Z" fill="#F5C542"/>`;
    [[20, 16], [54, 30], [100, 12], [150, 22], [186, 38], [120, 40], [10, 90], [170, 86], [200, 96]].forEach(([x, y], i) => {
      body += `<path transform="translate(${X(x)} ${y}) scale(${i % 2 ? 0.6 : 0.9})" d="M0-5 1.4-1.4 5 0 1.4 1.4 0 5-1.4 1.4-5 0-1.4-1.4Z" fill="#FFF1B8"/>`;
    });
  } else if (key === "saletape") {
    const cx = w - 28;
    let words = "";
    for (let i = 0; i < 4; i++) words += `<text x="${cx - 66 + i * 38}" y="${22}" font-family="Figtree, sans-serif" font-weight="800" font-size="11" fill="#0a0a0a">SALE</text>`;
    body += `<g transform="rotate(32 ${cx} 18)"><rect x="${cx - 72}" y="8" width="160" height="20" fill="#FFD43B"/>${words}</g>`;
  } else return null;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`;
}

/**
 * An item's links (Dec 2026): where to get it, more about it… each a button with the seller's own words on it. Up to
 * three, a short label (30) and an https link (500).
 */
export const SHOP_LINKS_MAX = 3;
export const SHOP_LINK_LABEL_MAX = 30;
export const SHOP_LINK_URL_MAX = 500;
export type ShopLink = { label: string; url: string };
/** A seller's links tidied: https only (http becomes https), blank ones dropped, a label for each (the site's name if none). */
export function cleanShopLinks(raw: { label?: string | null; url?: string | null }[] | null | undefined): ShopLink[] {
  const out: ShopLink[] = [];
  for (const l of raw ?? []) {
    let url = (l.url ?? "").trim().slice(0, SHOP_LINK_URL_MAX);
    if (!url) continue;
    if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
    url = url.replace(/^http:\/\//i, "https://");
    let host = "";
    try {
      host = new URL(url).hostname.replace(/^www\./, "");
    } catch {
      continue;
    }
    if (!host.includes(".")) continue;
    const label = (l.label ?? "").trim().replace(/\s+/g, " ").slice(0, SHOP_LINK_LABEL_MAX) || host.slice(0, SHOP_LINK_LABEL_MAX);
    out.push({ label, url });
    if (out.length >= SHOP_LINKS_MAX) break;
  }
  return out;
}

/* ------------------------------ categories (Dec 2026) ------------------------------ */

/** at most this many categories in a shop, each name this long */
export const SHOP_MAX_CATEGORIES = 20;
export const SHOP_CATEGORY_MAX = 24;
const catKey = (s: string) => s.trim().toLowerCase();
/**
 * A shop's categories: the owner's list, or (before they made one) the ones its items were given, each once (the first
 * spelling), in the order they first appear.
 */
export function shopCategories(saved: string[] | null | undefined, items: { category?: string | null }[]): string[] {
  if (saved) return saved;
  const seen = new Map<string, string>();
  for (const x of items) {
    const name = (x.category ?? "").trim();
    if (name && !seen.has(catKey(name))) seen.set(catKey(name), name);
  }
  return [...seen.values()].slice(0, SHOP_MAX_CATEGORIES);
}
/** the same category (any case) */
export const sameCategory = (a: string | null | undefined, b: string | null | undefined) => !!a && !!b && catKey(a) === catKey(b);
