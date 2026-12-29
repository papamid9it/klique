import "server-only";
import { getNairaPerUsd } from "./fx.service";
import { Types } from "mongoose";
import type { z } from "zod";
import { DEFAULT_MONEY_CONFIG, moneyConfigOf, type MoneyConfig } from "@/lib/money";
import { cryptoNetwork, payoutDayFor } from "@/lib/hype";
import type { CommunityEarningsDTO, CommunityMoneyDTO, DonationButtonDTO, EarningsPeriod, EarningsSourceDTO, PaymentDTO, PayoutDTO } from "@/lib/types";
import { communityPayoutsOn, donationsOn, providerConnected } from "./payments-setting";
import { ApiError, badRequest, conflict, forbidden, notFound } from "../http/errors";
import { rateLimitShared } from "../http/rate-limit";
import { AppSetting } from "../models/AppSetting";
import { Community, type ICommunity } from "../models/Community";
import { Event, type IEvent } from "../models/Event";
import { Membership } from "../models/Membership";
import { DonationButton, Payment, Payout, type IDonationButton, type IPayment, type IPayout, type PayoutBank } from "../models/Money";
import { User, type IUser } from "../models/User";
import { isSiteAdmin } from "../policies/hosting";
import { loadBriefs, GHOST } from "../serializers";
import type { moneyConfigSchema, payoutRequestSchema } from "../validators/schemas";
import { sid } from "./helpers";
import { isKlique } from "./klique.service";
import { flutterwave, paystack } from "./promotions.service";
import { notify } from "./push.service";
import { resolveSpaceFor } from "./spaces.service";

/**
 * Money for communities (lib/money). Donations go to one of a community's donation buttons, paid on Paystack; Klique
 * keeps its fee (fixed per payment when it's made), and the rest builds the community's balance with its causes, shop
 * sales and paid groups. Its owner asks for a payout, which claims every paid payment not yet paid out; a site admin
 * sends the transfer and marks it paid. Donations can't be refunded. (Chipping in toward events was removed, Dec 2026.) The money only ever moves on Paystack's word: a payment counts once Paystack confirms
 * it in full (the redirect back, or the webhook), never because the browser says so.
 *
 * Bank account names and the bank list for payouts come from Flutterwave (see lookUpAccount and listBanks).
 */

const CONFIG_KEY = "moneyConfig";
const naira = (n: number) => `₦${n.toLocaleString("en-NG")}`;

export async function getMoneyConfig(): Promise<MoneyConfig> {
  const row = await AppSetting.findById(CONFIG_KEY).lean();
  return moneyConfigOf(row?.value ?? DEFAULT_MONEY_CONFIG);
}

export async function setMoneyConfig(input: z.infer<typeof moneyConfigSchema>): Promise<MoneyConfig> {
  const next = moneyConfigOf({ ...(await getMoneyConfig()), ...input });
  await AppSetting.updateOne({ _id: CONFIG_KEY }, { $set: { value: next } }, { upsert: true });
  return next;
}

/* ------------------------------ who may ------------------------------ */

const NO_MONEY_EXPLICIT = "Communities with explicit content can't take contributions or payouts on Klique.";

async function managedCommunity(viewer: IUser, slug: string) {
  const { space, access } = await resolveSpaceFor(viewer, slug);
  if (space.sub) throw notFound("Money lives in the community, not in a group.");
  if (!access.canManage && !isSiteAdmin(viewer)) throw forbidden("Only this community's owner and admins can do that.");
  if (isKlique(space.community)) throw forbidden("Klique itself doesn't take contributions.");
  if (space.community.explicit) throw forbidden(NO_MONEY_EXPLICIT);
  return { community: space.community, access };
}

/* ------------------------------ shapes ------------------------------ */

const buttonDto = (b: IDonationButton): DonationButtonDTO => ({ id: sid(b._id), title: b.title, description: b.description, goal: b.goal ?? null, raised: b.raised, donors: b.donors, active: b.active });

async function paymentDtos(rows: IPayment[]): Promise<PaymentDTO[]> {
  const people = await loadBriefs(rows.filter((r) => !(r.kind === "donation" && r.message === "anonymous")).map((r) => r.userId));
  const events = new Map((await Event.find({ _id: { $in: rows.map((r) => r.eventId).filter(Boolean) } }).select("title").lean<Pick<IEvent, "_id" | "title">[]>()).map((e) => [sid(e._id), e.title]));
  const buttons = new Map((await DonationButton.find({ _id: { $in: rows.map((r) => r.buttonId).filter(Boolean) } }).select("title").lean<Pick<IDonationButton, "_id" | "title">[]>()).map((b) => [sid(b._id), b.title]));
  // a gift given anonymously: nobody here sees who (Dec 2026: the money page showed the giver's name)
  const hidden = (r: IPayment) => r.kind === "donation" && r.message === "anonymous";
  return rows.map((r) => ({
    id: sid(r._id),
    kind: r.kind,
    user: hidden(r) ? { ...GHOST, handle: "someone", displayName: "Someone" } : (people.get(sid(r.userId)) ?? GHOST),
    amount: r.amount,
    fee: r.fee,
    net: r.net,
    quantity: r.quantity,
    message: r.message,
    status: r.status,
    createdAt: r.createdAt.toISOString(),
    forTitle: r.kind === "shop" ? `Shop: ${r.message || "an item"}` : r.kind === "group" ? `Paid group: ${r.message || "a group"}` : r.eventId ? (events.get(sid(r.eventId)) ?? "An event") : r.buttonId ? (buttons.get(sid(r.buttonId)) ?? "Donation") : "Donation",
    eventId: r.eventId ? sid(r.eventId) : null,
  }));
}

