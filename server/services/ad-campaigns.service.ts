import "server-only";
import { chargeFor, paidInFull } from "./fx.service";
import { randomBytes } from "node:crypto";
import { Types } from "mongoose";
import type { z } from "zod";
import { AD_PLACEMENTS, INTERESTS_COST_EXTRA, MAX_AD_INTERESTS, placementsFor, adPrice, adStoreProductId, adStoreTier, pricingOf, type AdPlacement, type AdPricing } from "@/lib/ads";
import { parseScope, scopeLabel } from "@/lib/places";
import type { AdCampaignDTO, AdCampaignPhase, PayProvider } from "@/lib/types";
import { adminEmails, appUrl, r2Config } from "../env";
import { keyFromUrl } from "./r2";
import { pickProvider, providerConnected, webPaymentsOn } from "./payments-setting";
import { checkCharge, startCharge } from "./pay";
import { ApiError, badRequest, conflict, forbidden, notFound } from "../http/errors";
import { rateLimitShared } from "../http/rate-limit";
import { Ad, type IAd } from "../models/Ad";
import { AdCampaign, type AdRevision, type IAdCampaign } from "../models/AdCampaign";
import { AppSetting } from "../models/AppSetting";
import { Community, type ICommunity } from "../models/Community";
import { Event, type IEvent } from "../models/Event";
import { Membership } from "../models/Membership";
import { User, type IUser } from "../models/User";
import { GHOST, loadBriefs } from "../serializers";
import type { adCampaignSchema, adPricingSchema, adStoreVerifySchema } from "../validators/schemas";
import { assertVerified } from "./account.service";
import { sid } from "./helpers";
import { isSiteAdmin } from "../policies/hosting";
import { isKlique, kliqueId } from "./klique-id";
import { paystack } from "./promotions.service";
import { appleSale, googleSale, storeAccountToken, storeBillingStatus, testSalesAllowed } from "./store-billing.service";
import { notify, notifyNow } from "./push.service";

/**
 * Ads people ask for. Anyone signed in (with a verified email) can submit one: promote an event they host,
 * a community they run, or their own ad (picture, headline, link). A site admin approves it, asks for changes,
 * or turns it down. Once approved they pay (card through Paystack, Apple or Google in the phone app, or an admin marks it paid for a transfer),
 * and it runs for the days they bought in the placements they chose, then ends. The price is always worked
 * out here from the admin's price list, never taken from the browser.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const PRICING_KEY = "adPricing";

/* ------------------------------ pricing ------------------------------ */

/** an ad's own page in Your ads (Dec 2026): where its notifications open (web /ads?ad=…, the app's ad screen) */
const adHref = (id: Types.ObjectId | string) => `/ads?tab=ads&ad=${sid(id)}`;

export async function getAdPricing(): Promise<AdPricing> {
  const row = await AppSetting.findById(PRICING_KEY).lean();
  return pricingOf(row?.value);
}

export async function setAdPricing(input: z.infer<typeof adPricingSchema>): Promise<AdPricing> {
  const now = await getAdPricing();
  const next = pricingOf({ ...now, ...input, perDay: { ...now.perDay, ...(input.perDay ?? {}) }, reach: { ...now.reach, ...(input.reach ?? {}) } });
  if (next.minDays > next.maxDays) throw badRequest("The shortest run can't be longer than the longest.");
  await AppSetting.updateOne({ _id: PRICING_KEY }, { $set: { value: next } }, { upsert: true });
  return next;
}

/* ------------------------------- shape ------------------------------- */

function phaseOf(c: Pick<IAdCampaign, "status" | "startsAt" | "endsAt">, now = Date.now()): AdCampaignPhase {
  if (c.status !== "paid") return c.status;
  if (c.startsAt && +c.startsAt > now) return "scheduled";
  if (c.endsAt && +c.endsAt <= now) return "ended";
  return "live";
}

const placeLabelOf = (c: Pick<IAdCampaign, "reach" | "place">) => {
  if (c.reach === "world" || !c.place) return "Everywhere";
  const s = parseScope(c.place);
  return s ? scopeLabel(s) : c.place;
};

async function toDtos(rows: IAdCampaign[], withUser = false): Promise<AdCampaignDTO[]> {
  const [events, communities, ads, users] = await Promise.all([
    Event.find({ _id: { $in: rows.map((r) => r.eventId).filter(Boolean) } }).select("title startsAt coverImage").lean<Pick<IEvent, "_id" | "title" | "startsAt" | "coverImage">[]>(),
    Community.find({ _id: { $in: rows.map((r) => r.communityId).filter(Boolean) } }).select("slug name coverImage").lean<Pick<ICommunity, "_id" | "slug" | "name" | "coverImage">[]>(),
    Ad.find({ _id: { $in: rows.map((r) => r.adId).filter(Boolean) } }).select("impressions clicks").lean<Pick<IAd, "_id" | "impressions" | "clicks">[]>(),
    withUser ? loadBriefs(rows.map((r) => r.userId)) : Promise.resolve(new Map()),
  ]);
  const ev = new Map(events.map((e) => [sid(e._id), e]));
  const co = new Map(communities.map((c) => [sid(c._id), c]));
  const ad = new Map(ads.map((a) => [sid(a._id), a]));
  const online = await webPaymentsOn();
  const billing = storeBillingStatus();
  return rows.map((c) => {
    const tier = adStoreTier(c.amount);
    const e = c.eventId ? ev.get(sid(c.eventId)) : undefined;
    const k = c.communityId ? co.get(sid(c.communityId)) : undefined;
    const a = c.adId ? ad.get(sid(c.adId)) : undefined;
    return {
      id: sid(c._id),
      kind: c.kind,
      status: c.status,
      phase: phaseOf(c),
      advertiser: c.advertiser,
      title: c.title,
      body: c.body,
      imageUrl: c.imageUrl,
      videoUrl: c.videoUrl ?? null,
      ctaLabel: c.ctaLabel,
      url: c.url,
      event: e ? { id: sid(e._id), title: e.title, startsAt: e.startsAt.toISOString(), coverImage: e.coverImage } : null,
      community: k ? { slug: k.slug, name: k.name, coverImage: k.coverImage } : null,
      placements: c.placements,
      interests: c.interests ?? [],
      reach: c.reach,
      place: c.place,
      placeLabel: placeLabelOf(c),
      days: c.days,
      startOn: c.startOn?.toISOString() ?? null,
      amount: c.amount,
      currency: c.currency,
      // paid (or being paid) in dollars: the exact dollars asked (Dec 2026, lib/fx)
      ...(c.paymentCharge ? { paidUsd: c.paymentCharge.minor / 100 } : {}),
      reviewNote: c.reviewNote,
      revision: c.revision ? { advertiser: c.revision.advertiser, title: c.revision.title, body: c.revision.body, imageUrl: c.revision.imageUrl, videoUrl: c.revision.videoUrl, ctaLabel: c.revision.ctaLabel, url: c.revision.url, interests: c.revision.interests, anyone: c.revision.anyone, at: new Date(c.revision.at).toISOString() } : null,
      ...(c.stoppedEarly ? { stoppedEarly: { at: new Date(c.stoppedEarly.at).toISOString(), cause: c.stoppedEarly.cause, reason: c.stoppedEarly.reason, unusedDays: c.stoppedEarly.unusedDays, refund: c.stoppedEarly.refund } } : {}),
      latePayment: c.latePayment ? { reference: c.latePayment.reference, amount: c.latePayment.amount, at: new Date(c.latePayment.at).toISOString(), currency: c.latePayment.currency === "USD" ? "USD" : "NGN" } : null,
      paymentMethod: c.paymentMethod,
      paidAt: c.paidAt?.toISOString() ?? null,
      startsAt: c.startsAt?.toISOString() ?? null,
      endsAt: c.endsAt?.toISOString() ?? null,
      impressions: a?.impressions ?? 0,
      clicks: a?.clicks ?? 0,
      createdAt: c.createdAt.toISOString(),
      updatedAt: c.updatedAt.toISOString(),
      ...(withUser ? { user: users.get(sid(c.userId)) ?? GHOST } : {}),
      canPayOnline: online,
      store: { productId: tier ? adStoreProductId(tier) : null, amount: tier, accountToken: storeAccountToken(sid(c._id)), ...billing },
    };
  });
}

