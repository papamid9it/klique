import { accountChanged } from "./realtime";
import "server-only";
import { decodeJwt } from "jose";
import type { Types } from "mongoose";
import type { z } from "zod";
import { PLAN_NAMES, planFromStoreSubscription, type PaidPlan } from "@/lib/plans";
import { ApiError, badRequest } from "../http/errors";
import { rateLimitShared } from "../http/rate-limit";
import { Subscription, type ISubscription } from "../models/Subscription";
import { User, type IUser } from "../models/User";
import type { storeSubscriptionSchema } from "../validators/schemas";
import { sid } from "./helpers";
import { notify } from "./push.service";
import { APPLE_HOSTS, allowTest, appleToken, googleAccess, planStoreToken, STORE_APP_ID, storeBillingStatus } from "./store-billing.service";

/**
 * Lite and Pro as auto-renewing subscriptions in Apple's and Google's stores (Dec 2026). Whatever the phone or a
 * notification says, the subscription is always looked up with the store itself (Apple's App Store Server API,
 * Google's Play Developer API) using Klique's own keys, and only that answer is used: a made-up notification can at
 * most make us look up a real subscription again. The answer is copied onto the Subscription row and the user
 * (`plan`, `planUntil`), which is what everything checks.
 *
 * Checked: when the phone reports a purchase (or restores one), when a store sends a notification
 * (/api/store/apple/notifications, /api/store/google/notifications), and daily for those about to end (cron).
 */

type Platform = "apple" | "google";

/** One store subscription as the store has it now. */
type StoreSub = {
  platform: Platform;
  /** Apple: the original transaction id; Google: the purchase token */
  ref: string;
  /** Google: the token this one replaced (an upgrade or a resubscribe), to find the person by */
  replaces?: string | null;
  productId: string;
  plan: PaidPlan | null;
  accountToken: string | null;
  /** the end of what's paid for (with a store's grace period, its end) */
  until: Date;
  /** paid up; renewing or not; a renewal failing (the store is retrying); over */
  state: "active" | "cancelled" | "retry" | "ended";
  autoRenew: boolean;
  test: boolean;
  /** Google: bought but not acknowledged yet (it's refunded after 3 days unless it is) */
  needsAck?: boolean;
};

/* ------------------------------- Apple ------------------------------- */

type AppleTx = { originalTransactionId: string; transactionId: string; productId: string; bundleId: string; appAccountToken?: string; expiresDate?: number; revocationDate?: number; type: string };
type AppleRenewal = { autoRenewStatus?: number; gracePeriodExpiresDate?: number };

/**
 * Apple's answer for a subscription (any of its transaction ids). Live first; the sandbox only when test purchases are
 * allowed (STORE_IAP_ALLOW_TEST), so a test subscription can never give a real plan.
 */
