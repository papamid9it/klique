import "server-only";
import { Types } from "mongoose";
import type { z } from "zod";
import { MAX_CAUSES, feeOf, type MoneyConfig } from "@/lib/money";
import type { CauseDTO, CausesDTO, CauseSupporterDTO } from "@/lib/types";
import { ApiError, badRequest, conflict, forbidden, notFound } from "../http/errors";
import { rateLimitShared } from "../http/rate-limit";
import type { ICommunity } from "../models/Community";
import { Membership } from "../models/Membership";
import { DonationButton, Payment, type IDonationButton, type IPayment } from "../models/Money";
import { User, type IUser } from "../models/User";
import { isSiteAdmin } from "../policies/hosting";
import { standingOf } from "../policies/standing";
import type { causeGiveSchema, causeSchema } from "../validators/schemas";
import { moveHype } from "./hype.service";
import { sid } from "./helpers";
import { isKlique } from "./klique.service";
import { getMoneyConfig } from "./money.service";
import { GHOST, loadBriefs } from "../serializers";
import { notify } from "./push.service";
import { resolveSpaceFor } from "./spaces.service";

/**
 * Causes: what a community raises Hype for (they replaced donation buttons, and live in the same collection, so the
 * money joins the community's balance and payouts as donations did). Up to 3 at once, one of them the main one,
 * shown under the community's name. Anyone who can see the community gives any whole amount of Hype (up to 100,000 at
 * once); it's a gift: never refunded. Klique keeps its share (Admin → Money), fixed when it's given, and the rest is
 * the community's, in naira at the rate set there. Causes open once a community is big and old enough (also Admin).
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const naira = (n: number) => `₦${n.toLocaleString("en-NG")}`;

/** `staff`: the community's owner and admins (or a site admin): only they see how many gave. */
export const causeDto = (b: IDonationButton, staff = false): CauseDTO => ({
  id: sid(b._id),
  label: b.label || b.title,
  verb: b.verb || "Give",
  title: b.title,
  description: b.description,
  imageUrl: b.imageUrl ?? null,
  goalHype: b.goalHype ?? null,
  raisedHype: b.raisedHype ?? 0,
  supporters: staff ? b.donors : null,
  main: !!b.main,
});

/** Big and old enough for causes (site admins and Klique HQ aside). */
const unlockedFor = (c: Pick<ICommunity, "memberCount" | "createdAt">, cfg: MoneyConfig) => (c.memberCount ?? 0) >= cfg.causeMinMembers && Date.now() - +c.createdAt >= cfg.causeMinDays * DAY_MS;

/** Not here: explicit communities have no causes (app stores and payment companies don't allow money for them). */
const noCauses = (c: ICommunity) => !!c.explicit;
/** Klique HQ's causes support Klique itself: all of what's given is Klique's (no split, no payout). */
const toKlique = (c: ICommunity) => isKlique(c);

/** The running causes, main first (an older community with none marked main: its first). */
async function running(communityId: Types.ObjectId): Promise<IDonationButton[]> {
  const rows = await DonationButton.find({ communityId, active: true }).sort({ main: -1, position: 1, createdAt: 1 }).lean<IDonationButton[]>();
  if (rows.length && !rows.some((r) => r.main)) rows[0] = { ...rows[0], main: true };
  return rows;
}

/** The main cause and how many there are, for the community page (one query; none for groups and Klique HQ). */
export async function mainCauseOf(community: ICommunity, staff = false): Promise<{ mainCause: CauseDTO | null; causeCount: number }> {
  if (noCauses(community)) return { mainCause: null, causeCount: 0 };
  const rows = await running(community._id);
  return { mainCause: rows[0] ? causeDto(rows[0], staff) : null, causeCount: rows.length };
}