/* ----------------------------- submitting ----------------------------- */

const httpUrl = (u: string) => {
  try {
    const url = new URL(u);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
};

/**
 * An ad's own picture or video: uploaded to Klique (our storage), like a post's (Dec 2026). A link to another site
 * isn't taken (it could change after review, or track who sees it). `keep`: what the ad already had, still allowed.
 */
function ourMedia(u: string | null | undefined, keep?: string | null): string | null {
  if (!u) return null;
  const url = httpUrl(u);
  if (!url) return null;
  if (url === keep || !r2Config() || keyFromUrl(url)) return url;
  throw badRequest("Upload the picture or video here. Links to other sites can't be used in ads.");
}

const count = (n: number, word: string) => `${n.toLocaleString("en-NG")} ${word}${n === 1 ? "" : "s"}`;
const dateLabel = (d: Date) => d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "Africa/Lagos" });

/** Check what's being promoted and that this person may promote it; returns the fields to store. */
async function cleanInput(viewer: IUser, input: z.infer<typeof adCampaignSchema>, pricing: AdPricing): Promise<Partial<IAdCampaign>> {
  const placements = [...new Set(input.placements)].filter((p): p is AdPlacement => AD_PLACEMENTS.some((x) => x.id === p));
  if (!placements.length) throw badRequest("Pick at least one place on Klique for your ad.");
  // each kind of ad has its own spots (lib/ads): your own ad only in the feed, a community in community lists, …
  const allowed = new Set(placementsFor(input.kind).map((p) => p.id as string));
  const wrong = placements.filter((p) => !allowed.has(p));
  if (wrong.length) throw badRequest(`${wrong.map((id) => AD_PLACEMENTS.find((x) => x.id === id)?.label ?? id).join(", ")} can't show ${input.kind === "brand" ? "your own ad" : input.kind === "community" ? "a community" : "an event"}. Pick from the spots listed.`);
  if (input.days < pricing.minDays || input.days > pricing.maxDays) throw badRequest(`Ads run for ${pricing.minDays} to ${pricing.maxDays} days.`);
  let place: string | null = null;
  if (input.reach !== "world") {
    const s = parseScope(input.place);
    if (!s || s.level !== input.reach) throw badRequest(input.reach === "city" ? "Pick the city your ad shows in." : input.reach === "region" ? "Pick the state your ad shows in." : "Pick the country your ad shows in.");
    place = input.place!;
  }
  const startOn = input.startOn ? new Date(input.startOn) : null;
  if (startOn && +startOn < Date.now() - DAY_MS) throw badRequest("Pick a start date that hasn't passed.");

  // who it's for (Dec 2026: every kind of ad, not only events): people into these; none picked, everyone in the place.
  // An event's ad always has at least the event's own interest (below)
  const picked = input.anyone ? [] : [...new Set(input.interests ?? [])];
  const base: Partial<IAdCampaign> = { kind: input.kind, placements, interests: input.kind === "event" ? [] : picked, anyone: !!input.anyone || (input.kind !== "event" && !picked.length), reach: input.reach, place, days: input.days, startOn, eventId: null, communityId: null };

  if (input.kind === "event") {
    const e = input.eventId && Types.ObjectId.isValid(input.eventId) ? await Event.findById(input.eventId).lean<IEvent>() : null;
    if (!e) throw badRequest("Pick the event to promote.");
    let mine = sid(e.hostId) === sid(viewer._id);
    if (!mine && e.communityId) mine = !!(await Membership.exists({ userId: viewer._id, communityId: e.communityId, subcommunityId: null, status: "active", role: { $in: ["owner", "admin"] } }));
    if (!mine) throw forbidden("You can promote events you host, or events in a community you run.");
    // Klique's own, or a public community's: whoever sees the ad can open it, and joins the community to go or to
    // start a klique. A private community's, a group's and an 18+ community's stay with their members.
    if (e.subcommunityId) throw badRequest("A group's events are for its members, so they can't be advertised.");
    if (e.review) throw badRequest(e.review === "pending" ? "This event is still waiting for approval." : "This event wasn't approved.");
    const home = e.communityId ? await Community.findById(e.communityId).select("privacy adult").lean<Pick<ICommunity, "privacy" | "adult">>() : null;
    const ours = !!e.communityId && String(e.communityId) === String(await kliqueId());
    if (!home || home.adult || (!ours && home.privacy !== "public")) throw badRequest("Only events in a public community can be advertised. A private or 18+ community's events stay with its members.");
    if (e.cancelled) throw badRequest("This event was cancelled.");
    const daysLeft = Math.ceil((+e.startsAt - Math.max(Date.now(), +(startOn ?? 0))) / DAY_MS);
    if (daysLeft < 1) throw badRequest("This event starts too soon to advertise it.");
    if (input.days > daysLeft) throw badRequest(`The event starts in ${daysLeft} ${daysLeft === 1 ? "day" : "days"}. Pick ${daysLeft} or fewer.`);
    const interests = input.anyone ? [] : [...new Set(input.interests?.length ? input.interests : [e.interest])];
    if (interests.length > MAX_AD_INTERESTS) throw badRequest(`Pick up to ${MAX_AD_INTERESTS} interests.`);
    return { ...base, interests, eventId: e._id, advertiser: "", title: e.title, body: "", imageUrl: e.coverImage, ctaLabel: "See event", url: "" };
  }
  if (input.kind === "community") {
    const c = input.communitySlug ? await Community.findOne({ slug: input.communitySlug.toLowerCase() }).lean<ICommunity>() : null;
    if (!c) throw badRequest("Pick the community to promote.");
    const runs = await Membership.exists({ userId: viewer._id, communityId: c._id, subcommunityId: null, status: "active", role: { $in: ["owner", "admin"] } });
    if (!runs) throw forbidden("You can promote communities you own or run.");
    if (c.privacy !== "public") throw badRequest("Only public communities can be advertised.");
    if (isKlique(c)) throw badRequest("Klique HQ can't be advertised.");
    return {
      ...base,
      communityId: c._id,
      advertiser: c.name,
      title: (input.title ?? "").trim() || `Join ${c.name}`,
      body: (input.body ?? "").trim() || c.description.slice(0, 200),
      imageUrl: c.coverImage,
      ctaLabel: "Join",
      url: `${appUrl()}/communities/${c.slug}`,
    };
  }
  const url = httpUrl((input.url ?? "").trim());
  if (!url) throw badRequest("Add the link your ad opens, starting with https://");
  const title = (input.title ?? "").trim();
  const advertiser = (input.advertiser ?? "").trim();
  if (!title) throw badRequest("Add a headline.");
  if (!advertiser) throw badRequest("Add who the ad is from. It's shown next to \"Sponsored\".");
  // a video ad plays full screen in the Feed only (Dec 2026); anywhere else it would just be its first frame
  if (input.videoUrl && placements.some((x) => x !== "home-feed")) throw badRequest("Video ads show in the Feed only. Untick the other places, or use a picture.");
  return { ...base, advertiser, title, body: (input.body ?? "").trim(), imageUrl: ourMedia(input.imageUrl), videoUrl: ourMedia(input.videoUrl), ctaLabel: (input.ctaLabel ?? "").trim() || "Learn more", url };
}

