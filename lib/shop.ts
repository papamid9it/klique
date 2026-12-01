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

export type ShopDecorKey = "santa" | "snow" | "lights" | "hearts" | "crown" | "party" | "moon";

/** `art`: "hat" is drawn (a Christmas hat over the button's top-left edge); the others are an emoji on the edge */
export const SHOP_DECORATIONS: { key: ShopDecorKey; name: string; art: "hat" | string; season: string; price: number }[] = [
  { key: "santa", name: "Christmas hat", art: "hat", season: "Christmas", price: 300 },
  { key: "snow", name: "Snowflake", art: "❄️", season: "Christmas", price: 150 },
  { key: "lights", name: "Party lights", art: "🎄", season: "Christmas", price: 150 },
  { key: "party", name: "New year", art: "🎉", season: "New year", price: 150 },
  { key: "hearts", name: "Valentine", art: "💝", season: "Valentine", price: 150 },
  { key: "moon", name: "Sallah", art: "🌙", season: "Sallah", price: 150 },
  { key: "crown", name: "Crown", art: "👑", season: "Any time", price: 400 },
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
  q: { text?: string; min?: number | null; max?: number | null; sort?: ShopSort; kind?: "all" | "physical" | "digital" },
  now = Date.now(),
): T[] {
  const words = (q.text ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  const out = items.filter((x) => {
    if (q.kind && q.kind !== "all" && (x as unknown as { kind?: string }).kind !== q.kind) return false;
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
export const shopReportLabel = (id: string) => SHOP_REPORT_REASONS.find((r) => r.id === id)?.label ?? "Something else";

/* Digital items (Dec 2026): files the seller uploads (kept private), unlocked with Hype */

/** each shop's room for digital files, all its items together */
export const SHOP_STORAGE_BYTES = 2 * 1024 * 1024 * 1024;
/** one file at most */
export const SHOP_FILE_BYTES = 500 * 1024 * 1024;
/** files on one item at most */
export const SHOP_FILES_PER_ITEM = 5;
/** Klique's share of a digital sale; the community gets the rest (paid out through Payouts) */
export const SHOP_FEE_PERCENT = 10;
/** naira per Hype (lib/gifts HYPE_NAIRA): a digital item's Hype price comes from its naira price */
const NAIRA_PER_HYPE = 10;
/** what unlocking a digital item costs in Hype right now (its sale price while on sale); 0 is free */
export const hypeFor = (x: { price: number; salePrice?: number | null; saleEndsAt?: string | null }, now = Date.now()) => Math.ceil(priceNow(x, now) / NAIRA_PER_HYPE);

export function fileSize(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(bytes >= 100 * 1024 ** 2 ? 0 : 1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
