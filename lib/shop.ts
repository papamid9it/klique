/**
 * A community's Shop (Dec 2026): the rules shared by the site, the server and the apps (copied to the app by
 * `npm run sync`). Items have up to 8 photos (the first is the cover), a kind (physical or digital), an optional
 * discount (a sale price, until a date or for good), sold out, and a category. Buyers message, WhatsApp or call the
 * seller: nothing is paid on Klique. Digital items are listed the same way for now (bought with Hype later).
 *
 * A shop's look is lib/shop-looks (the old 30-day Shop decorations were removed in Dec 2026).
 */

export const SHOP_MAX_PHOTOS = 4;
/** older products were saved with up to 8 (before Dec 2026): still read, cut to 4 when edited */
export const SHOP_OLD_MAX_PHOTOS = 8;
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
/** naira per Hype (lib/hype HYPE_NAIRA): a digital item's Hype price comes from its naira price */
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
/** a shop's quick replies (Dec 2026: 2, was 8): a shop that saved more keeps them, but can't add while it has 2 or more */
export const SHOP_QUICK_MAX = 2;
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

/* ------------------------------ orders (Dec 2026) ------------------------------ */

export type ShopOrderStageName = "new" | "packed" | "sent" | "done" | "cancelled";
export const SHOP_ORDER_STAGES: ShopOrderStageName[] = ["new", "packed", "sent", "done", "cancelled"];
export const SHOP_ORDER_LINES_MAX = 20;
export const shopOrderStageName = (s: ShopOrderStageName) => ({ new: "New", packed: "Packed", sent: "Sent", done: "Done", cancelled: "Cancelled" })[s];
/** only the buyer finishes a sent order (Product received); the shop may confirm it itself this long after Sent (Jonah: 3 days) */
export const SHOP_ORDER_SHOP_CONFIRM_MS = 3 * 24 * 3_600_000;
/** the buyer is reminded once in the chat, this long after Sent */
export const SHOP_ORDER_REMIND_MS = 2 * 24 * 3_600_000;
/** the last resort: nobody acted, it closes as done by itself this long after Sent (so no order sits open forever) */
export const SHOP_ORDER_AUTO_DONE_MS = 14 * 24 * 3_600_000;
/** the words for the buyer's confirming step, the same everywhere */
export const SHOP_ORDER_RECEIVED = "Product received";

/* ------------------------------ product options (Dec 2026) ------------------------------ */

/** a physical product's choices, such as Size and Colour: up to 2 groups the seller names, each with a few choices */
export interface ShopOptionValue {
  label: string;
  /** added to the price for this choice (in the product's currency), 0 for none */
  extra: number;
  /** one of the product's photos, shown when it's picked (a colour's own photo), or null */
  image?: string | null;
}
export interface ShopOptionGroup {
  name: string;
  values: ShopOptionValue[];
}
export interface ShopOptions {
  groups: ShopOptionGroup[];
  /** how many of each combination are left ("M / Black": 3), when the shop counts them; null: not counted */
  stock?: Record<string, number> | null;
}
export const SHOP_OPTION_GROUPS_MAX = 2;
export const SHOP_OPTION_VALUES_MAX = 12;
export const SHOP_OPTION_NAME_MAX = 20;
export const SHOP_OPTION_LABEL_MAX = 24;

/** one combination's key in `stock`: its choices in group order, "M / Black" */
export const comboKey = (choice: string[]) => choice.join(" / ");

/** every combination of the groups' choices, in order (["S","Black"], ["S","White"], ["M","Black"]…) */
export function optionCombos(groups: ShopOptionGroup[]): string[][] {
  return groups.reduce<string[][]>((all, g) => all.flatMap((pre) => g.values.map((v) => [...pre, v.label])), [[]]).filter((c) => c.length > 0);
}

/** a choice fits the product's groups: one choice from each, in order */
export function validChoice(groups: ShopOptionGroup[] | null | undefined, choice: string[] | null | undefined): boolean {
  if (!groups?.length || !choice) return false;
  return choice.length === groups.length && groups.every((g, i) => g.values.some((v) => v.label === choice[i]));
}

/** what a choice adds to the price */
export function choiceExtra(groups: ShopOptionGroup[] | null | undefined, choice: (string | null)[] | null | undefined): number {
  if (!groups?.length || !choice) return 0;
  return groups.reduce((n, g, i) => n + (g.values.find((v) => v.label === choice[i])?.extra ?? 0), 0);
}

