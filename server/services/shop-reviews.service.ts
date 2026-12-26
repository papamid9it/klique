import "server-only";
import { Types } from "mongoose";
import { SHOP_REPLY_MAX, SHOP_REVIEW_MAX, SHOP_REVIEWS_PAGE } from "@/lib/shop";
import type { ShopReviewDTO, ShopReviewsDTO } from "@/lib/types";
import { badRequest, forbidden, notFound } from "../http/errors";
import { limitShared } from "../http/rate-limit";
import { ShopItem, ShopPurchase, ShopReview, type IShopItem, type IShopReview } from "../models/ShopItem";
import type { IUser } from "../models/User";
import { loadBriefs } from "../serializers";
import { sid } from "./helpers";
import { notify } from "./push.service";
import { loadShop } from "./shop.service";

/*
 * Reviews of shop items (Dec 2026). 1–5 stars and a few words, one per person per item (writing again changes it).
 * Who may review: someone who unlocked a digital item, or messaged the seller about a physical one (the shop's
 * "Message to buy" leaves a record on the message), never the shop's owner or admins. The seller replies once and can
 * report a review to Klique (the usual report flow, "shopReview"), but can't delete it.
 */

const iso = (d: Date | null | undefined) => (d ? new Date(d).toISOString() : null);
const round1 = (n: number) => Math.round(n * 10) / 10;

/** Each item's average stars and how many reviews (for the shop's cards). */
export async function ratingsFor(communityId: Types.ObjectId): Promise<Map<string, { avg: number; count: number }>> {
  const rows = await ShopReview.aggregate<{ _id: Types.ObjectId; avg: number; count: number }>([
    { $match: { communityId } },
    { $group: { _id: "$itemId", avg: { $avg: "$stars" }, count: { $sum: 1 } } },
  ]);
  return new Map(rows.map((r) => [sid(r._id), { avg: round1(r.avg), count: r.count }]));
}

/** The whole shop's rating, from its items' ones. */
export function shopRating(byItem: Map<string, { avg: number; count: number }>): { avg: number; count: number } | null {
  let sum = 0;
  let count = 0;
  for (const r of byItem.values()) {
    sum += r.avg * r.count;
    count += r.count;
  }
  return count ? { avg: round1(sum / count), count } : null;
}

async function findItem(communityId: Types.ObjectId, id: string, staff: boolean) {
  const row = Types.ObjectId.isValid(id) ? await ShopItem.findOne({ _id: id, communityId, ...(staff ? {} : { hidden: false }) }).lean<IShopItem>() : null;
  if (!row) throw notFound("We couldn't find that item.");
  return row;
}

/** How the viewer came to have it ("unlocked", or "ordered": the shop sent it), or why they can't review it. */
async function standing(viewer: IUser | null, item: IShopItem, staff: boolean): Promise<{ via: "unlocked" | "asked" | "ordered" | null; whyNot: string | null }> {
  if (!viewer) return { via: null, whyNot: "Sign in to write a review." };
  if (staff) return { via: null, whyNot: "You can't review your own shop." };
  if (item.kind === "digital") {
    return (await ShopPurchase.exists({ itemId: item._id, userId: viewer._id })) ? { via: "unlocked", whyNot: null } : { via: null, whyNot: "Only people who unlocked this can review it." };
  }
  // a physical product (Dec 2026): only someone the shop made an order for, once it's been sent (or is done), so a
  // shop can't open an order to make up a review. Asking about it ("Message to buy") no longer counts
  const { ShopOrder } = await import("../models/ShopOrder");
  return (await ShopOrder.exists({ buyerId: viewer._id, communityId: item.communityId, "lines.itemId": item._id, stage: { $in: ["sent", "done"] } })) ? { via: "ordered", whyNot: null } : { via: null, whyNot: "Only people the shop has sent this to can review it." };
}

const toDto = (r: IShopReview, by: Map<string, import("@/lib/types").UserBrief>, viewer: IUser | null, via: "unlocked" | "asked" | "ordered"): ShopReviewDTO => ({
  id: sid(r._id),
  stars: r.stars,
  body: r.body,
  by: by.get(sid(r.userId)) ?? null,
  via,
  reply: r.reply ?? null,
  repliedAt: iso(r.repliedAt),
  createdAt: r.createdAt.toISOString(),
  editedAt: +r.updatedAt - +r.createdAt > 60_000 ? r.updatedAt.toISOString() : null,
  mine: !!viewer && sid(r.userId) === sid(viewer._id),
});