export async function siteAdminIds(): Promise<Types.ObjectId[]> {
  const emails = [...adminEmails()];
  if (!emails.length) return [];
  return (await User.find({ email: { $in: emails } }).select("_id").lean<{ _id: Types.ObjectId }[]>()).map((u) => u._id);
}

function tellAdmins(viewer: IUser, c: Pick<IAdCampaign, "title" | "amount">) {
  void siteAdminIds().then((ids) =>
    notify(ids, { title: `${viewer.displayName} sent an ad for review`, body: `${c.title} · ₦${c.amount.toLocaleString("en-NG")}`, data: { href: "/admin/ads?view=requests" } }, { actorId: viewer._id, category: "admin", groupKey: "ad-review", many: (n) => `${n} ads waiting for review`, ref: "ad-review" }),
  );
}

/** The Klique team promoting Klique's own event: it would only be paying itself, so it's free and needs no review. */
async function isOwnKliqueAd(viewer: IUser, fields: Partial<IAdCampaign>): Promise<boolean> {
  if (!isSiteAdmin(viewer) || fields.kind !== "event" || !fields.eventId) return false;
  const e = await Event.findById(fields.eventId).select("communityId").lean<Pick<IEvent, "communityId">>();
  return !!e?.communityId && String(e.communityId) === String(await kliqueId());
}

export async function submitCampaign(viewer: IUser, input: z.infer<typeof adCampaignSchema>): Promise<AdCampaignDTO> {
  assertVerified(viewer);
  await rateLimitShared(`ad-submit:${sid(viewer._id)}`, 10, DAY_MS);
  const pricing = await getAdPricing();
  const fields = await cleanInput(viewer, input, pricing);
  if (await isOwnKliqueAd(viewer, fields)) {
    const own = await AdCampaign.create({ ...fields, userId: viewer._id, amount: 0, currency: "NGN", status: "approved", reviewedBy: viewer._id, reviewedAt: new Date() });
    await startRun(own.toObject(), "manual");
    return getMyCampaign(viewer, sid(own._id));
  }
  const amount = adPrice(pricing, fields.placements!, fields.reach!, fields.days!, fields.interests?.length || 1);
  const doc = await AdCampaign.create({ ...fields, userId: viewer._id, amount, currency: "NGN", status: "pending" });
  tellAdmins(viewer, doc);
  return (await toDtos([doc.toObject()]))[0];
}

async function myCampaign(viewer: IUser, id: string): Promise<IAdCampaign> {
  const c = Types.ObjectId.isValid(id) ? await AdCampaign.findById(id).lean<IAdCampaign>() : null;
  if (!c || sid(c.userId) !== sid(viewer._id)) throw notFound("We couldn't find that ad.");
  return c;
}

export async function listMyCampaigns(viewer: IUser): Promise<AdCampaignDTO[]> {
  return toDtos(await AdCampaign.find({ userId: viewer._id }).sort({ createdAt: -1 }).limit(100).lean<IAdCampaign[]>());
}

/**
 * Your ad for this event or community that's still going: waiting for review or changes, approved and waiting for
 * payment, or paid and not ended yet. The newest one; null when there's none (then "Promote" shows again).
 */
export async function myCurrentCampaign(viewer: IUser, of: { event?: string | null; community?: string | null }): Promise<{ id: string; status: string; startsAt: string | null; endsAt: string | null } | null> {
  const ok = (v?: string | null) => !!v && Types.ObjectId.isValid(v);
  const target = ok(of.event) ? { eventId: new Types.ObjectId(of.event!) } : ok(of.community) ? { communityId: new Types.ObjectId(of.community!) } : null;
  if (!target) return null;
  const now = new Date();
  const c = await AdCampaign.findOne({
    userId: viewer._id,
    ...target,
    $or: [{ status: { $in: ["pending", "changes", "approved"] } }, { status: "paid", $or: [{ endsAt: null }, { endsAt: { $gt: now } }] }],
  })
    .sort({ createdAt: -1 })
    .select("status startsAt endsAt")
    .lean<Pick<IAdCampaign, "_id" | "status" | "startsAt" | "endsAt">>();
  return c ? { id: String(c._id), status: c.status, startsAt: c.startsAt ? c.startsAt.toISOString() : null, endsAt: c.endsAt ? c.endsAt.toISOString() : null } : null;
}

export async function getMyCampaign(viewer: IUser, id: string): Promise<AdCampaignDTO> {
  return (await toDtos([await myCampaign(viewer, id)]))[0];
}

/** The ad a checkout reference belongs to: its current checkout, or one started before (Dec 2026). */
const byRef = (reference: string) => AdCampaign.findOne({ $or: [{ paymentRef: reference }, { pastRefs: reference }] }).lean<IAdCampaign>();

/** a checkout started less than an hour ago may still be being paid */
const PAYING_MS = 60 * 60 * 1000;

