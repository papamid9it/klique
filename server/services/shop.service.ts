import "server-only";
import { Types } from "mongoose";
import { HYPE_ENABLED } from "@/lib/gifts";
import { SHOP_DECOR_DAYS, SHOP_MAX_ITEMS, SHOP_MAX_PHOTOS, discountPct, isShopDecorKey, naira, onSale, shopDecor } from "@/lib/shop";
import type { ShopDTO, ShopDecorDTO, ShopDecorShopDTO, ShopItemDTO, ShopItemInput, ShopStatsDTO } from "@/lib/types";
import { badRequest, conflict, forbidden, notFound } from "../http/errors";
import { rateLimit } from "../http/rate-limit";
import type { ICommunity } from "../models/Community";
import { Community } from "../models/Community";
import { Membership } from "../models/Membership";
import { ShopItem, ShopStat, type IShopItem } from "../models/ShopItem";
import { User, type IUser } from "../models/User";
import { isSiteAdmin } from "../policies/hosting";
import { loadBriefs } from "../serializers";
import { sid } from "./helpers";
import { isKlique } from "./klique.service";
import { notify } from "./push.service";
import { SHOP_TRIAL_DAYS, decorOffers, shopSetting } from "./shop-setting";
import { resolveSpaceFor } from "./spaces.service";
import { planOf } from "./subscriptions.service";

/*
 * A community's Shop (Dec 2026; the rules are in lib/shop). Its owner turns it on (and may rename it, "Shop" by
 * default); the owner and admins list items: up to 8 photos, physical or digital, a price in naira, an optional
 * discount (until a date or for good), sold out, a category. Buyers message the owner on Klique, or call or WhatsApp
 * the shop's number: nothing is paid on Klique (Apple and Google don't allow paying for physical goods in the apps,
 * and Klique takes no share). Digital items are sold the same way for now; buying them with Hype comes later.
 *
 * Free for every community, unless Admin → Plans switches on "Shop needs Pro": then a community needs its owner on Pro,
 * and each community's first month of shop is free. Checked here, on the server.
 *
 * Members hear about new items and sales (category "shop"): at most one notification a day from each shop.
 * The owner can put a decoration on the Shop button (a Christmas hat), bought with Hype for 30 days.
 */

const DAY_MS = 86_400_000;
const NOTIFY_EVERY_MS = DAY_MS;
const STAT_KEEP_DAYS = 400;

const iso = (d: Date | null | undefined) => (d ? new Date(d).toISOString() : null);
const dayOf = (t: number) => new Date(t).toISOString().slice(0, 10);

const itemDto = (x: IShopItem, staff: boolean): ShopItemDTO => {
  const images = x.images?.length ? x.images : x.imageUrl ? [x.imageUrl] : [];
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
    hidden: x.hidden,
    createdAt: x.createdAt.toISOString(),
    views: staff ? x.views : null,
    taps: staff ? x.taps : null,
  };
};

/** May this community's shop be open now: always when Pro isn't needed; else its owner on Pro, or the free month. */
async function access(c: ICommunity): Promise<{ allowed: boolean; trialEndsAt: Date | null; needsPro: boolean }> {
  const { needsPro, since } = await shopSetting();
  if (!needsPro) return { allowed: true, trialEndsAt: null, needsPro };
  const owner = await User.findById(c.ownerId).select("plan planUntil email").lean<IUser>();
  if (owner && planOf(owner) === "pro") return { allowed: true, trialEndsAt: null, needsPro };
  // never opened: the month starts when it's first turned on
  const firstOpened = c.shop?.openedAt ? +new Date(c.shop.openedAt) : null;
  if (!firstOpened) return { allowed: true, trialEndsAt: null, needsPro };
  // a shop already open before Pro was needed gets its free month from when the switch went on
  const opened = Math.max(firstOpened, since ? +new Date(since) : 0);
  const ends = new Date(opened + SHOP_TRIAL_DAYS * DAY_MS);
  return { allowed: Date.now() < ends.getTime(), trialEndsAt: ends, needsPro };
}

/** its decoration while it lasts */
const decorOf = (c: ICommunity): ShopDecorDTO | null => (c.shop?.decor?.key && c.shop.decor.until && +new Date(c.shop.decor.until) > Date.now() ? { key: c.shop.decor.key, until: new Date(c.shop.decor.until).toISOString() } : null);

