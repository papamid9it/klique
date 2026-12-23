import "server-only";
import { chargeFor, getFx, getNairaPerUsd, paidInFull } from "./fx.service";
import { hypeUsd } from "@/lib/fx";
import { publish, rtChannel } from "./realtime";
import { randomBytes } from "node:crypto";
import mongoose, { Types } from "mongoose";
import type { z } from "zod";
import { DEFAULT_GIFTS, GIFTS_ANY_ENABLED, GIFT_EARNINGS_ENABLED, HYPE_ENABLED, giftsOnFor, GIFT_MAX_PRICE, GIFT_MIN_PRICE, HYPE_NAIRA, TOPUP_MAX, TOPUP_MIN, giftConfigOf, giftHype, giftTargetKey, hypeForNaira, payoutDayFor, receiverShare, earningStatus, type GiftConfig, type GiftTargetType, toUsd, cryptoNetwork, PAYOUT_WINDOW_START, payoutDayLabel, PAYOUT_DAY } from "@/lib/gifts";
import type { AdminGiftsReportDTO, AdminStuckTopupDTO, GiftDTO, GiftEarningsDTO, GiftReceivedDTO, GiftSentDTO, GiftSummaryDTO, GiftWalletDTO, HypeEntryDTO, PayoutDTO } from "@/lib/types";
import { adminEmails, appUrl } from "../env";
import { earningsOn, pickProvider, providerConnected, webPaymentsOn } from "./payments-setting";
import { checkCharge, startCharge } from "./pay";
import { ApiError, badRequest, conflict, forbidden, notFound } from "../http/errors";
import { rateLimitShared } from "../http/rate-limit";
import { AppSetting } from "../models/AppSetting";
import { Community, type ICommunity } from "../models/Community";
import { FeedComment, FeedPost, type IFeedComment, type IFeedPost } from "../models/FeedPost";
import { Gift, GiftSend, HypeEntry, HypeTopup, type HypeEntryKind, type IGift, type IGiftSend, type IHypeEntry, type IHypeTopup } from "../models/Gift";
import { Payout, type IPayout, type PayoutBank } from "../models/Money";
import { User, type IUser } from "../models/User";
import { spaceAccess } from "../policies/access";
import { hiddenUserIds } from "./blocks";
import { GHOST, loadBriefs } from "../serializers";
import type { giftConfigSchema, giftSaveSchema, giftSendSchema, giftStoreTopupSchema, giftTopupSchema, payoutRequestSchema } from "../validators/schemas";
import { sid } from "./helpers";
import { paystack } from "./promotions.service";
import { notify } from "./push.service";
import { accountChanged } from "./realtime";
import { appleSale, googleSale, storeBillingStatus, testSalesAllowed } from "./store-billing.service";
import { createHash } from "node:crypto";

/**
 * Gifts paid with Hype (lib/gifts.ts has the rules). The balance only ever moves through `move()`: one atomic $inc on
 * the user (never below zero) plus one line in the history. Prices always come from the catalogue here, never from
 * the client. A gift is first saved as "pending" under the sender's one-off key (so the same send twice is one gift),
 * then paid for; if paying fails it's removed again.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const CONFIG_KEY = "giftConfig";
const PAGE = 30;
const naira = (n: number) => `₦${n.toLocaleString("en-NG")}`;
const mask = (acct: string) => (acct.length > 4 ? `••••${acct.slice(-4)}` : acct);
const oid = (id: string) => (Types.ObjectId.isValid(id) ? new Types.ObjectId(id) : null);
/*
 * Gifting is switched off for now, one switch per place (lib/gifts): awards on posts, comments and live streams
 * (GIFTS_POSTS_ENABLED, GIFTS_COMMENTS_ENABLED, GIFTS_STREAM_ENABLED), Hype top-ups and balance (HYPE_ENABLED) and award
 * earnings and payouts (GIFT_EARNINGS_ENABLED). Each refuses here while it's off.
 */
/** with a target: awards on that kind of thing; without: awards anywhere at all */
function assertGiftsOn(type?: GiftTargetType) {
  if (type ? !giftsOnFor(type) : !GIFTS_ANY_ENABLED) throw forbidden(type === "reply" ? "Awards can't go on chat messages." : "Awards are switched off for now.");
}
function assertHypeOn() {
  if (!HYPE_ENABLED) throw forbidden("Hype is switched off for now.");
}
function assertEarningsOn() {
  if (!GIFT_EARNINGS_ENABLED) throw forbidden("Award earnings are switched off for now.");
}

/* ------------------------------ settings ------------------------------ */

export async function getGiftConfig(): Promise<GiftConfig> {
  const row = await AppSetting.findById(CONFIG_KEY).lean();
  return giftConfigOf(row?.value);
}

export async function setGiftConfig(input: z.infer<typeof giftConfigSchema>): Promise<GiftConfig> {
  const now = await getGiftConfig();
  const next = giftConfigOf({ ...now, ...input, storeFeePercent: { ...now.storeFeePercent, ...(input.storeFeePercent ?? {}) } });
  await AppSetting.updateOne({ _id: CONFIG_KEY }, { $set: { value: next } }, { upsert: true });
  return next;
}

/* ------------------------------ catalogue ------------------------------ */

let seeded = false;
/**
 * The default gifts, once per database: an empty catalogue gets them all. Then, once (v2), our own drawn art: default
 * gifts with no picture get theirs, the new ones are added, and if the order was never changed by hand the catalogue is
 * put in price order. Prices, names and pictures an admin set are never overwritten.
 */
async function ensureGifts() {
  if (seeded) return;
  if (!(await Gift.exists({}))) {
    try {
      await AppSetting.create({ _id: "seed:gifts-v1", value: { at: new Date() } });
      await AppSetting.create({ _id: "seed:gifts-v2", value: { at: new Date() } });
      await Gift.insertMany(DEFAULT_GIFTS.map(({ art, ...g }, i) => ({ ...g, position: i, active: true, artUrl: art })));
    } catch (e) {
      if ((e as { code?: number })?.code !== 11000) throw e;
    }
    seeded = true;
    return;
  }
  try {
    await AppSetting.create({ _id: "seed:gifts-v2", value: { at: new Date() } });
  } catch (e) {
    if ((e as { code?: number })?.code === 11000) {
      seeded = true;
      return;
    }
    throw e;
  }
  const existing = await Gift.find({}).select("slug position artUrl").lean<Pick<IGift, "_id" | "slug" | "position" | "artUrl">[]>();
  const bySlug = new Map(existing.map((g) => [g.slug, g]));
  // the first catalogue's order, untouched: Heart … Castle at 0 … 10, nothing else
  const V1 = ["heart", "rose", "fire", "clap", "party", "trophy", "crown", "diamond", "rocket", "lion", "castle"];
  const untouched = existing.length === V1.length && V1.every((slug, i) => bySlug.get(slug)?.position === i);
  for (const [i, { art, ...g }] of DEFAULT_GIFTS.entries()) {
    const had = bySlug.get(g.slug);
    if (!had) await Gift.create({ ...g, artUrl: art, active: true, position: untouched ? i : existing.length + i });
    else {
      const set = { ...(had.artUrl ? {} : { artUrl: art }), ...(untouched ? { position: i } : {}) };
      if (Object.keys(set).length) await Gift.updateOne({ _id: had._id }, { $set: set });
    }
  }
  seeded = true;
}

const giftDto = (g: IGift, admin = false): GiftDTO => ({ id: sid(g._id), slug: g.slug, name: g.name, emoji: g.emoji, artUrl: g.artUrl, price: g.price, hype: giftHype(g.price), ...(admin ? { active: g.active, position: g.position } : {}) });

export async function listGifts(): Promise<GiftDTO[]> {
  await ensureGifts();
  const rows = await Gift.find({ active: true }).sort({ position: 1, price: 1 }).lean<IGift[]>();
  return rows.map((g) => giftDto(g));
}

export async function adminListGifts(): Promise<GiftDTO[]> {
  await ensureGifts();
  const rows = await Gift.find({}).sort({ position: 1, price: 1 }).lean<IGift[]>();
  return rows.map((g) => giftDto(g, true));
}

const clampPrice = (n: number) => Math.min(GIFT_MAX_PRICE, Math.max(GIFT_MIN_PRICE, Math.round(n)));