/**
 * Before an ad that has a checkout is changed or cancelled: if that checkout was in fact paid, start the ad now (and
 * say so); otherwise its reference is kept with the ad, so a payment that still comes in later is found, not lost.
 */
async function settleOpenCheckout(c: IAdCampaign): Promise<void> {
  if (c.status !== "approved" || !c.paymentRef) return;
  const was = c.paymentProvider ?? "paystack";
  const paid = providerConnected(was) ? await checkCharge(was, c.paymentRef).catch(() => null) : null;
  if (paid?.status === "success") {
    await fulfilCampaign(c.paymentRef, paid);
    throw conflict("This ad was just paid for, so it's starting now and can't be changed or cancelled.");
  }
  await AdCampaign.updateOne({ _id: c._id }, { $addToSet: { pastRefs: c.paymentRef } });
}

/**
 * Change a paid ad that's running or about to (Dec 2026): its words, picture, link and who it's for, with no new
 * payment. Where it shows, how wide and how long stay as paid (more of those is a new ad: Run it again). It goes to the
 * admins; the ad keeps running as it was until they approve. One change waits at a time: sending another replaces it.
 */
async function reviseRunningCampaign(viewer: IUser, c: IAdCampaign, input: z.infer<typeof adCampaignSchema>): Promise<AdCampaignDTO> {
  if (c.endsAt && +c.endsAt <= Date.now()) throw conflict("This ad has ended. Use Run it again for a new one.");
  if (input.kind !== c.kind) throw badRequest("An ad can't change what it promotes. Make a new ad for that.");
  if (c.kind === "event" && input.eventId && c.eventId && input.eventId !== sid(c.eventId)) throw badRequest("An ad can't change what it promotes. Make a new ad for that.");
  if (c.kind === "community" && input.communitySlug) {
    const k = await Community.findById(c.communityId).select("slug").lean<{ slug: string }>();
    if (k && input.communitySlug.toLowerCase() !== k.slug) throw badRequest("An ad can't change what it promotes. Make a new ad for that.");
  }
  // what was paid for stays: where on Klique, how wide, how long
  const same = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));
  if (!same([...new Set(input.placements)], c.placements) || input.reach !== c.reach || (input.reach !== "world" && (input.place ?? null) !== c.place) || input.days !== c.days) {
    throw badRequest("Where it shows, how wide and how long were paid for and can't change on a running ad. Use Run it again for a bigger one.");
  }
  // who it's for: Anyone, or up to 5 interests (free for now, lib/ads INTERESTS_COST_EXTRA; when they cost extra again,
  // only as many as were paid for)
  const paidFor = INTERESTS_COST_EXTRA ? Math.max(1, (c.interests ?? []).length) : MAX_AD_INTERESTS;
  const interests = input.anyone ? [] : [...new Set(input.interests ?? [])];
  if (interests.length > paidFor) throw badRequest(INTERESTS_COST_EXTRA ? `This ad was paid for ${paidFor} ${paidFor === 1 ? "interest" : "interests"}. Pick up to ${paidFor}, or Anyone.` : `Pick up to ${MAX_AD_INTERESTS} interests, or Anyone.`);
  if (c.kind === "event" && !input.anyone && !interests.length) throw badRequest("Pick at least one interest, or Anyone.");
  let revision: AdRevision;
  if (c.kind === "brand") {
    const url = httpUrl((input.url ?? "").trim());
    if (!url) throw badRequest("Add the link your ad opens, starting with https://");
    const title = (input.title ?? "").trim();
    const advertiser = (input.advertiser ?? "").trim();
    if (!title) throw badRequest("Add a headline.");
    if (!advertiser) throw badRequest("Add who the ad is from. It's shown next to \"Sponsored\".");
    // a new video only on an ad that shows in the Feed alone (video ads are Feed-only; a running ad's places are locked)
    if (input.videoUrl && input.videoUrl !== c.videoUrl && c.placements.some((x) => x !== "home-feed")) throw badRequest("Video ads show in the Feed only, and this ad shows in other places too. Use a picture, or make a new video ad.");
    revision = { advertiser, title, body: (input.body ?? "").trim(), imageUrl: ourMedia(input.imageUrl, c.imageUrl), videoUrl: ourMedia(input.videoUrl, c.videoUrl), ctaLabel: (input.ctaLabel ?? "").trim() || "Learn more", url, interests, anyone: !!input.anyone || !interests.length, at: new Date() };
  } else if (c.kind === "community") {
    revision = { advertiser: c.advertiser, title: (input.title ?? "").trim() || c.title, body: (input.body ?? "").trim() || c.body, imageUrl: c.imageUrl, videoUrl: null, ctaLabel: c.ctaLabel, url: c.url, interests, anyone: !!input.anyone || !interests.length, at: new Date() };
  } else {
    revision = { advertiser: c.advertiser, title: c.title, body: c.body, imageUrl: c.imageUrl, videoUrl: null, ctaLabel: c.ctaLabel, url: c.url, interests, anyone: !!input.anyone, at: new Date() };
  }
  await AdCampaign.updateOne({ _id: c._id }, { $set: { revision } });
  void siteAdminIds().then((ids) =>
    notify(ids, { title: `${viewer.displayName} changed a running ad`, body: `${revision.title}: waiting for your OK (no new payment)`, data: { href: "/admin/ads?view=requests" } }, { actorId: viewer._id, category: "admin", ref: `ad:${sid(c._id)}` }),
  );
  return getMyCampaign(viewer, sid(c._id));
}

/** Edit an ad: one that hasn't been paid for yet goes back to the admins for review; a running one gets a revision. */
export async function updateCampaign(viewer: IUser, id: string, input: z.infer<typeof adCampaignSchema>): Promise<AdCampaignDTO> {
  const c = await myCampaign(viewer, id);
  if (c.status === "paid") return reviseRunningCampaign(viewer, c, input);
  if (!["pending", "changes", "rejected", "approved"].includes(c.status)) throw conflict("This ad can't be changed any more.");
  await settleOpenCheckout(c);
  const pricing = await getAdPricing();
  const fields = await cleanInput(viewer, input, pricing);
  if (await isOwnKliqueAd(viewer, fields)) {
    await AdCampaign.updateOne({ _id: c._id }, { $set: { ...fields, amount: 0, status: "approved", reviewNote: "", reviewedBy: viewer._id, reviewedAt: new Date(), paymentRef: null, paymentUrl: null } });
    await startRun((await AdCampaign.findById(c._id).lean<IAdCampaign>())!, "manual");
    return getMyCampaign(viewer, id);
  }
  const amount = adPrice(pricing, fields.placements!, fields.reach!, fields.days!, fields.interests?.length || 1);
  // a changed ad can cost something else, so the next payment starts a fresh checkout
  // only while it's still as we read it: a payment landing this very moment (the webhook) wins, and the change is refused
  const changed = await AdCampaign.updateOne({ _id: c._id, status: c.status }, { $set: { ...fields, amount, status: "pending", reviewNote: "", reviewedBy: null, reviewedAt: null, paymentRef: null, paymentUrl: null } });
  if (!changed.modifiedCount) throw conflict("This ad just changed (it may have been paid for). Open it again.");
  tellAdmins(viewer, { title: fields.title ?? c.title, amount });
  return getMyCampaign(viewer, id);
}