export async function listCauses(viewer: IUser | null, slug: string): Promise<CausesDTO> {
  const { space, access } = await resolveSpaceFor(viewer, slug);
  const cfg = await getMoneyConfig();
  const manage = !!viewer && (access.canManage || isSiteAdmin(viewer)) && !noCauses(space.community);
  const base = { canManage: manage, unlocked: !noCauses(space.community) && (toKlique(space.community) || unlockedFor(space.community, cfg) || (!!viewer && isSiteAdmin(viewer))), unlock: { members: cfg.causeMinMembers, days: cfg.causeMinDays }, feePercent: toKlique(space.community) ? 100 : cfg.causeFeePercent, max: MAX_CAUSES, toKlique: toKlique(space.community) };
  const balance = viewer ? ((await User.findById(viewer._id).select("giftHype").lean<Pick<IUser, "giftHype">>())?.giftHype ?? 0) : null;
  if (space.sub || !access.canView || noCauses(space.community)) return { ...base, items: [], balance };
  return { ...base, items: (await running(space.community._id)).map((b) => causeDto(b, manage)), balance };
}

async function managed(viewer: IUser, slug: string) {
  const { space, access } = await resolveSpaceFor(viewer, slug);
  if (space.sub) throw notFound("Causes live in the community, not in a group.");
  if (!access.canManage && !isSiteAdmin(viewer)) throw forbidden("Only this community's owner and admins can do that.");
  if (space.community.explicit) throw forbidden("Communities with explicit content can't have causes.");
  return space.community;
}

export async function saveCause(viewer: IUser, slug: string, input: z.infer<typeof causeSchema>, id?: string): Promise<CauseDTO> {
  const community = await managed(viewer, slug);
  const cfg = await getMoneyConfig();
  if (!id && !toKlique(community) && !unlockedFor(community, cfg) && !isSiteAdmin(viewer)) throw forbidden(`Causes open once your community has ${cfg.causeMinMembers.toLocaleString("en-NG")} members and is ${cfg.causeMinDays} days old.`);
  const set = { label: input.label, ...(input.verb ? { verb: input.verb[0].toUpperCase() + input.verb.slice(1).toLowerCase() } : {}), title: input.title, description: input.description ?? "", ...(input.imageUrl !== undefined ? { imageUrl: input.imageUrl } : {}), goalHype: input.goalHype ?? null, active: true };
  let row: IDonationButton | null;
  if (id) {
    row = Types.ObjectId.isValid(id) ? await DonationButton.findOneAndUpdate({ _id: id, communityId: community._id, active: true }, { $set: set }, { returnDocument: "after" }).lean<IDonationButton>() : null;
    if (!row) throw notFound("We couldn't find that cause.");
  } else {
    const count = await DonationButton.countDocuments({ communityId: community._id, active: true });
    if (count >= MAX_CAUSES) throw badRequest(`A community can have up to ${MAX_CAUSES} causes. End one first.`);
    row = (await DonationButton.create({ ...set, communityId: community._id, position: Date.now() })).toObject() as IDonationButton;
  }
  // a goal set at or below what's already raised counts as reached, quietly (nobody reached it by giving); a higher one
  // is a fresh goal, announced when gifts reach it (goalReached)
  if (row.goalHype && (row.raisedHype ?? 0) >= row.goalHype && row.goalReachedFor !== row.goalHype) await DonationButton.updateOne({ _id: row._id }, { $set: { goalReachedFor: row.goalHype } });
  // one main cause: this one when asked (or when it's the only one), the others no longer
  const only = (await DonationButton.countDocuments({ communityId: community._id, active: true })) === 1;
  if (input.main || only) {
    await DonationButton.updateMany({ communityId: community._id, _id: { $ne: row._id } }, { $set: { main: false } });
    await DonationButton.updateOne({ _id: row._id }, { $set: { main: true } });
    row = { ...row, main: true };
  } else if (input.main === false && row.main) {
    await DonationButton.updateOne({ _id: row._id }, { $set: { main: false } });
    row = { ...row, main: false };
  }
  return causeDto(row, true);
}