/** how many of a combination are left, or null when not counted */
export function comboLeft(options: ShopOptions | null | undefined, choice: string[]): number | null {
  if (!options?.stock) return null;
  return options.stock[comboKey(choice)] ?? 0;
}

/** "Jersey (M, Black)": a product's name with the buyer's choice */
export const withChoice = (name: string, choice: string[] | null | undefined) => (choice?.length ? `${name} (${choice.join(", ")})` : name);

/** the price of one with this choice now: the sale price (when on) or the price, plus the choice's extra; never both prices */
export function choicePrice(x: { price: number; salePrice?: number | null; saleEndsAt?: string | null; options?: ShopOptions | null }, choice: (string | null)[] | null | undefined, now = Date.now()): number {
  return priceNow(x, now) + choiceExtra(x.options?.groups, choice);
}

/** the photo to show for a choice: the last picked choice that has its own photo, else null */
export function choiceImage(groups: ShopOptionGroup[] | null | undefined, choice: (string | null)[]): string | null {
  if (!groups?.length) return null;
  let img: string | null = null;
  groups.forEach((g, i) => {
    const v = g.values.find((x) => x.label === choice[i]);
    if (v?.image) img = v.image;
  });
  return img;
}

/**
 * The seller's options, cleaned (the server and the forms): names and choices trimmed, empty and repeated choices
 * dropped, extras 0 or more, photos only from the product's own, and per-combination stock kept only for real
 * combinations (a missing one is 0). Null when there's nothing left.
 */
export function cleanShopOptions(raw: ShopOptions | null | undefined, images: string[], decimals = false): ShopOptions | null {
  if (!raw?.groups?.length) return null;
  const groups: ShopOptionGroup[] = [];
  for (const g of raw.groups.slice(0, SHOP_OPTION_GROUPS_MAX)) {
    const name = String(g?.name ?? "").trim().slice(0, SHOP_OPTION_NAME_MAX);
    const seen = new Set<string>();
    const values: ShopOptionValue[] = [];
    for (const v of g?.values ?? []) {
      const label = String(v?.label ?? "").trim().replace(/\s*\/\s*/g, "-").slice(0, SHOP_OPTION_LABEL_MAX);
      if (!label || seen.has(label.toLowerCase())) continue;
      seen.add(label.toLowerCase());
      const n = Number(v?.extra);
      const extra = Number.isFinite(n) && n > 0 ? (decimals ? Math.round(n * 100) / 100 : Math.round(n)) : 0;
      values.push({ label, extra: Math.min(extra, 100_000_000), image: v?.image && images.includes(v.image) ? v.image : null });
      if (values.length >= SHOP_OPTION_VALUES_MAX) break;
    }
    if (name && values.length) groups.push({ name, values });
  }
  if (!groups.length) return null;
  let stock: Record<string, number> | null = null;
  if (raw.stock) {
    stock = {};
    for (const c of optionCombos(groups)) {
      const n = Number(raw.stock[comboKey(c)]);
      stock[comboKey(c)] = Number.isFinite(n) && n > 0 ? Math.min(100_000, Math.floor(n)) : 0;
    }
  }
  return { groups, stock };
}

/** all of a product's combinations counted together */
export const optionsStock = (o: ShopOptions | null | undefined) => (o?.stock ? Object.values(o.stock).reduce((n, x) => n + x, 0) : null);

/**
 * A choice reads sold out (struck through, can't be picked) when every combination it could make with what's picked
 * already has none left. Not counted: never.
 */
export function choiceOut(options: ShopOptions | null | undefined, picked: (string | null)[], group: number, label: string): boolean {
  if (!options?.stock) return false;
  const stock = options.stock;
  return optionCombos(options.groups)
    .filter((c) => c[group] === label && picked.every((x, j) => j === group || x == null || c[j] === x))
    .every((c) => (stock[comboKey(c)] ?? 0) === 0);
}

/** "Pick a size and colour": the groups still to pick, in words */
export const toPick = (groups: ShopOptionGroup[], picked: (string | null)[]) => {
  const left = groups.filter((_, i) => !picked[i]).map((g) => g.name.toLowerCase());
  return left.length ? `Pick a ${left.join(" and ")}` : null;
};

/** the stock list kept to the combinations there are now (a new one starts at 0) */
export function fillStock(groups: ShopOptionGroup[], stock: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  const named = groups.map((g) => ({ ...g, values: g.values.map((v) => ({ ...v, label: v.label.trim() })).filter((v) => v.label) }));
  for (const c of optionCombos(named)) out[comboKey(c)] = stock[comboKey(c)] ?? 0;
  return out;
}