const mask = (acct: string) => (acct.length > 4 ? `••••${acct.slice(-4)}` : acct);

async function payoutDtos(rows: IPayout[], full = false): Promise<PayoutDTO[]> {
  const people = full ? await loadBriefs(rows.map((r) => r.requestedById)) : new Map();
  const communities = full ? new Map((await Community.find({ _id: { $in: rows.flatMap((r) => (r.communityId ? [r.communityId] : [])) } }).select("slug name").lean<Pick<ICommunity, "_id" | "slug" | "name">[]>()).map((c) => [sid(c._id), c])) : new Map<string, Pick<ICommunity, "_id" | "slug" | "name">>();
  return rows.map((r) => ({
    id: sid(r._id),
    amount: r.amount,
    usd: r.usd ?? null,
    rate: r.rate ?? null,
    status: r.status,
    bank: { bankName: r.bank.bankName, accountName: r.bank.accountName, bankCode: r.bank.bankCode, ...(r.bank.nameChecked === false ? { nameChecked: false } : {}), accountNumber: full ? r.bank.accountNumber : mask(r.bank.accountNumber) },
    reference: r.reference,
    note: r.note,
    createdAt: r.createdAt.toISOString(),
    decidedAt: r.decidedAt?.toISOString() ?? null,
    kind: r.kind ?? "community",
    dueOn: r.dueOn?.toISOString() ?? null,
    ...(full ? { community: !r.communityId ? undefined : (() => { const c = communities.get(sid(r.communityId)); return c ? { slug: c.slug, name: c.name } : { slug: "", name: "Deleted community" }; })(), requestedBy: people.get(sid(r.requestedById)) ?? GHOST } : {}),
  }));
}

/* ------------------------------ receipts ------------------------------ */

const PART_NAME: Record<string, string> = { shop: "Shop sales", group: "Paid groups", donation: "Causes" };

/**
 * A paid payout's receipt (Dec 2026): for the community's owner and admins, and Klique's admins. What it was made of
 * (shop sales, paid groups, causes), Klique's cut, refunds taken back, where it went (the account partly hidden).
 */
export async function payoutReceipt(viewer: IUser, id: string) {
  const p = Types.ObjectId.isValid(id) ? await Payout.findById(id).lean<IPayout>() : null;
  if (!p || !p.communityId) throw notFound("We couldn't find that payout.");
  const c = await Community.findById(p.communityId).select("slug name ownerId").lean<Pick<ICommunity, "_id" | "slug" | "name" | "ownerId">>();
  if (!isSiteAdmin(viewer)) {
    if (!c) throw notFound("We couldn't find that payout.");
    const { access } = await resolveSpaceFor(viewer, c.slug);
    if (!access.canManage) throw forbidden("Only the community's owner and admins can see its receipts.");
  }
  if (p.status !== "paid") throw badRequest("A receipt comes once the payout is paid.");
  const rows = await Payment.aggregate<{ _id: string; gross: number; fee: number; net: number; n: number }>([
    { $match: { payoutId: p._id } },
    { $group: { _id: "$kind", gross: { $sum: "$amount" }, fee: { $sum: "$fee" }, net: { $sum: "$net" }, n: { $sum: 1 } } },
  ]);
  const parts = rows.map((r) => ({ name: PART_NAME[r._id] ?? r._id, count: r.n, gross: r.gross, fee: r.fee, net: r.net }));
  return {
    receiptNo: `KQ-${sid(p._id).slice(-8).toUpperCase()}`,
    community: c ? { name: c.name, slug: c.slug } : { name: "A community that was deleted", slug: "" },
    requestedAt: p.createdAt.toISOString(),
    paidAt: p.decidedAt?.toISOString() ?? null,
    reference: p.reference,
    amount: p.amount,
    usd: p.usd ?? null,
    rate: p.rate ?? null,
    parts,
    kliqueCut: parts.reduce((t, x) => t + x.fee, 0),
    gross: parts.reduce((t, x) => t + x.gross, 0),
    refundsTakenBack: p.clawback ?? 0,
    sentTo: { bankName: p.bank.bankName, accountName: p.bank.accountName, account: mask(p.bank.accountNumber) },
  };
}

/* ------------------------------ paying ------------------------------ */

/** Count a payment once Paystack says it's paid in full (the webhook and the redirect can both arrive: only the first counts). */
async function settle(p: IPayment, paidAt: Date): Promise<boolean> {
  const claimed = await Payment.findOneAndUpdate({ _id: p._id, status: "pending" }, { $set: { status: "paid", paidAt } }, { returnDocument: "after" }).lean<IPayment>();
  if (!claimed) return false;
  if (claimed.buttonId) await DonationButton.updateOne({ _id: claimed.buttonId }, { $inc: { raised: claimed.amount, donors: 1 } });
  const community = await Community.findById(claimed.communityId).select("name slug").lean<Pick<ICommunity, "name" | "slug">>();
  const what = "donation";
  // the people who run it hear about money coming in, bundled
  const staff = await Membership.find({ communityId: claimed.communityId, subcommunityId: null, status: "active", role: { $in: ["owner", "admin"] } }).select("userId").lean<{ userId: Types.ObjectId }[]>();
  notify(
    staff.map((m) => m.userId).filter((id) => sid(id) !== sid(claimed.userId)),
    { title: `${naira(claimed.amount)} ${what} to ${community?.name ?? "your community"}`, body: claimed.message ? `"${claimed.message}"` : `${naira(claimed.net)} after Klique's fee.`, data: { href: `/communities/${community?.slug}?view=dashboard` } },
    { actorId: claimed.userId, category: "admin", groupKey: `money:${sid(claimed.communityId)}`, many: (n) => `${n} payments to ${community?.name ?? "your community"}`, ref: `money:${sid(claimed.communityId)}` },
  );
  notify([claimed.userId], { title: `Thank you for your ${what}`, body: `${naira(claimed.amount)} to ${community?.name ?? "the community"}. Reference ${claimed.reference}.`, data: { href: claimed.eventId ? `/events/${sid(claimed.eventId)}` : `/communities/${community?.slug}` } }, { category: "community", ref: `receipt:${claimed.reference}` });
  return true;
}