export async function adminSaveGift(input: z.infer<typeof giftSaveSchema>, id?: string): Promise<GiftDTO> {
  const set = { name: input.name, emoji: input.emoji || "🎁", artUrl: input.artUrl || null, price: clampPrice(input.price), active: input.active, ...(input.position !== undefined ? { position: input.position } : {}) };
  if (id) {
    const g = await Gift.findByIdAndUpdate(oid(id), { $set: set }, { returnDocument: "after" }).lean<IGift>();
    if (!g) throw notFound("That award doesn't exist.");
    return giftDto(g, true);
  }
  const base = input.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30) || "gift";
  const slug = (await Gift.exists({ slug: base })) ? `${base}-${randomBytes(3).toString("hex")}` : base;
  const last = await Gift.findOne({}).sort({ position: -1 }).select("position").lean<Pick<IGift, "position">>();
  const g = await Gift.create({ ...set, slug, position: input.position ?? (last?.position ?? 0) + 1 });
  return giftDto(g.toObject() as IGift, true);
}

/** Gifts already sent keep their copy of the name and picture, so a gift can be removed at any time. */
export async function adminDeleteGift(id: string) {
  const r = await Gift.deleteOne({ _id: oid(id) });
  if (!r.deletedCount) throw notFound("That award doesn't exist.");
  return { deleted: true };
}

export async function adminReorderGifts(ids: string[]) {
  await Promise.all(ids.map((id, i) => Gift.updateOne({ _id: oid(id) }, { $set: { position: i } })));
  return adminListGifts();
}

/* ------------------------------- balance ------------------------------- */

/** Add (+) or take (−) Hype and write it in the history. Taking never goes below zero: null when there's too little. */
/** Moves someone's Hype (never below zero): the new balance, or null when there isn't enough. Causes use it too. */
export const moveHype = (...a: Parameters<typeof move>) => move(...a);
async function move(userId: Types.ObjectId, amount: number, kind: HypeEntryKind, note: string, ref: string | null = null, byId: Types.ObjectId | null = null): Promise<number | null> {
  const filter = amount < 0 ? { _id: userId, giftHype: { $gte: -amount } } : { _id: userId };
  const u = await User.findOneAndUpdate(filter, { $inc: { giftHype: amount } }, { returnDocument: "after" }).select("giftHype").lean<Pick<IUser, "giftHype">>();
  if (!u) return null;
  const balance = u.giftHype ?? 0;
  await HypeEntry.create({ userId, amount, balanceAfter: balance, kind, note, ref, byId });
  return balance;
}

/**
 * Takes up to `hype` of someone's free Hype (see User.freeHype) after they spent that much, and says how much of what
 * they spent was free: that part earns nobody money.
 */
export async function spendFree(userId: Types.ObjectId, hype: number): Promise<number> {
  if (hype <= 0) return 0;
  const before = await User.findOneAndUpdate({ _id: userId, freeHype: { $gt: 0 } }, [{ $set: { freeHype: { $max: [0, { $subtract: ["$freeHype", hype] }] } } }], { returnDocument: "before", updatePipeline: true }).select("freeHype").lean<Pick<IUser, "freeHype">>();
  return Math.min(before?.freeHype ?? 0, hype);
}

const entryDto = (e: IHypeEntry): HypeEntryDTO => ({ id: sid(e._id), amount: e.amount, balanceAfter: e.balanceAfter, kind: e.kind, note: e.note, createdAt: e.createdAt.toISOString() });