/** the options' real choices only (named, with a label): what the forms save and make the stock list from */
export function filledOptions(o: ShopOptions | null | undefined): ShopOptions | null {
  const groups = (o?.groups ?? []).map((g) => ({ ...g, name: g.name.trim(), values: g.values.map((v) => ({ ...v, label: v.label.trim() })).filter((v) => v.label) })).filter((g) => g.name && g.values.length);
  return groups.length ? { groups, stock: o?.stock ? fillStock(groups, o.stock) : null } : null;
}

/**
 * A choice renamed in the form ("M" to "Medium"): its counts go with it, so a rename never resets them to 0. Kept under
 * the new name even while it's being typed (empty for a moment).
 */
export function relabelChoice(o: ShopOptions, group: number, index: number, label: string): ShopOptions {
  const old = o.groups[group]?.values[index]?.label.trim() ?? "";
  const groups = o.groups.map((g, i) => (i !== group ? g : { ...g, values: g.values.map((v, j) => (j === index ? { ...v, label } : v)) }));
  if (!o.stock) return { groups, stock: o.stock ?? null };
  const next = label.trim();
  const stock: Record<string, number> = {};
  for (const [key, n] of Object.entries(o.stock)) {
    const parts = key.split(" / ");
    if (parts[group] === old) parts[group] = next;
    stock[parts.join(" / ")] = n;
  }
  return { groups, stock };
}

/* ------------------------------ the Orders filter (Dec 2026) ------------------------------ */

export type OrderPeriod = "any" | "today" | "7d" | "month" | "last" | "custom";
export const ORDER_PERIODS: { id: OrderPeriod; label: string }[] = [
  { id: "any", label: "Any time" },
  { id: "today", label: "Today" },
  { id: "7d", label: "Last 7 days" },
  { id: "month", label: "This month" },
  { id: "last", label: "Last month" },
  { id: "custom", label: "Pick dates" },
];
/** a day as "YYYY-MM-DD" in Lagos time (where the shops are) */
export const lagosDay = (t: Date) => new Date(+t + 3_600_000).toISOString().slice(0, 10);
/** a period's first and last day ("YYYY-MM-DD", both included); custom and any time: what's given */
export function orderPeriodDays(p: OrderPeriod, custom: { from?: string; to?: string } = {}, now = new Date()): { from?: string; to?: string } {
  const today = lagosDay(now);
  const [y, m] = today.split("-").map(Number);
  const pad = (n: number) => String(n).padStart(2, "0");
  if (p === "today") return { from: today, to: today };
  if (p === "7d") return { from: lagosDay(new Date(+now - 6 * 86_400_000)), to: today };
  if (p === "month") return { from: `${y}-${pad(m)}-01`, to: today };
  if (p === "last") {
    const ly = m === 1 ? y - 1 : y;
    const lm = m === 1 ? 12 : m - 1;
    return { from: `${ly}-${pad(lm)}-01`, to: lagosDay(new Date(Date.UTC(y, m - 1, 1) - 86_400_000 + 3_600_000)) };
  }
  if (p === "custom") return { from: custom.from || undefined, to: custom.to || undefined };
  return {};
}

/**
 * A paid group's plain terms (Dec 2026), confirmed before paying on the website and in the app: what they pay, how
 * often, when the first charge is, that it renews until they stop it, and how to leave.
 */
export function groupJoinTerms(price: number, billing: "once" | "monthly" | undefined, now = new Date()): string[] {
  const hype = `${price.toLocaleString("en-NG")} Hype`;
  if (billing !== "monthly")
    return [`You pay ${hype} once, now, from your Hype balance. Nothing more after that.`, "It's yours while the group exists. Leave any time from the group's details; coming back is free.", "No refunds, unless the group is deleted within 30 days of paying: then you get it all back."];
  const next = new Date(now);
  next.setMonth(next.getMonth() + 1);
  return [
    `You pay ${hype} now, from your Hype balance.`,
    `Then ${hype} every month, next on ${next.toLocaleDateString("en-GB", { day: "numeric", month: "long" })}. It renews by itself until you turn off auto-renew in the group's details.`,
    "With auto-renew off you keep it to the end of the month you paid for. Leave any time from the group's details.",
    "No refunds, unless the group is deleted: then you get back the days you hadn't used.",
  ];
}