/** Ending a cause that's been given to only hides it, so what was given stays on the record. */
export async function endCause(viewer: IUser, slug: string, id: string) {
  const community = await managed(viewer, slug);
  const b = Types.ObjectId.isValid(id) ? await DonationButton.findOne({ _id: id, communityId: community._id }).lean<IDonationButton>() : null;
  if (!b) throw notFound("We couldn't find that cause.");
  if (await Payment.exists({ buttonId: b._id })) await DonationButton.updateOne({ _id: b._id }, { $set: { active: false, main: false } });
  else await DonationButton.deleteOne({ _id: b._id });
  return { ended: true };
}

/**
 * Give Hype to a cause. The gift is written first under the giver's one-off key (the same give twice is one gift),
 * then the Hype leaves their balance; if they haven't enough, the gift is removed again and they're told (402, code
 * not_enough_hype: the apps offer Hype packs).
 */
export async function giveToCause(viewer: IUser, slug: string, id: string, input: z.infer<typeof causeGiveSchema>): Promise<{ balance: number; cause: CauseDTO }> {
  const { space, access } = await resolveSpaceFor(viewer, slug);
  if (space.sub || !access.canView || noCauses(space.community)) throw notFound("We couldn't find that cause.");
  const community = space.community;
  if (access.role === "owner") throw badRequest("You can't contribute to your own community's cause.");
  if (access.banned) throw forbidden("You can't contribute to this community's causes.");
  // restricted or suspended by Klique: causes are paused
  if (standingOf(community)) throw forbidden(`${community.name}'s causes are paused by Klique for now.`);
  const cause = Types.ObjectId.isValid(id) ? await DonationButton.findOne({ _id: id, communityId: community._id, active: true }).lean<IDonationButton>() : null;
  if (!cause) throw notFound("That cause has ended.");
  const reference = `kcs_${sid(viewer._id)}_${input.clientKey}`.slice(0, 120);
  const done = await Payment.findOne({ reference }).lean<IPayment>();
  const balanceNow = async () => (await User.findById(viewer._id).select("giftHype").lean<Pick<IUser, "giftHype">>())?.giftHype ?? 0;
  const staff = access.canManage || isSiteAdmin(viewer);
  // one left behind by a try that stopped half way (a minute or more old): finished if its Hype was taken, else cleared
  if (done?.status === "pending" && (await recoverCauseGift(done)) === "paid") return { balance: await balanceNow(), cause: causeDto((await DonationButton.findById(cause._id).lean<IDonationButton>()) ?? cause, staff) };
  if (done?.status === "paid") return { balance: await balanceNow(), cause: causeDto((await DonationButton.findById(cause._id).lean<IDonationButton>()) ?? cause, staff) };
  await rateLimitShared(`cause-give:${sid(viewer._id)}`, 60, 60 * 60 * 1000);

  const cfg = await getMoneyConfig();
  const amount = Math.max(1, Math.round(input.hype * cfg.causeNairaPerHype));
  // Klique HQ's causes support Klique itself: all of it is Klique's, so nothing builds up to pay out
  const feePercent = toKlique(community) ? 100 : cfg.causeFeePercent;
  const fee = Math.min(amount, feeOf(amount, feePercent));
  let row: IPayment;
  try {
    row = (
      await Payment.create({ kind: "donation", communityId: community._id, buttonId: cause._id, userId: viewer._id, amount, feePercent, fee, net: amount - fee, hype: input.hype, message: input.anonymous ? "anonymous" : "", reference, status: "pending" })
    ).toObject() as IPayment;
  } catch (e) {
    if ((e as { code?: number })?.code === 11000) throw conflict("That contribution is already on its way.");
    throw e;
  }
  const balance = await moveHype(viewer._id, -input.hype, "cause", `Contribution to ${cause.label || cause.title}`, `cause:${sid(row._id)}`);
  if (balance === null) {
    await Payment.deleteOne({ _id: row._id, status: "pending" });
    throw new ApiError(402, `You need ${input.hype.toLocaleString("en-NG")} Hype for that.`, { code: "not_enough_hype" });
  }
  // paid partly or wholly with free Hype (a test purchase, Hype Klique gave): only the paid part is the community's
  const free = await (await import("./hype.service")).spendFree(viewer._id, input.hype);
  const net = free > 0 ? Math.floor(((amount - fee) * (input.hype - free)) / input.hype) : amount - fee;
  await finishCauseGift(row, net);
  const after = await DonationButton.findById(cause._id).lean<IDonationButton>();

  // the people who run it hear about it, bundled; the giver gets a thank-you
  const who = input.anonymous ? "Someone" : viewer.displayName;
  const runners = await Membership.find({ communityId: community._id, subcommunityId: null, status: "active", role: { $in: ["owner", "admin"] } }).select("userId").lean<{ userId: Types.ObjectId }[]>();
  notify(
    runners.map((m) => m.userId),
    { title: `${who} contributed ${input.hype.toLocaleString("en-NG")} Hype to ${cause.title}`, body: toKlique(community) ? "Thank you from the Klique Team." : `${naira(net)} for ${community.name}, after Klique's share.`, data: { href: `/communities/${community.slug}?view=dashboard&d=money` } },
    { ...(input.anonymous ? {} : { actorId: viewer._id }), category: "admin", groupKey: `cause:${sid(cause._id)}`, many: (n) => `${n} contributions to ${cause.title}`, ref: `money:${sid(community._id)}`, pushOnce: true, rebuzzAfter: 60 * 60 },
  );
  notify([viewer._id], { title: `Thank you for supporting ${community.name}`, body: `${input.hype.toLocaleString("en-NG")} Hype to ${cause.title}.`, data: { href: `/communities/${community.slug}` } }, { category: "community", ref: `receipt:${reference}` });
  return { balance, cause: causeDto(after ?? cause, staff) };
}