/** Paystack's answer for a checkout (redirect or webhook): count it if it's fully paid in naira. */
export async function fulfilPayment(reference: string, paid: { status: string; amount: number; currency: string; paid_at?: string }) {
  const p = await Payment.findOne({ reference }).lean<IPayment>();
  if (!p || paid.status !== "success") return;
  if (paid.currency !== "NGN" || paid.amount < p.amount * 100) {
    console.warn("[money] amount mismatch", reference, paid.amount, p.amount * 100);
    return;
  }
  await settle(p, paid.paid_at ? new Date(paid.paid_at) : new Date());
}

/** Back from Paystack: check with Paystack directly (never trust the redirect alone). */
export async function verifyPayment(viewer: IUser, reference: string): Promise<{ paid: boolean; kind: IPayment["kind"]; amount: number }> {
  const p = await Payment.findOne({ reference }).lean<IPayment>();
  if (!p || sid(p.userId) !== sid(viewer._id)) throw notFound("We couldn't find that payment.");
  if (p.status === "pending") {
    const data = await paystack<{ status: string; amount: number; currency: string; paid_at?: string }>(`/transaction/verify/${encodeURIComponent(reference)}`);
    await fulfilPayment(reference, data);
  }
  const now = await Payment.findById(p._id).select("status").lean<Pick<IPayment, "status">>();
  return { paid: now?.status === "paid", kind: p.kind, amount: p.amount };
}

/* ------------------------------ balance and payouts ------------------------------ */

/** What a community is still owed (Dec 2026): not yet asked for, and asked for but not paid yet (naira). */
export async function communityOwed(communityId: Types.ObjectId): Promise<{ available: number; requested: number }> {
  const b = await balanceOf(communityId);
  return { available: Math.max(0, b.available), requested: Math.max(0, b.requested) };
}

async function balanceOf(communityId: Types.ObjectId) {
  const rows = await Payment.aggregate<{ _id: { status: string; kind: string; refunded: boolean }; net: number }>([
    // refunded ones too, for what was paid out: one refunded after its payout was sent was still paid out (the refund
    // comes off the next payout, moneyOwedBack), so "Paid out" doesn't drop when it's refunded
    { $match: { communityId, status: { $in: ["paid", "refunded"] } } },
    { $lookup: { from: "payouts", localField: "payoutId", foreignField: "_id", as: "payout" } },
    { $group: { _id: { status: { $ifNull: [{ $arrayElemAt: ["$payout.status", 0] }, "none"] }, kind: "$kind", refunded: { $eq: ["$status", "refunded"] } }, net: { $sum: "$net" } } },
  ]);
  const sum = (status: string) => rows.filter((r) => r._id.status === status && (status === "paid" || !r._id.refunded)).reduce((n, r) => n + r.net, 0);
  // one balance and one minimum for all of a community's money; the parts it came from, for the breakdown
  const availableBy = { donation: 0, shop: 0, group: 0 };
  for (const r of rows) if (!r._id.refunded && (r._id.status === "none" || r._id.status === "rejected") && r._id.kind in availableBy) availableBy[r._id.kind as keyof typeof availableBy] += r.net;
  // refunds Klique made after an earlier payout (Dec 2026) come off what's available
  const owedBack = Math.max(0, (await Community.findById(communityId).select("moneyOwedBack").lean<{ moneyOwedBack?: number }>())?.moneyOwedBack ?? 0);
  return { available: sum("none") + sum("rejected") - owedBack, requested: sum("requested"), paidOut: sum("paid"), availableBy, owedBack };
}

/* ------------------------------ earnings, by where they came from ------------------------------ */

const monthKey = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
const monthStart = (back: number) => {
  const n = new Date();
  return new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth() - back, 1));
};

/**
 * What a community has earned, by where it came from (Dec 2026), for its owner only: the shop (each product), each paid
 * group, each cause, and the rest, over a period, with Klique's cut, by month for the last 6, and what's been paid out.
 * Read from its payments (nothing new is recorded): a shop sale's product comes from its purchase, a group's from its
 * pass (an older monthly renewal by the group's name), a cause from its button.
 */
