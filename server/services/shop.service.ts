import "server-only";
import { claimThenCharge } from "./look-claim";
import { getNairaPerUsd } from "./fx.service";
import { Types } from "mongoose";
import { HYPE_ENABLED } from "@/lib/hype";
import { SHOP_SIGN_MAX, SHOP_MAX_PINS, SHOP_FEE_PERCENT, SHOP_FILE_BYTES, SHOP_FILES_PER_ITEM, SHOP_STORAGE_GRACE_DAYS, currencyOf, fileSize, isShopCurrency, money, hypeFor, SHOP_MAX_ITEMS, SHOP_MAX_PHOTOS, SHOP_REPORT_REASONS, discountPct, onSale, shopReportLabel, SHOP_MAX_CATEGORIES, SHOP_CATEGORY_MAX, sameCategory, shopCategories, cleanShopOptions, comboLeft, optionsStock, type ShopOptions, validChoice } from "@/lib/shop";
import type { ShopDTO, ShopDecorShopDTO, ShopItemDTO, ShopItemInput, ShopPreviewDTO, ShopPurchaseDTO, ShopReportDTO, ShopSaleDTO, ShopSalesSum, ShopStatsDTO } from "@/lib/types";
import { ApiError, badRequest, conflict, forbidden, notFound } from "../http/errors";
import { rateLimit, limitShared, rateLimitShared } from "../http/rate-limit";
import type { ICommunity } from "../models/Community";
import { Community } from "../models/Community";
import { Membership } from "../models/Membership";
import { ShopItem, ShopPurchase, ShopReport, ShopStat, type IShopItem, type IShopPurchase, type IShopReport } from "../models/ShopItem";
import { User, type IUser } from "../models/User";
import { isSiteAdmin } from "../policies/hosting";
import { GHOST, loadBriefs } from "../serializers";
import { sid } from "./helpers";
import { isKlique } from "./klique.service";
import { notify } from "./push.service";
import { SHOP_TRIAL_DAYS, lookOffers, lookPrices, shopSetting, storageCaps } from "./shop-setting";
import { LOOK_PARTS, isShopLookKey, lookCost, shopLook, type ShopLookParts } from "@/lib/shop-looks";
import { isCustomLookKey } from "@/lib/look-design";
import { resolveSpaceFor } from "./spaces.service";
import { planOf } from "./subscriptions.service";

/*
 * A community's Shop (Dec 2026; the rules are in lib/shop). Its owner turns it on (it's always called "Shop",
 * Dec 2026); the owner and admins list items: up to 8 photos, physical or digital, a price in naira, an optional
 * discount (until a date or for good), sold out, a category. Buyers message the owner on Klique, or call or WhatsApp
 * the shop's number: nothing is paid on Klique (Apple and Google don't allow paying for physical goods in the apps,
 * and Klique takes no share). Digital items are sold the same way for now; buying them with Hype comes later.
 *
 * Free for every community, unless Admin → Plans switches on "Shop needs Pro": then a community needs its owner on Pro,
 * and each community's first month of shop is free. Checked here, on the server.
 *
 * Members hear about new items and sales (category "shop"): at most one notification a day from each shop.
 * The owner dresses it in a shop look (lib/shop-looks), parts bought once with Hype and kept for good.
 */

const DAY_MS = 86_400_000;
const NOTIFY_EVERY_MS = DAY_MS;
const STAT_KEEP_DAYS = 400;

const iso = (d: Date | null | undefined) => (d ? new Date(d).toISOString() : null);
const dayOf = (t: number) => new Date(t).toISOString().slice(0, 10);

const itemDto = (x: IShopItem, staff: boolean, reports = 0, bought = false, rating: { avg: number; count: number } | null = null): ShopItemDTO => {
  const images = x.images?.length ? x.images : x.imageUrl ? [x.imageUrl] : [];
  const files = x.files ?? [];
  // something to unlock: files, a link buyers get, or both
  const digital = x.kind === "digital" && (files.length > 0 || !!x.unlockUrl);
  return {
    id: sid(x._id),
    kind: x.kind,
    name: x.name,
    description: x.description,
    category: x.category ?? "",
    price: x.price,
    salePrice: x.salePrice ?? null,
    saleEndsAt: iso(x.saleEndsAt),
    imageUrl: images[0] ?? null,
    images,
    soldOut: !!x.soldOut,
    // Klique asked for it to come down (its people only): why
    ...(staff && x.takedown ? { takedown: { reason: x.takedown.reason } } : {}),
    // how many are left, when counted (physical)
    ...(x.kind !== "digital" && typeof x.stock === "number" ? { stock: x.stock } : {}),
    // Size, Colour… (physical, Dec 2026)
    options: x.kind !== "digital" && x.options?.groups?.length ? x.options : null,
    hidden: x.hidden,
    createdAt: x.createdAt.toISOString(),
    views: staff ? x.views : null,
    taps: staff ? x.taps : null,
    reports: staff ? reports : null,
    fileCount: files.length,
    files: staff || bought ? files.map((f) => ({ key: f.key, name: f.name, size: f.size, type: f.type })) : null,
    // the link itself only for the seller and buyers; everyone else just learns there is one
    hasUnlockLink: !!x.unlockUrl,
    currency: x.currency ?? "NGN",
    localPrice: x.localPrice ?? null,
    localSale: x.localSale ?? null,
    ...(staff && x.storageHidden ? { storageHidden: true } : {}),
    unlockUrl: staff || bought ? (x.unlockUrl ?? null) : null,
    // a digital item is unlocked in Klique only (Dec 2026): no buttons out to other sites
    // no buy links (Dec 2026): a physical product is bought by messaging or calling the shop, a digital one is unlocked
    // here. A link saved before is kept, never shown
    links: [],
    rating,
    hype: digital ? hypeFor({ price: x.price, salePrice: x.salePrice, saleEndsAt: iso(x.saleEndsAt) }) : null,
    bought,
    sales: staff ? (x.sales ?? 0) : null,
    hypeEarned: staff ? (x.hypeEarned ?? 0) : null,
  };
};

/**
 * May this community's shop be open now. Since Dec 2026 the Shop is free for every community (plans only change its
 * room for digital files: shop-storage.service), so it always may; the old "Shop needs Pro" rules below stay unused.
 */
async function access(c: ICommunity): Promise<{ allowed: boolean; trialEndsAt: Date | null; needsPro: boolean }> {
  const FREE_FOR_ALL = true;
  if (FREE_FOR_ALL) return { allowed: true, trialEndsAt: null, needsPro: false };
  const { needsPro, since, trialDays = SHOP_TRIAL_DAYS } = await shopSetting();
  if (!needsPro) return { allowed: true, trialEndsAt: null, needsPro };
  const owner = await User.findById(c.ownerId).select("plan planUntil email").lean<IUser>();
  if (owner && planOf(owner) === "pro") return { allowed: true, trialEndsAt: null, needsPro };
  const firstOpened = c.shop?.openedAt ? +new Date(c.shop.openedAt) : null;
  // never opened: the trial starts when it's first turned on (no trial days: Pro straight away)
  if (!firstOpened) return { allowed: trialDays > 0, trialEndsAt: null, needsPro };
  // a shop already open before Pro was needed gets its free month from when the switch went on
  const opened = Math.max(firstOpened, since ? +new Date(since) : 0);
  const ends = new Date(opened + trialDays * DAY_MS);
  return { allowed: Date.now() < ends.getTime(), trialEndsAt: ends, needsPro };
}

/** Pro's monthly price in naira (Admin → Plans), for the "Upgrade to Pro" sheet. */
async function proPrice(): Promise<number> {
  const { getPlanConfig } = await import("./subscriptions.service");
  return (await getPlanConfig()).prices.pro;
}

/** what the shop wears now (looks still in the list) and every part it owns */
const lookOnOf = (c: ICommunity): ShopDecorShopDTO["lookOn"] => {
  const out: ShopDecorShopDTO["lookOn"] = {};
  for (const p of LOOK_PARTS) {
    const k = c.shop?.look?.on?.[p];
    // a look made in Admin → Shop counts even before this server has read the designs (they load with the setting)
    if (k && (isShopLookKey(k) || isCustomLookKey(k))) out[p] = k;
  }
  return out;
};
const ownedOf = (c: ICommunity) => (c.shop?.look?.owned ?? []).filter((x) => typeof x === "string");
/** Hype paid so far towards each look */
const paidOf = (c: ICommunity): Record<string, number> => Object.fromEntries(Object.entries(c.shop?.look?.paid ?? {}).filter(([k, v]) => (isShopLookKey(k) || isCustomLookKey(k)) && typeof v === "number" && v > 0));
const lookOf = (c: ICommunity) => lookOnOf(c) as NonNullable<ShopDTO["look"]>;

/** For the community page's Shop button: its name and look while it's on and allowed, else null (`decor`: always null, for older apps). */
export async function shopBadge(c: ICommunity): Promise<{ name: string; decor: null; lookBtn: string | null; look: NonNullable<ShopDTO["look"]>; lookRev: number } | null> {
  if (!c.shop?.on) return null;
  if (!(await access(c)).allowed) return null;
  // the whole look too: the apps know it before the shop opens (no plain shop first)
  return { name: "Shop", decor: null, lookBtn: lookOnOf(c).btn ?? null, look: lookOf(c), lookRev: c.shop?.lookRev ?? 0 };
}

/**
 * A community's shop, for someone (Dec 2026: members only). Its members, owner and admins (and the Klique Team) get
 * in; anyone else is told to join first (403, code "join_to_shop": the apps show the join pop-up, and an older app
 * shows the words). `buyer`: someone who bought from it before may still reach what they bought after leaving (the
 * caller checks they did).
 */
export async function loadShop(viewer: IUser | null, slug: string, opts: { buyer?: boolean } = {}) {
  const { space, access: a } = await resolveSpaceFor(viewer, slug);
  if (space.sub) throw notFound("The Shop lives in the community, not in a group.");
  const admin = !!viewer && isSiteAdmin(viewer);
  // "Who runs the shop" (Dec 2026): the owner; the owner and admins (the default); or those plus a role
  // whoever runs it adds and edits products too (one setting, Dec 2026, Jonah); money stays the owner's
  const { runsShopFrom } = await import("./shop-inbox.service");
  const canManage = runsShopFrom(space.community, a) || admin;
  if (a.banned && !admin) throw forbidden("You can't use this community's shop.");
  if (!canManage && !a.isMember && !(opts.buyer && viewer)) {
    if (!a.canView && space.community.privacy !== "public") throw forbidden("Join this community to see its shop.");
    throw new ApiError(403, `Join ${space.community.name} to open the shop.`, { code: "join_to_shop" });
  }
  return { community: space.community, canManage, canToggle: a.role === "owner" || admin, isMember: !!a.isMember };
}

/** the shop's sale (Dec 2026), while it runs: started and not ended */
export function shopSaleOf(c: Pick<ICommunity, "shop">) {
  const s = c.shop?.sale;
  return s && +new Date(s.endsAt) > Date.now() && (!s.startsAt || +new Date(s.startsAt) <= Date.now()) ? s : null;
}

/** is this product in the sale: everything, one category, or the ones picked */
const inSale = (s: NonNullable<ReturnType<typeof shopSaleOf>>, x: { _id?: Types.ObjectId; category?: string | null }) =>
  !s.scope || s.scope === "all" ? true : s.scope === "category" ? (x.category ?? "").trim().toLowerCase() === (s.category ?? "").toLowerCase() : !!x._id && (s.itemIds ?? []).some((id) => sid(id) === sid(x._id!));

