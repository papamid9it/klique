import "server-only";
import { chargeFor, getFx, paidInFull } from "./fx.service";
import { hypeUsd } from "@/lib/fx";
import { randomBytes } from "node:crypto";
import mongoose, { Types } from "mongoose";
import type { z } from "zod";
import { HYPE_ENABLED, HYPE_NAIRA, TOPUP_MAX, TOPUP_MIN, hypeConfigOf, hypeForNaira, type HypeConfig } from "@/lib/hype";
import type { AdminHypeReportDTO, AdminStuckTopupDTO, HypeBalanceDTO, HypeEntryDTO } from "@/lib/types";
import { appUrl } from "../env";
import { pickProvider, providerConnected, webPaymentsOn } from "./payments-setting";
import { checkCharge, startCharge } from "./pay";
import { ApiError, badRequest, conflict, forbidden, notFound } from "../http/errors";
import { rateLimitShared } from "../http/rate-limit";
import { AppSetting } from "../models/AppSetting";
import { HypeEntry, HypeTopup, type HypeEntryKind, type IHypeEntry, type IHypeTopup } from "../models/Hype";
import { User, type IUser } from "../models/User";
import { GHOST, loadBriefs } from "../serializers";
import type { hypeConfigSchema, hypeStoreTopupSchema, hypeTopupSchema } from "../validators/schemas";
import { sid } from "./helpers";
import { paystack } from "./promotions.service";
import { notify } from "./push.service";
import { accountChanged } from "./realtime";
import { appleSale, googleSale, storeBillingStatus, testSalesAllowed } from "./store-billing.service";
import { createHash } from "node:crypto";

/**
 * Hype (lib/hype.ts has the rules): the balance, top-ups on the website and in the phone app, and what site admins
 * can do with it. The balance only ever moves through `move()`: one atomic $inc on the user (never below zero) plus one
 * line in the history. Shop looks, causes, digital unlocks and paid groups spend it through moveHype.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
/** the settings row keeps its old name (it once held award settings too, now ignored) */
const CONFIG_KEY = "giftConfig";
const naira = (n: number) => `₦${n.toLocaleString("en-NG")}`;
const oid = (id: string) => (Types.ObjectId.isValid(id) ? new Types.ObjectId(id) : null);
function assertHypeOn() {
  if (!HYPE_ENABLED) throw forbidden("Hype is switched off for now.");
}

/* ------------------------------ settings ------------------------------ */

export async function getHypeConfig(): Promise<HypeConfig> {
  const row = await AppSetting.findById(CONFIG_KEY).lean();
  return hypeConfigOf(row?.value);
}

export async function setHypeConfig(input: z.infer<typeof hypeConfigSchema>): Promise<HypeConfig> {
  const now = await getHypeConfig();
  const next = hypeConfigOf({ ...now, ...input, storeFeePercent: { ...now.storeFeePercent, ...(input.storeFeePercent ?? {}) } });
  await AppSetting.updateOne({ _id: CONFIG_KEY }, { $set: { value: next } }, { upsert: true });
  return next;
}

/* ------------------------------- balance ------------------------------- */

/** Moves someone's Hype (never below zero): the new balance, or null when there isn't enough. Causes, shops and paid groups use it. */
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

const entryDto = (e: IHypeEntry): HypeEntryDTO => ({ id: sid(e._id), amount: e.amount, balanceAfter: e.balanceAfter, kind: e.kind, note: e.note, createdAt: e.createdAt.toISOString(), ...(e.kind === "cause" && e.amount < 0 && e.ref?.startsWith("cause:") ? { giftId: e.ref.slice(6) } : {}) });