export async function communityEarnings(viewer: IUser, slug: string, period: EarningsPeriod = "month"): Promise<CommunityEarningsDTO> {
  const { community, access } = await managedCommunity(viewer, slug);
  if (access.role !== "owner" && !isSiteAdmin(viewer)) throw forbidden("Only the community's owner sees its earnings.");
  const from = period === "month" ? monthStart(0) : period === "last" ? monthStart(1) : period === "3m" ? monthStart(2) : null;
  const to = period === "last" ? monthStart(0) : null;
  const sixAgo = monthStart(5);
  const earliest = from && from < sixAgo ? from : sixAgo;
  const when = (p: Pick<IPayment, "paidAt" | "createdAt">) => p.paidAt ?? p.createdAt;
  // the payments that matter: the period's and the last 6 months' (a busy community's whole history isn't needed)
  const rows = await Payment.find({ communityId: community._id, status: { $in: ["paid", "refunded"] }, ...(period === "all" ? {} : { createdAt: { $gte: earliest } }) })
    .select("_id kind buttonId eventId amount fee net message status refundAmount paidAt createdAt")
    .limit(50_000)
    .lean<IPayment[]>();
  // what each payment was for
  const ids = rows.map((r) => r._id);
  const { ShopPurchase, ShopItem } = await import("../models/ShopItem");
  const { GroupPass, Subcommunity } = await import("../models/Subcommunity");
  const [purchases, passes, buttons, groups] = await Promise.all([
    ShopPurchase.find({ paymentId: { $in: ids } }).select("paymentId itemId").lean<{ paymentId: Types.ObjectId; itemId: Types.ObjectId }[]>(),
    GroupPass.find({ paymentId: { $in: ids } }).select("paymentId subcommunityId").lean<{ paymentId: Types.ObjectId; subcommunityId: Types.ObjectId }[]>(),
    DonationButton.find({ communityId: community._id }).select("_id title").lean<{ _id: Types.ObjectId; title: string }[]>(),
    Subcommunity.find({ communityId: community._id }).select("_id name").lean<{ _id: Types.ObjectId; name: string }[]>(),
  ]);
  const items = await ShopItem.find({ _id: { $in: purchases.map((p) => p.itemId) } }).select("_id name").lean<{ _id: Types.ObjectId; name: string }[]>();
  const itemOf = new Map(purchases.map((p) => [sid(p.paymentId), sid(p.itemId)]));
  const itemName = new Map(items.map((i) => [sid(i._id), i.name]));
  const groupOf = new Map(passes.map((p) => [sid(p.paymentId), sid(p.subcommunityId)]));
  const groupName = new Map(groups.map((g) => [sid(g._id), g.name]));
  const groupByName = new Map(groups.map((g) => [g.name.toLowerCase(), sid(g._id)]));
  const causeName = new Map(buttons.map((b) => [sid(b._id), b.title]));

  let unlinked = 0;
  const sourceOf = (p: IPayment): { kind: EarningsSourceDTO["kind"]; id: string | null; name: string } => {
    if (p.kind === "shop") {
      const it = itemOf.get(sid(p._id));
      return { kind: "shop", id: it ?? null, name: (it && itemName.get(it)) || p.message || "A product" };
    }
    if (p.kind === "group") {
      const g = groupOf.get(sid(p._id)) ?? groupByName.get(p.message.replace(/ \(monthly\)$/, "").toLowerCase());
      if (!g) unlinked++;
      return { kind: "group", id: g ?? null, name: (g && groupName.get(g)) || p.message.replace(/ \(monthly\)$/, "") || "A group" };
    }
    if (p.buttonId) return { kind: "cause", id: sid(p.buttonId), name: causeName.get(sid(p.buttonId)) ?? "A cause" };
    return { kind: "other", id: null, name: p.eventId ? "Contributions at events" : "Other contributions" };
  };

  const thisStart = monthStart(0);
  const lastStart = monthStart(1);
  const inPeriod = (d: Date) => (!from || d >= from) && (!to || d < to);
  const totals = { gross: 0, fee: 0, net: 0, refunded: 0, count: 0 };
  const bySource = { shop: 0, group: 0, cause: 0, other: 0 };
  const monthsMap = new Map<string, { net: number; shop: number; group: number; cause: number; other: number }>();
  for (let i = 5; i >= 0; i--) monthsMap.set(monthKey(monthStart(i)), { net: 0, shop: 0, group: 0, cause: 0, other: 0 });
  const sources = new Map<string, EarningsSourceDTO>();
  for (const p of rows) {
    const d = when(p);
    const src = sourceOf(p);
    if (p.status === "refunded") {
      if (inPeriod(d)) totals.refunded += p.net;
      continue;
    }
    const m = monthsMap.get(monthKey(d));
    if (m) {
      m.net += p.net;
      m[src.kind] += p.net;
    }
    if (!inPeriod(d)) continue;
    totals.gross += p.amount;
    totals.fee += p.fee;
    totals.net += p.net;
    totals.count += 1;
    bySource[src.kind] += p.net;
    const key = `${src.kind}:${src.id ?? src.name}`;
    const s = sources.get(key) ?? { kind: src.kind, id: src.id, name: src.name, count: 0, gross: 0, fee: 0, net: 0, thisMonth: 0, lastMonth: 0 };
    s.count += 1;
    s.gross += p.amount;
    s.fee += p.fee;
    s.net += p.net;
    sources.set(key, s);
  }
  // each source's this month and last month (whatever the period), for its trend
  for (const p of rows) {
    if (p.status !== "paid") continue;
    const d = when(p);
    const src = sourceOf(p);
    const s = sources.get(`${src.kind}:${src.id ?? src.name}`);
    if (!s) continue;
    if (d >= thisStart) s.thisMonth += p.net;
    else if (d >= lastStart) s.lastMonth += p.net;
  }
  const balance = await balanceOf(community._id);
  const { orderTotals } = await import("./shop-orders.service");
  const orders = await orderTotals(community._id, from, to);
  return {
    orders,
    period,
    totals,
    bySource,
    months: [...monthsMap.entries()].map(([month, v]) => ({ month, ...v })),
    sources: [...sources.values()].sort((a, b) => b.net - a.net),
    money: { paidOut: balance.paidOut, requested: balance.requested, available: Math.max(0, balance.available) },
    unlinked,
  };
}