export async function cancelCampaign(viewer: IUser, id: string): Promise<AdCampaignDTO> {
  const c = await myCampaign(viewer, id);
  if (c.status === "paid") throw conflict("This ad is paid for. Contact us if you need to stop it.");
  // a checkout opened in the last hour may still be paid: no cancelling until it's settled one way or the other
  if (c.status === "approved" && c.paymentRef && c.paymentStartedAt && Date.now() - +new Date(c.paymentStartedAt) < PAYING_MS) {
    await settleOpenCheckout(c);
    throw conflict("Payment in progress. If you closed the payment page without paying, you can cancel an hour after you opened it.");
  }
  await settleOpenCheckout(c);
  // the same: never over a payment that landed meanwhile
  const done = await AdCampaign.updateOne({ _id: c._id, status: c.status }, { $set: { status: "cancelled" } });
  if (!done.modifiedCount) throw conflict("This ad just changed (it may have been paid for). Open it again.");
  return getMyCampaign(viewer, id);
}

/* ------------------------------ paying ------------------------------ */

/** Approved ads only: create a checkout (Paystack, Flutterwave or OPay). The browser sends them to `authorizationUrl`. */
export async function payCampaign(viewer: IUser, id: string, asked?: PayProvider | null): Promise<{ authorizationUrl: string; reference: string }> {
  const c = await myCampaign(viewer, id);
  if (c.status !== "approved") throw conflict(c.status === "paid" ? "This ad is already paid for." : "You can pay once an admin has approved your ad.");
  if (!(await webPaymentsOn())) throw badRequest("Card payments aren't set up yet. An admin will tell you how to pay by transfer.");
  const provider = await pickProvider(asked);
  // Paying again (they closed the checkout, or came back later): check the first one didn't go through after all,
  // and if they're using the same company, send them back to that same checkout (Paystack won't open a second one).
  if (c.paymentRef && c.paymentUrl) {
    const was = c.paymentProvider ?? "paystack";
    const prev = providerConnected(was) ? await checkCharge(was, c.paymentRef).catch(() => null) : null;
    if (prev?.status === "success") {
      await fulfilCampaign(c.paymentRef, prev);
      throw conflict("This ad is already paid for. It's starting now.");
    }
    if (was === provider) return { authorizationUrl: c.paymentUrl, reference: c.paymentRef };
  }
  const reference = `kad_${randomBytes(9).toString("hex")}`;
  // outside Nigeria: dollars, the naira price at today's rate rounded up to a clean price (lib/fx), locked now
  const charge = await chargeFor(viewer, c.amount);
  if (charge && provider !== "flutterwave") throw badRequest("Paying in dollars takes Flutterwave. Pick it to pay.");
  await AdCampaign.updateOne({ _id: c._id }, { $set: { paymentRef: reference, paymentProvider: provider, paymentUrl: null, paymentStartedAt: new Date(), paymentCharge: charge ? { currency: "USD", minor: charge.minor } : null }, ...(c.paymentRef ? { $addToSet: { pastRefs: c.paymentRef } } : {}) });
  if (provider !== "paystack") {
    const url = await startCharge(provider, { reference, amountNaira: c.amount, usd: charge?.usd ?? null, email: viewer.email, name: viewer.displayName, title: `Ad: ${c.title}`.slice(0, 80) });
    await AdCampaign.updateOne({ _id: c._id }, { $set: { paymentUrl: url } });
    return { authorizationUrl: url, reference };
  }
  const data = await paystack<{ authorization_url: string }>("/transaction/initialize", {
    method: "POST",
    body: {
      email: viewer.email,
      amount: c.amount * 100,
      currency: "NGN",
      reference,
      callback_url: `${appUrl()}/ads`,
      metadata: { purpose: "ad_campaign", campaignId: sid(c._id), cancel_action: `${appUrl()}/ads` },
    },
  });
  await AdCampaign.updateOne({ _id: c._id }, { $set: { paymentUrl: data.authorization_url } });
  return { authorizationUrl: data.authorization_url, reference };
}

/**
 * Turn a paid ad request into a running ad. Safe to call any number of times, and at the same moment: the request is
 * marked paid once, and its ad has the request's own id, so it can only ever be made once. One marked paid whose ad was
 * never made (the server stopped in between) is finished by the next call, or by the sweep (runAdLifecycle).
 */
async function startRun(c: IAdCampaign, method: PayProvider | "manual" | "apple" | "google", paidAt = new Date()): Promise<void> {
  let claimed = await AdCampaign.findOneAndUpdate({ _id: c._id, status: "approved" }, { $set: { status: "paid", paymentMethod: method, paidAt } }, { returnDocument: "after" }).lean<IAdCampaign>();
  // already paid (the webhook and the redirect arriving together): nothing to do, unless its ad was never made
  if (!claimed) claimed = await AdCampaign.findOne({ _id: c._id, status: "paid", adId: null }).lean<IAdCampaign>();
  if (!claimed) return;
  const now = Date.now();
  const startsAt = new Date(Math.max(now, +(claimed.startOn ?? 0)));
  const endsAt = new Date(+startsAt + claimed.days * DAY_MS);
  // an event's ad goes to people into what it's about (an ad sent before you could choose: the event's own interest)
  const event = claimed.eventId ? await Event.findById(claimed.eventId).select("interest").lean<Pick<IEvent, "interest">>() : null;
  // the ad's id is the request's: a second call making it at the same moment fails here instead of making a twin
  let made = true;
  const ad = await Ad.create({
    _id: claimed._id,
    name: `${claimed.kind === "event" ? "Event" : claimed.kind === "community" ? "Community" : "Ad"}: ${claimed.title} · ${claimed.days}d`,
    // a community's ad is a real sponsored community (a row with Join in the app's lists), not a link
    kind: claimed.kind,
    status: "active",
    eventId: claimed.eventId,
    communityId: claimed.communityId ?? null,
    advertiser: claimed.advertiser,
    title: claimed.title,
    body: claimed.body,
    imageUrl: claimed.imageUrl,
    videoUrl: claimed.videoUrl ?? null,
    ctaLabel: claimed.ctaLabel,
    url: claimed.url,
    slots: claimed.placements,
    places: claimed.reach === "world" || !claimed.place ? [] : [claimed.place],
    // "Anyone": no interest filter; otherwise what was picked (an older event ad with none: the event's own)
    interests: claimed.anyone ? [] : claimed.interests?.length ? claimed.interests : event?.interest ? [event.interest] : [],
    keywords: [],
    startsAt,
    endsAt,
    weight: 6,
    campaignId: claimed._id,
    createdBy: claimed.userId,
  }).catch(async (e: { code?: number }) => {
    if (e?.code !== 11000) throw e;
    made = false;
    return (await Ad.findById(claimed._id).lean<IAd>())!;
  });
  await AdCampaign.updateOne({ _id: claimed._id, adId: null }, { $set: { adId: ad._id, startsAt: ad.startsAt ?? startsAt, endsAt: ad.endsAt ?? endsAt } });
  // the other call made it (and told them)
  if (!made) return;
  const live = +startsAt <= now + 60_000;
  notify(
    [claimed.userId],
    {
      title: live ? `Your ad is live: ${claimed.title}` : `Your ad is booked: ${claimed.title}`,
      body: live ? `It runs until ${dateLabel(endsAt)}.` : `It starts ${dateLabel(startsAt)} and runs until ${dateLabel(endsAt)}.`,
      data: { href: adHref(claimed._id) },
    },
    { category: "ads", ref: `ad:${sid(claimed._id)}` },
  );
}

