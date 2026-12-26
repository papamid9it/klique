/**
 * A community's Shop (Dec 2026): the rules shared by the site, the server and the apps (copied to the app by
 * `npm run sync`). Items have up to 8 photos (the first is the cover), a kind (physical or digital), an optional
 * discount (a sale price, until a date or for good), sold out, and a category. Buyers message, WhatsApp or call the
 * seller: nothing is paid on Klique. Digital items are listed the same way for now (bought with Hype later).
 *
 * A shop's look is lib/shop-looks (the old 30-day Shop decorations were removed in Dec 2026).
 */

export const SHOP_MAX_PHOTOS = 8;
/** pinned to the top of the shop (Dec 2026): at most this many, in the owner's order */
export const SHOP_MAX_PINS = 4;
/** a product's "New" chip shows for this many days after it's added */
export const SHOP_NEW_DAYS = 7;
/** the name on the shop's sign (Shop settings, the shop's ⋯ menu) */
export const SHOP_SIGN_MAX = 18;
/** added in the last SHOP_NEW_DAYS days, and not sold out: its "New" chip shows */
export const isNewItem = (x: { createdAt: string; soldOut?: boolean }, now = Date.now()) => !x.soldOut && now - +new Date(x.createdAt) < SHOP_NEW_DAYS * 86_400_000;
/** a pin that's on: the product is there for buyers (not sold out, not hidden); one sold out or hidden keeps its place, paused */
export const pinLive = (x: { soldOut?: boolean; hidden?: boolean; storageHidden?: boolean }) => !x.soldOut && !x.hidden && !x.storageHidden;
/**
 * The shop's list with its pins first (Dec 2026): only in the default order (Newest, no search or filter); pinned
 * products that are paused (sold out, hidden) sort like the rest. `found` is searchShop's result, so nothing is
 * repeated or left out.
 */
export function withPins<T extends { id: string; soldOut?: boolean; hidden?: boolean; storageHidden?: boolean }>(found: T[], pins: string[] | null | undefined, on: boolean): T[] {
  if (!on || !pins?.length) return found;
  const byId = new Map(found.map((x) => [x.id, x]));
  const top = pins.map((id) => byId.get(id)).filter((x): x is T => !!x && pinLive(x));
  if (!top.length) return found;
  const ids = new Set(top.map((x) => x.id));
  return [...top, ...found.filter((x) => !ids.has(x.id))];
}
export const SHOP_MAX_ITEMS = 60;
/** What an item costs now: its sale price while the sale runs, else its price. */
export function priceNow(x: { price: number; salePrice?: number | null; saleEndsAt?: string | null }, now = Date.now()): number {
  return onSale(x, now) ? (x.salePrice as number) : x.price;
}

/** "3 left" when a counted product is running low (10 or fewer), else null (Dec 2026) */
/** a shop's delivery and pickup in plain lines: "Delivers to Lekki · ₦2,000", "Pickup: Yaba" (Dec 2026) */
export function deliveryLines(d: { areas: string; fee: number | null; pickup: string } | null | undefined): string[] {
  if (!d) return [];
  const fee = d.fee == null ? null : d.fee === 0 ? "free delivery" : `₦${d.fee.toLocaleString("en-NG")} delivery`;
  const out: string[] = [];
  if (d.areas) out.push(`Delivers to ${d.areas}${fee ? ` · ${fee}` : ""}`);
  else if (fee) out.push(fee[0].toUpperCase() + fee.slice(1));
  if (d.pickup) out.push(`Pickup: ${d.pickup}`);
  return out;
}