/**
 * A gift whose Hype was taken: marked paid and added to its cause, once (only the call that moves it from "pending"
 * to "paid" adds it, so two at the same moment, or a retry after a crash, count it once).
 */
async function finishCauseGift(row: IPayment, net: number): Promise<boolean> {
  const done = await Payment.updateOne({ _id: row._id, status: "pending" }, { $set: { status: "paid", paidAt: new Date(), net } });
  if (!done.modifiedCount) return false;
  const first = !(await Payment.exists({ buttonId: row.buttonId, userId: row.userId, status: "paid", _id: { $ne: row._id } }));
  await DonationButton.updateOne({ _id: row.buttonId }, { $inc: { raisedHype: row.hype ?? 0, raised: row.amount, ...(first ? { donors: 1 } : {}) } });
  if (row.buttonId) await goalReached(row.buttonId).catch((e) => console.warn("[cause goal]", (e as Error)?.message));
  return true;
}

/**
 * A cause reaching its goal (Dec 2026): its owner and admins hear, and so does everyone who gave (anonymous givers too:
 * anonymous is what others see, not whether you hear back). Nobody else in the community. Once per goal: claimed in the
 * cause itself (goalReachedFor), so gifts after it, or two at the same moment, never announce it twice; a goal raised
 * later is a fresh one to reach. One big gift passing it is the same as many small ones.
 */