/** The community's money, for its owner and admins: balance, buttons, recent payments, payouts. */
export async function communityMoney(viewer: IUser, slug: string): Promise<CommunityMoneyDTO> {
  const { community, access } = await managedCommunity(viewer, slug);
  const config = await getMoneyConfig();
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const [balance, totals, last30, buttons, recent, payouts] = await Promise.all([
    balanceOf(community._id),
    Payment.aggregate<{ _id: string; n: number }>([{ $match: { communityId: community._id, status: "paid" } }, { $group: { _id: "$kind", n: { $sum: "$amount" } } }]),
    Payment.aggregate<{ n: number }>([{ $match: { communityId: community._id, status: "paid", paidAt: { $gte: since } } }, { $group: { _id: null, n: { $sum: "$amount" } } }]),
    DonationButton.find({ communityId: community._id }).sort({ position: 1, createdAt: 1 }).lean<IDonationButton[]>(),
    Payment.find({ communityId: community._id, status: { $in: ["paid", "refunded"] } }).sort({ createdAt: -1 }).limit(30).lean<IPayment[]>(),
    Payout.find({ communityId: community._id }).sort({ createdAt: -1 }).limit(20).lean<IPayout[]>(),
  ]);
  const t = new Map(totals.map((x) => [x._id, x.n]));
  // the owner's own payout method (Dec 2026: one for all their communities, in their own settings); a community that
  // still has one of its own from before gives it to the owner the first time it's needed
  const bank = access.role === "owner" ? await ownerPayoutMethod(viewer, community) : null;
  // the money itself (what's in, payouts, the bank) is for the owner only; admins still manage the causes' buttons
  const owner = access.role === "owner" || isSiteAdmin(viewer);
  const { Subcommunity } = await import("../models/Subcommunity");
  const paidGroups = owner ? await Subcommunity.find({ communityId: community._id, price: { $gt: 0 } }).select("slug name price hypeEarned sales").sort({ hypeEarned: -1 }).lean<{ slug: string; name: string; price: number; hypeEarned?: number; sales?: number }[]>() : [];
  if (!owner) {
    return {
      fees: { donationPercent: config.donationFeePercent },
      minPayout: config.minPayout,
      available: 0,
      requested: 0,
      paidOut: 0,
      totals: { donations: 0, last30: 0 },
      buttons: buttons.map(buttonDto),
      recent: [],
      payouts: [],
      bank: null,
      canTakePayments: await donationsOn(),
      canRequestPayout: false,
      payoutsPaused: !(await communityPayoutsOn()),
    };
  }
  return {
    fees: { donationPercent: config.donationFeePercent },
    minPayout: config.minPayout,
    ...balance,
    // Klique holding it (an open complaint), Dec 2026
    ...(community.moneyHold ? { held: { reason: community.moneyHold.reason } } : {}),
    totals: { donations: t.get("donation") ?? 0, last30: last30[0]?.n ?? 0, shop: t.get("shop") ?? 0, groups: t.get("group") ?? 0 },
    buttons: buttons.map(buttonDto),
    // each shop or group payment: whether the owner can refund it now (admin-refunds), for the owner only
    recent: await (async () => {
      const list = await paymentDtos(recent);
      if (access.role !== "owner") return list;
      const states = await (await import("./admin-refunds.service")).refundStates(community._id, recent);
      return list.map((x) => (states.has(x.id) ? { ...x, refund: states.get(x.id)! } : x));
    })(),
    payouts: await payoutDtos(payouts),
    bank: bank ? { bankName: bank.bankName, accountName: bank.accountName, bankCode: bank.bankCode, accountNumber: mask(bank.accountNumber) } : null,
    canTakePayments: await donationsOn(),
    canRequestPayout: access.role === "owner",
    payoutsPaused: !(await communityPayoutsOn()),
    payoutTo: viewer.country && viewer.country.toUpperCase() !== "NG" ? "crypto" : "bank",
    paidGroups: paidGroups.map((g) => ({ slug: g.slug, name: g.name, price: g.price, hype: g.hypeEarned ?? 0, sales: g.sales ?? 0 })),
  };
}

/** Nigerian banks for the payout form (from Flutterwave; empty when payments aren't set up). Cached for a day. */
let banksCache: { at: number; list: { code: string; name: string }[] } | null = null;
export async function listBanks(): Promise<{ code: string; name: string }[]> {
  if (!(await communityPayoutsOn()) || !providerConnected("flutterwave")) return [];
  if (banksCache && Date.now() - banksCache.at < 24 * 60 * 60 * 1000) return banksCache.list;
  const rows = await flutterwave<{ code: string; name: string }[]>("/banks/NG");
  const list = (rows ?? []).map((b) => ({ code: b.code, name: b.name })).sort((a, b) => a.name.localeCompare(b.name));
  banksCache = { at: Date.now(), list };
  return list;
}

/**
 * The owner asks for everything in the balance to be paid to a bank account. With Flutterwave set up the account
 * name comes from the bank itself (so a typo can't send money to a stranger). One request at a time.
 */