export const lowStock = (x: { stock?: number | null; soldOut?: boolean }) => (!x.soldOut && typeof x.stock === "number" && x.stock > 0 && x.stock <= 10 ? `${x.stock} left` : null);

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
  q: { text?: string; min?: number | null; max?: number | null; sort?: ShopSort; kind?: "all" | "physical" | "digital"; /** one category's (any case) */ category?: string | null; /** naira per unit of each currency (the live rate); the usual one when not given */ rates?: Partial<Record<string, number>> | null },
  now = Date.now(),
): T[] {
  const words = (q.text ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  // prices compared in naira (the price filter is in ₦): a dollar product is worth its dollars at the rate, not as
  // many naira (Dec 2026: $15 sorted as the cheapest next to ₦8,000)
  const naira = (x: T) => {
    const cur = (x as unknown as { currency?: string; kind?: string }).kind === "digital" ? "NGN" : ((x as unknown as { currency?: string }).currency || "NGN");
    const rate = q.rates?.[cur] ?? SHOP_CURRENCIES.find((c) => c.id === cur)?.naira ?? 1;
    return priceNow(x, now) * rate;
  };
  // "from" above "to": the two swapped, not an empty shop
  const [lo, hi] = q.min != null && q.max != null && q.min > q.max ? [q.max, q.min] : [q.min, q.max];
  const out = items.filter((x) => {
    if (q.kind && q.kind !== "all" && (x as unknown as { kind?: string }).kind !== q.kind) return false;
    if (q.category && (x.category ?? "").trim().toLowerCase() !== q.category.trim().toLowerCase()) return false;
    const p = naira(x);
    if (lo != null && p < lo) return false;
    if (hi != null && p > hi) return false;
    if (q.sort === "sale" && !onSale(x, now)) return false;
    if (!words.length) return true;
    const hay = `${x.name} ${x.category ?? ""} ${x.description}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
  const sort = q.sort ?? "new";
  return out.sort((a, b) =>
    sort === "low" ? naira(a) - naira(b) || +new Date(b.createdAt) - +new Date(a.createdAt) : sort === "high" ? naira(b) - naira(a) || +new Date(b.createdAt) - +new Date(a.createdAt) : sort === "sale" ? discountPct(b.price, priceNow(b, now)) - discountPct(a.price, priceNow(a, now)) : +new Date(b.createdAt) - +new Date(a.createdAt),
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
 * A shop's room for digital files by its community owner's plan (Dec 2026; Admin → Shop can change them):
 * 500 MB free, 2 GB on Lite, 10 GB on Pro. Over it (a plan that ended): no new uploads, 30 days' notice, then the
 * newest digital items over the limit are hidden from buyers (never deleted) until files are removed or the plan's back.
 */
export const SHOP_STORAGE_DEFAULTS: Record<"free" | "lite" | "pro", number> = { free: 500 * MB, lite: 2048 * MB, pro: 10240 * MB };
export const SHOP_STORAGE_GRACE_DAYS = 30;

/**
 * The currencies sellers price in (Dec 2026, lib/fx): naira in Nigeria, US dollars anywhere else. Physical items show
 * in it; digital ones are sold in Hype, worked out from naira (dollars at the day's rate). The older local currencies
 * (cedi, rand, shillings, CFA, pounds, euros…) were removed in Dec 2026 (no item used them).
 */
export type ShopCurrency = "NGN" | "USD";
export const SHOP_CURRENCIES: { id: ShopCurrency; symbol: string; name: string; naira: number }[] = [
  { id: "NGN", symbol: "₦", name: "Naira", naira: 1 },
  { id: "USD", symbol: "$", name: "US dollar", naira: 1550 },
];
/** the currency someone sells in: naira in Nigeria (or no country yet), US dollars anywhere else */
export const currencyOf = (country?: string | null): ShopCurrency => (!country || country.toUpperCase() === "NG" ? "NGN" : "USD");
export const isShopCurrency = (c: string): c is ShopCurrency => SHOP_CURRENCIES.some((x) => x.id === c);
/** "$15", "₦8,000" (0 is "Free"); a currency we don't know (never expected) shows its code, never a wrong symbol */
export function money(n: number, currency: string | null | undefined = "NGN"): string {
  if (!n) return "Free";
  const c = SHOP_CURRENCIES.find((x) => x.id === (currency || "NGN"));
  if (!c) return `${String(currency).slice(0, 3).toUpperCase()} ${n.toLocaleString("en-NG", { maximumFractionDigits: 2 })}`;
  return `${c.symbol}${n.toLocaleString("en-NG", c.id === "USD" ? { maximumFractionDigits: 2 } : { maximumFractionDigits: 0 })}`;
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

/* ------------------------------ the shop's inbox (Dec 2026) ------------------------------ */

export const SHOP_AUTO_REPLY = "Thanks, we'll reply shortly.";
export const SHOP_THANKS = "Thank you for your purchase! Your files are in My purchases.";
export const SHOP_QUICK_DEFAULT = ["Yes, it's available", "Sold out, sorry"];
export const SHOP_QUICK_MAX = 8;
export const SHOP_QUICK_LEN = 200;
export const SHOP_INBOX_TEXT_MAX = 300;
/** the shop hasn't answered for this long: the buyer sees its phone */
export const SHOP_NO_REPLY_MS = 48 * 3_600_000;
/** new shop chats a buyer may start in an hour (any shops) */
export const SHOP_NEW_CHATS_HOUR = 5;

/** away mode's line: the owner's words, or one made from the date they're back */
export function shopAwayLine(text: string | null | undefined, until: string | Date | null | undefined): string {
  if (text?.trim()) return text.trim();
  if (!until) return "We're away right now. We'll reply when we're back.";
  const d = new Date(until);
  return `We're away until ${d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "short" })}. We'll reply when we're back.`;
}