/** Paystack's answer for a checkout (from the redirect or the webhook): start the ad if it's fully paid. */
export async function fulfilCampaign(reference: string, paid: { status: string; amount: number; currency: string; paid_at?: string }) {
  const c = await byRef(reference);
  if (!c || paid.status !== "success") return;
  // the normal case: this ad's open checkout, approved and waiting, paid in full
  if (c.paymentRef === reference && c.status === "approved" && paidInFull(paid, c.amount, c.paymentCharge)) {
    await startRun(c, c.paymentProvider ?? "paystack", paid.paid_at ? new Date(paid.paid_at) : new Date());
    return;
  }
  // already counted (its ad made now if it never was)
  if (c.status === "paid" && c.paymentRef === reference) return void (c.adId ? undefined : await startRun(c, c.paymentMethod ?? c.paymentProvider ?? "paystack"));
  // money came in that can't start this ad (it was cancelled or changed meanwhile, or the amount doesn't match): never
  // dropped silently; the admins see it to refund (Dec 2026)
  if (c.latePayment?.reference === reference) return;
  console.warn("[ads] payment that can't start its ad", reference, c.status, paid.amount, c.amount * 100);
  // a dollar payment stays in dollars (cents to dollars), so the refund is the right amount
  const usd = paid.currency === "USD";
  const lateAmount = usd ? Math.round(paid.amount) / 100 : Math.round(paid.amount / 100);
  const lateText = usd ? `$${lateAmount.toFixed(2)}` : `₦${lateAmount.toLocaleString("en-NG")}`;
  await AdCampaign.updateOne({ _id: c._id }, { $set: { latePayment: { reference, amount: lateAmount, currency: usd ? "USD" : "NGN", at: paid.paid_at ? new Date(paid.paid_at) : new Date() } } });
  void siteAdminIds().then((ids) => notify(ids, { title: "Ad payment needs a refund", body: `${lateText} came in for "${c.title}", which couldn't start. Refund it from the payment company.`, data: { href: "/admin/ads?view=requests" } }, { category: "admin", ref: `ad:${sid(c._id)}` }));
}

/** They came back from Paystack: confirm with Paystack directly (never trust the redirect alone). */
export async function verifyCampaignPayment(viewer: IUser, reference: string): Promise<AdCampaignDTO> {
  const c = await byRef(reference);
  if (!c || sid(c.userId) !== sid(viewer._id)) throw notFound("We couldn't find that payment.");
  if (c.status !== "paid" || c.paymentRef !== reference) {
    await fulfilCampaign(reference, await checkCharge(c.paymentProvider ?? "paystack", reference));
  }
  return getMyCampaign(viewer, sid(c._id));
}

/** A webhook from Flutterwave or OPay named this ad's checkout: check with that company and start the ad if it's paid. */
export async function settleCampaign(reference: string): Promise<void> {
  const c = await byRef(reference);
  if (!c || (c.status === "paid" && c.paymentRef === reference) || !providerConnected(c.paymentProvider ?? "paystack")) return;
  await fulfilCampaign(reference, await checkCharge(c.paymentProvider ?? "paystack", reference));
}

/**
 * A purchase made in the phone app: ask the store what it really was, find the ad it was bought for, and start it.
 * The phone only finishes the purchase once this succeeds, so anything thrown here leaves it to try again; a Google
 * purchase that's never finished is refunded by Google after 3 days. Safe to call again for the same purchase.
 */
export async function verifyStorePurchase(viewer: IUser, input: z.infer<typeof adStoreVerifySchema>): Promise<AdCampaignDTO> {
  await rateLimitShared(`ad-store:${sid(viewer._id)}`, 30, 60 * 60 * 1000);
  const sale = input.platform === "apple" ? await appleSale(input.transactionId) : await googleSale(input.productId, input.purchaseToken);
  if (sale.test && !testSalesAllowed()) throw new ApiError(402, "That was a test purchase, so it can't pay for an ad.", { code: "store_test" });
  if (sale.refunded) throw new ApiError(402, "That purchase was refunded.", { code: "store_refunded" });
  if (sale.pending) throw new ApiError(409, "Your payment is still going through. Your ad starts once it's done.", { code: "store_pending" });

  const ref = `${input.platform}:${sale.id}`;
  const mine = await AdCampaign.find({ userId: viewer._id, status: { $in: ["approved", "paid"] } }).lean<IAdCampaign[]>();
  const c = mine.find((x) => storeAccountToken(sid(x._id)) === sale.accountToken);
  if (!c) throw new ApiError(409, "That purchase doesn't match an ad waiting for payment. Contact us and we'll sort it out.", { code: "store_no_ad" });
  if (c.status === "paid") {
    if (c.paymentRef === ref) {
      // already counted: the phone can finish it now (its ad made now if it never was)
      if (!c.adId) await startRun(c, input.platform);
      return getMyCampaign(viewer, sid(c._id));
    }
    throw new ApiError(409, "This ad is already paid for. Contact us and we'll sort out the second payment.", { code: "store_no_ad" });
  }
  const tier = adStoreTier(c.amount);
  if (!tier || adStoreProductId(tier) !== sale.productId) throw new ApiError(409, "That purchase doesn't cover this ad's price. Contact us and we'll sort it out.", { code: "store_no_ad" });
  try {
    // the unique index on paymentRef stops one purchase paying for two ads
    // the website checkout it had open is kept with its earlier ones: paid at this same moment, that money is still
    // found (and flagged for a refund) instead of being lost
    const claimed = await AdCampaign.updateOne({ _id: c._id, status: "approved" }, { $set: { paymentRef: ref, paymentUrl: null }, ...(c.paymentRef && c.paymentRef !== ref ? { $addToSet: { pastRefs: c.paymentRef } } : {}) });
    // paid some other way in the meantime (the website's checkout at the same moment): this purchase isn't counted, so
    // the phone leaves it unfinished (Google refunds it) instead of charging twice for one ad
    if (!claimed.matchedCount) {
      const now = await AdCampaign.findById(c._id).select("status paymentRef").lean<Pick<IAdCampaign, "status" | "paymentRef">>();
      if (now?.status === "paid" && now.paymentRef === ref) return getMyCampaign(viewer, sid(c._id));
      throw new ApiError(409, "This ad is already paid for. Contact us and we'll sort out the second payment.", { code: "store_no_ad" });
    }
  } catch (e) {
    if ((e as { code?: number })?.code === 11000) throw new ApiError(409, "That purchase has already paid for an ad.", { code: "store_no_ad" });
    throw e;
  }
  await startRun(c, input.platform);
  const after = await AdCampaign.findById(c._id).select("paymentMethod").lean<Pick<IAdCampaign, "paymentMethod">>();
  if (after?.paymentMethod !== input.platform) throw new ApiError(409, "This ad is already paid for. Contact us and we'll sort out the second payment.", { code: "store_no_ad" });
  return getMyCampaign(viewer, sid(c._id));
}