/** Ties an in-app Hype purchase to one person (a UUID: the only shape Apple accepts). */
export function hypeStoreToken(userId: string): string {
  const h = createHash("sha256").update(`klique-hype:${userId}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** Hype history, a page at a time ("Show more" for older) */
const HYPE_PAGE = 10;

export async function getGiftWallet(viewer: IUser, before?: string): Promise<GiftWalletDTO> {
  assertHypeOn();
  const config = await getGiftConfig();
  const q: Record<string, unknown> = { userId: viewer._id };
  if (before) q.createdAt = { $lt: new Date(before) };
  const [me, rows] = await Promise.all([User.findById(viewer._id).select("giftHype").lean<Pick<IUser, "giftHype">>(), HypeEntry.find(q).sort({ createdAt: -1, _id: -1 }).limit(HYPE_PAGE + 1).lean<IHypeEntry[]>()]);
  const store = storeBillingStatus();
  return {
    balance: me?.giftHype ?? 0,
    hypeNaira: HYPE_NAIRA,
    webPacks: config.webPacks.map((n) => ({ naira: n, hype: hypeForNaira(n) })),
    customMin: TOPUP_MIN,
    customMax: TOPUP_MAX,
    canBuyWeb: await webPaymentsOn(),
    store: { apple: store.apple, google: store.google, accountToken: hypeStoreToken(sid(viewer._id)), packs: config.storePacks },
    history: rows.slice(0, HYPE_PAGE).map(entryDto),
    hasMore: rows.length > HYPE_PAGE,
  };
}

/* ------------------------------- top-ups ------------------------------- */

/** A website top-up: a pack or any amount up to ₦500,000. Paystack checkout; the Hype lands once it's paid. */
export async function startTopup(viewer: IUser, input: z.infer<typeof giftTopupSchema>): Promise<{ authorizationUrl: string; reference: string }> {
  assertHypeOn();
  await rateLimitShared(`hype-topup:${sid(viewer._id)}`, 20, 60 * 60 * 1000);
  if (!(await webPaymentsOn())) throw badRequest("Buy Hype in the Klique app for now.");
  const config = await getGiftConfig();
  const amount = Math.round(input.amount);
  if (amount < TOPUP_MIN || amount > TOPUP_MAX) throw new ApiError(422, `Top up between ${naira(TOPUP_MIN)} and ${naira(TOPUP_MAX)}.`, { errors: { amount: "Out of range" } });
  if (amount % HYPE_NAIRA) throw new ApiError(422, `Use a multiple of ₦${HYPE_NAIRA} (1 Hype is ₦${HYPE_NAIRA}).`, { errors: { amount: "Multiple of 10" } });
  const reference = `khy_${randomBytes(9).toString("hex")}`;
  const pack = config.webPacks.includes(amount) ? `web_${amount}` : "custom";
  // the company they picked (of those switched on), or the first one on
  const provider = await pickProvider(input.provider);
  // outside Nigeria: dollars, at the fixed price for this much Hype (lib/fx)
  const fx = await getFx();
  const charge = await chargeFor(viewer, amount, hypeUsd(hypeForNaira(amount), fx.usd));
  if (charge && provider !== "flutterwave") throw badRequest("Paying in dollars takes Flutterwave. Pick it to pay.");
  await HypeTopup.create({ userId: viewer._id, platform: "web", hype: hypeForNaira(amount), amount, storeFee: 0, pack, reference, provider, charge: charge ? { currency: "USD", minor: charge.minor } : null });
  // from the award tray: back to the same page (only ever this site), which checks the payment and sends the award
  const back = input.back && provider === "paystack" ? sameSiteBack(input.back, reference) : `${appUrl()}/settings?tab=hype&hype_ref=${reference}`;
  if (provider !== "paystack") {
    const url = await startCharge(provider, { reference, amountNaira: amount, usd: charge?.usd ?? null, email: viewer.email, name: viewer.displayName, title: `${hypeForNaira(amount).toLocaleString("en-NG")} Hype` });
    return { authorizationUrl: url, reference };
  }
  const data = await paystack<{ authorization_url: string }>("/transaction/initialize", {
    method: "POST",
    body: { email: viewer.email, amount: amount * 100, currency: "NGN", reference, callback_url: back, metadata: { purpose: "gift-hype", hype: hypeForNaira(amount), cancel_action: back } },
  });
  return { authorizationUrl: data.authorization_url, reference };
}

/** A path on this site with `hype_ref` added (anything pointing elsewhere falls back to Settings → Hype). */
function sameSiteBack(path: string, reference: string): string {
  const base = appUrl();
  try {
    const u = new URL(path, base);
    if (u.origin !== new URL(base).origin) throw new Error("elsewhere");
    u.searchParams.set("hype_ref", reference);
    return u.toString();
  } catch {
    return `${base}/settings?tab=hype&hype_ref=${reference}`;
  }
}

let failCreditForTests = false;
/** tests only: the next credit fails after the payment is claimed, as a crash there would */
export const failNextCreditForTests = () => void (failCreditForTests = true);

/**
 * Credit a paid top-up once (the webhook, the redirect, the app and the sweep can all arrive; only the first counts).
 * Marking it paid, adding the Hype and writing the history happen together or not at all: if anything fails, it stays
 * "pending" and the next arrival (webhook re-delivery, the redirect, the app's recover, the sweep) credits it.
 */
async function credit(t: IHypeTopup) {
  const session = await mongoose.startSession();
  let done: IHypeTopup | null = null;
  try {
    await session.withTransaction(async () => {
      done = null;
      const claimed = await HypeTopup.findOneAndUpdate({ _id: t._id, status: "pending" }, { $set: { status: "paid", paidAt: new Date() } }, { returnDocument: "after", session }).lean<IHypeTopup>();
      if (!claimed) return;
      if (failCreditForTests) {
        failCreditForTests = false;
        throw new Error("test: credit failed after the payment was claimed");
      }
      await addTopupHype(claimed, session);
      done = claimed;
    });
  } finally {
    await session.endSession();
  }
  const claimed = done as IHypeTopup | null;
  if (!claimed) return false;
  notify([claimed.userId], { title: `${claimed.hype.toLocaleString("en-NG")} Hype added`, body: "Send awards to posts and comments you love.", data: { href: "/settings?tab=hype" } }, { category: "gifts", ref: `hype:${claimed.reference}` });
  return true;
}

/** The Hype and its history line for a top-up, inside the caller's transaction. */
async function addTopupHype(t: IHypeTopup, session: mongoose.ClientSession) {
  // a free test purchase (allowed for test builds and App Review): Hype to try things with, never money for anyone
  const u = await User.findOneAndUpdate({ _id: t.userId }, { $inc: { giftHype: t.hype, ...(t.test ? { freeHype: t.hype } : {}) } }, { returnDocument: "after", session }).select("giftHype").lean<Pick<IUser, "giftHype">>();
  if (!u) throw new Error("The buyer's account is gone.");
  const where = t.platform === "web" ? "" : t.platform === "apple" ? " in the app (Apple)" : " in the app (Google)";
  await HypeEntry.create([{ userId: t.userId, amount: t.hype, balanceAfter: u.giftHype ?? 0, kind: "topup", note: `Bought ${t.hype.toLocaleString("en-NG")} Hype${where}`, ref: t.reference, byId: null }], { session });
}

/** Paystack's answer for a checkout (redirect or webhook): add the Hype if it's fully paid. */
export async function fulfilTopup(reference: string, paid: { status: string; amount: number; currency: string }) {
  const t = await HypeTopup.findOne({ reference }).lean<IHypeTopup>();
  if (!t || t.status === "paid" || paid.status !== "success") return false;
  if (!paidInFull(paid, t.amount, t.charge)) {
    console.warn("[award-hype] amount mismatch", reference, paid.currency, paid.amount, t.charge?.minor ?? t.amount * 100);
    return false;
  }
  return credit(t);
}

export async function verifyTopup(viewer: IUser, reference: string): Promise<{ paid: boolean; hype: number; balance: number }> {
  assertHypeOn();
  const t = await HypeTopup.findOne({ reference, userId: viewer._id }).lean<IHypeTopup>();
  if (!t) throw notFound("We couldn't find that payment.");
  if (t.status !== "paid" && providerConnected(t.provider ?? "paystack")) {
    // asked of the company that took it (never the redirect alone)
    const data = await checkCharge(t.provider ?? "paystack", reference);
    await fulfilTopup(reference, data);
  }
  const after = await HypeTopup.findById(t._id).select("status").lean<Pick<IHypeTopup, "status">>();
  const me = await User.findById(viewer._id).select("giftHype").lean<Pick<IUser, "giftHype">>();
  return { paid: after?.status === "paid", hype: t.hype, balance: me?.giftHype ?? 0 };
}

/** Top-ups older than this that still aren't credited are looked at again. */
const STUCK_AFTER_MS = 10 * 60 * 1000;

/**
 * Top-ups that may be paid without their Hype: still "pending" after 10 minutes (the webhook and the redirect never
 * landed, or crediting failed), or marked paid before credits were all-or-nothing but with no Hype in the history.
 */
async function stuckTopups(limit = 50): Promise<{ row: IHypeTopup; kind: "unconfirmed" | "uncredited" }[]> {
  const old = new Date(Date.now() - STUCK_AFTER_MS);
  const since = new Date(Date.now() - 30 * DAY_MS);
  const [pending, paid] = await Promise.all([
    HypeTopup.find({ status: "pending", createdAt: { $lte: old, $gte: since } }).sort({ createdAt: -1 }).limit(limit).lean<IHypeTopup[]>(),
    HypeTopup.find({ status: "paid", repairedAt: null, paidAt: { $gte: since } }).select("_id reference userId").lean<Pick<IHypeTopup, "_id" | "reference" | "userId">[]>(),
  ]);
  const credited = new Set((await HypeEntry.find({ kind: "topup", ref: { $in: paid.map((p) => p.reference) } }).select("ref").lean<{ ref: string }[]>()).map((e) => e.ref));
  const missingIds = paid.filter((p) => !credited.has(p.reference)).map((p) => p._id);
  const uncredited = missingIds.length ? await HypeTopup.find({ _id: { $in: missingIds } }).limit(limit).lean<IHypeTopup[]>() : [];
  return [...uncredited.map((row) => ({ row, kind: "uncredited" as const })), ...pending.map((row) => ({ row, kind: "unconfirmed" as const }))];
}

/** A paid top-up from before, found without its Hype: credit it once (claimed by repairedAt). */
async function repairTopup(t: IHypeTopup) {
  const session = await mongoose.startSession();
  let ok = false;
  try {
    await session.withTransaction(async () => {
      ok = false;
      const claimed = await HypeTopup.findOneAndUpdate({ _id: t._id, status: "paid", repairedAt: null }, { $set: { repairedAt: new Date() } }, { returnDocument: "after", session }).lean<IHypeTopup>();
      if (!claimed) return;
      if (await HypeEntry.exists({ kind: "topup", ref: claimed.reference }).session(session)) return;
      await addTopupHype(claimed, session);
      ok = true;
    });
  } finally {
    await session.endSession();
  }
  return ok;
}

/**
 * Look again at stuck top-ups and credit the ones that were paid (the daily cron, and Admin → Gifts). Website ones are
 * checked with Paystack; a store one is only ever saved after Apple or Google confirmed it, so it's credited as it is.
 */
export async function retryStuckTopups(): Promise<{ checked: number; credited: number }> {
  let credited = 0;
  const rows = await stuckTopups();
  for (const { row, kind } of rows) {
    try {
      if (kind === "uncredited") {
        if (await repairTopup(row)) credited++;
      } else if (row.platform === "web") {
        if (!providerConnected(row.provider ?? "paystack")) continue;
        const data = await checkCharge(row.provider ?? "paystack", row.reference).catch(() => null);
        if (data && (await fulfilTopup(row.reference, data))) credited++;
      } else if (await credit(row)) credited++;
    } catch (e) {
      console.warn("[award-hype] retry failed", row.reference, (e as Error).message);
    }
  }
  return { checked: rows.length, credited };
}

/**
 * For Admin → Gifts: top-ups known to be paid but without their Hype yet (an old one with no Hype in the history, or a
 * store purchase Apple or Google confirmed). Unanswered website checkouts are mostly people who left, so they're only
 * checked (daily, and with "Check again"), not listed.
 */
export async function adminStuckTopups(): Promise<AdminStuckTopupDTO[]> {
  const rows = (await stuckTopups()).filter((r) => r.kind === "uncredited" || r.row.platform !== "web");
  const people = await User.find({ _id: { $in: rows.map((r) => r.row.userId) } }).select("displayName handle").lean<Pick<IUser, "_id" | "displayName" | "handle">[]>();
  const who = new Map(people.map((p) => [sid(p._id), p]));
  return rows.map(({ row, kind }) => ({ id: sid(row._id), reference: row.reference, platform: row.platform, hype: row.hype, amount: row.amount, kind, createdAt: row.createdAt.toISOString(), user: who.get(sid(row.userId)) ? { handle: who.get(sid(row.userId))!.handle, displayName: who.get(sid(row.userId))!.displayName } : null }));
}

/** How a store purchase is checked; swapped out in tests so they never call Apple or Google. */
type SaleCheck = (input: z.infer<typeof giftStoreTopupSchema>) => Promise<{ id: string; productId: string; accountToken: string | null; test: boolean; refunded: boolean; pending: boolean }>;
let checkSale: SaleCheck = (input) => (input.platform === "apple" ? appleSale(input.transactionId) : googleSale(input.productId, input.purchaseToken));
/** tests only */
export const setSaleCheckForTests = (fn: SaleCheck | null) => {
  checkSale = fn ?? ((input) => (input.platform === "apple" ? appleSale(input.transactionId) : googleSale(input.productId, input.purchaseToken)));
};

/**
 * A Hype pack bought in the phone app: ask the store what it really was, then credit it once per store transaction.
 * The phone only finishes (consumes) the purchase once this succeeds. Safe to call again for the same purchase.
 */
export async function storeTopup(viewer: IUser, input: z.infer<typeof giftStoreTopupSchema>): Promise<{ balance: number; hype: number }> {
  assertHypeOn();
  await rateLimitShared(`hype-store:${sid(viewer._id)}`, 60, 60 * 60 * 1000);
  const sale = await checkSale(input);
  if (sale.test && !testSalesAllowed()) throw new ApiError(402, "That was a test purchase, so it can't add Hype.", { code: "store_test" });
  if (sale.refunded) throw new ApiError(402, "That purchase was refunded.", { code: "store_refunded" });
  if (sale.pending) throw new ApiError(409, "Your payment is still going through. Your Hype lands once it's done.", { code: "store_pending" });
  if (sale.accountToken && sale.accountToken !== hypeStoreToken(sid(viewer._id))) throw new ApiError(409, "That purchase was made by a different account.", { code: "store_other_account" });
  const config = await getGiftConfig();
  const pack = config.storePacks.find((p) => p.productId === sale.productId);
  if (!pack) throw new ApiError(409, "That purchase isn't a Hype pack.", { code: "store_unknown" });
  const reference = `${input.platform}:${sale.id}`;
  const existing = await HypeTopup.findOne({ reference }).lean<IHypeTopup>();
  if (existing && sid(existing.userId) !== sid(viewer._id)) throw new ApiError(409, "That purchase was already used.", { code: "store_used" });
  let row = existing;
  if (!row) {
    try {
      const fee = Math.round((pack.price * config.storeFeePercent[input.platform]) / 100);
      row = (await HypeTopup.create({ userId: viewer._id, platform: input.platform, hype: pack.hype, amount: pack.price, storeFee: fee, pack: pack.productId, reference, test: sale.test })).toObject() as IHypeTopup;
    } catch (e) {
      if ((e as { code?: number })?.code !== 11000) throw e;
      row = await HypeTopup.findOne({ reference }).lean<IHypeTopup>();
      // the same purchase sent from another account at the same moment: theirs, not this one's
      if (row && sid(row.userId) !== sid(viewer._id)) throw new ApiError(409, "That purchase was already used.", { code: "store_used" });
    }
  }
  if (row && row.status === "pending") await credit(row);
  const me = await User.findById(viewer._id).select("giftHype").lean<Pick<IUser, "giftHype">>();
  return { balance: me?.giftHype ?? 0, hype: pack.hype };
}

/* ------------------------------- targets ------------------------------- */

type Target = { authorId: Types.ObjectId; community: ICommunity; href: string; label: string };

/** What a gift is for: who gets it, where it lives, and a link to it. Throws when it can't take gifts. */
async function resolveTarget(type: GiftTargetType, id: string): Promise<Target> {
  const _id = oid(id);
  if (!_id) throw notFound("We couldn't find that.");
  let authorId: Types.ObjectId | null = null;
  let communityId: Types.ObjectId | null = null;
  let href = "";
  let label = "";
  if (type === "post") {
    const p = await FeedPost.findById(_id).select("authorId communityId hiddenAt").lean<IFeedPost>();
    if (!p || p.hiddenAt) throw notFound("That post is gone.");
    ({ authorId, communityId } = p);
    href = `/p/${id}`;
    label = "your post";
  } else if (type === "comment") {
    const c = await FeedComment.findById(_id).select("authorId communityId postId deletedAt").lean<IFeedComment>();
    if (!c || c.deletedAt) throw notFound("That comment is gone.");
    ({ authorId, communityId } = c);
    href = `/p/${sid(c.postId)}`;
    label = "your comment";
  } else if (type === "live") {
    // a live stream: the award goes to the person streaming, while it's on
    const { LiveStream } = await import("../models/Live");
    const l = await LiveStream.findById(_id).select("hostId communityId status").lean<{ hostId: Types.ObjectId; communityId: Types.ObjectId; status: string }>();
    if (!l || l.status !== "live") throw notFound("That stream has ended.");
    authorId = l.hostId;
    communityId = l.communityId;
    const c = await Community.findById(l.communityId).select("slug").lean<Pick<ICommunity, "slug">>();
    href = `/communities/${c?.slug}?live=1`;
    label = "your live stream";
  } else throw badRequest("Awards can't go there.");
  if (!authorId) throw badRequest("That can't take awards.");
  const community = communityId ? await Community.findById(communityId).lean<ICommunity>() : null;
  if (!community) throw notFound("That community is gone.");
  if (community.explicit || community.adult) throw badRequest("Awards aren't available in this community.");
  return { authorId, community, href, label };
}

/* ------------------------------- sending ------------------------------- */

export async function sendGift(viewer: IUser, input: z.infer<typeof giftSendSchema>): Promise<{ balance: number; summary: GiftSummaryDTO }> {
  assertGiftsOn(input.target.type);
  const config = await getGiftConfig();
  if (!config.enabled) throw badRequest("Awards are switched off for now.");
  // the same send twice (a retry on bad network) is one gift
  const again = await GiftSend.findOne({ fromId: viewer._id, clientKey: input.clientKey }).lean<IGiftSend>();
  if (again?.status === "sent") return { balance: (await User.findById(viewer._id).select("giftHype").lean<Pick<IUser, "giftHype">>())?.giftHype ?? 0, summary: (await summarise([{ type: again.target.type, id: sid(again.target.id) }]))[giftTargetKey({ type: again.target.type, id: sid(again.target.id) })] };
  // a "pending" row left behind by a crash (a minute or more old): paid for, it's finished; unpaid, it's cleared so this
  // retry isn't refused for ever. A fresh pending row is a send still going through, and the unique key refuses the twin.
  if (again?.status === "pending" && Date.now() - +again.createdAt > 60_000) {
    if (await HypeEntry.exists({ userId: viewer._id, ref: `gift:${sid(again._id)}` })) {
      await GiftSend.updateOne({ _id: again._id, status: "pending" }, { $set: { status: "sent" } });
      return { balance: (await User.findById(viewer._id).select("giftHype").lean<Pick<IUser, "giftHype">>())?.giftHype ?? 0, summary: (await summarise([{ type: again.target.type, id: sid(again.target.id) }]))[giftTargetKey({ type: again.target.type, id: sid(again.target.id) })] };
    }
    await GiftSend.deleteOne({ _id: again._id, status: "pending" });
  }
  // a live stream takes fast taps (combos): up to 60 a minute there; elsewhere 120 an hour
  if (input.target.type === "live") await rateLimitShared(`gift-live:${sid(viewer._id)}`, 60, 60 * 1000);
  else await rateLimitShared(`gift:${sid(viewer._id)}`, 120, 60 * 60 * 1000);
  const gift = oid(input.giftId) ? await Gift.findOne({ _id: oid(input.giftId), active: true }).lean<IGift>() : null;
  if (!gift) throw notFound("That award isn't available any more.");
  const t = await resolveTarget(input.target.type, input.target.id);
  if (sid(t.authorId) === sid(viewer._id)) throw badRequest("You can't send an award to yourself.");
  // removed from a live: no gifting in it either
  if (input.target.type === "live" && (await (await import("../models/Live")).LiveStream.exists({ _id: input.target.id, kickedIds: viewer._id }))) throw forbidden("You were removed from this stream.");
  const access = await spaceAccess({ community: t.community, sub: null }, viewer);
  if (!access.canView) throw forbidden("You can't see that.");
  // banned from the community: no awards in it
  if (access.banned) throw forbidden("You can't send awards here.");
  // someone you blocked, or who blocked you: no award (it would reach them as a notification)
  if ((await hiddenUserIds(viewer._id)).some((h) => sid(h) === sid(t.authorId))) throw forbidden("You can't send them an award.");
  const receiver = await User.findById(t.authorId).select("_id suspendedAt points createdAt country").lean<Pick<IUser, "_id" | "suspendedAt" | "points" | "createdAt" | "country">>();
  if (!receiver || receiver.suspendedAt) throw badRequest("They can't get awards right now.");

  // a combo during a live: the same gift n times, one send (paid all at once, or not at all)
  const n = input.target.type === "live" ? input.count : 1;
  const hype = giftHype(gift.price) * n;
  // only people who qualify (points, months on Klique, country) earn from an award; for anyone else it still shows,
  // but its whole value is Klique's, and it isn't credited later when they do qualify
  // earning from awards can be paused for everyone (Admin → System, or lib/gifts GIFT_EARNINGS_ENABLED): then nobody earns, as if they didn't qualify
  const paused = !GIFT_EARNINGS_ENABLED || !(await earningsOn());
  const earning = earningStatus(receiver, config);
  const notEarnedReason = paused ? "earning from awards is paused" : earning.eligible ? null : `receiver not eligible: ${[earning.missing.points && "points", earning.missing.months && "account age", earning.missing.country && "country"].filter(Boolean).join(", ")}`;
  const toReceiver = earning.eligible && !paused ? receiverShare(gift.price, config.receiverPercent) * n : 0;
  let row: IGiftSend;
  try {
    row = (
      await GiftSend.create({
        fromId: viewer._id,
        toId: t.authorId,
        giftId: gift._id,
        giftName: gift.name,
        emoji: gift.emoji,
        artUrl: gift.artUrl,
        count: n,
        price: gift.price * n,
        hype,
        target: { type: input.target.type, id: new Types.ObjectId(input.target.id) },
        communityId: t.community._id,
        anonymous: !!input.anonymous,
        clientKey: input.clientKey,
        receiverAmount: toReceiver,
        kliqueAmount: gift.price * n - toReceiver,
        notEarnedReason,
        holdUntil: new Date(Date.now() + config.holdDays * DAY_MS),
      })
    ).toObject() as IGiftSend;
  } catch (e) {
    if ((e as { code?: number })?.code === 11000) throw conflict("That award is already on its way.");
    throw e;
  }
  const balance = await move(viewer._id, -hype, "gift", n > 1 ? `${gift.name} gift ×${n}` : `${gift.name} gift`, `gift:${sid(row._id)}`);
  if (balance === null) {
    await GiftSend.deleteOne({ _id: row._id, status: "pending" });
    throw new ApiError(402, `You need ${hype.toLocaleString("en-NG")} Hype for ${n > 1 ? `${n} ${gift.name}s` : `a ${gift.name}`}. Top up in Settings, Hype.`, { code: "not_enough_hype" });
  }
  // paid partly or wholly with free Hype: only the paid part earns them anything (the rest stays Klique's)
  const free = await spendFree(viewer._id, hype);
  const earned = free > 0 && toReceiver > 0 ? Math.floor((toReceiver * (hype - free)) / hype) : toReceiver;
  await GiftSend.updateOne({ _id: row._id }, { $set: { status: "sent", ...(earned !== toReceiver ? { receiverAmount: earned, kliqueAmount: gift.price * n - earned, notEarnedReason: earned ? "partly paid with free Hype" : "paid with free Hype" } : {}) } });

  const who = input.anonymous ? "Someone" : viewer.displayName;
  // during a live: everyone watching sees it in the live chat
  if (input.target.type === "live") {
    const { announceLiveGift } = await import("./channels.service");
    await announceLiveGift(new Types.ObjectId(input.target.id), { senderId: input.anonymous ? null : viewer._id, hostId: t.authorId, giftName: gift.name, artUrl: gift.artUrl ?? null, hype, count: n }).catch((err) => console.warn("[live] gift line:", (err as Error)?.message));
  }
  // everyone with it open (its community, and the person it's for) sees the award at once
  publish([rtChannel.community(t.community._id), rtChannel.user(t.authorId)], { type: "gift", key: giftTargetKey(input.target) });
  // a gift during a live shows on the stream itself (the pop and the chat line): no notification, which would only
  // open a stream that has ended by the time it's read. What it earned shows in Earnings as always.
  // what they earn, in their money: dollars outside Nigeria (Google Play's rate), naira at home
  const usdRate = receiver.country && receiver.country.toUpperCase() !== "NG" ? await getNairaPerUsd() : null;
  const earnText = usdRate ? `$${toUsd(earned, usdRate).toFixed(2)}` : naira(earned);
  if (input.target.type !== "live") notify([t.authorId], { title: `${who} sent you an award: ${gift.name}`, body: earned > 0 ? `On ${t.label}. You earn ${earnText}.` : `On ${t.label}.`, data: { href: t.href } }, { category: "gifts", ref: `gift:${input.target.type}:${input.target.id}`, ...(input.anonymous ? {} : { actorId: viewer._id }) });
  return { balance, summary: (await summarise([input.target]))[giftTargetKey(input.target)] };
}

/* ------------------------------- showing ------------------------------- */

/** Gifts on each item: one line per kind of gift with a count (🌹×3 👑×1), most valuable first. Never says who. */
/** A gift sent before it had a picture shows its gift's picture now (so old gifts get the drawn art too). */
async function artOf(giftIds: Types.ObjectId[]): Promise<Map<string, string>> {
  if (!giftIds.length) return new Map();
  const gifts = await Gift.find({ _id: { $in: giftIds }, artUrl: { $ne: null } }).select("artUrl").lean<Pick<IGift, "_id" | "artUrl">[]>();
  return new Map(gifts.map((g) => [sid(g._id), g.artUrl!]));
}

async function summarise(targets: { type: GiftTargetType; id: string }[]): Promise<Record<string, GiftSummaryDTO>> {
  const ok = targets.filter((t) => oid(t.id));
  const out: Record<string, GiftSummaryDTO> = Object.fromEntries(targets.map((t) => [giftTargetKey(t), { total: 0, items: [] }]));
  if (!ok.length) return out;
  const rows = await GiftSend.aggregate<{ _id: { type: GiftTargetType; id: Types.ObjectId; giftId: Types.ObjectId }; count: number; price: number; name: string; emoji: string; artUrl: string | null }>([
    { $match: { status: "sent", $or: ok.map((t) => ({ "target.type": t.type, "target.id": oid(t.id) })) } },
    { $group: { _id: { type: "$target.type", id: "$target.id", giftId: "$giftId" }, count: { $sum: { $ifNull: ["$count", 1] } }, price: { $max: { $divide: ["$price", { $ifNull: ["$count", 1] }] } }, name: { $last: "$giftName" }, emoji: { $last: "$emoji" }, artUrl: { $last: "$artUrl" } } },
  ]);
  const art = await artOf(rows.filter((r) => !r.artUrl).map((r) => r._id.giftId));
  for (const r of rows) {
    const s = out[`${r._id.type}:${sid(r._id.id)}`];
    if (!s) continue;
    s.total += r.count;
    s.items.push({ giftId: sid(r._id.giftId), name: r.name, emoji: r.emoji, artUrl: r.artUrl ?? art.get(sid(r._id.giftId)) ?? null, count: r.count, price: r.price });
  }
  for (const s of Object.values(out)) s.items.sort((a, b) => b.price - a.price);
  return out;
}

export async function giftSummaries(raw: string): Promise<Record<string, GiftSummaryDTO>> {
  const targets = raw
    .split(",")
    .slice(0, 100)
    .map((k) => k.split(":"))
    // only where awards are on (lib/gifts): nothing shows anywhere they're off
    .filter(([type, id]) => ["post", "comment"].includes(type) && giftsOnFor(type) && !!id)
    .map(([type, id]) => ({ type: type as GiftTargetType, id }));
  return summarise(targets);
}

/** The catalogue plus your balance, for the gift tray. */
export async function giftTray(viewer: IUser) {
  assertGiftsOn();
  const [gifts, me, config] = await Promise.all([listGifts(), User.findById(viewer._id).select("giftHype").lean<Pick<IUser, "giftHype">>(), getGiftConfig()]);
  return { gifts, balance: me?.giftHype ?? 0, enabled: config.enabled, hypeNaira: HYPE_NAIRA };
}

/* ------------------------------- earnings ------------------------------- */

async function receivedDtos(rows: IGiftSend[], viewerIsSender: boolean, admin = false): Promise<(GiftReceivedDTO & GiftSentDTO)[]> {
  const [people, art] = await Promise.all([loadBriefs(rows.flatMap((r) => [r.fromId, r.toId])), artOf(rows.filter((r) => !r.artUrl).map((r) => r.giftId))]);
  return rows.map((r) => ({
    id: sid(r._id),
    giftName: r.giftName,
    emoji: r.emoji,
    artUrl: r.artUrl ?? art.get(sid(r.giftId)) ?? null,
    price: r.price,
    hype: r.hype,
    earned: r.receiverAmount,
    anonymous: r.anonymous,
    // an anonymous gift is "Someone" to everyone but its sender (and site admins)
    from: r.anonymous && !viewerIsSender && !admin ? null : (people.get(sid(r.fromId)) ?? GHOST),
    to: people.get(sid(r.toId)) ?? GHOST,
    target: { type: r.target.type, id: sid(r.target.id) },
    createdAt: r.createdAt.toISOString(),
    holdUntil: r.holdUntil.toISOString(),
    paidOut: !!r.payoutId,
  }));
}

async function payoutsOf(userId: Types.ObjectId): Promise<PayoutDTO[]> {
  const rows = await Payout.find({ kind: "gifts", requestedById: userId }).sort({ createdAt: -1 }).limit(24).lean<IPayout[]>();
  return rows.map((r) => ({ id: sid(r._id), amount: r.amount, usd: r.usd ?? null, rate: r.rate ?? null, status: r.status, bank: { bankName: r.bank.bankName, accountName: r.bank.accountName, bankCode: r.bank.bankCode, accountNumber: mask(r.bank.accountNumber) }, reference: r.reference, note: r.note, createdAt: r.createdAt.toISOString(), decidedAt: r.decidedAt?.toISOString() ?? null, kind: "gifts", dueOn: r.dueOn?.toISOString() ?? null }));
}

/** Settings → Earnings: what your gifts earned, what's on hold, available, asked for and paid, and the history. */
export async function getEarnings(viewer: IUser, before?: string): Promise<GiftEarningsDTO> {
  assertEarningsOn();
  const config = await getGiftConfig();
  const paused = !(await earningsOn());
  const now = new Date();
  const rejected = await Payout.find({ kind: "gifts", requestedById: viewer._id, status: "rejected" }).distinct("_id");
  const [agg] = await GiftSend.aggregate<{ earned: number; onHold: number; available: number; claimed: number }>([
    { $match: { toId: viewer._id, status: "sent" } },
    {
      $group: {
        _id: null,
        earned: { $sum: "$receiverAmount" },
        onHold: { $sum: { $cond: [{ $and: [{ $gt: ["$holdUntil", now] }, { $or: [{ $eq: ["$payoutId", null] }, { $in: ["$payoutId", rejected] }] }] }, "$receiverAmount", 0] } },
        available: { $sum: { $cond: [{ $and: [{ $lte: ["$holdUntil", now] }, { $or: [{ $eq: ["$payoutId", null] }, { $in: ["$payoutId", rejected] }] }] }, "$receiverAmount", 0] } },
      },
    },
  ]);
  // the last 12 months, month by month (Lagos time), for the chart: what awards earned them each month
  const yearAgo = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11, 1));
  const byMonth = await GiftSend.aggregate<{ _id: string; amount: number }>([
    { $match: { toId: viewer._id, status: "sent", receiverAmount: { $gt: 0 }, createdAt: { $gte: yearAgo } } },
    { $group: { _id: { $dateToString: { format: "%Y-%m", date: "$createdAt", timezone: "Africa/Lagos" } }, amount: { $sum: "$receiverAmount" } } },
  ]);
  const got = new Map(byMonth.map((m) => [m._id, m.amount]));
  const monthly = Array.from({ length: 12 }, (_, i) => {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11 + i, 1));
    const month = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
    return { month, amount: got.get(month) ?? 0 };
  });
  const payouts = await payoutsOf(viewer._id);
  // the totals count every payout (the list shows the last 24)
  const sums = await Payout.aggregate<{ _id: string; amount: number }>([{ $match: { kind: "gifts", requestedById: viewer._id, status: { $in: ["requested", "paid"] } } }, { $group: { _id: "$status", amount: { $sum: "$amount" } } }]);
  const requested = sums.find((x) => x._id === "requested")?.amount ?? 0;
  const paid = sums.find((x) => x._id === "paid")?.amount ?? 0;
  // only awards that earned them something (awards received before they qualified are Klique's and aren't listed here)
  const q: Record<string, unknown> = { toId: viewer._id, status: "sent", receiverAmount: { $gt: 0 } };
  if (before) q.createdAt = { $lt: new Date(before) };
  const rows = await GiftSend.find(q).sort({ createdAt: -1 }).limit(PAGE + 1).lean<IGiftSend[]>();
  const me = await User.findById(viewer._id).select("payoutBank points createdAt country").lean<Pick<IUser, "payoutBank" | "points" | "createdAt" | "country">>();
  const bank = me?.payoutBank ?? null;
  const waiting = payouts.find((p) => p.status === "requested") ?? null;
  const available = agg?.available ?? 0;
  const abroad = !!me?.country && me.country.toUpperCase() !== "NG";
  const rate = await getNairaPerUsd();
  return {
    paused,
    receiverPercent: config.receiverPercent,
    holdDays: config.holdDays,
    minPayout: config.minPayout,
    totals: { earned: agg?.earned ?? 0, onHold: agg?.onHold ?? 0, available, requested, paid },
    monthly,
    nextPayoutOn: (waiting?.dueOn ?? payoutDayFor(now).toISOString()),
    waiting,
    payouts,
    history: await receivedDtos(rows.slice(0, PAGE), false),
    hasMore: rows.length > PAGE,
    // outside Nigeria: dollars (Google Play's rate) and a crypto wallet; the saved one only if it's a wallet
    ...(abroad ? { abroad: true, usdRate: rate } : {}),
    bank: bank && (!abroad || bank.bankCode.startsWith("crypto:")) ? { bankName: bank.bankName, accountName: bank.accountName, bankCode: bank.bankCode, accountNumber: mask(bank.accountNumber) } : null,
    canRequest: !paused && (!waiting && available >= config.minPayout && config.earnCountries.includes((me?.country ?? "").toUpperCase()) && (!abroad || !!rate)),
    earning: me ? earningStatus(me, config, now) : earningStatus({ points: 0, createdAt: now, country: "" }, config, now),
  };
}

/** Gifts you sent (anonymous ones still show who to, and that they were anonymous). */
export async function giftsSent(viewer: IUser, before?: string): Promise<{ items: GiftSentDTO[]; hasMore: boolean }> {
  assertGiftsOn();
  const q: Record<string, unknown> = { fromId: viewer._id, status: "sent" };
  if (before) q.createdAt = { $lt: new Date(before) };
  const rows = await GiftSend.find(q).sort({ createdAt: -1 }).limit(PAGE + 1).lean<IGiftSend[]>();
  return { items: await receivedDtos(rows.slice(0, PAGE), true), hasMore: rows.length > PAGE };
}

/**
 * Ask for everything available to be paid to a bank account. Requests made by the end of a month are paid on the 3rd
 * of the next month. One request at a time; the account name comes from the bank when Paystack is set up.
 */
export async function requestGiftPayout(viewer: IUser, input: z.infer<typeof payoutRequestSchema>): Promise<GiftEarningsDTO> {
  assertEarningsOn();
  await rateLimitShared(`gift-payout:${sid(viewer._id)}`, 5, DAY_MS);
  if (!(await earningsOn())) throw forbidden("Payouts from awards are paused for now. What you've earned is kept.");
  if (await Payout.exists({ kind: "gifts", requestedById: viewer._id, status: "requested" })) throw conflict("There's already a payout waiting. You can ask again once it's paid.");
  const config = await getGiftConfig();
  const me = await User.findById(viewer._id).select("payoutBank country").lean<Pick<IUser, "payoutBank" | "country">>();
  // payouts are for the countries earning is open in (Admin), like earning itself
  if (!config.earnCountries.includes((me?.country ?? "").toUpperCase())) throw forbidden(config.earnCountries.length === 1 && config.earnCountries[0] === "NG" ? "Payouts are only available in Nigeria for now." : "Payouts aren't open where you live yet.");
  // outside Nigeria: USDT to their wallet, in dollars at Google Play's rate (locked now)
  const abroad = (me?.country ?? "").toUpperCase() !== "NG";
  const rate = abroad ? await getNairaPerUsd() : null;
  if (abroad && !rate) throw badRequest("Dollar payouts aren't set up yet. Try again soon: what you've earned is kept.");
  let bank: PayoutBank;
  if (input.useSaved && me?.payoutBank && (!abroad || me.payoutBank.bankCode.startsWith("crypto:"))) bank = me.payoutBank;
  else if (abroad) {
    const net = cryptoNetwork(input.network);
    if (!net) throw new ApiError(422, "Pick the network: USDT on TRON (TRC-20) or USDT on BNB Chain (BEP-20).", { errors: { network: "Required" } });
    const address = (input.address ?? "").trim();
    if (!net.pattern.test(address)) throw new ApiError(422, `That doesn't look like a ${net.name} address. Copy it again from your wallet (it starts with ${net.example}).`, { errors: { address: "Check it" } });
    bank = { bankCode: `crypto:${net.id}`, bankName: net.name, accountNumber: address, accountName: "Crypto wallet" };
    await User.updateOne({ _id: viewer._id }, { $set: { payoutBank: bank } });
  } else {
    if (!input.accountNumber || !/^\d{10}$/.test(input.accountNumber)) throw new ApiError(422, "Enter the 10-digit account number.", { errors: { accountNumber: "10 digits" } });
    if (!input.bankName) throw new ApiError(422, "Pick the bank.", { errors: { bankCode: "Required" } });
    // the bank says whose account it is, through Flutterwave (Dec 2026: Paystack is retired); the typed name is only
    // kept, marked unchecked for the admin who pays it, when the bank can't be asked
    const { lookUpAccount } = await import("./money.service");
    const typed = (input.accountName ?? "").trim();
    const r = await lookUpAccount(input.bankCode, input.accountNumber);
    if (r.status === "not_found") throw new ApiError(422, "That account number doesn't match the bank. Check both.", { errors: { accountNumber: "Not found at this bank" } });
    if (r.status !== "found" && !typed) throw new ApiError(422, "Enter the name on the account.", { errors: { accountName: "Required" } });
    bank = r.status === "found" ? { bankCode: input.bankCode ?? "", bankName: input.bankName, accountNumber: input.accountNumber, accountName: r.accountName } : { bankCode: input.bankCode ?? "", bankName: input.bankName, accountNumber: input.accountNumber, accountName: typed, nameChecked: false };
    await User.updateOne({ _id: viewer._id }, { $set: { payoutBank: bank } });
  }
  const now = new Date();
  const releasable = await Payout.find({ kind: "gifts", requestedById: viewer._id, status: "rejected" }).distinct("_id");
  const eligible = await GiftSend.find({ toId: viewer._id, status: "sent", holdUntil: { $lte: now }, $or: [{ payoutId: null }, { payoutId: { $in: releasable } }] }).select("_id receiverAmount").lean<Pick<IGiftSend, "_id" | "receiverAmount">[]>();
  const amount = eligible.reduce((t, g) => t + g.receiverAmount, 0);
  if (amount < config.minPayout) throw badRequest(`The smallest payout is ${naira(config.minPayout)}. You have ${naira(amount)} available.`);
  const dueOn = payoutDayFor(now);
  // the payout and its gifts together, or neither: a second request at the same moment hits the one-open-payout index,
  // and gifts taken by another request in between make this one start again
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const [payout] = await Payout.create([{ kind: "gifts", communityId: null, requestedById: viewer._id, amount, bank, dueOn, ...(rate ? { usd: toUsd(amount, rate), rate } : {}) }], { session });
      const ids = eligible.map((g) => g._id);
      const r = await GiftSend.updateMany({ _id: { $in: ids }, $or: [{ payoutId: null }, { payoutId: { $in: releasable } }] }, { $set: { payoutId: payout._id } }, { session });
      if (r.modifiedCount !== ids.length) throw conflict("Your earnings changed while you asked. Try again.");
    });
  } catch (e) {
    if ((e as { code?: number })?.code === 11000) throw conflict("There's already a payout waiting. You can ask again once it's paid.");
    throw e;
  } finally {
    await session.endSession();
  }
  return getEarnings(viewer);
}