/** For the community page's Shop button: its name (and decoration) while it's on and allowed, else null. */
export async function shopBadge(c: ICommunity): Promise<{ name: string; decor: string | null } | null> {
  if (!c.shop?.on) return null;
  if (!(await access(c)).allowed) return null;
  return { name: c.shop.name || "Shop", decor: decorOf(c)?.key ?? null };
}

async function load(viewer: IUser | null, slug: string) {
  const { space, access: a } = await resolveSpaceFor(viewer, slug);
  if (space.sub) throw notFound("The Shop lives in the community, not in a group.");
  if (!a.canView) throw forbidden("Join this community to see its shop.");
  const admin = !!viewer && isSiteAdmin(viewer);
  return { community: space.community, canManage: a.canManage || admin, canToggle: a.role === "owner" || admin };
}

/** The Shop: buyers see the items that aren't hidden (and nothing while it's off); the owner and admins see it all. */
export async function getShop(viewer: IUser | null, slug: string): Promise<ShopDTO> {
  const { community: c, canManage, canToggle } = await load(viewer, slug);
  const gate = await access(c);
  const on = !!c.shop?.on && gate.allowed;
  if (!on && !canManage) throw notFound("This community doesn't have a shop.");
  const [rows, briefs] = await Promise.all([
    ShopItem.find({ communityId: c._id, ...(canManage ? {} : { hidden: false }) }).sort({ position: 1, createdAt: -1 }).lean<IShopItem[]>(),
    loadBriefs([c.ownerId]),
  ]);
  return {
    community: { slug: c.slug, name: c.name, coverImage: c.coverImage ?? null },
    on,
    name: c.shop?.name || "Shop",
    tagline: c.shop?.tagline ?? "",
    phone: c.shop?.phone ?? null,
    seller: briefs.get(sid(c.ownerId)) ?? null,
    items: rows.map((x) => itemDto(x, canManage)),
    decor: decorOf(c),
    canManage,
    canToggle,
    allowed: gate.allowed,
    trialEndsAt: gate.trialEndsAt?.toISOString() ?? null,
    needsPro: gate.needsPro,
  };
}

/** The Shop's settings: on/off (the owner only), its name, tagline and number (owner and admins). */
export async function updateShop(viewer: IUser, slug: string, patch: { on?: boolean; name?: string; tagline?: string; phone?: string | null }): Promise<ShopDTO> {
  const { community: c, canManage, canToggle } = await load(viewer, slug);
  if (!canManage) throw forbidden("Only this community's owner and admins can change its shop.");
  if (patch.on !== undefined && !canToggle) throw forbidden("Only the community's owner can open or close its shop.");
  if (c.explicit) throw forbidden("Communities with explicit content can't have a shop.");
  const set: Record<string, unknown> = {};
  if (patch.on !== undefined) {
    if (patch.on) {
      const gate = await access(c);
      if (!gate.allowed) throw forbidden("The Shop needs Pro after its free month. Upgrade to Pro to open it again.");
      // the free month counts from the first time it opens
      if (!c.shop?.openedAt) set["shop.openedAt"] = new Date();
    }
    set["shop.on"] = patch.on;
  }
  if (patch.name !== undefined) {
    const name = patch.name.trim();
    if (name.length < 2) throw badRequest("Give the shop a name of at least 2 letters.");
    set["shop.name"] = name.slice(0, 30);
  }
  if (patch.tagline !== undefined) set["shop.tagline"] = patch.tagline.trim().slice(0, 80);
  if (patch.phone !== undefined) {
    const phone = (patch.phone ?? "").replace(/[^\d+]/g, "");
    if (phone && (phone.length < 7 || phone.length > 16)) throw badRequest("That phone number doesn't look right.");
    set["shop.phone"] = phone || null;
  }
  if (!c.shop) {
    // first time: the whole object, so the defaults are there
    await Community.updateOne({ _id: c._id }, { $set: { shop: { on: false, name: "Shop", tagline: "", phone: null, openedAt: null, decor: null, notifiedAt: null } } });
  }
  if (Object.keys(set).length) await Community.updateOne({ _id: c._id }, { $set: set });
  return getShop(viewer, slug);
}

/* ------------------------------- items ------------------------------- */

