import "server-only";
import { Types } from "mongoose";
import type { ShopDTO, ShopItemDTO, ShopItemInput } from "@/lib/types";
import { badRequest, forbidden, notFound } from "../http/errors";
import type { ICommunity } from "../models/Community";
import { Community } from "../models/Community";
import { ShopItem, type IShopItem } from "../models/ShopItem";
import { User, type IUser } from "../models/User";
import { isSiteAdmin } from "../policies/hosting";
import { loadBriefs } from "../serializers";
import { sid } from "./helpers";
import { SHOP_TRIAL_DAYS, shopSetting } from "./shop-setting";
import { resolveSpaceFor } from "./spaces.service";
import { planOf } from "./subscriptions.service";

/*
 * A community's Shop (Dec 2026). Its owner turns it on (and may rename it, "Shop" by default); the owner and admins
 * list items. Physical items are bought from the seller directly: buyers message the owner on Klique, or call or
 * WhatsApp the shop's number (Apple and Google don't allow paying for physical goods in the apps, and Klique takes no
 * share). Digital items (unlocked with Hype) are kept in the data for later; nothing buys one yet.
 *
 * Free for every community, unless Admin → Plans switches on "Shop needs Pro": then a community needs its owner on Pro,
 * and each community's first month of shop (from when it was first opened) is free. Checked here, on the server.
 */

const MAX_ITEMS = 60;
const DAY_MS = 86_400_000;

const itemDto = (x: IShopItem, staff: boolean): ShopItemDTO => ({
  id: sid(x._id),
  kind: x.kind,
  name: x.name,
  description: x.description,
  price: x.price,
  imageUrl: x.imageUrl ?? null,
  hidden: x.hidden,
  views: staff ? x.views : null,
  taps: staff ? x.taps : null,
});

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

/** For the community page's Shop button: its name while it's on and allowed, else null. */
export async function shopBadge(c: ICommunity): Promise<{ name: string } | null> {
  if (!c.shop?.on) return null;
  if (!(await access(c)).allowed) return null;
  return { name: c.shop.name || "Shop" };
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
    phone: c.shop?.phone ?? null,
    seller: briefs.get(sid(c.ownerId)) ?? null,
    items: rows.map((x) => itemDto(x, canManage)),
    canManage,
    canToggle,
    allowed: gate.allowed,
    trialEndsAt: gate.trialEndsAt?.toISOString() ?? null,
    needsPro: gate.needsPro,
  };
}

/** The Shop's settings: on/off (the owner only), its name and number (owner and admins). */
export async function updateShop(viewer: IUser, slug: string, patch: { on?: boolean; name?: string; phone?: string | null }): Promise<ShopDTO> {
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
  if (patch.phone !== undefined) {
    const phone = (patch.phone ?? "").replace(/[^\d+]/g, "");
    if (phone && (phone.length < 7 || phone.length > 16)) throw badRequest("That phone number doesn't look right.");
    set["shop.phone"] = phone || null;
  }
  if (!c.shop) {
    // first time: the whole object, so the defaults are there
    await Community.updateOne({ _id: c._id }, { $set: { shop: { on: false, name: "Shop", phone: null, openedAt: null } } });
  }
  if (Object.keys(set).length) await Community.updateOne({ _id: c._id }, { $set: set });
  return getShop(viewer, slug);
}

function cleanItem(input: Partial<ShopItemInput>) {
  const out: Record<string, unknown> = {};
  if (input.name !== undefined) {
    const n = input.name.trim();
    if (n.length < 2) throw badRequest("Give the item a name.");
    out.name = n.slice(0, 60);
  }
  if (input.description !== undefined) out.description = (input.description ?? "").trim().slice(0, 600);
  if (input.price !== undefined) {
    if (!Number.isFinite(input.price) || input.price < 0) throw badRequest("Add a price (0 for free).");
    out.price = Math.round(input.price);
  }
  if (input.imageUrl !== undefined) out.imageUrl = input.imageUrl || null;
  if (input.hidden !== undefined) out.hidden = !!input.hidden;
  // digital items (Hype) come later: only physical ones for now
  if (input.kind !== undefined && input.kind !== "physical") throw badRequest("Only physical items for now.");
  return out;
}

export async function addItem(viewer: IUser, slug: string, input: ShopItemInput): Promise<ShopItemDTO> {
  const { community: c, canManage } = await load(viewer, slug);
  if (!canManage) throw forbidden("Only this community's owner and admins can add items.");
  if ((await ShopItem.countDocuments({ communityId: c._id })) >= MAX_ITEMS) throw badRequest(`A shop can have up to ${MAX_ITEMS} items.`);
  const row = await ShopItem.create({ ...cleanItem(input), kind: "physical", communityId: c._id, createdBy: viewer._id, position: -Date.now() });
  return itemDto(row.toObject() as IShopItem, true);
}

async function ownItem(viewer: IUser, slug: string, id: string) {
  const { community: c, canManage } = await load(viewer, slug);
  if (!canManage) throw forbidden("Only this community's owner and admins can change items.");
  const row = Types.ObjectId.isValid(id) ? await ShopItem.findOne({ _id: id, communityId: c._id }).lean<IShopItem>() : null;
  if (!row) throw notFound("We couldn't find that item.");
  return row;
}

export async function updateItem(viewer: IUser, slug: string, id: string, input: Partial<ShopItemInput>): Promise<ShopItemDTO> {
  const row = await ownItem(viewer, slug, id);
  const next = await ShopItem.findOneAndUpdate({ _id: row._id }, { $set: cleanItem(input) }, { returnDocument: "after" }).lean<IShopItem>();
  return itemDto(next!, true);
}

export async function removeItem(viewer: IUser, slug: string, id: string) {
  const row = await ownItem(viewer, slug, id);
  await ShopItem.deleteOne({ _id: row._id });
  return { removed: true };
}

/** Counted for the seller's dashboard: an item opened ("view"), or Message / Call tapped ("tap"). */
export async function countItem(viewer: IUser | null, slug: string, id: string, what: "view" | "tap") {
  const { community: c } = await load(viewer, slug);
  if (!Types.ObjectId.isValid(id)) return { ok: true };
  await ShopItem.updateOne({ _id: id, communityId: c._id }, { $inc: { [what === "view" ? "views" : "taps"]: 1 } });
  return { ok: true };
}