/** a product as buyers see it during the shop's sale: whichever is lower of its own sale and the shop's, never both */
export function withShopSale<T extends Pick<IShopItem, "price" | "salePrice" | "saleEndsAt" | "currency"> & { _id?: Types.ObjectId; category?: string | null }>(x: T, c: Pick<ICommunity, "shop">): T {
  const s = shopSaleOf(c);
  if (!s || !inSale(s, x)) return x;
  const off = x.price * (1 - s.percent / 100);
  const shopPrice = x.currency === "USD" ? Math.round(off * 100) / 100 : Math.max(0, Math.floor(off));
  const own = x.salePrice != null && (!x.saleEndsAt || +new Date(x.saleEndsAt) > Date.now()) ? x.salePrice : null;
  if (own != null && own <= shopPrice) return x;
  return { ...x, salePrice: shopPrice, saleEndsAt: new Date(s.endsAt) };
}

/** a sale set to start later: members hear when it starts (called from the reminder run) */
export async function startDueSales(now = new Date()) {
  const due = await Community.find({ "shop.sale.told": false, "shop.sale.startsAt": { $lte: now }, "shop.sale.endsAt": { $gt: now } }).select("shop ownerId slug name explicit official").limit(50).lean<ICommunity[]>();
  for (const c of due) {
    const claimed = await Community.updateOne({ _id: c._id, "shop.sale.told": false }, { $set: { "shop.sale.told": true } });
    if (claimed.modifiedCount) await tellSale(c, { _id: c.ownerId } as IUser);
  }
  return due.length;
}

/** members hear that a sale on everything started (the one-alert-a-day rule applies) */
async function tellSale(c: ICommunity, actor: IUser) {
  try {
    if (isKlique(c) || c.explicit) return;
    const fresh = await Community.findById(c._id).select("shop ownerId slug name").lean<ICommunity>();
    const s = fresh ? shopSaleOf(fresh) : null;
    if (!fresh?.shop?.on || !s) return;
    const cutoff = new Date(Date.now() - NOTIFY_EVERY_MS);
    const claimed = await Community.updateOne({ _id: c._id, $or: [{ "shop.notifiedAt": null }, { "shop.notifiedAt": { $lt: cutoff } }] }, { $set: { "shop.notifiedAt": new Date() } });
    if (!claimed.modifiedCount) return;
    const members = await Membership.find({ communityId: c._id, subcommunityId: null, status: "active", userId: { $ne: actor._id } }).select("userId").limit(5000).lean<{ userId: Types.ObjectId }[]>();
    const what = !s.scope || s.scope === "all" ? "everything" : s.scope === "category" ? s.category : "picked products";
    notify(members.map((m) => m.userId), { title: `${s.name ? `${s.name} at` : "Sale in"} ${c.name}'s Shop`, body: `${s.percent}% off ${what} until ${new Date(s.endsAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}.`, data: { href: `/communities/${c.slug}/shop` } }, { category: "shop", groupKey: `shop:${sid(c._id)}`, ref: `shop:${sid(c._id)}` });
  } catch (err) {
    console.warn("[shop sale notify]", (err as Error)?.message);
  }
}

/** what Klique decided about a shop, for its people: closed, its money held, and which appeals are already in */
async function kliqueState(c: ICommunity, closed: { reason: string; until: Date | null } | null) {
  const { Appeal } = await import("../models/Appeal");
  const open = await Appeal.find({ communityId: c._id, status: "open" }).select("kind itemId").lean<{ kind: string; itemId: Types.ObjectId | null }[]>();
  return {
    closed: closed ? { reason: closed.reason, until: closed.until ? new Date(closed.until).toISOString() : null } : null,
    held: c.moneyHold ? { reason: c.moneyHold.reason } : null,
    appealed: open.map((a) => (a.itemId ? `${a.kind}:${sid(a.itemId)}` : a.kind)),
  };
}

/** The Shop: buyers see the items that aren't hidden (and nothing while it's off); the owner and admins see it all. */
export async function getShop(viewer: IUser | null, slug: string): Promise<ShopDTO> {
  const { community: c, canManage, canToggle, isMember } = await loadShop(viewer, slug);
  const [gate, setting] = await Promise.all([access(c), shopSetting()]);
  // closed by Klique (Dec 2026): dark for buyers; its people see why, and Appeal
  const { shopClosedNow } = await import("./shop-moderation.service");
  const closed = shopClosedNow(c);
  if (closed && !canManage) throw notFound("This shop is closed for now. Things you already bought are still in My purchases.");
  const on = !!c.shop?.on && gate.allowed && !closed;
  if (!on && !canManage) throw notFound("This community doesn't have a shop.");
  const [rows, briefs, reported, mine] = await Promise.all([
    // buyers: not hidden by the seller, nor by the shop being over its file storage
    ShopItem.find({ communityId: c._id, removedAt: null, ...(canManage ? {} : { hidden: false, storageHidden: { $ne: true }, takedown: null }) }).sort({ position: 1, createdAt: -1 }).lean<IShopItem[]>(),
    loadBriefs([c.ownerId]),
    canManage ? ShopReport.aggregate<{ _id: Types.ObjectId; n: number }>([{ $match: { communityId: c._id } }, { $group: { _id: "$itemId", n: { $sum: 1 } } }]) : Promise.resolve([]),
    viewer ? ShopPurchase.find({ communityId: c._id, userId: viewer._id }).select("itemId").lean<{ itemId: Types.ObjectId }[]>() : Promise.resolve([]),
  ]);
  const boughtIds = new Set(mine.map((p) => sid(p.itemId)));
  const reportsOf = new Map(reported.map((r) => [sid(r._id), r.n]));
  const { ratingsFor, shopRating } = await import("./shop-reviews.service");
  const ratings = await ratingsFor(c._id);
  return {
    community: { slug: c.slug, name: c.name, coverImage: c.coverImage ?? null },
    on,
    name: "Shop",
    tagline: c.shop?.tagline ?? "",
    delivery: c.shop?.delivery ?? null,
    // the shop's sale: buyers while it runs; its people also before it starts (to edit it)
    sale: (() => {
      const s = canManage ? (c.shop?.sale && +new Date(c.shop.sale.endsAt) > Date.now() ? c.shop.sale : null) : shopSaleOf(c);
      return s ? { percent: s.percent, startsAt: s.startsAt ? new Date(s.startsAt).toISOString() : null, endsAt: new Date(s.endsAt).toISOString(), name: s.name ?? "", scope: s.scope ?? "all", category: s.category ?? "", itemIds: (s.itemIds ?? []).map((id) => sid(id)) } : null;
    })(),
    // Klique's decisions, for the shop's people (Dec 2026): closed, money held, appeals already sent
    ...(canManage ? { klique: await kliqueState(c, closed) } : {}),
    signName: c.shop?.signName?.trim() || null,
    // pinned products, in order (the owner's; buyers get only the ones they can see)
    pins: (c.shop?.pins ?? []).map(sid).filter((id) => canManage || rows.some((x) => sid(x._id) === id)),
    phone: c.shop?.phone ?? null,
    seller: briefs.get(sid(c.ownerId)) ?? null,
    categories: shopCategories(c.shop?.categories, rows),
    items: rows.map((x) => (canManage ? x : withShopSale(x, c))).map((x) => itemDto(x, canManage, reportsOf.get(sid(x._id)) ?? 0, boughtIds.has(sid(x._id)), ratings.get(sid(x._id)) ?? null)),
    // the old decorations were removed (Dec 2026): always none, still sent for older apps
    decor: null,
    pageDecor: null,
    look: lookOf(c),
    // the look's version (setLook): the newer copy wins on every device
    lookRev: c.shop?.lookRev ?? 0,
    canManage,
    canToggle,
    // "Message the shop" (Dec 2026): its members only, and not the people who run it
    canMessage: isMember && !canManage && !(viewer && (await import("./shop-inbox.service").then((m) => m.runsShop(viewer, c)))),
    allowed: gate.allowed,
    trialEndsAt: gate.trialEndsAt?.toISOString() ?? null,
    needsPro: gate.needsPro,
    trialDays: setting.trialDays ?? SHOP_TRIAL_DAYS,
    proPrice: await proPrice(),
    storage: canManage ? await storageOf(c, rows) : null,
    ...(canManage ? { sellerCurrency: currencyOf(viewer?.country) } : {}),
    // the live rate, for everyone: the price filter and price sorting compare dollar products fairly
    rates: { NGN: 1, USD: await getNairaPerUsd() },
    hypeOn: HYPE_ENABLED,
    // a shop already open before the terms existed counts as agreed (it isn't sent back through setup)
    termsAgreed: !!c.shop?.termsAt || !!c.shop?.on,
    rating: shopRating(ratings),
  };
}

/** A shop's room for digital files: from its community owner's plan (500 MB free, 2 GB Lite, 10 GB Pro by default). */
export async function storageCap(c: Pick<ICommunity, "ownerId">): Promise<{ cap: number; plan: "free" | "lite" | "pro" }> {
  const [owner, s] = await Promise.all([User.findById(c.ownerId).select("plan planUntil email").lean<IUser>(), shopSetting()]);
  const plan = owner ? planOf(owner) : "free";
  return { cap: storageCaps(s)[plan], plan };
}

async function storageOf(c: ICommunity, rows: Pick<IShopItem, "files">[]): Promise<NonNullable<ShopDTO["storage"]>> {
  const { cap, plan } = await storageCap(c);
  const used = rows.reduce((n, x) => n + (x.files ?? []).reduce((m, f) => m + (f.size ?? 0), 0), 0);
  const since = c.shop?.storageOverSince ?? null;
  return { used, cap, plan, overSince: since ? new Date(since).toISOString() : null, hideOn: since ? new Date(+new Date(since) + SHOP_STORAGE_GRACE_DAYS * DAY_MS).toISOString() : null };
}