/** After an admin marks a gifts payout paid or turns it down (money.service decidePayout). */
export async function afterPayoutDecision(p: IPayout, admin: IUser) {
  if (p.status === "rejected") await GiftSend.updateMany({ payoutId: p._id }, { $set: { payoutId: null } });
  notify(
    [p.requestedById],
    p.status === "paid"
      ? p.usd
        ? { title: `$${p.usd.toFixed(2)} award earnings sent to your wallet`, body: `${p.bank.bankName}. Transaction ${p.reference}.`, data: { href: "/settings?tab=earnings" } }
        : { title: `${naira(p.amount)} award earnings paid to ${p.bank.bankName}`, body: `Transfer reference ${p.reference}.`, data: { href: "/settings?tab=earnings" } }
      : { title: "Your award earnings payout was turned down", body: p.note, data: { href: "/settings?tab=earnings" } },
    { actorId: admin._id, category: "gifts", ref: `payout:${sid(p._id)}` },
  );
}

/**
 * Daily (cron): every gifts payout whose window has opened (the 1st-10th of its month, lib/gifts) is listed for
 * admins (Admin → Payouts) and its owner hears it's being paid. Running it twice lists nothing twice.
 */
export async function monthlyGiftPayouts(now = new Date()): Promise<{ listed: number; amount: number }> {
  // each request is due on its own day (lib/gifts payoutDayFor: the 10th, two months on); an older one with no day set
  // keeps the old rule (made before this month)
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  // listed from the day its payout window opens (lib/gifts PAYOUT_WINDOW_START: the 1st of its month), so it can be
  // sent any day up to its due day
  const windowOpen = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const listUpTo = now.getUTCDate() >= PAYOUT_WINDOW_START ? new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)) : windowOpen;
  const due = await Payout.find({ kind: "gifts", status: "requested", listedAt: null, $or: [{ dueOn: { $lt: listUpTo } }, { dueOn: null, createdAt: { $lt: monthStart } }] }).lean<IPayout[]>();
  if (!due.length) return { listed: 0, amount: 0 };
  await Payout.updateMany({ _id: { $in: due.map((p) => p._id) } }, { $set: { listedAt: now } });
  const amount = due.reduce((t, p) => t + p.amount, 0);
  for (const p of due) notify([p.requestedById], { title: p.usd ? `Your $${p.usd.toFixed(2)} award earnings are being sent ${payoutDayLabel(p.dueOn ?? now)}` : `Your ${naira(p.amount)} award earnings are being paid ${payoutDayLabel(p.dueOn ?? now)}`, body: `To ${p.bank.bankName} ${mask(p.bank.accountNumber)}.`, data: { href: "/settings?tab=earnings" } }, { category: "gifts", ref: `payout:${sid(p._id)}` });
  const admins = await User.find({ email: { $in: [...adminEmails()] } }).select("_id").lean<{ _id: Types.ObjectId }[]>();
  notify(admins.map((a) => a._id), { title: `${due.length} award ${due.length === 1 ? "payout" : "payouts"} to send by the ${PAYOUT_DAY}th`, body: `${naira(amount)} in all. Admin, Payouts.`, data: { href: "/admin/payouts" } }, { category: "admin", ref: "gift-payouts" });
  return { listed: due.length, amount };
}