/** Ties an in-app Hype purchase to one person (a UUID: the only shape Apple accepts). */
export function hypeStoreToken(userId: string): string {
  const h = createHash("sha256").update(`klique-hype:${userId}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** Hype history, a page at a time ("Show more" for older) */
const HYPE_PAGE = 10;

export async function getHypeWallet(viewer: IUser, before?: string): Promise<HypeBalanceDTO> {
  assertHypeOn();
  const config = await getHypeConfig();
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
    history: await withRefunds(viewer._id, rows.slice(0, HYPE_PAGE).map(entryDto)),
    hasMore: rows.length > HYPE_PAGE,
  };
}

/** a gift already refunded: no "Problem with this gift?" on it (one look for the page) */
async function withRefunds(userId: Types.ObjectId, list: HypeEntryDTO[]): Promise<HypeEntryDTO[]> {
  const gifts = list.flatMap((h) => (h.giftId ? [`cause-refund:${h.giftId}`] : []));
  if (!gifts.length) return list;
  const back = new Set((await HypeEntry.find({ userId, ref: { $in: gifts } }).select("ref").lean<{ ref: string }[]>()).map((r) => r.ref.slice("cause-refund:".length)));
  return back.size ? list.map((h) => (h.giftId && back.has(h.giftId) ? { ...h, giftId: undefined } : h)) : list;
}

/* ------------------------------- top-ups ------------------------------- */

/** A website top-up: a pack or any amount up to ₦500,000. Paystack checkout; the Hype lands once it's paid. */
export async function startTopup(viewer: IUser, input: z.infer<typeof hypeTopupSchema>): Promise<{ authorizationUrl: string; reference: string }> {
  assertHypeOn();
  await rateLimitShared(`hype-topup:${sid(viewer._id)}`, 20, 60 * 60 * 1000);
  if (!(await webPaymentsOn())) throw badRequest("Buy Hype in the Klique app for now.");
  const config = await getHypeConfig();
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
  // from a shop, a cause or a paid group: back to the same page (only ever this site), which checks the payment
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
  notify([claimed.userId], { title: `${claimed.hype.toLocaleString("en-NG")} Hype added`, body: "Spend it on shop looks, causes and paid groups.", data: { href: "/settings?tab=hype" } }, { category: "points", ref: `hype:${claimed.reference}` });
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
    console.warn("[hype] amount mismatch", reference, paid.currency, paid.amount, t.charge?.minor ?? t.amount * 100);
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
 * Look again at stuck top-ups and credit the ones that were paid (the daily cron, and Admin → Hype). Website ones are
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
      console.warn("[hype] retry failed", row.reference, (e as Error).message);
    }
  }
  return { checked: rows.length, credited };
}

/**
 * For Admin → Hype: top-ups known to be paid but without their Hype yet (an old one with no Hype in the history, or a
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
type SaleCheck = (input: z.infer<typeof hypeStoreTopupSchema>) => Promise<{ id: string; productId: string; accountToken: string | null; test: boolean; refunded: boolean; pending: boolean }>;
let checkSale: SaleCheck = (input) => (input.platform === "apple" ? appleSale(input.transactionId) : googleSale(input.productId, input.purchaseToken));
/** tests only */
export const setSaleCheckForTests = (fn: SaleCheck | null) => {
  checkSale = fn ?? ((input) => (input.platform === "apple" ? appleSale(input.transactionId) : googleSale(input.productId, input.purchaseToken)));
};

/**
 * A Hype pack bought in the phone app: ask the store what it really was, then credit it once per store transaction.
 * The phone only finishes (consumes) the purchase once this succeeds. Safe to call again for the same purchase.
 */
export async function storeTopup(viewer: IUser, input: z.infer<typeof hypeStoreTopupSchema>): Promise<{ balance: number; hype: number }> {
  assertHypeOn();
  await rateLimitShared(`hype-store:${sid(viewer._id)}`, 60, 60 * 60 * 1000);
  const sale = await checkSale(input);
  if (sale.test && !testSalesAllowed()) throw new ApiError(402, "That was a test purchase, so it can't add Hype.", { code: "store_test" });
  if (sale.refunded) throw new ApiError(402, "That purchase was refunded.", { code: "store_refunded" });
  if (sale.pending) throw new ApiError(409, "Your payment is still going through. Your Hype lands once it's done.", { code: "store_pending" });
  if (sale.accountToken && sale.accountToken !== hypeStoreToken(sid(viewer._id))) throw new ApiError(409, "That purchase was made by a different account.", { code: "store_other_account" });
  const config = await getHypeConfig();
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
/* ------------------------------- admins ------------------------------- */

export async function adminGrantHype(admin: IUser, userId: string, amount: number, note: string) {
  const u = oid(userId) ? await User.findById(oid(userId)).select("_id").lean() : null;
  if (!u) throw notFound("No such person.");
  const balance = await move(u._id as Types.ObjectId, Math.round(amount), amount >= 0 ? "grant" : "revoke", note || (amount >= 0 ? "Given by Klique" : "Taken back by Klique"), null, admin._id);
  if (balance === null) throw badRequest("They don't have that much Hype.");
  // Hype Klique gives is free Hype (it never becomes money for a shop, cause or group it's spent in); taking some back takes that first
  if (amount > 0) await User.updateOne({ _id: u._id }, { $inc: { freeHype: Math.round(amount) } });
  else await spendFree(u._id as Types.ObjectId, Math.round(-amount));
  return { balance };
}
/**
 * A site admin takes Hype away (Dec 2026, Admin → People): a number or all of it, with a reason they see. Never below
 * zero: if they've spent some, only what's left goes, and the answer says how much. It's in their Hype history.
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

/** Admin → Hype: Hype bought (₦ and count by day or month, by platform) and who bought it. */
export async function adminHypeReport(r: Range & { group?: "day" | "month" }): Promise<AdminHypeReportDTO> {
  const when = rangeOf(r);
  const paidQ: Record<string, unknown> = { status: "paid", ...(when ? { paidAt: when } : {}) };
  const fmt = r.group === "month" ? "%Y-%m" : "%Y-%m-%d";
  const [byPlatform, series, purchases] = await Promise.all([
    HypeTopup.aggregate<{ _id: string; amount: number; fee: number; hype: number; count: number }>([{ $match: paidQ }, { $group: { _id: "$platform", amount: { $sum: "$amount" }, fee: { $sum: "$storeFee" }, hype: { $sum: "$hype" }, count: { $sum: 1 } } }]),
    HypeTopup.aggregate<{ _id: string; amount: number; count: number }>([{ $match: paidQ }, { $group: { _id: { $dateToString: { format: fmt, date: "$paidAt" } }, amount: { $sum: "$amount" }, count: { $sum: 1 } } }, { $sort: { _id: 1 } }]),
    HypeTopup.find(paidQ).sort({ paidAt: -1 }).limit(300).lean<IHypeTopup[]>(),
  ]);
  const people = await loadBriefs(purchases.map((p) => p.userId));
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
  };
}

/** CSV of the Hype purchases, with the same filters. */
export async function adminHypeCsv(r: Range): Promise<string> {
  const rep = await adminHypeReport({ ...r });
  // (a display name starting with = + - @ would run as a formula in Excel: kept as text, Dec 2026)
  const esc = (v: unknown) => {
    const s = String(v ?? "");
    return `"${(typeof v !== "number" && /^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
  };
  return ["date,user,handle,platform,pack,hype,amount_naira,store_fee_naira,reference,test", ...rep.purchases.map((p) => [p.paidAt, p.user.displayName, p.user.handle, p.platform, p.pack, p.hype, p.amount, p.storeFee, p.reference, p.test].map(esc).join(","))].join("\n");
}

/** A webhook from Flutterwave or OPay named this top-up: check with that company and add the Hype if it's paid. */
export async function settleTopup(reference: string): Promise<boolean> {
  const t = await HypeTopup.findOne({ reference }).lean<IHypeTopup>();
  if (!t || t.status === "paid" || t.platform !== "web" || !providerConnected(t.provider ?? "paystack")) return false;
  return fulfilTopup(reference, await checkCharge(t.provider ?? "paystack", reference));
}