function cleanItem(input: Partial<ShopItemInput>) {
  const out: Record<string, unknown> = {};
  if (input.name !== undefined) {
    const n = input.name.trim();
    if (n.length < 2) throw badRequest("Give the item a name.");
    out.name = n.slice(0, 60);
  }
  if (input.description !== undefined) out.description = (input.description ?? "").trim().slice(0, 600);
  if (input.category !== undefined) out.category = (input.category ?? "").trim().slice(0, 24);
  if (input.price !== undefined) {
    if (!Number.isFinite(input.price) || input.price < 0) throw badRequest("Add a price (0 for free).");
    out.price = Math.round(input.price);
  }
  if (input.salePrice !== undefined) {
    if (input.salePrice !== null && (!Number.isFinite(input.salePrice) || input.salePrice < 0)) throw badRequest("The sale price doesn't look right.");
    out.salePrice = input.salePrice === null ? null : Math.round(input.salePrice);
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
  if (input.hidden !== undefined) out.hidden = !!input.hidden;
  if (input.kind !== undefined) out.kind = input.kind === "digital" ? "digital" : "physical";
  return out;
}

/** the sale has to be below the price */
function checkSale(price: number, sale: number | null | undefined) {
  if (sale != null && sale >= price) throw badRequest("The sale price has to be lower than the price.");
}

export async function addItem(viewer: IUser, slug: string, input: ShopItemInput): Promise<ShopItemDTO> {
  const { community: c, canManage } = await load(viewer, slug);
  if (!canManage) throw forbidden("Only this community's owner and admins can add items.");
  rateLimit(`shop-add:${sid(viewer._id)}`, 60, 60 * 60 * 1000);
  if ((await ShopItem.countDocuments({ communityId: c._id })) >= SHOP_MAX_ITEMS) throw badRequest(`A shop can have up to ${SHOP_MAX_ITEMS} items.`);
  const clean = cleanItem(input);
  checkSale(clean.price as number, clean.salePrice as number | null | undefined);
  const row = await ShopItem.create({ ...clean, communityId: c._id, createdBy: viewer._id, position: -Date.now() });
  const item = row.toObject() as IShopItem;
  if (!item.hidden) void tellMembers(c, viewer, "new", item);
  return itemDto(item, true);
}

async function ownItem(viewer: IUser, slug: string, id: string) {
  const { community: c, canManage } = await load(viewer, slug);
  if (!canManage) throw forbidden("Only this community's owner and admins can change items.");
  const row = Types.ObjectId.isValid(id) ? await ShopItem.findOne({ _id: id, communityId: c._id }).lean<IShopItem>() : null;
  if (!row) throw notFound("We couldn't find that item.");
  return { row, community: c };
}

const saleOf = (x: Pick<IShopItem, "price" | "salePrice" | "saleEndsAt">) => onSale({ price: x.price, salePrice: x.salePrice, saleEndsAt: iso(x.saleEndsAt) });

export async function updateItem(viewer: IUser, slug: string, id: string, input: Partial<ShopItemInput>): Promise<ShopItemDTO> {
  const { row, community: c } = await ownItem(viewer, slug, id);
  const clean = cleanItem(input);
  const price = (clean.price as number | undefined) ?? row.price;
  const sale = clean.salePrice !== undefined ? (clean.salePrice as number | null) : row.salePrice;
  checkSale(price, sale);
  const next = await ShopItem.findOneAndUpdate({ _id: row._id }, { $set: clean }, { returnDocument: "after" }).lean<IShopItem>();
  // a sale just started on an item people can see: tell the members
  if (next && !next.hidden && !next.soldOut && saleOf(next) && !saleOf(row)) void tellMembers(c, viewer, "sale", next);
  return itemDto(next!, true);
}

export async function removeItem(viewer: IUser, slug: string, id: string) {
  const { row } = await ownItem(viewer, slug, id);
  await ShopItem.deleteOne({ _id: row._id });
  await ShopStat.deleteMany({ itemId: row._id });
  return { removed: true };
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
    const shopName = fresh.shop.name || "Shop";
    const sale = what === "sale" && item.salePrice != null ? `${naira(item.salePrice)} (−${discountPct(item.price, item.salePrice)}%)` : "";
    notify(
      members.map((m) => m.userId),
      {
        title: what === "new" ? `New in ${c.name}'s ${shopName}` : `Sale in ${c.name}'s ${shopName}`,
        body: what === "new" ? `${item.name} · ${naira(item.salePrice != null && item.salePrice < item.price ? item.salePrice : item.price)}` : `${item.name} is now ${sale}`,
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
  const { community: c, canManage } = await load(viewer, slug);
  // the seller looking at their own shop doesn't count
  if (canManage || !Types.ObjectId.isValid(id)) return { ok: true };
  rateLimit(`shop-count:${viewer ? sid(viewer._id) : "anon"}:${id}:${what}`, 20, 60 * 60 * 1000);
  const res = await ShopItem.updateOne({ _id: id, communityId: c._id }, { $inc: { [what === "view" ? "views" : "taps"]: 1 } });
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
  const { community: c, canManage } = await load(viewer, slug);
  if (!canManage) throw forbidden("Only this community's owner and admins can see its shop's numbers.");
  const now = Date.now();
  const days = Array.from({ length: 30 }, (_, i) => dayOf(now - (29 - i) * DAY_MS));
  const [rows, items] = await Promise.all([
    ShopStat.aggregate<{ _id: string; views: number; leads: number }>([{ $match: { communityId: c._id, day: { $gte: days[0] } } }, { $group: { _id: "$day", views: { $sum: "$views" }, leads: { $sum: "$leads" } } }]),
    ShopItem.find({ communityId: c._id }).select("name imageUrl images views taps").sort({ taps: -1, views: -1 }).limit(5).lean<IShopItem[]>(),
  ]);
  const by = new Map(rows.map((r) => [r._id, r]));
  const series = days.map((day) => ({ day, views: by.get(day)?.views ?? 0, leads: by.get(day)?.leads ?? 0 }));
  const sum = (list: typeof series) => list.reduce((a, d) => ({ views: a.views + d.views, leads: a.leads + d.leads }), { views: 0, leads: 0 });
  return {
    days: series,
    last7: sum(series.slice(-7)),
    last30: sum(series),
    top: items.filter((x) => x.views || x.taps).map((x) => ({ id: sid(x._id), name: x.name, imageUrl: x.images?.[0] ?? x.imageUrl ?? null, views: x.views, leads: x.taps })),
  };
}

/* ------------------------------ decorations ------------------------------ */

/** The decorations the owner can put on the Shop button, their prices, and their Hype. */
export async function getDecorShop(viewer: IUser, slug: string): Promise<ShopDecorShopDTO> {
  const { community: c, canToggle } = await load(viewer, slug);
  if (!canToggle) throw forbidden("Only the community's owner can decorate its shop.");
  const [s, me] = await Promise.all([shopSetting(), User.findById(viewer._id).select("giftHype").lean<Pick<IUser, "giftHype">>()]);
  return { offers: decorOffers(s), hypeOn: HYPE_ENABLED, balance: me?.giftHype ?? 0, free: isSiteAdmin(viewer), current: decorOf(c) };
}

/**
 * Put a decoration on the Shop button for 30 days, paid with Hype now (the same one again adds 30 days from when it
 * would end; another one replaces it). `key` null takes it off (nothing is refunded). Site admins pay nothing.
 */
export async function setDecor(viewer: IUser, slug: string, key: string | null): Promise<ShopDecorShopDTO> {
  const { community: c, canToggle } = await load(viewer, slug);
  if (!canToggle) throw forbidden("Only the community's owner can decorate its shop.");
  if (key === null) {
    await Community.updateOne({ _id: c._id }, { $set: { "shop.decor": null } });
    return getDecorShop(viewer, slug);
  }
  if (!isShopDecorKey(key)) throw badRequest("We don't know that decoration.");
  if (!c.shop) throw badRequest("Open your shop first.");
  const free = isSiteAdmin(viewer);
  if (!HYPE_ENABLED && !free) throw badRequest("Shop decorations are coming soon.");
  const offer = decorOffers(await shopSetting()).find((o) => o.key === key);
  if (!offer?.on && !free) throw badRequest("That decoration isn't available right now.");
  rateLimit(`shop-decor:${sid(viewer._id)}`, 20, 60 * 60 * 1000);
  const current = decorOf(c);
  const from = current?.key === key ? +new Date(current.until) : Date.now();
  if (!free) {
    const gifts = await import("./gifts.service");
    const balance = await gifts.moveHype(viewer._id, -offer!.price, "shop", `${shopDecor(key)?.name ?? "Decoration"} on ${c.name}'s shop, ${SHOP_DECOR_DAYS} days`, `shop-decor:${sid(c._id)}:${key}`);
    if (balance === null) {
      const have = (await User.findById(viewer._id).select("giftHype").lean<Pick<IUser, "giftHype">>())?.giftHype ?? 0;
      throw conflict(`You need ${offer!.price - have} more Hype for this.`);
    }
    await gifts.spendFree(viewer._id, offer!.price);
  }
  await Community.updateOne({ _id: c._id }, { $set: { "shop.decor": { key, until: new Date(from + SHOP_DECOR_DAYS * DAY_MS) } } });
  return getDecorShop(viewer, slug);
}