/* ------------------------------- admins ------------------------------- */

export async function adminGrantHype(admin: IUser, userId: string, amount: number, note: string) {
  const u = oid(userId) ? await User.findById(oid(userId)).select("_id").lean() : null;
  if (!u) throw notFound("No such person.");
  const balance = await move(u._id as Types.ObjectId, Math.round(amount), amount >= 0 ? "grant" : "revoke", note || (amount >= 0 ? "Given by Klique" : "Taken back by Klique"), null, admin._id);
  if (balance === null) throw badRequest("They don't have that much Hype.");
  // Hype Klique gives is free Hype (it never becomes money for whoever gets their awards); taking some back takes that first
  if (amount > 0) await User.updateOne({ _id: u._id }, { $inc: { freeHype: Math.round(amount) } });
  else await spendFree(u._id as Types.ObjectId, Math.round(-amount));
  return { balance };
}

/**
 * A site admin takes Hype away (Dec 2026, Admin → People): a number or all of it, with a reason they see. Never below
 * zero: if they've spent some, only what's left goes, and the answer says how much. It's in their Hype history; awards
 * already sent, and what others earned from them, stay as they are.
 */
export async function adminRemoveHype(admin: IUser, userId: string, amount: number | "all", reason: string): Promise<{ removed: number; balance: number }> {
  const why = reason.trim();
  if (!why) throw badRequest("Say why: they see it.");
  const id = oid(userId);
  const u = id ? await User.findById(id).select("_id giftHype").lean<Pick<IUser, "_id" | "giftHype">>() : null;
  if (!u) throw notFound("No such person.");
  // what's there right now (twice at most: their balance can change while this runs)
  for (let i = 0; i < 2; i++) {
    const have = i === 0 ? (u.giftHype ?? 0) : ((await User.findById(u._id).select("giftHype").lean<Pick<IUser, "giftHype">>())?.giftHype ?? 0);
    if (have <= 0) throw badRequest("They have no Hype to remove.");
    const take = amount === "all" ? have : Math.min(have, Math.round(amount));
    if (take <= 0) throw badRequest("Enter how much Hype to remove.");
    const balance = await move(u._id as Types.ObjectId, -take, "revoke", why, null, admin._id);
    if (balance === null) continue;
    await spendFree(u._id as Types.ObjectId, take);
    accountChanged(u._id as Types.ObjectId);
    notify([u._id as Types.ObjectId], { title: `Klique removed ${take.toLocaleString("en-NG")} Hype`, body: `Reason: ${why}`, data: { href: "/settings?tab=hype" } }, { category: "points", ref: `hype-revoke:${sid(u._id)}` });
    return { removed: take, balance };
  }
  throw conflict("Their Hype just changed. Try again.");
}