/** An item's reviews: the summary and bars, then a page, newest first (`stars`: only those). */
export async function itemReviews(viewer: IUser | null, slug: string, id: string, q: { before?: string; stars?: number }): Promise<ShopReviewsDTO> {
  const { community: c, canManage } = await loadShop(viewer, slug);
  const item = await findItem(c._id, id, canManage);
  const via = item.kind === "digital" ? "unlocked" : "asked";
  const match: Record<string, unknown> = { itemId: item._id };
  if (q.stars && q.stars >= 1 && q.stars <= 5) match.stars = Math.round(q.stars);
  if (q.before && Types.ObjectId.isValid(q.before)) match._id = { $lt: new Types.ObjectId(q.before) };
  const [rows, counts, mineRow, stand] = await Promise.all([
    ShopReview.find(match).sort({ _id: -1 }).limit(SHOP_REVIEWS_PAGE + 1).lean<IShopReview[]>(),
    ShopReview.aggregate<{ _id: number; n: number }>([{ $match: { itemId: item._id } }, { $group: { _id: "$stars", n: { $sum: 1 } } }]),
    viewer ? ShopReview.findOne({ itemId: item._id, userId: viewer._id }).lean<IShopReview>() : Promise.resolve(null),
    standing(viewer, item, canManage),
  ]);
  const page = rows.slice(0, SHOP_REVIEWS_PAGE);
  const briefs = await loadBriefs([...page.map((r) => r.userId), ...(mineRow ? [mineRow.userId] : [])]);
  const bars: [number, number, number, number, number] = [0, 0, 0, 0, 0];
  let sum = 0;
  for (const k of counts) if (k._id >= 1 && k._id <= 5) {
    bars[k._id - 1] = k.n;
    sum += k._id * k.n;
  }
  const count = bars.reduce((a, b) => a + b, 0);
  return {
    avg: count ? round1(sum / count) : 0,
    count,
    bars,
    items: page.map((r) => toDto(r, briefs, viewer, via)),
    next: rows.length > SHOP_REVIEWS_PAGE ? sid(page[page.length - 1]._id) : null,
    mine: mineRow ? toDto(mineRow, briefs, viewer, via) : null,
    canReview: !!stand.via,
    whyNot: stand.whyNot,
    canReply: canManage,
    // who replies: the community behind the shop (its picture and name on a reply, Dec 2026)
    seller: { name: c.name, image: c.coverImage ?? null },
    kind: item.kind,
  };
}

/** Write (or change) your review: 1–5 stars and words. */
export async function writeReview(viewer: IUser, slug: string, id: string, input: { stars: number; body?: string }): Promise<ShopReviewDTO> {
  const { community: c, canManage } = await loadShop(viewer, slug);
  const item = await findItem(c._id, id, false);
  const stand = await standing(viewer, item, canManage);
  if (!stand.via) throw forbidden(stand.whyNot ?? "You can't review this item.");
  const stars = Math.round(Number(input.stars));
  if (!(stars >= 1 && stars <= 5)) throw badRequest("Pick 1 to 5 stars.");
  const body = (input.body ?? "").trim().slice(0, SHOP_REVIEW_MAX);
  await limitShared(`shop-review:${sid(viewer._id)}`, 20, 60 * 60 * 1000, "You've written a lot of reviews in the last hour. Try again later.");
  const before = await ShopReview.findOne({ itemId: item._id, userId: viewer._id }).select("_id").lean();
  const row = await ShopReview.findOneAndUpdate(
    { itemId: item._id, userId: viewer._id },
    { $set: { stars, body }, $setOnInsert: { communityId: c._id, reply: null, repliedAt: null } },
    { upsert: true, returnDocument: "after" },
  ).lean<IShopReview>();
  if (!before) {
    // the shop's owner and admins hear about a new review, bundled per shop until they look
    const { shopStaffOf } = await import("./shop.service");
    const shopName = "Shop";
    notify(
      (await shopStaffOf(c)).filter((u) => sid(u) !== sid(viewer._id)),
      { title: `New review: ${"★".repeat(stars)}`, body: `${viewer.displayName} on ${item.name}${body ? `: ${body.slice(0, 80)}` : ""}`, data: { href: `/communities/${c.slug}?view=shop&item=${sid(item._id)}` } },
      { actorId: viewer._id, category: "admin", groupKey: `shop-reviews:${sid(c._id)}`, many: (n) => `${n} new reviews in ${c.name}'s ${shopName}`, ref: `shop:${sid(c._id)}`, pushOnce: true },
    );
  }
  return toDto(row!, await loadBriefs([viewer._id]), viewer, stand.via);
}

/** Take your review down. */
export async function deleteReview(viewer: IUser, slug: string, id: string) {
  const { community: c } = await loadShop(viewer, slug);
  if (!Types.ObjectId.isValid(id)) throw notFound("We couldn't find that item.");
  await ShopReview.deleteOne({ communityId: c._id, itemId: new Types.ObjectId(id), userId: viewer._id });
  return { deleted: true };
}

/** The seller answers a review: one reply, which they can change (owner and admins; Dec 2026: Edit reply). */
export async function replyToReview(viewer: IUser, slug: string, reviewId: string, text: string): Promise<{ reply: string; repliedAt: string }> {
  const { community: c, canManage } = await loadShop(viewer, slug);
  if (!canManage) throw forbidden("Only this shop's owner and admins can reply to reviews.");
  const reply = text.trim().slice(0, SHOP_REPLY_MAX);
  if (!reply) throw badRequest("Write a reply first.");
  if (!Types.ObjectId.isValid(reviewId)) throw notFound("That review is gone.");
  const now = new Date();
  const res = await ShopReview.updateOne({ _id: reviewId, communityId: c._id }, { $set: { reply, repliedAt: now } });
  if (!res.matchedCount) throw notFound("That review is gone.");
  return { reply, repliedAt: now.toISOString() };
}