/** The Shop's settings: on/off (the owner only), its name, tagline and number (owner and admins). */
export async function updateShop(viewer: IUser, slug: string, patch: { sale?: { percent: number; startsAt?: string | null; endsAt: string; name?: string; scope?: "all" | "category" | "items"; category?: string; itemIds?: string[] } | null; delivery?: { areas: string; fee: number | null; pickup: string } | null; on?: boolean; name?: string; signName?: string | null; tagline?: string; phone?: string | null; agreeTerms?: boolean }): Promise<ShopDTO> {
  const { community: c, canManage, canToggle } = await loadShop(viewer, slug);
  if (!canManage) throw forbidden("Only this community's owner and admins can change its shop.");
  if (patch.on !== undefined && !canToggle) throw forbidden("Only the community's owner can open or close its shop.");
  if (c.explicit) throw forbidden("Communities with explicit content can't have a shop.");
  const set: Record<string, unknown> = {};
  // the Seller Terms (the setup's ticked box): agreed by the owner, kept with when and who
  if (patch.agreeTerms) {
    if (!canToggle) throw forbidden("Only the community's owner can agree to the Seller Terms.");
    set["shop.termsAt"] = new Date();
    set["shop.termsBy"] = viewer._id;
  }
  if (patch.on !== undefined) {
    if (patch.on) {
      // closed by Klique: it stays shut until that's lifted (Dec 2026)
      const { shopClosedNow } = await import("./shop-moderation.service");
      if (shopClosedNow(c)) throw forbidden("Klique closed this shop. You can appeal in Shop settings.");
      // a new shop opens only once its owner has agreed to the Seller Terms (one open before them is fine)
      if (!c.shop?.on && !c.shop?.termsAt && !patch.agreeTerms) throw new ApiError(400, "Agree to the Seller Terms to open the shop.", { code: "terms_needed" });
      const gate = await access(c);
      if (!gate.allowed) throw new ApiError(403, "The Shop comes with Pro. Upgrade to Pro to open it.", { code: "needs_pro" });
      // the free month counts from the first time it opens
      if (!c.shop?.openedAt) set["shop.openedAt"] = new Date();
    }
    set["shop.on"] = patch.on;
  }
  // the Shop button always says "Shop" (Dec 2026): a `name` sent by an older app is ignored. The name on the shop's own
  // sign is its own setting (empty: "Shop")
  if (patch.signName !== undefined) set["shop.signName"] = (patch.signName ?? "").trim().replace(/\s+/g, " ").slice(0, SHOP_SIGN_MAX) || null;
  if (patch.tagline !== undefined) set["shop.tagline"] = patch.tagline.trim().slice(0, 80);
  // a sale on everything (Dec 2026): % off each product without its own sale, until its end; members hear once
  let startedSale = false;
  if (patch.sale !== undefined) {
    if (patch.sale) {
      const ends = new Date(patch.sale.endsAt);
      const starts = patch.sale.startsAt ? new Date(patch.sale.startsAt) : new Date();
      if (Number.isNaN(+ends) || +ends <= Date.now()) throw badRequest("Pick an end date in the future.");
      if (Number.isNaN(+starts) || +starts >= +ends) throw badRequest("The sale has to start before it ends.");
      const scope = patch.sale.scope ?? "all";
      const itemIds = scope === "items" ? (patch.sale.itemIds ?? []).filter((id) => Types.ObjectId.isValid(id)).map((id) => new Types.ObjectId(id)) : undefined;
      if (scope === "items" && !itemIds?.length) throw badRequest("Pick the products on sale.");
      if (scope === "category" && !(patch.sale.category ?? "").trim()) throw badRequest("Pick the category on sale.");
      const startsNow = +starts <= Date.now();
      set["shop.sale"] = { percent: Math.round(patch.sale.percent), startsAt: starts, endsAt: ends, name: (patch.sale.name ?? "").trim().slice(0, 40), scope, category: scope === "category" ? patch.sale.category!.trim().slice(0, 24) : "", ...(itemIds ? { itemIds } : {}), told: startsNow };
      // members hear when it starts: now, or (a later start) from the reminder run
      startedSale = startsNow;
    } else set["shop.sale"] = null;
  }
  // delivery and pickup (Dec 2026): all empty clears it
  if (patch.delivery !== undefined) {
    const d = patch.delivery;
    const areas = (d?.areas ?? "").trim().replace(/\s+/g, " ").slice(0, 160);
    const pickup = (d?.pickup ?? "").trim().replace(/\s+/g, " ").slice(0, 160);
    set["shop.delivery"] = d && (areas || pickup || d.fee != null) ? { areas, fee: d.fee ?? null, pickup } : null;
  }
  if (patch.phone !== undefined) {
    const phone = (patch.phone ?? "").replace(/[^\d+]/g, "");
    if (phone && (phone.length < 7 || phone.length > 16)) throw badRequest("That phone number doesn't look right.");
    set["shop.phone"] = phone || null;
  }
  if (!c.shop) {
    // first time: the whole object, so the defaults are there
    await Community.updateOne({ _id: c._id }, { $set: { shop: { on: false, name: "Shop", tagline: "", phone: null, openedAt: null, notifiedAt: null, termsAt: null, termsBy: null } } });
  }
  if (Object.keys(set).length) await Community.updateOne({ _id: c._id }, { $set: set });
  if (startedSale) void tellSale(c, viewer);
  return getShop(viewer, slug);
}

/* ------------------------------- items ------------------------------- */

/**
 * A product as it's saved. `price` and `salePrice` come in the seller's currency (`currency`): a physical item keeps
 * them so; a digital one in another currency keeps what was typed (localPrice, localSale) and is priced in naira at
 * `rate` naira per unit (it's sold in Hype: ₦10 each, rounded up).
 */
const OLD_CURRENCY = "Price it in naira (₦) or US dollars ($). If you don't see that choice, update the Klique app.";