type Range = { from?: string; to?: string };
const rangeOf = (r: Range) => {
  const q: Record<string, Date> = {};
  if (r.from) q.$gte = new Date(r.from);
  if (r.to) q.$lt = new Date(+new Date(r.to) + DAY_MS);
  return Object.keys(q).length ? q : null;
};

/**
 * Admin → Gifts: Hype bought (₦ and count by day or month, by platform), who bought, gifts sent (with anonymous
 * senders shown, for fraud and refund checks), and Klique's share against what receivers are owed and were paid.
 */
export async function adminGiftsReport(r: Range & { group?: "day" | "month" }): Promise<AdminGiftsReportDTO> {
  const when = rangeOf(r);
  const paidQ: Record<string, unknown> = { status: "paid", ...(when ? { paidAt: when } : {}) };
  const sentQ: Record<string, unknown> = { status: "sent", ...(when ? { createdAt: when } : {}) };
  const fmt = r.group === "month" ? "%Y-%m" : "%Y-%m-%d";
  const [byPlatform, series, purchases, sends, split, paidOut] = await Promise.all([
    HypeTopup.aggregate<{ _id: string; amount: number; fee: number; hype: number; count: number }>([{ $match: paidQ }, { $group: { _id: "$platform", amount: { $sum: "$amount" }, fee: { $sum: "$storeFee" }, hype: { $sum: "$hype" }, count: { $sum: 1 } } }]),
    HypeTopup.aggregate<{ _id: string; amount: number; count: number }>([{ $match: paidQ }, { $group: { _id: { $dateToString: { format: fmt, date: "$paidAt" } }, amount: { $sum: "$amount" }, count: { $sum: 1 } } }, { $sort: { _id: 1 } }]),
    HypeTopup.find(paidQ).sort({ paidAt: -1 }).limit(300).lean<IHypeTopup[]>(),
    GiftSend.find(sentQ).sort({ createdAt: -1 }).limit(300).lean<IGiftSend[]>(),
    GiftSend.aggregate<{ value: number; receivers: number; klique: number; count: number }>([{ $match: sentQ }, { $group: { _id: null, value: { $sum: "$price" }, receivers: { $sum: "$receiverAmount" }, klique: { $sum: "$kliqueAmount" }, count: { $sum: { $ifNull: ["$count", 1] } } } }]),
    Payout.aggregate<{ _id: string; amount: number }>([{ $match: { kind: "gifts", ...(when ? { createdAt: when } : {}) } }, { $group: { _id: "$status", amount: { $sum: "$amount" } } }]),
  ]);
  const people = await loadBriefs([...purchases.map((p) => p.userId), ...sends.flatMap((s) => [s.fromId, s.toId])]);
  const communities = new Map((await Community.find({ _id: { $in: sends.flatMap((s) => (s.communityId ? [s.communityId] : [])) } }).select("slug name").lean<Pick<ICommunity, "_id" | "slug" | "name">[]>()).map((c) => [sid(c._id), c]));
  const s = split[0];
  const paid = paidOut.find((x) => x._id === "paid")?.amount ?? 0;
  const requested = paidOut.find((x) => x._id === "requested")?.amount ?? 0;
  return {
    bought: {
      total: { amount: byPlatform.reduce((t, x) => t + x.amount, 0), count: byPlatform.reduce((t, x) => t + x.count, 0), hype: byPlatform.reduce((t, x) => t + x.hype, 0), storeFees: byPlatform.reduce((t, x) => t + x.fee, 0) },
      byPlatform: (["web", "apple", "google"] as const).map((p) => {
        const x = byPlatform.find((y) => y._id === p);
        return { platform: p, amount: x?.amount ?? 0, fees: x?.fee ?? 0, count: x?.count ?? 0, hype: x?.hype ?? 0 };
      }),
      series: series.map((x) => ({ period: x._id, amount: x.amount, count: x.count })),
    },
    purchases: purchases.map((p) => ({ id: sid(p._id), user: people.get(sid(p.userId)) ?? GHOST, platform: p.platform, pack: p.pack, hype: p.hype, amount: p.amount, storeFee: p.storeFee, reference: p.reference, test: p.test, paidAt: (p.paidAt ?? p.createdAt).toISOString() })),
    sends: sends.map((g) => {
      const c = g.communityId ? communities.get(sid(g.communityId)) : null;
      return { id: sid(g._id), from: people.get(sid(g.fromId)) ?? GHOST, to: people.get(sid(g.toId)) ?? GHOST, anonymous: g.anonymous, gift: { name: g.giftName, emoji: g.emoji }, price: g.price, receiverAmount: g.receiverAmount, kliqueAmount: g.kliqueAmount, target: { type: g.target.type, id: sid(g.target.id) }, community: c ? { slug: c.slug, name: c.name } : null, createdAt: g.createdAt.toISOString() };
    }),
    split: { giftValue: s?.value ?? 0, count: s?.count ?? 0, klique: s?.klique ?? 0, receivers: s?.receivers ?? 0, receiversPaid: paid, receiversRequested: requested, receiversOwed: Math.max(0, (s?.receivers ?? 0) - paid) },
  };
}