/* ------------------------------ admins ------------------------------ */

export async function adminListCampaigns(status: "review" | "approved" | "running" | "all", cursor?: string | null): Promise<AdCampaignDTO[]> {
  const want: Record<string, IAdCampaign["status"] | undefined> = { review: "pending", approved: "approved", running: "paid" };
  // waiting for review: new ads, and changes to running ones (Dec 2026)
  // waiting for review also takes money to refund (a payment that couldn't start its ad)
  const filter: Record<string, unknown> = status === "review" ? { $or: [{ status: "pending" }, { status: "paid", revision: { $ne: null } }, { latePayment: { $ne: null } }, { "stoppedEarly.refund": { $ne: null } }] } : want[status] ? { status: want[status] } : {};
  // waiting for review oldest first; the rest newest first. A page at a time (Dec 2026), `cursor` the last one shown's time
  const asc = status === "review";
  const at = cursor ? new Date(cursor) : null;
  const page = at && !Number.isNaN(+at) ? { createdAt: asc ? { $gt: at } : { $lt: at } } : {};
  return toDtos(await AdCampaign.find({ $and: [filter, page] }).sort({ createdAt: asc ? 1 : -1, _id: asc ? 1 : -1 }).limit(50).lean<IAdCampaign[]>(), true);
}

export const pendingCampaignCount = () => AdCampaign.countDocuments({ $or: [{ status: "pending" }, { status: "paid", revision: { $ne: null } }, { latePayment: { $ne: null } }, { "stoppedEarly.refund": { $ne: null } }] });

export async function reviewCampaign(admin: IUser, id: string, action: "approve" | "changes" | "reject" | "mark-paid" | "refunded", note = ""): Promise<AdCampaignDTO> {
  const c = Types.ObjectId.isValid(id) ? await AdCampaign.findById(id).lean<IAdCampaign>() : null;
  if (!c) throw notFound("That ad request is gone.");
  // money that couldn't start its ad, refunded by hand at the payment company: the flag goes
  if (action === "refunded") {
    // a payment that couldn't start it, or (Dec 2026) the days left of one Klique stopped early
    if (!c.latePayment && !c.stoppedEarly?.refund) throw conflict("There's no payment waiting for a refund on this ad.");
    await AdCampaign.updateOne({ _id: c._id }, { $set: c.latePayment ? { latePayment: null } : { "stoppedEarly.refund": null } });
    return (await toDtos([(await AdCampaign.findById(c._id).lean<IAdCampaign>())!], true))[0];
  }
  const ref = `ad:${sid(c._id)}`;
  // a change to a running ad (Dec 2026): approved, it goes live on the ad straight away (its end date and numbers stay);
  // otherwise the ad carries on as it was and they're told why
  if (c.status === "paid" && c.revision && action !== "mark-paid") {
    const r = c.revision;
    if (action === "approve") {
      const fields = { advertiser: r.advertiser, title: r.title, body: r.body, imageUrl: r.imageUrl, videoUrl: r.videoUrl, ctaLabel: r.ctaLabel, url: r.url, interests: r.interests, anyone: r.anyone };
      // only the change that was read (a newer one sent meanwhile isn't approved unseen), and once
      const applied = await AdCampaign.updateOne({ _id: c._id, "revision.at": r.at }, { $set: { ...fields, revision: null, reviewNote: "", reviewedBy: admin._id, reviewedAt: new Date() } });
      if (!applied.modifiedCount) throw conflict("This change was just decided, or replaced by a newer one. Open it again.");
      if (c.adId) {
        const event = !r.anyone && !r.interests.length && c.eventId ? await Event.findById(c.eventId).select("interest").lean<Pick<IEvent, "interest">>() : null;
        await Ad.updateOne({ _id: c.adId }, { $set: { advertiser: r.advertiser, title: r.title, body: r.body, imageUrl: r.imageUrl, videoUrl: r.videoUrl, ctaLabel: r.ctaLabel, url: r.url, interests: r.anyone ? [] : r.interests.length ? r.interests : event?.interest ? [event.interest] : [] } });
      }
      notify([c.userId], { title: `Your change is live: ${r.title}`, body: "Your running ad now shows the new version.", data: { href: adHref(c._id) } }, { category: "ads", ref });
    } else {
      if (!note.trim()) throw badRequest("Tell them why, so they know what to change.");
      const turned = await AdCampaign.updateOne({ _id: c._id, revision: { $ne: null } }, { $set: { revision: null, reviewNote: note.trim(), reviewedBy: admin._id, reviewedAt: new Date() } });
      if (!turned.modifiedCount) throw conflict("Someone else just decided on this change.");
      notify([c.userId], { title: `Your change wasn't approved: ${c.title}`, body: `${note.trim()} Your ad keeps running as it was.`, data: { href: adHref(c._id) } }, { category: "ads", ref });
    }
    return (await toDtos([(await AdCampaign.findById(c._id).lean<IAdCampaign>())!], true))[0];
  }
  if (action === "mark-paid") {
    if (c.status !== "approved" && c.status !== "pending") throw conflict("Only approved ads waiting for payment can be marked paid.");
    if (c.status === "pending") await AdCampaign.updateOne({ _id: c._id }, { $set: { status: "approved", reviewedBy: admin._id, reviewedAt: new Date() } });
    await startRun({ ...c, status: "approved" }, "manual");
  } else {
    if (c.status !== "pending" && !(action === "reject" && c.status === "approved")) throw conflict("This ad was already reviewed.");
    if (action !== "approve" && !note.trim()) throw badRequest("Tell them why, so they know what to change.");
    const status = action === "approve" ? "approved" : action === "changes" ? "changes" : "rejected";
    // decided once (Dec 2026): only while it's still as read, so two admins at once, or a payment landing on an approved
    // ad at this very moment, never get written over
    const decided = await AdCampaign.updateOne({ _id: c._id, status: c.status }, { $set: { status, reviewNote: note.trim(), reviewedBy: admin._id, reviewedAt: new Date() } });
    if (!decided.modifiedCount) throw conflict("Someone else just decided on this ad, or it was just paid for. Open it again.");
    const msg =
      action === "approve"
        ? { title: `Your ad was approved: ${c.title}`, body: "Open Your ads to pay and start it." }
        : action === "changes"
          ? { title: `Your ad needs a change: ${c.title}`, body: note.trim() }
          : { title: `Your ad wasn't approved: ${c.title}`, body: note.trim() };
    notify([c.userId], { ...msg, data: { href: adHref(c._id) } }, { category: "ads", ref });
  }
  return (await toDtos([(await AdCampaign.findById(c._id).lean<IAdCampaign>())!], true))[0];
}