export async function requestPayout(viewer: IUser, slug: string, input: z.infer<typeof payoutRequestSchema>): Promise<CommunityMoneyDTO> {
  const { community, access } = await managedCommunity(viewer, slug);
  if (access.role !== "owner") throw forbidden("Only the community's owner can ask for a payout.");
  // Klique is holding its money while a complaint is open (Dec 2026)
  if (community.moneyHold) throw forbidden(`Klique is holding this community's money for now: ${community.moneyHold.reason} You can ask for a payout once it's lifted.`);
  if (!(await communityPayoutsOn())) throw forbidden("Payouts to communities are paused for now. What your community raised is kept.");
  await rateLimitShared(`payout:${sid(community._id)}`, 5, 24 * 60 * 60 * 1000);
  if (await Payout.exists({ communityId: community._id, status: "requested" })) throw conflict("There's already a payout waiting. You can ask again once it's paid.");
  const config = await getMoneyConfig();

  // paid to the owner's own payout method (Settings → Payout method); details sent with the request (an older app)
  // become that method
  const abroad = !!viewer.country && viewer.country.toUpperCase() !== "NG";
  const saved = await ownerPayoutMethod(viewer, community);
  let bank: PayoutBank;
  if ((input.useSaved || (!input.accountNumber && !input.address)) && saved && (!abroad || saved.bankCode.startsWith("crypto:"))) bank = saved;
  else if (!input.accountNumber && !input.address) throw new ApiError(422, abroad ? "Add your crypto wallet in Settings → Payout method first." : "Add your bank in Settings → Payout method first.", { code: "payout_method_needed" });
  else {
    bank = await buildPayoutBank(viewer, input);
    await User.updateOne({ _id: viewer._id }, { $set: { payoutMethod: bank } });
  }

  // claim every paid payment not paid out yet (and those a turned-down payout let go)
  const releasable = await Payout.find({ communityId: community._id, status: "rejected" }).distinct("_id");
  const eligible = await Payment.find({ communityId: community._id, status: "paid", $or: [{ payoutId: null }, { payoutId: { $in: releasable } }] }).select("_id net").lean<Pick<IPayment, "_id" | "net">[]>();
  // refunds Klique made after an earlier payout come out of this one first (Dec 2026)
  const clawback = Math.max(0, community.moneyOwedBack ?? 0);
  const amount = eligible.reduce((t, p) => t + p.net, 0) - clawback;
  if (amount < config.minPayout) throw badRequest(`The smallest payout is ${naira(config.minPayout)}. There's ${naira(Math.max(0, amount))} so far${clawback ? ` (after ${naira(clawback)} of refunds Klique made earlier)` : ""}.`);
  // a crypto payout: its dollars at today's rate, locked now (the transfer is sent in USDT)
  let usd: number | null = null;
  let rate: number | null = null;
  if (bank.bankCode.startsWith("crypto:")) {
    rate = await getNairaPerUsd();
    if (!rate) throw badRequest("Dollar payouts aren't set up yet. Try again soon: what your community earned is kept.");
    usd = Math.floor((amount / rate) * 100) / 100;
  }
  // sent on its payout day (lib/hype: the 10th, two months on), once the app stores have paid Klique (Dec 2026)
  const payout = await Payout.create({ communityId: community._id, requestedById: viewer._id, amount, clawback, bank, dueOn: payoutDayFor(new Date()), ...(usd !== null ? { usd, rate } : {}) });
  if (clawback) await Community.updateOne({ _id: community._id }, { $inc: { moneyOwedBack: -clawback } });
  // claim them, but only the ones still free (two requests at the same moment, from two devices: each payment goes to
  // one payout only, never both), then the payout is what it really claimed
  // ...and still paid: one refunded at this very moment (Dec 2026: owners can refund) isn't paid out
  await Payment.updateMany({ _id: { $in: eligible.map((p) => p._id) }, status: "paid", $or: [{ payoutId: null }, { payoutId: { $in: releasable } }] }, { $set: { payoutId: payout._id } });
  const claimed = (await Payment.find({ payoutId: payout._id, status: "paid" }).select("net").lean<Pick<IPayment, "net">[]>()).reduce((t, p) => t + p.net, 0) - clawback;
  if (claimed !== amount) {
    if (claimed < config.minPayout) {
      // the other request got them: this one goes away (and the refunds it took out go back on the community)
      await Payment.updateMany({ payoutId: payout._id }, { $set: { payoutId: null } });
      await Payout.deleteOne({ _id: payout._id });
      if (clawback) await Community.updateOne({ _id: community._id }, { $inc: { moneyOwedBack: clawback } });
      throw conflict("There's already a payout waiting. You can ask again once it's paid.");
    }
    await Payout.updateOne({ _id: payout._id }, { $set: { amount: claimed, ...(rate ? { usd: Math.floor((claimed / rate) * 100) / 100 } : {}) } });
  }
  return communityMoney(viewer, slug);
}

/* ------------------------------ site admins ------------------------------ */

/** a page of Admin's payouts (Dec 2026: no admin list loads whole); a full page means there may be more */
export const ADMIN_PAGE = 50;

export async function adminPayouts(status: IPayout["status"] | "all", cursor?: string | null): Promise<PayoutDTO[]> {
  // waiting ones oldest first (the order they're paid in); the rest newest first. `cursor`: the last one shown's time
  const asc = status === "requested";
  const at = cursor ? new Date(cursor) : null;
  const rows = await Payout.find({ ...(status === "all" ? {} : { status }), ...(at && !Number.isNaN(+at) ? { createdAt: asc ? { $gt: at } : { $lt: at } } : {}) })
    .sort({ createdAt: asc ? 1 : -1, _id: asc ? 1 : -1 })
    .limit(ADMIN_PAGE)
    .lean<IPayout[]>();
  return payoutDtos(rows, true);
}

/**
 * Admin → Payouts → "Download for Excel" (Dec 2026): the list being looked at as a CSV that Excel opens as it is. A
 * byte-order mark so ₦ and names come out right; account numbers, references and wallet addresses kept as text (Excel
 * would drop leading zeros or show 1.23E+9); and a cell a person typed that starts with = + - @ gets a ' in front, so
 * Excel never runs it as a formula.
 */