function cleanItem(input: Partial<ShopItemInput>, opts: { kind: "physical" | "digital"; currency: string; rate: number }) {
  const out: Record<string, unknown> = {};
  if (input.currency !== undefined) {
    // naira or dollars only (Dec 2026, lib/fx): an older app sending another currency is refused
    if (!isShopCurrency(input.currency)) throw badRequest(OLD_CURRENCY);
    out.currency = input.currency;
  }
  if (input.name !== undefined) {
    const n = input.name.trim();
    if (n.length < 2) throw badRequest("Give the item a name.");
    out.name = n.slice(0, 60);
  }
  // a digital item's private link: https only (a typed "www…" gets https:// in front); empty clears it
  if (input.unlockUrl !== undefined) {
    const raw = (input.unlockUrl ?? "").trim();
    const url = raw && !/^[a-z]+:\/\//i.test(raw) ? `https://${raw}` : raw;
    if (url && !/^https:\/\/[^\s/$.?#][^\s]*$/i.test(url)) throw badRequest("The link buyers get must be a full https:// address.");
    out.unlockUrl = url ? url.slice(0, 500) : null;
  }
  if (input.description !== undefined) out.description = (input.description ?? "").trim().slice(0, 600);
  if (input.category !== undefined) out.category = (input.category ?? "").trim().slice(0, 24);
  // digital, priced in another currency: kept as typed, and in naira for its Hype price
  const convert = opts.kind === "digital" && opts.currency !== "NGN";
  const round = (n: number) => (opts.kind === "physical" && opts.currency !== "NGN" ? Math.round(n * 100) / 100 : Math.round(n));
  if (input.price !== undefined) {
    if (!Number.isFinite(input.price) || input.price < 0) throw badRequest("Add a price (0 for free).");
    out.price = convert ? Math.ceil(input.price * opts.rate) : round(input.price);
    out.localPrice = convert ? input.price : null;
  }
  if (input.salePrice !== undefined) {
    if (input.salePrice !== null && (!Number.isFinite(input.salePrice) || input.salePrice < 0)) throw badRequest("The sale price doesn't look right.");
    out.salePrice = input.salePrice === null ? null : convert ? Math.ceil(input.salePrice * opts.rate) : round(input.salePrice);
    out.localSale = convert && input.salePrice !== null ? input.salePrice : null;
  }
  if (input.saleEndsAt !== undefined) {
    const at = input.saleEndsAt ? new Date(input.saleEndsAt) : null;
    if (at && (Number.isNaN(+at) || +at < Date.now())) throw badRequest("Pick a sale end date in the future.");
    out.saleEndsAt = at;
  }
  // photos: up to 8, the first is the cover (imageUrl is kept for older apps)
  if (input.images !== undefined || input.imageUrl !== undefined) {
    const list = (input.images ?? (input.imageUrl ? [input.imageUrl] : [])).filter((u) => typeof u === "string" && u.length > 0 && u.length <= 600);
    const images = [...new Set(list)].slice(0, SHOP_MAX_PHOTOS);
    out.images = images;
    out.imageUrl = images[0] ?? null;
  }
  if (input.soldOut !== undefined) out.soldOut = !!input.soldOut;
  // a stock count (Dec 2026): none left marks it sold out by itself; some back in stock lifts that. "Back in stock" by
  // hand with none counted stops counting (the owner's call wins)
  if (input.stock !== undefined) {
    out.stock = input.stock;
    if (input.stock === 0) out.soldOut = true;
    else if (input.stock !== null && input.soldOut === undefined) out.soldOut = false;
  }

  if (input.options !== undefined) out.options = input.options;
  if (input.hidden !== undefined) out.hidden = !!input.hidden;
  if (input.kind !== undefined) out.kind = input.kind === "digital" ? "digital" : "physical";
  // buy links aren't taken any more (Dec 2026); one saved before stays as it is
  return out;
}

/** the sale has to be below the price */
function checkSale(price: number, sale: number | null | undefined) {
  if (sale != null && sale >= price) throw badRequest("The sale price has to be lower than the price.");
}

const NEED_PHOTO = "Add at least one photo of the item.";

/**
 * The shop's categories, as the owner arranged them (Dec 2026): each with the name it had (`was`) when renamed, so its
 * products follow; a category left out is deleted, and its products keep going, with none.
 */
export async function setCategories(viewer: IUser, slug: string, list: { name: string; was?: string | null }[]): Promise<ShopDTO> {
  const { community: c, canManage } = await loadShop(viewer, slug);
  if (!canManage) throw forbidden("Only this community's owner and admins can change the shop's categories.");
  const names = list.map((x) => x.name.trim()).filter(Boolean);
  if (names.length > SHOP_MAX_CATEGORIES) throw badRequest(`A shop can have up to ${SHOP_MAX_CATEGORIES} categories.`);
  if (names.some((n) => n.length > SHOP_CATEGORY_MAX)) throw badRequest(`A category's name is up to ${SHOP_CATEGORY_MAX} characters.`);
  if (new Set(names.map((n) => n.toLowerCase())).size !== names.length) throw badRequest("Two categories have the same name.");
  const items = await ShopItem.find({ communityId: c._id, removedAt: null }).select("category").lean<{ _id: Types.ObjectId; category?: string }[]>();
  const before = shopCategories(c.shop?.categories, items);
  // every product's new category, worked out from the old names first, then saved in one go: two categories swapping
  // names (or three going round) each keep their own products, and a rename and a delete in one save both apply
  const next = categoryMoves(before, list);
  const moves = items.flatMap((x) => {
    const to = next(x.category ?? "");
    return to !== null && to !== (x.category ?? "") ? [{ updateOne: { filter: { _id: x._id }, update: { $set: { category: to } } } }] : [];
  });
  if (moves.length) await ShopItem.bulkWrite(moves, { ordered: false });
  await Community.updateOne({ _id: c._id }, { $set: { "shop.categories": names } });
  return getShop(viewer, slug);
}

/**
 * A save of the categories list (renames say what they `was`): for a product's current category, its new one ("" when
 * its category was deleted), or null when it stays as it is. Pure, from the old names only (see setCategories).
 */
export function categoryMoves(before: string[], list: { name: string; was?: string | null }[]): (current: string) => string | null {
  const renamed = list.filter((x) => x.was && x.name.trim() && !sameCategory(x.was, x.name));
  const kept = list.flatMap((x) => [x.name, x.was ?? ""]);
  const deleted = before.filter((old) => !kept.some((k) => sameCategory(k, old)));
  return (current) => {
    if (!current.trim()) return null;
    const r = renamed.find((x) => sameCategory(x.was, current));
    if (r) return r.name.trim();
    if (deleted.some((d) => sameCategory(d, current))) return "";
    return null;
  };
}

/** a product's category, as the list spells it; a new one joins the list (an older app types it) */
async function fitCategory(c: ICommunity, category: string | undefined): Promise<string | undefined> {
  const name = category?.trim();
  if (!name) return category === undefined ? undefined : "";
  const saved = c.shop?.categories;
  if (!saved) return name;
  const found = saved.find((x) => sameCategory(x, name));
  if (found) return found;
  if (saved.length >= SHOP_MAX_CATEGORIES) throw badRequest(`A shop can have up to ${SHOP_MAX_CATEGORIES} categories. Pick one of them.`);
  await Community.updateOne({ _id: c._id }, { $push: { "shop.categories": name } });
  return name;
}

export async function addItem(viewer: IUser, slug: string, input: ShopItemInput): Promise<ShopItemDTO> {
  const { community: c, canManage } = await loadShop(viewer, slug);
  if (!canManage) throw forbidden("Only this community's owner and admins can add items.");
  await rateLimitShared(`shop-add:${sid(viewer._id)}`, 60, 60 * 60 * 1000);
  if ((await ShopItem.countDocuments({ communityId: c._id, removedAt: null })) >= SHOP_MAX_ITEMS) throw badRequest(`A shop can have up to ${SHOP_MAX_ITEMS} items.`);
  // dollars at today's rate (lib/fx); none sent: the seller's own (naira in Nigeria, dollars elsewhere)
  if (input.currency && !isShopCurrency(input.currency)) throw badRequest(OLD_CURRENCY);
  const currency = input.currency && isShopCurrency(input.currency) ? input.currency : currencyOf(viewer.country);
  const rate = currency === "USD" ? await getNairaPerUsd() : 1;
  const clean = cleanItem({ ...input, currency }, { kind: input.kind === "digital" ? "digital" : "physical", currency, rate });
  checkSale(clean.price as number, clean.salePrice as number | null | undefined);
  // every product has at least one photo (Dec 2026)
  if (!(clean.images as string[] | undefined)?.length) throw badRequest(NEED_PHOTO);
  // a digital item has no buttons to other sites (it's unlocked in Klique)
  if (clean.kind === "digital") clean.links = [];
  fitOptions(clean, { kind: clean.kind === "digital" ? "digital" : "physical", images: clean.images as string[], currency });
  if (clean.category !== undefined) clean.category = await fitCategory(c, clean.category as string);
  const row = await ShopItem.create({ ...clean, communityId: c._id, createdBy: viewer._id, position: -Date.now() });
  const item = row.toObject() as IShopItem;
  if (!item.hidden) void tellMembers(c, viewer, "new", item);
  return itemDto(item, true);
}

async function ownItem(viewer: IUser, slug: string, id: string) {
  const { community: c, canManage } = await loadShop(viewer, slug);
  if (!canManage) throw forbidden("Only this community's owner and admins can change items.");
  const row = Types.ObjectId.isValid(id) ? await ShopItem.findOne({ _id: id, communityId: c._id, removedAt: null }).lean<IShopItem>() : null;
  if (!row) throw notFound("We couldn't find that item.");
  return { row, community: c };
}

/**
 * A product's options (Dec 2026), cleaned against its photos: physical only. With stock per combination, the product's
 * stock is their sum, so it reads Sold out only when every combination is (and it's back once one is).
 */
function fitOptions(clean: Record<string, unknown>, at: { kind: "physical" | "digital"; images: string[]; currency: string }) {
  if (clean.options === undefined) return;
  const opts = at.kind === "digital" ? null : cleanShopOptions(clean.options as ShopOptions | null, at.images ?? [], at.currency !== "NGN");
  clean.options = opts;
  const total = optionsStock(opts);
  if (total !== null) {
    clean.stock = total;
    if (total === 0) clean.soldOut = true;
    else if (clean.soldOut === undefined) clean.soldOut = false;
  }
}

const saleOf = (x: Pick<IShopItem, "price" | "salePrice" | "saleEndsAt">) => onSale({ price: x.price, salePrice: x.salePrice, saleEndsAt: iso(x.saleEndsAt) });

export async function updateItem(viewer: IUser, slug: string, id: string, input: Partial<ShopItemInput>): Promise<ShopItemDTO> {
  const { row, community: c } = await ownItem(viewer, slug, id);
  if (input.currency && !isShopCurrency(input.currency)) throw badRequest(OLD_CURRENCY);
  const currency = input.currency && isShopCurrency(input.currency) ? input.currency : (row.currency ?? "NGN");
  // an item in one of the removed older currencies (none were left, Dec 2026) is priced again in ₦ or $ before it's changed
  if (!isShopCurrency(currency)) throw badRequest("Pick naira (₦) or US dollars ($) for this item's price.");
  const kind = input.kind ?? row.kind;
  // the currency or kind changing re-prices it from what was typed (sent again with the change); dollars at today's rate
  const clean = cleanItem(input, { kind, currency, rate: currency === "USD" ? await getNairaPerUsd() : 1 });
  const price = (clean.price as number | undefined) ?? row.price;
  const sale = clean.salePrice !== undefined ? (clean.salePrice as number | null) : row.salePrice;
  checkSale(price, sale);
  // the photos can change but not all go (an older item with none is asked for one when its photos are saved)
  if (clean.images !== undefined && !(clean.images as string[]).length) throw badRequest(NEED_PHOTO);
  if ((clean.kind ?? row.kind) === "digital") clean.links = [];
  // the options again with the photos as they'll be (a photo taken off leaves its colour without one)
  if (clean.options === undefined && clean.images !== undefined && row.options) clean.options = row.options;
  if (clean.options === undefined && (clean.kind ?? row.kind) === "digital" && row.options) clean.options = null;
  fitOptions(clean, { kind: (clean.kind as "physical" | "digital" | undefined) ?? row.kind, images: (clean.images as string[] | undefined) ?? row.images ?? [], currency });
  if (clean.category !== undefined) clean.category = await fitCategory(c, clean.category as string);
  // "Back in stock" by hand while the count is 0: the owner's call wins, and the count stops (Dec 2026)
  if (clean.soldOut === false && clean.stock === undefined && row.stock === 0) {
    clean.stock = null;
    if (row.options?.stock) clean.options = { ...row.options, stock: null };
  }
  const next = await ShopItem.findOneAndUpdate({ _id: row._id }, { $set: clean }, { returnDocument: "after" }).lean<IShopItem>();
  // a sale just started on an item people can see: tell the members
  if (next && !next.hidden && !next.soldOut && saleOf(next) && !saleOf(row)) void tellMembers(c, viewer, "sale", next);
  return itemDto(next!, true);
}

export async function removeItem(viewer: IUser, slug: string, id: string) {
  const { row } = await ownItem(viewer, slug, id);
  // off the pins with it
  await Community.updateOne({ _id: row.communityId }, { $pull: { "shop.pins": row._id } });
  // people have it (Dec 2026): it leaves the shop but stays theirs. It's kept (marked removed), never deleted, and so
  // are its files and reviews; it stops counting toward the shop's items and file room
  if (await ShopPurchase.exists({ itemId: row._id })) {
    await ShopItem.updateOne({ _id: row._id }, { $set: { removedAt: new Date(), storageHidden: false } });
    await ShopReport.deleteMany({ itemId: row._id });
    return { removed: true, kept: true };
  }
  // never bought: deleted, with its files (each by its exact key)
  for (const f of row.files ?? []) await deleteShopFile(row.communityId, f.key);
  await ShopItem.deleteOne({ _id: row._id });
  const { ShopReview } = await import("../models/ShopItem");
  await Promise.all([ShopStat.deleteMany({ itemId: row._id }), ShopReport.deleteMany({ itemId: row._id }), ShopReview.deleteMany({ itemId: row._id })]);
  return { removed: true };
}

/* ------------------------------ pins (Dec 2026) ------------------------------ */

/**
 * Pin a product to the top of the shop, unpin it, or move it earlier or later among the pins (owner and admins). At
 * most SHOP_MAX_PINS: a fifth needs `replace` (the pin it takes the place of), else 409 "pins_full". Each change is
 * one conditional write, so two devices at the same moment can't go past the limit or lose a move; a move made on an
 * old list is refused ("your pins just changed").
 */
export async function setPin(viewer: IUser, slug: string, id: string, input: { action: "pin" | "unpin" | "earlier" | "later"; replace?: string | null }): Promise<ShopDTO> {
  const { row, community: c } = await ownItem(viewer, slug, id);
  const me = row._id;
  const current = (c.shop?.pins ?? []).map((x) => new Types.ObjectId(String(x)));
  const has = current.some((x) => x.equals(me));
  if (input.action === "pin") {
    if (has) return getShop(viewer, slug);
    if (input.replace) {
      const old = Types.ObjectId.isValid(input.replace) ? new Types.ObjectId(input.replace) : null;
      const r = old ? await Community.updateOne({ _id: c._id, $and: [{ "shop.pins": old }, { "shop.pins": { $ne: me } }] }, { $set: { "shop.pins.$[p]": me } }, { arrayFilters: [{ p: old }] }) : { modifiedCount: 0 };
      if (!r.modifiedCount) throw new ApiError(409, "Your pins just changed. Have a look and try again.", { code: "pins_changed" });
      return getShop(viewer, slug);
    }
    const r = await Community.updateOne({ _id: c._id, "shop.pins": { $ne: me }, $expr: { $lt: [{ $size: { $ifNull: ["$shop.pins", []] } }, SHOP_MAX_PINS] } }, { $push: { "shop.pins": me } });
    if (!r.modifiedCount) {
      const now = (await Community.findById(c._id).select("shop.pins").lean<{ shop?: { pins?: Types.ObjectId[] } }>())?.shop?.pins ?? [];
      if (now.some((x) => String(x) === String(me))) return getShop(viewer, slug);
      throw new ApiError(409, `You already have ${SHOP_MAX_PINS} pinned. Pick one to replace.`, { code: "pins_full" });
    }
    return getShop(viewer, slug);
  }
  if (input.action === "unpin") {
    await Community.updateOne({ _id: c._id }, { $pull: { "shop.pins": me } });
    return getShop(viewer, slug);
  }
  const i = current.findIndex((x) => x.equals(me));
  if (i < 0) throw badRequest("That product isn't pinned.");
  const j = input.action === "earlier" ? i - 1 : i + 1;
  if (j < 0 || j >= current.length) return getShop(viewer, slug);
  const next = [...current];
  [next[i], next[j]] = [next[j], next[i]];
  // only if the pins are still what this move was worked out from
  const r = await Community.updateOne({ _id: c._id, "shop.pins": current }, { $set: { "shop.pins": next } });
  if (!r.modifiedCount) throw new ApiError(409, "Your pins just changed. Have a look and try again.", { code: "pins_changed" });
  return getShop(viewer, slug);
}

/* --------------------------- a product, for non-members --------------------------- */

/**
 * A shared product link opened by someone who isn't a member (Dec 2026): in a public community, that one product's
 * photo, price, name and description, the shop's look and name, and "Join to buy" (no reviews, seller, files or other
 * products). A private community's: 403 "members_only" ("This product is for members"). Members and the shop's staff
 * are told to open the shop as usual (code "member").
 */
export async function productPreview(viewer: IUser | null, slug: string, id: string) {
  const { space, access: a } = await resolveSpaceFor(viewer, slug);
  if (space.sub) throw notFound("The Shop lives in the community, not in a group.");
  const c = space.community;
  if (a.banned) throw forbidden("You can't use this community's shop.");
  if (a.isMember || a.canManage || (viewer && isSiteAdmin(viewer))) throw new ApiError(409, "You're a member: open the shop.", { code: "member" });
  if (c.privacy !== "public" || !a.canView) throw new ApiError(403, "This product is for members.", { code: "members_only" });
  const gate = await access(c);
  if (!c.shop?.on || !gate.allowed) throw notFound("This community doesn't have a shop.");
  const found = Types.ObjectId.isValid(id) ? await ShopItem.findOne({ _id: id, communityId: c._id, removedAt: null, hidden: false, storageHidden: { $ne: true }, takedown: null }).lean<IShopItem>() : null;
  if (!found) throw notFound("We couldn't find that product.");
  const row = withShopSale(found, c);
  const images = row.images?.length ? row.images : row.imageUrl ? [row.imageUrl] : [];
  return {
    community: { slug: c.slug, name: c.name, coverImage: c.coverImage ?? null, privacy: c.privacy },
    signName: c.shop?.signName?.trim() || null,
    look: lookOf(c),
    item: { id: sid(row._id), kind: row.kind, name: row.name, description: row.description, imageUrl: images[0] ?? null, images, price: row.price, salePrice: row.salePrice ?? null, saleEndsAt: iso(row.saleEndsAt), soldOut: !!row.soldOut, currency: row.currency ?? "NGN", createdAt: row.createdAt.toISOString() },
  };
}

/**
 * The shop before joining (Dec 2026, the approved "Shop before joining" design): someone who isn't a member opens a
 * public community's shop and sees its look, its name, how many products it has and the first four (pinned and
 * available first, then the newest; sold-out ones only when nothing else fills the four; never hidden ones), each with
 * only its name, first photo and price. Joining shows the rest. A private or 18+ community's: 403 "members_only";
 * members and its staff: 409 "member" (open the shop as usual). The full list (getShop) still refuses non-members.
 */
export const SHOP_PREVIEW_COUNT = 4;
export async function shopPreview(viewer: IUser | null, slug: string): Promise<ShopPreviewDTO> {
  const { space, access: a } = await resolveSpaceFor(viewer, slug);
  if (space.sub) throw notFound("The Shop lives in the community, not in a group.");
  const c = space.community;
  if (a.banned) throw forbidden("You can't use this community's shop.");
  if (a.isMember || a.canManage || (viewer && isSiteAdmin(viewer))) throw new ApiError(409, "You're a member: open the shop.", { code: "member" });
  if (c.privacy !== "public" || c.adult || !a.canView) throw new ApiError(403, "This shop is for members.", { code: "members_only" });
  const gate = await access(c);
  if (!c.shop?.on || !gate.allowed) throw notFound("This community doesn't have a shop.");
  const base = { communityId: c._id, removedAt: null, hidden: false, storageHidden: { $ne: true }, takedown: null };
  const fields = "name kind images imageUrl price salePrice saleEndsAt soldOut currency createdAt";
  const pinIds = (c.shop?.pins ?? []).map(sid).filter((x) => Types.ObjectId.isValid(x));
  const [total, pinnedRows] = await Promise.all([
    ShopItem.countDocuments(base),
    pinIds.length ? ShopItem.find({ ...base, _id: { $in: pinIds }, soldOut: { $ne: true } }).select(fields).lean<IShopItem[]>() : Promise.resolve([] as IShopItem[]),
  ]);
  // the pins in the owner's order
  const rows = pinIds.map((id) => pinnedRows.find((x) => sid(x._id) === id)).filter((x): x is IShopItem => !!x).slice(0, SHOP_PREVIEW_COUNT);
  if (rows.length < SHOP_PREVIEW_COUNT) {
    const newest = await ShopItem.find({ ...base, soldOut: { $ne: true }, _id: { $nin: rows.map((x) => x._id) } }).select(fields).sort({ createdAt: -1, _id: -1 }).limit(SHOP_PREVIEW_COUNT - rows.length).lean<IShopItem[]>();
    rows.push(...newest);
  }
  if (rows.length < SHOP_PREVIEW_COUNT) {
    const sold = await ShopItem.find({ ...base, soldOut: true }).select(fields).sort({ createdAt: -1, _id: -1 }).limit(SHOP_PREVIEW_COUNT - rows.length).lean<IShopItem[]>();
    rows.push(...sold);
  }
  return {
    community: { slug: c.slug, name: c.name, coverImage: c.coverImage ?? null, privacy: c.privacy },
    signName: c.shop?.signName?.trim() || null,
    look: lookOf(c),
    total,
    items: rows.map((r0) => withShopSale(r0, c)).map((row) => ({
      id: sid(row._id),
      kind: row.kind,
      name: row.name,
      imageUrl: (row.images?.length ? row.images[0] : row.imageUrl) ?? null,
      price: row.price,
      salePrice: row.salePrice ?? null,
      saleEndsAt: iso(row.saleEndsAt),
      soldOut: !!row.soldOut,
      currency: row.currency ?? "NGN",
    })),
  };
}

/* ---------------------------- notifications ---------------------------- */

/**
 * New items and sales, to the community's members (not the person who did it): at most one notification a day from
 * each shop (claimed atomically, so two quick adds never both send). Never from Klique HQ (that's everyone).
 */
async function tellMembers(c: ICommunity, actor: IUser, what: "new" | "sale", item: IShopItem) {
  try {
    if (isKlique(c) || c.explicit) return;
    const fresh = await Community.findById(c._id).select("shop ownerId slug name").lean<ICommunity>();
    if (!fresh?.shop?.on || !(await access(fresh)).allowed) return;
    const cutoff = new Date(Date.now() - NOTIFY_EVERY_MS);
    const claimed = await Community.updateOne({ _id: c._id, $or: [{ "shop.notifiedAt": null }, { "shop.notifiedAt": { $lt: cutoff } }] }, { $set: { "shop.notifiedAt": new Date() } });
    if (!claimed.modifiedCount) return;
    const members = await Membership.find({ communityId: c._id, subcommunityId: null, status: "active", userId: { $ne: actor._id } }).select("userId").limit(5000).lean<{ userId: Types.ObjectId }[]>();
    const shopName = "Shop";
    const sale = what === "sale" && item.salePrice != null ? `${item.kind === "digital" ? `${Math.ceil(item.salePrice / 10).toLocaleString("en-NG")} Hype` : money(item.salePrice, item.currency)} (−${discountPct(item.price, item.salePrice)}%)` : "";
    notify(
      members.map((m) => m.userId),
      {
        title: what === "new" ? `New in ${c.name}'s ${shopName}` : `Sale in ${c.name}'s ${shopName}`,
        body: what === "new" ? `${item.name} · ${item.kind === "digital" ? `${hypeFor({ price: item.price, salePrice: item.salePrice, saleEndsAt: iso(item.saleEndsAt) }).toLocaleString("en-NG")} Hype` : money(item.salePrice != null && item.salePrice < item.price ? item.salePrice : item.price, item.currency)}` : `${item.name} is now ${sale}`,
        data: { href: `/communities/${c.slug}/shop?item=${sid(item._id)}` },
      },
      { category: "shop", groupKey: `shop:${sid(c._id)}`, image: item.images?.[0] ?? item.imageUrl ?? null, ref: `shop:${sid(c._id)}` },
    );
  } catch (err) {
    console.warn("[shop notify]", (err as Error)?.message);
  }
}

/* ------------------------------- numbers ------------------------------- */

/** Counted for the seller's dashboard: an item opened ("view"), or Message / WhatsApp / Call tapped ("tap" = a lead). */
export async function countItem(viewer: IUser | null, slug: string, id: string, what: "view" | "tap") {
  const { community: c, canManage } = await loadShop(viewer, slug);
  // the seller looking at their own shop doesn't count
  if (canManage || !Types.ObjectId.isValid(id)) return { ok: true };
  rateLimit(`shop-count:${viewer ? sid(viewer._id) : "anon"}:${id}:${what}`, 20, 60 * 60 * 1000);
  const res = await ShopItem.updateOne({ _id: id, communityId: c._id, removedAt: null }, { $inc: { [what === "view" ? "views" : "taps"]: 1 } });
  if (res.matchedCount) {
    const now = Date.now();
    await ShopStat.updateOne(
      { itemId: new Types.ObjectId(id), day: dayOf(now) },
      { $inc: { [what === "view" ? "views" : "leads"]: 1 }, $setOnInsert: { communityId: c._id, expiresAt: new Date(now + STAT_KEEP_DAYS * DAY_MS) } },
      { upsert: true },
    );
  }
  return { ok: true };
}

/** The seller's dashboard: views and leads for each of the last 30 days, the 7- and 30-day totals, and the best items. */
export async function getStats(viewer: IUser, slug: string): Promise<ShopStatsDTO> {
  const { community: c, canManage, canToggle } = await loadShop(viewer, slug);
  if (!canManage) throw forbidden("Only this community's owner and admins can see its shop's numbers.");
  const now = Date.now();
  // 60 days: the last 30 shown, and the 30 before them to compare with
  const days = Array.from({ length: 60 }, (_, i) => dayOf(now - (59 - i) * DAY_MS));
  const since = new Date(now - 60 * DAY_MS);
  const [rows, items, bought] = await Promise.all([
    ShopStat.aggregate<{ _id: string; views: number; leads: number }>([{ $match: { communityId: c._id, day: { $gte: days[0] } } }, { $group: { _id: "$day", views: { $sum: "$views" }, leads: { $sum: "$leads" } } }]),
    ShopItem.find({ communityId: c._id, removedAt: null }).select("name imageUrl images views taps sales").sort({ taps: -1, sales: -1, views: -1 }).limit(5).lean<IShopItem[]>(),
    ShopPurchase.find({ communityId: c._id, createdAt: { $gte: since } }).select("createdAt hype paymentId itemId userId").sort({ createdAt: -1 }).limit(5000).lean<IShopPurchase[]>(),
  ]);
  const by = new Map(rows.map((r) => [r._id, r]));
  const ordersBy = new Map<string, number>();
  for (const b of bought) ordersBy.set(dayOf(+b.createdAt), (ordersBy.get(dayOf(+b.createdAt)) ?? 0) + 1);
  const series = days.map((day) => ({ day, views: by.get(day)?.views ?? 0, leads: by.get(day)?.leads ?? 0, orders: ordersBy.get(day) ?? 0 }));
  const sum = (list: typeof series) => list.reduce((a, d) => ({ views: a.views + d.views, leads: a.leads + d.leads }), { views: 0, leads: 0 });
  const out: ShopStatsDTO = {
    days: series.slice(-30),
    last7: sum(series.slice(-7)),
    last30: sum(series.slice(-30)),
    prev7: sum(series.slice(-14, -7)),
    prev30: sum(series.slice(0, 30)),
    top: items.filter((x) => x.views || x.taps || x.sales).map((x) => ({ id: sid(x._id), name: x.name, imageUrl: x.images?.[0] ?? x.imageUrl ?? null, views: x.views, leads: x.taps, sold: x.sales ?? 0 })),
  };
  // the money: the owner only (as Payouts)
  if (canToggle) {
    const { Payment } = await import("../models/Money");
    const pays = await Payment.find({ _id: { $in: bought.flatMap((b) => (b.paymentId ? [b.paymentId] : [])) }, status: "paid" }).select("net kind status refundedAt hype paidAt createdAt payoutId").lean<import("../models/Money").IPayment[]>();
    const netOf = new Map(pays.map((p) => [sid(p._id), p.net]));
    const earnedOf = (b: IShopPurchase) => (b.paymentId ? (netOf.get(sid(b.paymentId)) ?? 0) : 0);
    const window = (from: number, to: number): ShopSalesSum => {
      const inIt = bought.filter((b) => +b.createdAt > now - from * DAY_MS && +b.createdAt <= now - to * DAY_MS);
      return { orders: inIt.length, earned: inIt.reduce((n, b) => n + earnedOf(b), 0) };
    };
    out.sales = { last7: window(7, 0), prev7: window(14, 7), last30: window(30, 0), prev30: window(60, 30) };
    const latest = bought.slice(0, 20);
    const [buyers, things] = await Promise.all([
      loadBriefs(latest.map((b) => b.userId)),
      ShopItem.find({ _id: { $in: latest.map((b) => b.itemId) } }).select("name imageUrl images").lean<IShopItem[]>(),
    ]);
    const itemOf = new Map(things.map((x) => [sid(x._id), x]));
    // the owner's Refund on each (admin-refunds: within 30 days, not paid out)
    const refunds = await (await import("./admin-refunds.service")).refundStates(c._id, pays.filter((p) => latest.some((b) => b.paymentId && sid(b.paymentId) === sid(p._id))));
    out.orders = latest.flatMap((b) => {
      const buyer = buyers.get(sid(b.userId));
      const x = itemOf.get(sid(b.itemId));
      const refund = b.paymentId ? refunds.get(sid(b.paymentId)) : undefined;
      return buyer ? [{ id: sid(b._id), at: b.createdAt.toISOString(), buyer, item: { id: sid(b.itemId), name: x?.name ?? "A removed item", imageUrl: x?.images?.[0] ?? x?.imageUrl ?? null }, hype: b.hype ?? 0, earned: earnedOf(b), ...(refund ? { paymentId: sid(b.paymentId!), refund } : {}) }] : [];
    });
  }
  return out;
}

/* ------------------------------ Decorate ------------------------------ */

/** Decorate (the owner): the shop looks on sale and their prices, the owner's Hype, and what the shop owns and wears. */
export async function getDecorShop(viewer: IUser, slug: string): Promise<ShopDecorShopDTO> {
  const { community: c, canToggle } = await loadShop(viewer, slug);
  if (!canToggle) throw forbidden("Only the community's owner can decorate its shop.");
  const [s, me] = await Promise.all([shopSetting(), User.findById(viewer._id).select("giftHype").lean<Pick<IUser, "giftHype">>()]);
  // offers / current / currentPage: the old 30-day decorations (removed Dec 2026), always empty, for older apps
  return { offers: [], current: null, currentPage: null, hypeOn: HYPE_ENABLED, balance: me?.giftHype ?? 0, free: isSiteAdmin(viewer), looks: lookOffers(s), partPrices: lookPrices(s).part, lookOn: lookOnOf(c), owned: ownedOf(c), paid: paidOf(c), hidden: (c.shop?.look?.hidden ?? []).filter((x): x is string => typeof x === "string") };
}

/**
 * Take a look off the owner's Decorate list, or put it back (Dec 2026, Jonah): it stays the shop's for good (bought
 * or taken free), it only stops showing in the list. One the shop is wearing can't be taken off the list.
 */
export async function setLookHidden(viewer: IUser, slug: string, key: string, hidden: boolean): Promise<ShopDecorShopDTO> {
  const { community: c, canToggle } = await loadShop(viewer, slug);
  if (!canToggle) throw forbidden("Only the community's owner can decorate its shop.");
  await shopSetting();
  if (!isShopLookKey(key) && !isCustomLookKey(key)) throw badRequest("We don't know that look.");
  if (hidden && LOOK_PARTS.some((p) => c.shop?.look?.on?.[p] === key)) throw badRequest("It's on your shop now. Switch to another look first, then remove it from your list.");
  if (!c.shop?.look) await Community.updateOne({ _id: c._id, $or: [{ "shop.look": null }, { "shop.look": { $exists: false } }] }, { $set: { "shop.look": { on: {}, owned: [] } } });
  await Community.updateOne({ _id: c._id }, hidden ? { $addToSet: { "shop.look.hidden": key } } : { $pull: { "shop.look.hidden": key } });
  return getDecorShop(viewer, slug);
}

/**
 * The old 30-day Shop decorations (removed Dec 2026, none were on): an older app putting one on is told they're no
 * longer sold; taking one off changes nothing. Nothing is charged.
 */
export async function setDecor(viewer: IUser, slug: string, key: string | null): Promise<ShopDecorShopDTO> {
  const { canToggle } = await loadShop(viewer, slug);
  if (!canToggle) throw forbidden("Only the community's owner can decorate its shop.");
  if (key !== null) throw badRequest("Shop decorations are no longer sold. Update the Klique app to dress your shop in a shop look.");
  return getDecorShop(viewer, slug);
}

/* ------------------------------ shop looks ------------------------------ */

/**
 * Change what the shop wears (Dec 2026, shop looks): `parts` names a look's key for each part to put on, or null to
 * take one off; parts left out stay. Parts the shop owns are switched to for free; the rest are bought, once and for
 * good, at the cheapest way to get them (lib/shop-looks lookCost, worked out here, never from the app). `expect`: the
 * total the owner saw; a different price stops it. Safe to send twice: the parts are claimed first, in one write that
 * only succeeds if the shop doesn't own them yet (a second tap finds them owned and pays nothing), and Hype is taken
 * only after that; if taking it fails, the claim is undone.
 */
export async function setLook(viewer: IUser, slug: string, input: { parts: ShopLookParts; expect?: number }): Promise<ShopDecorShopDTO> {
  const { community: c, canToggle } = await loadShop(viewer, slug);
  if (!canToggle) throw forbidden("Only the community's owner can decorate its shop.");
  if (!c.shop) throw badRequest("Open your shop first.");
  const s = await shopSetting();
  const offers = lookOffers(s);
  const prices = lookPrices(s);
  const admin = isSiteAdmin(viewer);
  const on = lookOnOf(c);
  const owned = ownedOf(c);
  const want: ShopLookParts = { ...on };
  for (const p of LOOK_PARTS) {
    if (!(p in input.parts)) continue;
    const k = input.parts[p] ?? null;
    if (k !== null && !isShopLookKey(k)) throw badRequest("We don't know that look.");
    want[p] = k;
  }
  const cost = lookCost(want, owned, prices, paidOf(c));
  // anything to buy must be on sale (parts already owned are always the shop's to use)
  for (const g of cost.grants) {
    const k = g.split(":")[0];
    if (!admin && !offers.find((o) => o.key === k)?.on) throw badRequest(`${shopLook(k)?.name ?? "That look"} isn't sold right now.`);
  }
  const total = admin ? 0 : cost.total;
  if (input.expect !== undefined && input.expect !== total) throw new ApiError(409, "The prices just changed. Have a look and try again.", { code: "price_changed" });
  if (total > 0 && !HYPE_ENABLED) throw badRequest("Shop looks are coming soon.");
  if (total > 0) {
    const have = (await User.findById(viewer._id).select("giftHype").lean<Pick<IUser, "giftHype">>())?.giftHype ?? 0;
    if (have < total) throw conflict(`You need ${total - have} more Hype for this.`);
  }
  await rateLimitShared(`shop-look:${sid(viewer._id)}`, 60, 60 * 60 * 1000);
  if (!c.shop.look) await Community.updateOne({ _id: c._id, $or: [{ "shop.look": null }, { "shop.look": { $exists: false } }] }, { $set: { "shop.look": { on: {}, owned: [] } } });
  const set: Record<string, unknown> = Object.fromEntries(LOOK_PARTS.map((p) => [`shop.look.on.${p}`, want[p] ?? null]));
  if (cost.grants.length) {
    // claim them, then charge (server/services/look-claim): the claim is one conditional write, so a double tap's
    // second request (or a second device) matches nothing and pays nothing
    const gifts = total > 0 ? await import("./hype.service") : null;
    // what was paid towards each look is kept with the claim (and taken back with it if the charge fails)
    const paidInc: Record<string, number> = Object.fromEntries(Object.entries(admin ? {} : cost.byLook).map(([k, n]) => [`shop.look.paid.${k}`, n]));
    const names = [...new Set(cost.grants.map((g) => shopLook(g.split(":")[0])?.name ?? "Look"))].join(", ");
    // the history line's ref: a site admin's refund finds the look by it (admin-refunds)
    const lookRef = `shop-look:${sid(c._id)}:${[...cost.grants].sort().join(",")}`;
    const r = await claimThenCharge({
      // ...and only if what the shop has paid towards these looks is still what this price was worked out from (two
      // part purchases at the same moment can't both use the same "left to pay")
      claim: async () => (await Community.updateOne({ _id: c._id, "shop.look.owned": { $nin: cost.grants }, ...Object.fromEntries(Object.keys(cost.byLook).map((k) => [`shop.look.paid.${k}`, paidOf(c)[k] ? paidOf(c)[k] : { $in: [0, null] }])) }, { $addToSet: { "shop.look.owned": { $each: cost.grants } }, $set: set, ...(paidInc && Object.keys(paidInc).length ? { $inc: paidInc } : {}) })).modifiedCount > 0,
      charge: async () => !gifts || (await gifts.moveHype(viewer._id, -total, "shop", `Shop look (${names}) for ${c.name}'s shop`, lookRef).catch(() => null)) !== null,
      // not paid: the shop doesn't keep them, and wears what it wore
      undo: async () => void (await Community.updateOne({ _id: c._id }, { $pull: { "shop.look.owned": { $in: cost.grants } }, $set: Object.fromEntries(LOOK_PARTS.map((p) => [`shop.look.on.${p}`, on[p] ?? null])), ...(paidInc && Object.keys(paidInc).length ? { $inc: Object.fromEntries(Object.entries(paidInc).map(([k, n]) => [k, -n])) } : {}) })),
    });
    if (r === "unpaid") throw conflict("You don't have enough Hype for this.");
    // something changed it a moment ago (another tap, another device): nothing was charged; look again
    if (r === "already") throw new ApiError(409, "Your shop just changed. Have a look and try again.", { code: "price_changed" });
    if (r === "bought" && gifts) {
      // how much of it was free Hype, kept on the history line: a refund gives that part back as free Hype
      const free = await gifts.spendFree(viewer._id, total);
      // ...and what each look was paid, so a refund takes back exactly that
      await (await import("../models/Hype")).HypeEntry.updateOne({ userId: viewer._id, ref: lookRef, kind: "shop" }, { $set: { free, looks: cost.byLook } }).catch(() => {});
    }
    // when the shop first got each look (Admin → Shop shows it): set once, never moved
    if (r === "bought") {
      for (const k of new Set(cost.grants.map((g) => g.split(":")[0]))) await Community.updateOne({ _id: c._id, [`shop.look.since.${k}`]: { $exists: false } }, { $set: { [`shop.look.since.${k}`]: new Date() } });
    }
  } else {
    await Community.updateOne({ _id: c._id }, { $set: set });
  }
  // a new look version (Dec 2026): every copy of the look (the community's Shop button, the shop page, on every
  // member's phone and browser) carries it, so an older copy never wins over a newer one; members' open pages reload
  await Community.updateOne({ _id: c._id }, { $set: { "shop.lookRev": Date.now() } });
  const { emitCommunity } = await import("./realtime");
  emitCommunity(c._id, c.slug);
  return getDecorShop(viewer, slug);
}

/* ------------------------------- reports ------------------------------- */

/** the community's owner and admins (the people who look after its shop) */
/** The shop's owner and admins (who hear about reports, sales and reviews). */
export const shopStaffOf = (c: ICommunity) => shopStaff(c);

async function shopStaff(c: ICommunity): Promise<Types.ObjectId[]> {
  // whoever runs the shop (shop-inbox.service: "Who runs the shop")
  const { shopRunners } = await import("./shop-inbox.service");
  return shopRunners(c);
}

/**
 * A buyer reports an item to the community's owner and admins (not to Klique): once per person per item (again only
 * updates the reason). They hear about it in "Communities you run", bundled per shop.
 */
export async function reportItem(viewer: IUser, slug: string, id: string, input: { reason: string; details?: string }) {
  const { community: c, canManage } = await loadShop(viewer, slug);
  if (canManage) throw badRequest("You look after this shop: edit or remove the item instead.");
  if (!SHOP_REPORT_REASONS.some((r) => r.id === input.reason)) throw badRequest("Pick a reason.");
  await limitShared(`shop-report:${sid(viewer._id)}`, 20, 60 * 60 * 1000, "You've sent a lot of reports in the last hour. Try again later.");
  // not a way to flood one shop: at most 10 of its items a day from one person
  await limitShared(`shop-report:${sid(viewer._id)}:${sid(c._id)}`, 10, 24 * 60 * 60 * 1000, "You've reported a lot in this shop today. The owner has been told.");
  const item = Types.ObjectId.isValid(id) ? await ShopItem.findOne({ _id: id, communityId: c._id, hidden: false, removedAt: null }).select("name images imageUrl").lean<IShopItem>() : null;
  if (!item) throw notFound("We couldn't find that item.");
  const details = (input.details ?? "").trim().slice(0, 500);
  const res = await ShopReport.updateOne({ itemId: item._id, userId: viewer._id }, { $set: { reason: input.reason, details }, $setOnInsert: { communityId: c._id } }, { upsert: true });
  if (res.upsertedCount) {
    const shopName = "Shop";
    notify(
      (await shopStaff(c)).filter((u) => sid(u) !== sid(viewer._id)),
      { title: `An item in ${c.name}'s ${shopName} was reported`, body: `${item.name}: ${shopReportLabel(input.reason)}`, data: { href: `/communities/${c.slug}?settings=shop` } },
      // one buzz for a run of reports until they look (the inbox line counts them)
      { category: "admin", groupKey: `shop-reports:${sid(c._id)}`, many: (n) => `${n} reports on items in ${c.name}'s ${shopName}`, image: item.images?.[0] ?? item.imageUrl ?? null, ref: `shop:${sid(c._id)}`, pushOnce: true },
    );
  }
  return { reported: true };
}

/** The reports on this shop's items, newest first (owner and admins). */
/** reports, newest first, a page at a time (Dec 2026): `before` (a report's time) for the next ones; no `limit`: 200 */
export async function listReports(viewer: IUser, slug: string, page: { before?: string; limit?: number } = {}): Promise<ShopReportDTO[]> {
  const { community: c, canManage } = await loadShop(viewer, slug);
  if (!canManage) throw forbidden("Only this community's owner and admins can see reports.");
  const before = page.before ? new Date(page.before) : null;
  const rows = await ShopReport.find({ communityId: c._id, ...(before && !Number.isNaN(+before) ? { createdAt: { $lt: before } } : {}) }).sort({ createdAt: -1, _id: -1 }).limit(Math.max(1, Math.min(200, page.limit ?? 200))).lean<IShopReport[]>();
  const [items, briefs] = await Promise.all([ShopItem.find({ _id: { $in: rows.map((r) => r.itemId) } }).select("name images imageUrl").lean<IShopItem[]>(), loadBriefs(rows.map((r) => r.userId))]);
  const byId = new Map(items.map((x) => [sid(x._id), x]));
  return rows.flatMap((r) => {
    const x = byId.get(sid(r.itemId));
    if (!x) return [];
    return [{ id: sid(r._id), item: { id: sid(x._id), name: x.name, imageUrl: x.images?.[0] ?? x.imageUrl ?? null }, reason: r.reason, details: r.details, by: briefs.get(sid(r.userId)) ?? null, createdAt: r.createdAt.toISOString() }];
  });
}

/** Dismiss a report (owner and admins): it's dealt with. */
export async function dismissReport(viewer: IUser, slug: string, reportId: string) {
  const { community: c, canManage } = await loadShop(viewer, slug);
  if (!canManage) throw forbidden("Only this community's owner and admins can dismiss reports.");
  if (Types.ObjectId.isValid(reportId)) await ShopReport.deleteOne({ _id: reportId, communityId: c._id });
  return { dismissed: true };
}

/* ---------------------------- digital files ---------------------------- */

const prefixOf = (communityId: Types.ObjectId) => `klique/shop-digital/${sid(communityId)}/`;

/** Delete one of this shop's private files: its exact key, and only under this community's own folder. */
/**
 * A community deleted (Dec 2026): its shop goes. Things nobody bought are deleted with their files; things people
 * bought stay theirs (kept, marked removed, files and all, so My purchases still downloads them); its reports, daily
 * numbers and reviews go. Its payments stay as the money record.
 */
export async function purgeShop(communityId: Types.ObjectId) {
  const items = await ShopItem.find({ communityId }).select("_id files").lean<Pick<IShopItem, "_id" | "files">[]>();
  const bought = new Set((await ShopPurchase.find({ communityId }).select("itemId").lean<{ itemId: Types.ObjectId }[]>()).map((p) => sid(p.itemId)));
  for (const x of items) {
    if (bought.has(sid(x._id))) continue;
    for (const f of x.files ?? []) await deleteShopFile(communityId, f.key).catch(() => {});
  }
  await ShopItem.deleteMany({ communityId, _id: { $nin: [...bought].map((id) => new Types.ObjectId(id)) } });
  await ShopItem.updateMany({ communityId, removedAt: null }, { $set: { removedAt: new Date() } });
  const { ShopReview } = await import("../models/ShopItem");
  await Promise.all([ShopReport.deleteMany({ communityId }), ShopStat.deleteMany({ communityId }), ShopReview.deleteMany({ communityId }).catch(() => undefined)]);
}

async function deleteShopFile(communityId: Types.ObjectId, key: string) {
  if (!key.startsWith(prefixOf(communityId))) return;
  const { deleteObject } = await import("./r2");
  await deleteObject(key).catch((e: unknown) => console.warn("[shop] couldn't delete a file:", (e as Error)?.message));
}

async function usedBytes(communityId: Types.ObjectId): Promise<number> {
  const rows = await ShopItem.aggregate<{ n: number }>([{ $match: { communityId, removedAt: null } }, { $unwind: "$files" }, { $group: { _id: null, n: { $sum: "$files.size" } } }]);
  return rows[0]?.n ?? 0;
}

// eslint-disable-next-line no-control-regex
const cleanName = (name: string) => name.replace(/[/\\\x00-\x1f]/g, "_").trim().slice(0, 120) || "file";
const extOf = (name: string) => (/\.([a-z0-9]{1,8})$/i.exec(name)?.[1] ?? "bin").toLowerCase();

/**
 * Permission to put one file for a digital item straight into the private store (owner and admins): checked against
 * 500 MB a file, 5 files an item and 2 GB a shop. Noted in the upload log, so the nightly sweep clears it if it's
 * never added to the item.
 */
export async function signShopFile(viewer: IUser, slug: string, id: string, input: { name: string; type: string; size: number }) {
  const { row, community: c } = await ownItem(viewer, slug, id);
  if (row.kind !== "digital") throw badRequest("Files are for digital items. Switch the item to Digital first.");
  if ((row.files ?? []).length >= SHOP_FILES_PER_ITEM) throw badRequest(`An item can have up to ${SHOP_FILES_PER_ITEM} files.`);
  if (!Number.isInteger(input.size) || input.size <= 0) throw badRequest("That file is empty.");
  if (input.size > SHOP_FILE_BYTES) throw new ApiError(413, "Files can be up to 500 MB.");
  const { cap, plan } = await storageCap(c);
  const used = await usedBytes(c._id);
  if (used + input.size > cap) {
    const more = plan === "pro" ? "Remove some first." : plan === "lite" ? "Remove some, or move to Pro for more room." : "Remove some, or move to Lite or Pro for more room.";
    throw new ApiError(413, used >= cap ? `Your shop is over its ${fileSize(cap)} for files, so new uploads are paused. ${more}` : `That's over your shop's ${fileSize(cap)} for files. ${more}`, { code: "storage_full" });
  }
  await rateLimitShared(`shop-file:${sid(viewer._id)}`, 30, 60 * 60 * 1000);
  const { r2Config } = await import("../env");
  const { presignPut, privateBucket } = await import("./r2");
  if (!r2Config()) throw new ApiError(503, "File uploads aren't set up yet.");
  const { randomBytes } = await import("node:crypto");
  const base = `${prefixOf(c._id)}${new Date().toISOString().slice(0, 7)}/${randomBytes(12).toString("base64url")}`;
  const key = `${base}.${extOf(input.name)}`;
  const type = (input.type || "application/octet-stream").slice(0, 100);
  const { UploadLog } = await import("../models/UploadLog");
  await UploadLog.create({ _id: base, keys: [key] }).catch(() => {});
  const put = await presignPut(key, type, input.size, { bucket: privateBucket()!, cache: "private, no-store" });
  return { uploadUrl: put.url, headers: put.headers, key };
}

/** After the upload: the file joins the item (owner and admins). */
export async function addShopFile(viewer: IUser, slug: string, id: string, input: { key: string; name: string; size: number; type: string }): Promise<ShopItemDTO> {
  const { row, community: c } = await ownItem(viewer, slug, id);
  if (!input.key.startsWith(prefixOf(c._id))) throw badRequest("That file isn't this shop's.");
  if ((row.files ?? []).some((f) => f.key === input.key)) return itemDto(row, true);
  if ((row.files ?? []).length >= SHOP_FILES_PER_ITEM) throw badRequest(`An item can have up to ${SHOP_FILES_PER_ITEM} files.`);
  const file = { key: input.key, name: cleanName(input.name), size: Math.max(0, Math.round(input.size)), type: (input.type || "application/octet-stream").slice(0, 100) };
  const next = await ShopItem.findOneAndUpdate({ _id: row._id }, { $push: { files: file } }, { returnDocument: "after" }).lean<IShopItem>();
  return itemDto(next!, true);
}

/** Take a file off an item and delete it (that exact file). Buyers who unlocked it can no longer download it. */
export async function removeShopFile(viewer: IUser, slug: string, id: string, key: string): Promise<ShopItemDTO> {
  const { row, community: c } = await ownItem(viewer, slug, id);
  if (!(row.files ?? []).some((f) => f.key === key)) throw notFound("That file isn't on this item.");
  const next = await ShopItem.findOneAndUpdate({ _id: row._id }, { $pull: { files: { key } } }, { returnDocument: "after" }).lean<IShopItem>();
  await deleteShopFile(c._id, key);
  return itemDto(next!, true);
}

/** A 5-minute link to download one file: for people who unlocked the item, and its owner and admins. */
export async function downloadShopFile(viewer: IUser, slug: string, id: string, key: string): Promise<{ url: string; name: string }> {
  // someone who bought it keeps their files after leaving the community (the purchase is checked below), and after
  // the community itself was deleted (Dec 2026: then only the purchase decides)
  const shop = await loadShop(viewer, slug, { buyer: true }).catch((e: unknown) => {
    if ((e as { status?: number })?.status === 404) return null;
    throw e;
  });
  const canManage = !!shop?.canManage;
  const row = Types.ObjectId.isValid(id) ? await ShopItem.findOne({ _id: id, ...(shop ? { communityId: shop.community._id } : {}) }).lean<IShopItem>() : null;
  if (!shop && row && (await Community.exists({ _id: row.communityId }))) throw notFound("We couldn't find that file.");
  const file = row?.files?.find((f) => f.key === key);
  if (!row || !file) throw notFound("We couldn't find that file.");
  if (!canManage && !(await ShopPurchase.exists({ itemId: row._id, userId: viewer._id }))) throw forbidden("Unlock this item to download it.");
  await rateLimitShared(`shop-download:${sid(viewer._id)}`, 60, 60 * 60 * 1000);
  const { presignGet, privateBucket } = await import("./r2");
  return { url: await presignGet(file.key, file.name, privateBucket()!), name: file.name };
}

/* ------------------------------ unlocking ------------------------------ */

/**
 * Unlock a digital item with Hype (free ones for nothing): once per person (again just returns it). The Hype is
 * taken in one step that never goes below zero; the community gets 90% (Klique keeps 10%) as a Payment, paid out
 * through Payouts like causes. No refunds. Hype must be on (lib/hype HYPE_ENABLED).
 */
export async function unlockItem(viewer: IUser, slug: string, id: string): Promise<ShopItemDTO> {
  const { community: c, canManage } = await loadShop(viewer, slug);
  const gate = await access(c);
  if (!c.shop?.on || !gate.allowed) throw notFound("This shop is closed.");
  // not hidden by the seller, nor by the shop being over its file storage (those who unlocked it before keep it)
  const row = Types.ObjectId.isValid(id) ? await ShopItem.findOne({ _id: id, communityId: c._id, hidden: false, storageHidden: { $ne: true }, takedown: null, removedAt: null }).lean<IShopItem>() : null;
  if (!row) throw notFound("We couldn't find that item.");
  if (row.kind !== "digital" || (!(row.files ?? []).length && !row.unlockUrl)) throw badRequest("This item isn't unlocked in Klique: contact the seller.");
  if (canManage) throw badRequest("It's your shop's item: you can already download it.");
  if (await ShopPurchase.exists({ itemId: row._id, userId: viewer._id })) return itemDto(row, false, 0, true);
  if (row.soldOut) throw badRequest("This item is sold out.");
  // a sale on everything counts here too (Dec 2026)
  const priced = withShopSale(row, c);
  const hype = hypeFor({ price: priced.price, salePrice: priced.salePrice, saleEndsAt: iso(priced.saleEndsAt) });
  if (hype > 0 && !HYPE_ENABLED) throw badRequest("Unlocking with Hype is coming soon.");
  await rateLimitShared(`shop-unlock:${sid(viewer._id)}`, 30, 60 * 60 * 1000);
  let paymentId: Types.ObjectId | null = null;
  if (hype > 0) {
    const { Payment } = await import("../models/Money");
    const amount = hype * 10;
    const fee = Math.min(amount, Math.round((amount * SHOP_FEE_PERCENT) / 100));
    // one per person per item: a second tap can't charge twice
    const reference = `ksh_${sid(row._id)}_${sid(viewer._id)}`;
    // one left behind by an earlier try that stopped half way (a minute or more old): paid for (its Hype was taken),
    // it's finished now and they get the item; not paid, it's cleared so this try can go ahead. A fresh one is a tap
    // still going through, and the unique reference refuses its twin (no double charge)
    const earlier = await Payment.findOne({ reference }).lean<{ _id: Types.ObjectId; status: string; createdAt: Date }>();
    if (earlier && (earlier.status === "paid" || Date.now() - +earlier.createdAt > 60_000)) {
      const { HypeEntry } = await import("../models/Hype");
      const charged = earlier.status === "paid" || !!(await HypeEntry.exists({ userId: viewer._id, ref: `shop:${sid(earlier._id)}` }));
      if (charged) {
        await Payment.updateOne({ _id: earlier._id, status: "pending" }, { $set: { status: "paid", paidAt: new Date() } });
        const made = await ShopPurchase.create({ communityId: c._id, itemId: row._id, userId: viewer._id, hype, paymentId: earlier._id }).then(() => true, (e: { code?: number }) => (e?.code === 11000 ? false : Promise.reject(e)));
        if (made) {
          await ShopItem.updateOne({ _id: row._id }, { $inc: { sales: 1, hypeEarned: hype } });
          void import("./shop-inbox.service").then((m) => m.thankBuyer(c._id, viewer._id)).catch(() => {});
        }
        return itemDto((await ShopItem.findById(row._id).lean<IShopItem>()) ?? row, false, 0, true);
      }
      await Payment.deleteOne({ _id: earlier._id, status: "pending" });
    }
    let payId: Types.ObjectId;
    try {
      payId = (await Payment.create({ kind: "shop", communityId: c._id, userId: viewer._id, amount, feePercent: SHOP_FEE_PERCENT, fee, net: amount - fee, hype, message: row.name.slice(0, 200), reference, status: "pending" }))._id;
    } catch (e) {
      if ((e as { code?: number })?.code === 11000) throw conflict("That's already on its way. Try again in a moment.");
      throw e;
    }
    const gifts = await import("./hype.service");
    const balance = await gifts.moveHype(viewer._id, -hype, "shop", `${row.name} from ${c.name}'s Shop`, `shop:${sid(payId)}`);
    if (balance === null) {
      await Payment.deleteOne({ _id: payId, status: "pending" });
      throw new ApiError(402, `You need ${hype.toLocaleString("en-NG")} Hype to unlock this.`, { code: "not_enough_hype" });
    }
    // paid partly or wholly with free Hype (a test purchase, Hype Klique gave): only the paid part is the community's
    const free = await gifts.spendFree(viewer._id, hype);
    const net = free > 0 ? Math.floor(((amount - fee) * (hype - free)) / hype) : amount - fee;
    await Payment.updateOne({ _id: payId }, { $set: { status: "paid", paidAt: new Date(), net } });
    paymentId = payId;
  }
  // counted once: a second tap that got here too doesn't add a sale
  let made = true;
  try {
    await ShopPurchase.create({ communityId: c._id, itemId: row._id, userId: viewer._id, hype, paymentId });
  } catch (e) {
    if ((e as { code?: number })?.code !== 11000) throw e;
    made = false;
  }
  if (!made) return itemDto(row, false, 0, true);
  await ShopItem.updateOne({ _id: row._id }, { $inc: { sales: 1, hypeEarned: hype } });
  // the shop's thank-you, when it turned that on (Dec 2026)
  void import("./shop-inbox.service").then((m) => m.thankBuyer(c._id, viewer._id)).catch(() => {});
  const shopName = "Shop";
  notify(
    (await shopStaff(c)).filter((u) => sid(u) !== sid(viewer._id)),
    { title: hype ? `${viewer.displayName} unlocked ${row.name}` : `${viewer.displayName} got ${row.name}`, body: hype ? `${hype.toLocaleString("en-NG")} Hype in ${c.name}'s ${shopName}.` : `Free, from ${c.name}'s ${shopName}.`, data: { href: `/communities/${c.slug}?settings=shop` } },
    { actorId: viewer._id, category: "admin", groupKey: `shop-sales:${sid(c._id)}`, many: (n) => `${n} sales in ${c.name}'s ${shopName}`, ref: `money:${sid(c._id)}`, pushOnce: true, rebuzzAfter: 60 * 60 },
  );
  const fresh = await ShopItem.findById(row._id).lean<IShopItem>();
  return itemDto(fresh ?? row, false, 0, true);
}

/** Everything you unlocked in shops, newest first, with its files. */
/**
 * What you unlocked, newest first, a page at a time (Dec 2026): `before` (a purchase's time) for the next ones. With no
 * `limit` (older apps), the newest 200, as before.
 */
export async function myPurchases(viewer: IUser, page: { before?: string; limit?: number } = {}): Promise<ShopPurchaseDTO[]> {
  const before = page.before ? new Date(page.before) : null;
  const rows = await ShopPurchase.find({ userId: viewer._id, ...(before && !Number.isNaN(+before) ? { createdAt: { $lt: before } } : {}) })
    .sort({ createdAt: -1, _id: -1 })
    .limit(Math.max(1, Math.min(200, page.limit ?? 200)))
    .lean<IShopPurchase[]>();
  const [items, communities] = await Promise.all([
    ShopItem.find({ _id: { $in: rows.map((r) => r.itemId) } }).lean<IShopItem[]>(),
    Community.find({ _id: { $in: rows.map((r) => r.communityId) } }).select("slug name shop").lean<ICommunity[]>(),
  ]);
  const itemOf = new Map(items.map((x) => [sid(x._id), x]));
  const communityOf = new Map(communities.map((x) => [sid(x._id), x]));
  return rows.flatMap((r) => {
    const x = itemOf.get(sid(r.itemId));
    // its community was deleted: still theirs, under a plain name ("-" stands in for its address)
    const c = communityOf.get(sid(r.communityId)) ?? { slug: "-", name: "A community that was deleted" };
    if (!x) return [];
    return [{
      id: sid(r._id),
      item: { id: sid(x._id), name: x.name, imageUrl: x.images?.[0] ?? x.imageUrl ?? null, kind: x.kind },
      community: { slug: c.slug, name: c.name },
      shopName: "Shop",
      files: (x.files ?? []).map((f) => ({ key: f.key, name: f.name, size: f.size, type: f.type })),
      unlockUrl: x.unlockUrl ?? null,
      hype: r.hype,
      // the seller took it out of their shop: theirs to keep, but it can't be found there any more
      removed: !!x.removedAt,
      createdAt: r.createdAt.toISOString(),
    }];
  });
}

/** A shop's Message button: "Hi, I'm interested in …" to the seller, once per buyer and item (then just the chat). */
export async function askSeller(viewer: IUser, slug: string, id: string, choice?: string[] | null) {
  const { community: c } = await loadShop(viewer, slug);
  if (!Types.ObjectId.isValid(id)) throw notFound("That item is gone.");
  const item = await ShopItem.findOne({ _id: id, communityId: c._id, removedAt: null }).select("name kind options").lean<{ _id: Types.ObjectId; name: string; kind: string; options?: ShopOptions | null }>();
  if (!item) throw notFound("That item is gone.");
  // the size and colour they picked (Dec 2026) goes in the message; an older app sends none
  const picked = choice?.length && validChoice(item.options?.groups, choice) ? choice : null;
  if (picked && comboLeft(item.options, picked) === 0) throw badRequest(`${picked.join(", ")} is sold out.`);
  // digital items are unlocked in Klique, not bought from the seller (Dec 2026)
  if (item.kind === "digital") throw badRequest("Digital items are unlocked right here: tap Unlock.");
  // the shop's own inbox (Dec 2026), not the owner's DMs
  const { openShopChat } = await import("./shop-inbox.service");
  return openShopChat(viewer, c, { body: `Hi, I'm interested in “${item.name}”${picked ? ` (${picked.join(", ")})` : ""}.`, itemId: item._id });
}


/* ------------------------------ digital sales ------------------------------ */

/**
 * The shop's digital sales, for its owner (Dec 2026): every unlock paid in Hype, newest first, a page at a time, refunded
 * ones too. Each row: the product, who bought it, when, what was paid, and the owner's Refund (admin-refunds: within 30
 * days, not paid out). Only who bought it, nothing more about them. Free unlocks aren't sales.
 */
export async function shopSales(viewer: IUser, slug: string, before?: string | null): Promise<{ items: ShopSaleDTO[]; next: string | null }> {
  const { community: c, canToggle } = await loadShop(viewer, slug);
  if (!canToggle) throw forbidden("Only the community's owner sees its sales.");
  const { Payment } = await import("../models/Money");
  // by id (newest first): steady while new sales arrive, and two at the same moment are never skipped
  const after = before && Types.ObjectId.isValid(before) ? new Types.ObjectId(before) : null;
  const rows = await Payment.find({ communityId: c._id, kind: "shop", status: { $in: ["paid", "refunded"] }, ...(after ? { _id: { $lt: after } } : {}) })
    .sort({ _id: -1 })
    .limit(31)
    .lean<import("../models/Money").IPayment[]>();
  const page = rows.slice(0, 30);
  const [buyers, purchases, refunds] = await Promise.all([
    loadBriefs(page.map((p) => p.userId)),
    ShopPurchase.find({ paymentId: { $in: page.map((p) => p._id) } }).select("paymentId itemId").lean<{ paymentId: Types.ObjectId; itemId: Types.ObjectId }[]>(),
    (await import("./admin-refunds.service")).refundStates(c._id, page),
  ]);
  const itemOfPay = new Map(purchases.map((x) => [sid(x.paymentId), x.itemId]));
  const items = new Map((await ShopItem.find({ _id: { $in: purchases.map((x) => x.itemId) } }).select("name imageUrl images").lean<IShopItem[]>()).map((x) => [sid(x._id), x]));
  return {
    items: page.map((p) => {
      const itemId = itemOfPay.get(sid(p._id));
      const x = itemId ? items.get(sid(itemId)) : undefined;
      return {
        id: sid(p._id),
        at: (p.paidAt ?? p.createdAt).toISOString(),
        buyer: buyers.get(sid(p.userId)) ?? GHOST,
        // a refunded sale's purchase is gone: its name is kept on the payment
        item: { id: itemId ? sid(itemId) : null, name: x?.name ?? (p.message || "A product"), imageUrl: x?.images?.[0] ?? x?.imageUrl ?? null },
        hype: p.hype ?? 0,
        earned: p.status === "refunded" ? 0 : p.net,
        refunded: p.status === "refunded" || !!p.refundedAt,
        refund: refunds.get(sid(p._id)) ?? { state: "no", why: "It can't be refunded." },
      };
    }),
    next: rows.length > 30 ? sid(page[page.length - 1]._id) : null,
  };
}