/* ---------------------------- along the way ---------------------------- */

/** "Ends tomorrow" a day before, and "ended" with its results afterwards. Runs with the reminder job. */
export async function runAdLifecycle(now = new Date()): Promise<number> {
  let sent = 0;
  // paid, but the server stopped before its ad was made: made now (a few minutes on, so a payment still being handled
  // isn't raced)
  const unstarted = await AdCampaign.find({ status: "paid", adId: null, paidAt: { $lte: new Date(+now - 5 * 60_000), $gte: new Date(+now - 7 * DAY_MS) } }).limit(50).lean<IAdCampaign[]>();
  for (const c of unstarted) await startRun(c, c.paymentMethod ?? "manual").catch((e) => console.warn("[ads] finishing a paid ad", sid(c._id), (e as Error)?.message));
  const soon = await AdCampaign.find({ status: "paid", endingSoonSentAt: null, endsAt: { $gt: now, $lte: new Date(+now + DAY_MS) } }).limit(100).lean<IAdCampaign[]>();
  for (const c of soon) {
    const claimed = await AdCampaign.updateOne({ _id: c._id, endingSoonSentAt: null }, { $set: { endingSoonSentAt: now } });
    if (!claimed.modifiedCount || c.days < 2) continue; // a one-day ad doesn't need a warning
    await notifyNow([c.userId], { title: `Your ad ends tomorrow: ${c.title}`, body: "Want it to keep running? Send it again from Your ads.", data: { href: adHref(c._id) } }, { category: "ads", ref: `ad:${sid(c._id)}` });
    sent++;
  }
  const done = await AdCampaign.find({ status: "paid", endedSentAt: null, endsAt: { $lte: now } }).limit(100).lean<IAdCampaign[]>();
  for (const c of done) {
    const claimed = await AdCampaign.updateOne({ _id: c._id, endedSentAt: null }, { $set: { endedSentAt: now } });
    if (!claimed.modifiedCount) continue;
    const a = c.adId ? await Ad.findById(c.adId).select("impressions clicks").lean<Pick<IAd, "impressions" | "clicks">>() : null;
    await notifyNow(
      [c.userId],
      { title: `Your ad has ended: ${c.title}`, body: `${count(a?.impressions ?? 0, "view")}, ${count(a?.clicks ?? 0, "tap")}.`, data: { href: adHref(c._id) } },
      { category: "ads", ref: `ad:${sid(c._id)}` },
    );
    sent++;
  }
  return sent;
}

/* ------------------------------ stopped early ------------------------------ */

const DAY = 24 * 60 * 60 * 1000;

/**
 * Ads that can't run any more because what they promote went (Dec 2026, Jonah): the advertiser is always told it
 * stopped and why. Only when Klique caused it (a restriction or suspension, or Klique removing the event or community)
 * are the days left flagged for a refund, which the admins see with the other refunds; never when the host or the
 * community did it themselves (cancelling or deleting their own event or community). Each ad is stopped once.
 */
export async function stopAdsFor(what: { eventIds?: Types.ObjectId[]; communityId?: Types.ObjectId }, cause: "klique" | "owner", reason: string) {
  const now = new Date();
  const or: Record<string, unknown>[] = [];
  if (what.eventIds?.length) or.push({ eventId: { $in: what.eventIds } });
  if (what.communityId) {
    or.push({ communityId: what.communityId });
    // its events' ads too
    const evs = await Event.find({ communityId: what.communityId }).select("_id").lean<{ _id: Types.ObjectId }[]>();
    if (evs.length) or.push({ eventId: { $in: evs.map((e) => e._id) } });
  }
  if (!or.length) return 0;
  const running = await AdCampaign.find({ status: "paid", endsAt: { $gt: now }, stoppedEarly: null, $or: or }).lean<IAdCampaign[]>();
  let n = 0;
  for (const c of running) {
    const unusedDays = Math.max(0, Math.min(c.days, Math.ceil((+new Date(c.endsAt!) - +now) / DAY)));
    const usd = !!c.paymentCharge;
    const paid = usd ? c.paymentCharge!.minor / 100 : c.amount;
    const share = c.days ? unusedDays / c.days : 0;
    const refund = cause === "klique" && unusedDays > 0 && paid > 0 ? { amount: usd ? Math.round(paid * share * 100) / 100 : Math.round(paid * share), currency: (usd ? "USD" : "NGN") as "USD" | "NGN" } : null;
    // claimed once: two causes at the same moment stop it once
    const done = await AdCampaign.updateOne({ _id: c._id, stoppedEarly: null }, { $set: { stoppedEarly: { at: now, cause, reason, unusedDays, refund }, endsAt: now } });
    if (!done.modifiedCount) continue;
    if (c.adId) await Ad.updateOne({ _id: c.adId }, { $set: { status: "paused" } });
    n++;
    const money = refund ? (refund.currency === "USD" ? `$${refund.amount.toFixed(2)}` : `₦${refund.amount.toLocaleString("en-NG")}`) : "";
    notify(
      [c.userId],
      {
        title: `Your ad stopped early: ${c.title}`,
        body: refund ? `${reason} That was Klique's doing, so you'll get back ${money} for the ${unusedDays} ${unusedDays === 1 ? "day" : "days"} it couldn't run.` : `${reason} Ads aren't refunded when what they promote is cancelled or deleted by its own host or community.`,
        data: { href: adHref(c._id) },
      },
      { category: "ads", ref: `ad:${sid(c._id)}` },
    );
    if (refund) void siteAdminIds().then((ids) => notify(ids, { title: "Ad refund due", body: `${money} for "${c.title}" (${unusedDays} unused days): ${reason}`, data: { href: "/admin/ads?view=requests" } }, { category: "admin", ref: `ad:${sid(c._id)}` }));
  }
  return n;
}