async function goalReached(buttonId: Types.ObjectId) {
  const b = await DonationButton.findById(buttonId).lean<IDonationButton>();
  const goal = b?.goalHype ?? 0;
  // an ended cause (a gift finished late) isn't announced
  if (!b || !b.active || !goal || (b.raisedHype ?? 0) < goal || b.goalReachedFor === goal) return;
  const claimed = await DonationButton.updateOne({ _id: b._id, active: true, goalHype: goal, goalReachedFor: { $ne: goal } }, { $set: { goalReachedFor: goal } });
  if (!claimed.modifiedCount) return;
  const { Community } = await import("../models/Community");
  const community = await Community.findById(b.communityId).select("slug name").lean<Pick<ICommunity, "_id" | "slug" | "name">>();
  if (!community) return;
  const raised = (b.raisedHype ?? 0).toLocaleString("en-NG");
  const people = b.donors ?? 0;
  const href = `/communities/${community.slug}`;
  const runners = (await Membership.find({ communityId: community._id, subcommunityId: null, status: "active", role: { $in: ["owner", "admin"] } }).select("userId").lean<{ userId: Types.ObjectId }[]>()).map((m) => m.userId);
  notify(runners, { title: `${b.title} reached its goal 🎉`, body: `${raised} Hype from ${people === 1 ? "1 person" : `${people.toLocaleString("en-NG")} people`}. You can raise the goal or end the cause.`, data: { href: `${href}?view=dashboard&d=money` } }, { category: "admin", ref: `money:${sid(community._id)}` });
  const staff = new Set(runners.map(sid));
  const givers = ((await Payment.distinct("userId", { buttonId: b._id, status: "paid" })) as Types.ObjectId[]).filter((u) => u && !staff.has(sid(u)));
  if (givers.length) notify(givers, { title: `${b.title} reached its goal`, body: `You helped ${community.name} raise ${raised} Hype. Thank you.`, data: { href } }, { category: "community", ref: `community:${sid(community._id)}` });
}

/** a gift still going through isn't touched for this long */
const STUCK_MS = 60_000;

/**
 * A gift left "pending" by a try that stopped half way: if its Hype was taken (the history has it), it's finished now;
 * if not, it's cleared (nothing was taken). Safe to run twice, and beside the gift's own request.
 */
export async function recoverCauseGift(row: IPayment): Promise<"paid" | "cleared" | "busy"> {
  if (row.status === "paid") return "paid";
  if (Date.now() - +row.createdAt < STUCK_MS) return "busy";
  const { HypeEntry } = await import("../models/Hype");
  if (await HypeEntry.exists({ userId: row.userId, ref: `cause:${sid(row._id)}` })) {
    // whether free Hype paid part of it can't be told any more: counted as it was worked out when it was given
    await finishCauseGift(row, row.net);
    return "paid";
  }
  const gone = await Payment.deleteOne({ _id: row._id, status: "pending" });
  // finished meanwhile by another call
  return gone.deletedCount ? "cleared" : "paid";
}

/** Daily (cron): gifts to causes left half way are finished or cleared. */
export async function recoverCauseGifts(): Promise<{ checked: number; finished: number }> {
  const rows = await Payment.find({ kind: "donation", status: "pending", createdAt: { $lte: new Date(Date.now() - 10 * 60_000) } }).limit(200).lean<IPayment[]>();
  let finished = 0;
  for (const r of rows) if ((await recoverCauseGift(r).catch(() => "busy")) === "paid") finished++;
  return { checked: rows.length, finished };
}

const SUPPORTERS_PAGE = 30;

/**
 * Who gave to a cause, newest first, 30 at a time (`after`: the last one shown): for the community's owner and admins
 * only. Someone who gave anonymously shows as "Someone".
 */