/** CSV of the purchases or the gifts sent, with the same filters. */
export async function adminGiftsCsv(kind: "purchases" | "sends", r: Range): Promise<string> {
  const rep = await adminGiftsReport({ ...r });
  const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  if (kind === "purchases") return ["date,user,handle,platform,pack,hype,amount_naira,store_fee_naira,reference,test", ...rep.purchases.map((p) => [p.paidAt, p.user.displayName, p.user.handle, p.platform, p.pack, p.hype, p.amount, p.storeFee, p.reference, p.test].map(esc).join(","))].join("\n");
  return ["date,from,from_handle,anonymous,to,to_handle,award,price_naira,receiver_naira,klique_naira,target,community", ...rep.sends.map((g) => [g.createdAt, g.from.displayName, g.from.handle, g.anonymous, g.to.displayName, g.to.handle, g.gift.name, g.price, g.receiverAmount, g.kliqueAmount, `${g.target.type}:${g.target.id}`, g.community?.name ?? ""].map(esc).join(","))].join("\n");
}


/** A webhook from Flutterwave or OPay named this top-up: check with that company and add the Hype if it's paid. */
export async function settleTopup(reference: string): Promise<boolean> {
  const t = await HypeTopup.findOne({ reference }).lean<IHypeTopup>();
  if (!t || t.status === "paid" || t.platform !== "web" || !providerConnected(t.provider ?? "paystack")) return false;
  return fulfilTopup(reference, await checkCharge(t.provider ?? "paystack", reference));
}