export async function adminPayoutsCsv(status: IPayout["status"] | "all"): Promise<string> {
  const rows = await Payout.find(status === "all" ? {} : { status }).sort({ createdAt: status === "requested" ? 1 : -1 }).limit(5000).lean<IPayout[]>();
  const list = await payoutDtos(rows, true);
  const cell = (v: unknown) => {
    let s = String(v ?? "");
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  };
  // as text in Excel: ="0123456789" (only for plain numbers and codes; anything else is an ordinary, guarded cell)
  const text = (v: string | null | undefined) => (v && /^[A-Za-z0-9 ._:/-]+$/.test(v) ? `"=""${v}"""` : cell(v));
  const day = (iso: string | null | undefined) => (iso ? iso.slice(0, 10) : "");
  const head = ["Date asked", "Name", "Handle", "For", "Amount (NGN)", "USD (wallet)", "Rate (NGN per USD)", "Bank or network", "Account number or wallet", "Account name", "Status", "Due on", "Decided on", "Transfer reference", "Note"];
  const lines = list.map((p) =>
    [
      cell(day(p.createdAt)),
      cell(p.requestedBy?.displayName),
      cell(p.requestedBy ? `@${p.requestedBy.handle}` : ""),
      cell(p.community?.name ?? ""),
      cell(p.amount),
      cell(p.usd ?? ""),
      cell(p.rate ?? ""),
      cell(p.bank.bankName),
      text(p.bank.accountNumber),
      cell(p.bank.accountName),
      cell(p.status === "requested" ? "Requested" : p.status === "paid" ? "Paid" : "Turned down"),
      cell(day(p.dueOn)),
      cell(day(p.decidedAt)),
      text(p.reference),
      cell(p.note),
    ].join(","),
  );
  return "\uFEFF" + [head.map(cell).join(","), ...lines].join("\r\n");
}

/** A site admin sent the transfer (and notes its reference), or turns the request down (its payments go back to the balance). */
export async function decidePayout(admin: IUser, id: string, decision: "paid" | "rejected", input: { reference?: string; note?: string }): Promise<PayoutDTO> {
  const p = Types.ObjectId.isValid(id) ? await Payout.findById(id).lean<IPayout>() : null;
  if (!p) throw notFound("We couldn't find that payout.");
  if (p.status !== "requested") throw conflict(`This payout was already ${p.status === "paid" ? "paid" : "turned down"}.`);
  if (decision === "paid" && !input.reference?.trim()) throw new ApiError(422, "Add the transfer reference.", { errors: { reference: "Required" } });
  // a community whose money Klique is holding (an open complaint) isn't paid until it's lifted (Dec 2026)
  if (decision === "paid" && (await Community.exists({ _id: p.communityId, moneyHold: { $ne: null } }))) throw conflict("This community's money is on hold. Lift the hold first, or turn the payout down.");
  if (decision === "rejected" && !input.note?.trim()) throw new ApiError(422, "Say why, so the owner can fix it.", { errors: { note: "Required" } });
  const done = await Payout.findOneAndUpdate({ _id: p._id, status: "requested" }, { $set: { status: decision, reference: input.reference?.trim() ?? "", note: input.note?.trim() ?? "", decidedById: admin._id, decidedAt: new Date() } }, { returnDocument: "after" }).lean<IPayout>();
  if (!done) throw conflict("Someone else just decided on this payout.");
  if (decision === "rejected") {
    await Payment.updateMany({ payoutId: p._id }, { $set: { payoutId: null } });
    // the refunds it took out go back on the community, for its next payout
    if (p.clawback) await Community.updateOne({ _id: p.communityId }, { $inc: { moneyOwedBack: p.clawback } });
  }
  const c = await Community.findById(p.communityId).select("slug name").lean<Pick<ICommunity, "slug" | "name">>();
  notify(
    [p.requestedById],
    decision === "paid"
      ? { title: `${naira(p.amount)} paid out to ${p.bank.bankName}`, body: `For ${c?.name ?? "your community"}. Transfer reference ${done.reference}. Your receipt is ready.`, data: { href: `/receipt/payout/${sid(p._id)}` } }
      : { title: `Your payout for ${c?.name ?? "your community"} was turned down`, body: done.note, data: { href: `/communities/${c?.slug}?view=dashboard` } },
    { actorId: admin._id, category: "admin", ref: `payout:${sid(p._id)}` },
  );
  return (await payoutDtos([done], true))[0];
}

/**
 * A person's payout method from what they typed (Dec 2026, Settings → Payout method): in Nigeria a Nigerian bank (the
 * bank confirms whose account it is, with Flutterwave connected), anywhere else USDT to a crypto wallet.
 */