export async function causeSupporters(viewer: IUser, slug: string, id: string, after?: string | null): Promise<{ items: CauseSupporterDTO[]; nextCursor: string | null; total: number }> {
  const community = await managed(viewer, slug);
  const cause = Types.ObjectId.isValid(id) ? await DonationButton.findOne({ _id: id, communityId: community._id }).lean<IDonationButton>() : null;
  if (!cause) throw notFound("We couldn't find that cause.");
  const rows = await Payment.find({ buttonId: cause._id, status: "paid", ...(after && Types.ObjectId.isValid(after) ? { _id: { $lt: new Types.ObjectId(after) } } : {}) }).sort({ _id: -1 }).limit(SUPPORTERS_PAGE + 1).lean<IPayment[]>();
  const page = rows.slice(0, SUPPORTERS_PAGE);
  const named = page.filter((p) => p.message !== "anonymous");
  const people = await loadBriefs(named.map((p) => p.userId));
  // Klique's admins can refund a gift here (Dec 2026, Jonah: for mistakes and fraud), and so can the community's owner
  // (its own causes, the owner refund: within 30 days, not paid out yet), never its other admins
  const owner = sid(community.ownerId) === sid(viewer._id);
  const admin = !owner && isSiteAdmin(viewer);
  const states = owner ? await (await import("./admin-refunds.service")).refundStates(community._id, page) : null;
  return {
    items: page.map((p) => {
      const anonymous = p.message === "anonymous";
      return { id: sid(p._id), user: anonymous ? null : (people.get(sid(p.userId)) ?? GHOST), anonymous, hype: p.hype ?? 0, at: (p.paidAt ?? p.createdAt).toISOString(), ...(admin && (p.hype ?? 0) > 0 ? { canRefund: true } : {}), ...(states?.get(sid(p._id)) ? { refund: states.get(sid(p._id)) } : {}) };
    }),
    nextCursor: rows.length > SUPPORTERS_PAGE ? sid(page[page.length - 1]._id) : null,
    total: cause.donors,
  };
}

/* ------------------------------ complaints ------------------------------ */

export const GIFT_COMPLAINT_REASONS = [
  { id: "mistake", label: "I contributed by mistake, or the wrong amount" },
  { id: "not_me", label: "I didn't make this contribution" },
  { id: "misleading", label: "The cause isn't what it said" },
  { id: "other", label: "Something else" },
] as const;

/**
 * A giver's "Problem with this gift?" (Dec 2026): a report on the gift itself, into Admin → Reports with the rest, the
 * same way a shop purchase complaint goes; Klique can refund it there (admin-refunds refundCauseGift). The owner isn't
 * told who complained.
 */
export async function complainAboutGift(viewer: IUser, giftId: string, input: { reason: string; details?: string }) {
  const g = Types.ObjectId.isValid(giftId) ? await Payment.findOne({ _id: giftId, userId: viewer._id, kind: "donation" }).lean<IPayment>() : null;
  if (!g) throw notFound("We couldn't find that contribution.");
  if (g.status === "refunded" || g.refundedAt) throw conflict("This contribution was already refunded.");
  if (!GIFT_COMPLAINT_REASONS.some((r) => r.id === input.reason)) throw badRequest("Pick what went wrong.");
  await rateLimitShared(`gift-complaint:${sid(viewer._id)}`, 5, 24 * 60 * 60 * 1000);
  const { Report } = await import("../models/Safety");
  if (await Report.exists({ reporterId: viewer._id, targetType: "causeGift", targetId: g._id, status: { $in: ["open", "reviewing"] } })) throw conflict("You've already told us about this one. We'll let you know what happens.");
  await Report.create({ reporterId: viewer._id, targetType: "causeGift", targetId: g._id, communityId: g.communityId, reason: input.reason, details: (input.details ?? "").slice(0, 1000), priority: 0 });
  notify([viewer._id], { title: "We got your complaint", body: "Klique will look at your contribution and tell you what happens.", data: { href: "/settings?tab=hype" } }, { category: "points", ref: `complaint:${sid(g._id)}` });
  return { received: true };
}

/** tell a giver how their complaint about a gift is going (each step) */
export async function tellGiftComplainers(giftId: Types.ObjectId, title: string, body: string) {
  const { Report } = await import("../models/Safety");
  const rows = await Report.find({ targetType: "causeGift", targetId: giftId }).select("reporterId").lean<{ reporterId: Types.ObjectId }[]>();
  if (rows.length) notify([...new Set(rows.map((r) => sid(r.reporterId)))], { title, body, data: { href: "/settings?tab=hype" } }, { category: "points", ref: `complaint:${sid(giftId)}` });
}