async function appleSubscription(transactionId: string): Promise<StoreSub | null> {
  if (!storeBillingStatus().apple) throw badRequest("Paying with Apple isn't set up yet.");
  const token = await appleToken();
  const ask = (base: string) => fetch(`${base}/inApp/v1/subscriptions/${encodeURIComponent(transactionId)}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
  let res = await ask(APPLE_HOSTS.live);
  let test = false;
  if (res.status === 404 && allowTest()) {
    res = await ask(APPLE_HOSTS.sandbox);
    test = true;
  }
  if (res.status === 404) return null;
  if (!res.ok) throw new ApiError(503, "We couldn't reach Apple. Your payment is safe: try again in a minute.");
  // straight from Apple over HTTPS with our key: reading it is enough
  const body = (await res.json()) as { bundleId?: string; data?: { lastTransactions?: { originalTransactionId: string; status: number; signedTransactionInfo: string; signedRenewalInfo?: string }[] }[] };
  if (body.bundleId && body.bundleId !== STORE_APP_ID) return null;
  const last = (body.data ?? []).flatMap((g) => g.lastTransactions ?? [])[0];
  if (!last) return null;
  const tx = decodeJwt(last.signedTransactionInfo) as unknown as AppleTx;
  const renewal = last.signedRenewalInfo ? (decodeJwt(last.signedRenewalInfo) as unknown as AppleRenewal) : {};
  if (tx.bundleId !== STORE_APP_ID || tx.type !== "Auto-Renewable Subscription") return null;
  // 1 active, 2 expired, 3 billing retry (no access), 4 billing grace period (access until it ends), 5 revoked
  const status = last.status;
  const expires = new Date(tx.expiresDate ?? Date.now());
  const until = status === 4 && renewal.gracePeriodExpiresDate ? new Date(renewal.gracePeriodExpiresDate) : status === 5 || tx.revocationDate ? new Date() : expires;
  const autoRenew = renewal.autoRenewStatus === 1;
  return {
    platform: "apple",
    ref: tx.originalTransactionId,
    productId: tx.productId,
    plan: planFromStoreSubscription(tx.productId),
    accountToken: tx.appAccountToken ?? null,
    until,
    state: status === 1 ? (autoRenew ? "active" : "cancelled") : status === 3 || status === 4 ? "retry" : "ended",
    autoRenew,
    test,
  };
}

/* ------------------------------- Google ------------------------------- */

const GOOGLE_API = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${STORE_APP_ID}/purchases`;

/** Google's answer for a subscription purchase token. */
async function googleSubscription(purchaseToken: string): Promise<StoreSub | null> {
  if (!storeBillingStatus().google) throw badRequest("Paying with Google isn't set up yet.");
  const access = await googleAccess();
  const res = await fetch(`${GOOGLE_API}/subscriptionsv2/tokens/${encodeURIComponent(purchaseToken)}`, { headers: { Authorization: `Bearer ${access}` }, cache: "no-store" });
  if (res.status === 404 || res.status === 400 || res.status === 410) return null;
  if (!res.ok) throw new ApiError(503, "We couldn't reach Google. Your payment is safe: try again in a minute.");
  const s = (await res.json()) as {
    subscriptionState?: string;
    linkedPurchaseToken?: string;
    acknowledgementState?: string;
    testPurchase?: object;
    externalAccountIdentifiers?: { obfuscatedExternalAccountId?: string };
    lineItems?: { productId: string; expiryTime?: string; autoRenewingPlan?: { autoRenewEnabled?: boolean } }[];
  };
  const item = s.lineItems?.[0];
  if (!item) return null;
  const state = s.subscriptionState ?? "";
  const autoRenew = !!item.autoRenewingPlan?.autoRenewEnabled;
  // a purchase still waiting (cash at a shop) gives nothing yet
  if (state === "SUBSCRIPTION_STATE_PENDING") throw new ApiError(409, "Your payment is still going through. Your plan starts once it's done.", { code: "store_pending" });
  return {
    platform: "google",
    ref: purchaseToken,
    replaces: s.linkedPurchaseToken ?? null,
    productId: item.productId,
    plan: planFromStoreSubscription(item.productId),
    accountToken: s.externalAccountIdentifiers?.obfuscatedExternalAccountId ?? null,
    until: new Date(item.expiryTime ?? Date.now()),
    state:
      state === "SUBSCRIPTION_STATE_ACTIVE" ? (autoRenew ? "active" : "cancelled")
      : state === "SUBSCRIPTION_STATE_CANCELED" ? "cancelled"
      : state === "SUBSCRIPTION_STATE_IN_GRACE_PERIOD" || state === "SUBSCRIPTION_STATE_ON_HOLD" ? "retry"
      : "ended",
    autoRenew,
    test: !!s.testPurchase,
    needsAck: s.acknowledgementState === "ACKNOWLEDGEMENT_STATE_PENDING",
  };
}

/** Tell Google we've given what was bought (it refunds a subscription that isn't acknowledged within 3 days). */
async function googleAcknowledge(productId: string, purchaseToken: string): Promise<void> {
  const access = await googleAccess();
  await fetch(`${GOOGLE_API}/subscriptions/${encodeURIComponent(productId)}/tokens/${encodeURIComponent(purchaseToken)}:acknowledge`, { method: "POST", headers: { Authorization: `Bearer ${access}`, "Content-Type": "application/json" }, body: "{}", cache: "no-store" }).catch(() => {});
}

/* ------------------------------- applying it ------------------------------- */

const rank = (p: string | null | undefined) => (p === "pro" ? 2 : p === "lite" ? 1 : 0);

/**
 * Copy what the store says onto this person. `first`: the phone just reported it (a thank-you note is sent once).
 * A Paystack subscription that still renews is stopped, so nobody pays twice for one plan.
 */
async function applyStoreSub(userId: Types.ObjectId, sub: StoreSub, first = false): Promise<void> {
  if (!sub.plan) return;
  const [row, me] = await Promise.all([Subscription.findOne({ userId }).lean<ISubscription>(), User.findById(userId).select("plan planUntil").lean<Pick<IUser, "plan" | "planUntil">>()]);
  const now = Date.now();
  const status: ISubscription["status"] = sub.state === "active" ? "active" : sub.state === "cancelled" ? "non_renewing" : sub.state === "retry" ? "attention" : "ended";
  const wasActive = row?.source === "store" && row.store?.ref === sub.ref && row.status !== "ended";

  // paying on the website too: that one stops renewing (it still lasts to the end of its month)
  if (first && row?.source === "paystack" && (row.status === "active" || row.status === "attention") && sub.state !== "ended") {
    const { stopPaystackRenewal } = await import("./subscriptions.service");
    await stopPaystackRenewal(row).catch(() => {});
  }

  await Subscription.updateOne(
    { userId },
    {
      $set: { plan: sub.plan, status, source: "store", currentPeriodEnd: sub.until, cancelledAt: sub.state === "cancelled" ? (row?.cancelledAt ?? new Date()) : null, store: { platform: sub.platform, productId: sub.productId, ref: sub.ref, autoRenew: sub.autoRenew, checkedAt: new Date(), ...(sub.test ? { test: true } : {}) } },
      $setOnInsert: { amount: 0 },
    },
    { upsert: true },
  );

  // the plan itself: what the store paid for, keeping any longer time already had on the same or a higher plan
  const kept = me?.planUntil && +me.planUntil > now && rank(me.plan) >= rank(sub.plan) && +me.planUntil > +sub.until && !wasActive ? me.planUntil : null;
  if (sub.state === "ended") {
    // over: only cut short what this subscription gave (never a plan paid another way)
    if (wasActive && me?.planUntil && +me.planUntil <= +sub.until + 2 * 86_400_000) await User.updateOne({ _id: userId }, { $set: { planUntil: sub.until } });
  } else if (+sub.until > now) {
    await User.updateOne({ _id: userId }, { $set: kept ? { planUntil: kept } : { plan: sub.plan, planUntil: sub.until } });
  }
  accountChanged(userId);

  if (first && !wasActive && sub.state !== "ended") {
    notify([userId], { title: `You're on ${PLAN_NAMES[sub.plan]}`, body: `Thanks! It renews every month. Cancel any time in your ${sub.platform === "apple" ? "App Store" : "Google Play"} subscriptions.`, data: { href: "/plans" } }, { category: "points", ref: `plan-store:${sub.ref}` });
  }
}

/** The phone reports a subscription it bought or restored: look it up, check it's this person's, and apply it. */
export async function verifyStoreSubscription(viewer: IUser, input: z.infer<typeof storeSubscriptionSchema>): Promise<void> {
  await rateLimitShared(`plan-sub:${sid(viewer._id)}`, 30, 60 * 60 * 1000);
  const sub = input.platform === "apple" ? await appleSubscription(input.transactionId) : await googleSubscription(input.purchaseToken);
  if (!sub) throw new ApiError(402, `${input.platform === "apple" ? "Apple" : "Google"} doesn't know that subscription.`, { code: "store_unknown" });
  if (sub.test && !allowTest()) throw new ApiError(402, "That was a test purchase, so it can't pay for a plan.", { code: "store_test" });
  if (!sub.plan) throw new ApiError(402, "That purchase isn't for a plan.", { code: "store_unknown" });
  if (sub.accountToken && sub.accountToken !== planStoreToken(sid(viewer._id))) throw new ApiError(409, "That subscription belongs to another Klique account. Sign in to that one, or contact us.", { code: "store_other_account" });
  // someone else's: the same store subscription is already tied to another person
  const other = await Subscription.findOne({ "store.ref": { $in: [sub.ref, ...(sub.replaces ? [sub.replaces] : [])] }, userId: { $ne: viewer._id } }).select("_id").lean();
  if (other) throw new ApiError(409, "That subscription belongs to another Klique account. Sign in to that one, or contact us.", { code: "store_other_account" });
  if (sub.platform === "google" && sub.needsAck) await googleAcknowledge(sub.productId, sub.ref);
  await applyStoreSub(viewer._id, sub, true);
}

/** Look a known subscription up again and apply what the store says now (a notification, or the daily check). */
async function refresh(platform: Platform, ref: string, replaces?: string | null): Promise<boolean> {
  const sub = platform === "apple" ? await appleSubscription(ref) : await googleSubscription(ref).catch((e) => (e instanceof ApiError && e.status === 409 ? null : Promise.reject(e)));
  if (!sub || !sub.plan) return false;
  if (sub.test && !allowTest()) return false;
  // whose: the row with this subscription (on Google, or the token it replaced: an upgrade or a resubscribe)
  const row = await Subscription.findOne({ "store.ref": { $in: [sub.ref, ...(sub.replaces ? [sub.replaces] : []), ...(replaces ? [replaces] : [])] } }).select("userId").lean<Pick<ISubscription, "userId">>();
  if (!row) return false; // not reported by the phone yet: it will be, the next time the app opens
  if (sub.platform === "google" && sub.needsAck) await googleAcknowledge(sub.productId, sub.ref);
  await applyStoreSub(row.userId, sub);
  return true;
}

/* ------------------------------- store notifications ------------------------------- */

/**
 * Apple's App Store Server Notification (V2): `signedPayload`. Only the subscription's id is taken from it (and only
 * for this app); everything else is looked up with Apple. Sandbox notifications count only while tests are allowed.
 */
export async function appleNotification(signedPayload: string): Promise<void> {
  let p: { data?: { bundleId?: string; environment?: string; signedTransactionInfo?: string } };
  try {
    p = decodeJwt(signedPayload) as typeof p;
  } catch {
    return;
  }
  if (p.data?.bundleId !== STORE_APP_ID || !p.data.signedTransactionInfo) return;
  if (p.data.environment === "Sandbox" && !allowTest()) return;
  const tx = decodeJwt(p.data.signedTransactionInfo) as unknown as Partial<AppleTx>;
  if (!tx.originalTransactionId || tx.type !== "Auto-Renewable Subscription") return;
  await refresh("apple", tx.originalTransactionId);
}

/** Google's real-time developer notification (through Pub/Sub): its purchase token is looked up with Google. */
export async function googleNotification(message: { data?: string }): Promise<void> {
  if (!message.data) return;
  let n: { packageName?: string; subscriptionNotification?: { purchaseToken?: string }; testNotification?: object };
  try {
    n = JSON.parse(Buffer.from(message.data, "base64").toString("utf8")) as typeof n;
  } catch {
    return;
  }
  if (n.packageName !== STORE_APP_ID || !n.subscriptionNotification?.purchaseToken) return;
  await refresh("google", n.subscriptionNotification.purchaseToken);
}

/* ------------------------------- the daily check ------------------------------- */

/**
 * Store subscriptions ending within a day (or ended in the last two) not checked for 6 hours: looked up again, in case
 * a notification never came. Runs with the reminders job; at most 40 a run.
 */
export async function checkStoreSubscriptions(now = new Date()): Promise<number> {
  if (!storeBillingStatus().apple && !storeBillingStatus().google) return 0;
  const due = await Subscription.find({
    source: "store",
    status: { $ne: "ended" },
    "store.ref": { $type: "string" },
    currentPeriodEnd: { $gte: new Date(+now - 2 * 86_400_000), $lte: new Date(+now + 86_400_000) },
    $or: [{ "store.checkedAt": { $exists: false } }, { "store.checkedAt": { $lt: new Date(+now - 6 * 3_600_000) } }],
  })
    .select("store")
    .limit(40)
    .lean<Pick<ISubscription, "store">[]>();
  let n = 0;
  for (const r of due) {
    if (!r.store) continue;
    try {
      if (await refresh(r.store.platform, r.store.ref)) n++;
      else await Subscription.updateOne({ "store.ref": r.store.ref }, { $set: { "store.checkedAt": now } });
    } catch {
      // the store is unreachable: the next run tries again
    }
  }
  return n;
}