export async function buildPayoutBank(viewer: IUser, input: z.infer<typeof payoutRequestSchema>): Promise<PayoutBank> {
  const abroad = !!viewer.country && viewer.country.toUpperCase() !== "NG";
  // outside Nigeria: crypto only; in Nigeria: a Nigerian bank, or crypto if they'd rather
  if (abroad || input.network || input.address) {
    const net = cryptoNetwork(input.network);
    if (!net) throw new ApiError(422, "Pick the network: USDT on TRON (TRC-20) or USDT on BNB Chain (BEP-20).", { errors: { network: "Required" } });
    const address = (input.address ?? "").trim();
    if (!net.pattern.test(address)) throw new ApiError(422, `That doesn't look like a ${net.name} address. Copy it again from your wallet (it starts with ${net.example}).`, { errors: { address: "Check it" } });
    return { bankCode: `crypto:${net.id}`, bankName: net.name, accountNumber: address, accountName: "Crypto wallet" };
  }
  if (!input.accountNumber || !/^\d{10}$/.test(input.accountNumber)) throw new ApiError(422, "Enter the 10-digit account number.", { errors: { accountNumber: "10 digits" } });
  if (!input.bankName) throw new ApiError(422, "Pick the bank.", { errors: { bankCode: "Required" } });
  const typed = (input.accountName ?? "").trim();
  // the bank says whose account it is (with Flutterwave connected), so a typo can't send money to a stranger; when the
  // bank can't be asked (Flutterwave off or down) the typed name is kept, marked unchecked for the admin who pays it
  const r = await lookUpAccount(input.bankCode, input.accountNumber);
  if (r.status === "not_found") throw new ApiError(422, "That account number doesn't match the bank. Check both.", { errors: { accountNumber: "Not found at this bank" } });
  if (r.status === "found") return { bankCode: input.bankCode ?? "", bankName: input.bankName, accountNumber: input.accountNumber, accountName: r.accountName };
  if (!typed) throw new ApiError(422, "Enter the name on the account.", { errors: { accountName: "Required" } });
  return { bankCode: input.bankCode ?? "", bankName: input.bankName, accountNumber: input.accountNumber, accountName: typed, nameChecked: false };
}

type AccountLookup = { status: "found"; accountName: string } | { status: "not_found" } | { status: "unavailable" };

/** Ask the bank (through Flutterwave) whose account this is. "unavailable": Flutterwave isn't set up or didn't answer. */
export async function lookUpAccount(bankCode: string | undefined, accountNumber: string): Promise<AccountLookup> {
  if (!providerConnected("flutterwave") || !bankCode || bankCode.startsWith("crypto:")) return { status: "unavailable" };
  try {
    const r = await flutterwave<{ account_name: string }>("/accounts/resolve", { method: "POST", body: { account_number: accountNumber, account_bank: bankCode } });
    return r?.account_name ? { status: "found", accountName: r.account_name } : { status: "not_found" };
  } catch (e) {
    // Flutterwave answered "that account number is invalid" (its own message), or didn't answer at all
    // (its wording varies: "invalid", "could not resolve", "not found"); with test keys it only knows its own test
    // accounts, so a real number shows as not found in development
    return e instanceof ApiError && e.message.startsWith("Flutterwave:") && /invalid|could not resolve|unable to resolve|not found|no account/i.test(e.message) ? { status: "not_found" } : { status: "unavailable" };
  }
}

/** Settings → Payout method: the name on a Nigerian account, as the bank has it, before it's saved. */
export async function resolvePayoutAccount(viewer: IUser, input: { bankCode?: string; accountNumber?: string }): Promise<AccountLookup> {
  if (!input.accountNumber || !/^\d{10}$/.test(input.accountNumber)) throw new ApiError(422, "Enter the 10-digit account number.", { errors: { accountNumber: "10 digits" } });
  await rateLimitShared(`payout-resolve:${sid(viewer._id)}`, 30, 60 * 60 * 1000);
  return lookUpAccount(input.bankCode, input.accountNumber);
}

/** The owner's payout method; a community's older one of its own stands in until they save one. */
async function ownerPayoutMethod(viewer: IUser, community: Pick<ICommunity, "_id" | "payoutBank">): Promise<PayoutBank | null> {
  const me = await User.findById(viewer._id).select("payoutMethod").lean<{ payoutMethod?: PayoutBank | null }>();
  // the community's own older details are used until the owner saves a method of their own (nothing is copied)
  return me?.payoutMethod ?? community.payoutBank ?? null;
}

/** Your payout method, for Settings → Payout method: where it goes, the number hidden but its end. */
export async function myPayoutMethod(viewer: IUser) {
  const me = await User.findById(viewer._id).select("payoutMethod country").lean<{ payoutMethod?: PayoutBank | null; country?: string }>();
  const abroad = !!me?.country && me.country.toUpperCase() !== "NG";
  // none of their own yet: details one of their communities saved before fill it in (until they save their own)
  let bank = me?.payoutMethod ?? null;
  if (!bank) bank = (await Community.findOne({ ownerId: viewer._id, payoutBank: { $ne: null } }).select("payoutBank").lean<{ payoutBank?: PayoutBank | null }>())?.payoutBank ?? null;
  const usable = bank && (!abroad || bank.bankCode.startsWith("crypto:")) ? bank : null;
  return { payoutTo: abroad ? ("crypto" as const) : ("bank" as const), method: usable ? { bankName: usable.bankName, accountName: usable.accountName, bankCode: usable.bankCode, accountNumber: mask(usable.accountNumber) } : null };
}

export async function setMyPayoutMethod(viewer: IUser, input: z.infer<typeof payoutRequestSchema>) {
  await rateLimitShared(`payout-method:${sid(viewer._id)}`, 10, 60 * 60 * 1000);
  // the fees are theirs (network gas for crypto, bank transfer charges), and a wrong network or address is on them:
  // agreed each time it's saved, and when it's kept
  if (input.agreeTerms !== true) throw new ApiError(422, "Tick that you agree the fees come out of your payout.", { errors: { agreeTerms: "Required" } });
  const bank = await buildPayoutBank(viewer, input);
  await User.updateOne({ _id: viewer._id }, { $set: { payoutMethod: bank, payoutTermsAt: new Date() } });
  return myPayoutMethod(viewer);
}