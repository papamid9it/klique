import { after } from "next/server";
import { emojiPlain } from "@/lib/emoji-tokens";
import { isExplicitSlug } from "../policies/adult";
import type { Types } from "mongoose";
import webpush from "web-push";
import { appUrl, expoAccessToken, webPushConfig } from "../env";
import { PushToken } from "../models/PushToken";
import { WebPushSubscription, type IWebPushSubscription } from "../models/WebPushSubscription";
import { User, type IUser } from "../models/User";
import { Community } from "../models/Community";
import { Notification, type NotifyAction } from "../models/Notification";
import { notifyPrefsOf, type NotifyCategory } from "@/lib/notifications";
import { publish, rtChannel } from "./realtime";
import { hideSpoilers } from "@/lib/textFormat";
import { sid } from "./helpers";
import { cacheDel, cacheGet, cacheSet } from "../cache";

/**
 * Notifications to phones (the mobile app, through Expo's push service: it talks to Apple and Google for us)
 * and to browsers (desktop and phone browsers and the installed web app, through standard Web Push).
 * Everything here is fire-and-forget: a failed push never fails the request that caused it, and with no
 * registered phones it does nothing.
 */
const ENDPOINT = "https://exp.host/--/api/v2/push/send";
const TOKEN_RX = /^(Exponent|Expo)PushToken\[[\w-]+\]$/;

export interface PushPayload {
  title: string;
  body: string;
  /** what the app opens when tapped: { type: "dm", conversationId } | { type: "channel", ... } | { type: "event", id } */
  data: Record<string, string>;
  /** the picture on the phone alert (who did it, or the event or community); none when there isn't a real one */
  image?: string | null;
  /** a message from a person with a profile photo: shown as a chat alert (their round face, Klique on its corner) */
  chat?: ChatAlert | null;
}

/**
 * What the phone needs to draw a chat alert itself: Android (Notifee's chat style, in the app) and iPhone (the app's
 * notification extension: Apple's "communication" alerts, as iMessage and WhatsApp use). Sent inside `data.klq`.
 */
export interface ChatAlert {
  kind: "chat";
  /** one alert per chat: new messages stack in it */
  thread: string;
  sender: { id: string; name: string; avatar: string; face: string };
  /** a group chat's or a channel's name; null for a one-to-one */
  group: string | null;
  /** the message itself, without "Name: " in front */
  text: string;
  title: string;
  body: string;
}

/** what this app version can draw by itself ("chat-alerts": Android chat alerts from a data-only push) */
const PUSH_FEATURES = ["chat-alerts"] as const;
export type PushFeature = (typeof PUSH_FEATURES)[number];

export async function registerPushToken(viewer: IUser, token: string, platform: "ios" | "android", features: string[] = []) {
  if (!TOKEN_RX.test(token)) return { registered: false };
  const can = features.filter((f): f is PushFeature => (PUSH_FEATURES as readonly string[]).includes(f));
  // a phone belongs to whoever is signed in on it now (and an app update re-registers with what it can do now)
  await PushToken.updateOne({ token }, { $set: { userId: viewer._id, platform, features: can } }, { upsert: true });
  // old addresses from earlier installs pile up (Dec 2026: one account had 51): keep the few seen most recently
  const stale = await PushToken.find({ userId: viewer._id }).sort({ updatedAt: -1 }).skip(KEEP_TOKENS).select("_id").lean<{ _id: Types.ObjectId }[]>();
  if (stale.length) await PushToken.deleteMany({ _id: { $in: stale.map((x) => x._id) } });
  return { registered: true };
}

export async function removePushToken(viewer: IUser, token: string) {
  await PushToken.deleteOne({ token, userId: viewer._id });
  return { removed: true };
}

/** a signed-out phone's own address, forgotten unless it was registered again after it signed out (someone new signed in) */
export async function forgetPushToken(token: string, signedOutAt: Date) {
  // never later than now (a phone with a wrong clock can't reach a newer registration)
  const before = new Date(Math.min(+signedOutAt, Date.now()));
  const r = await PushToken.deleteOne({ token, updatedAt: { $lte: before } });
  return { removed: r.deletedCount > 0 };
}

const clip = (s: string, n = 140) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Where tapping the notification takes you in the web app. */
export function urlFor(data: Record<string, string>): string {
  if (data.href) return data.href;
  switch (data.type) {
    case "event":
      return `/events/${data.id}`;
    case "crew":
      return `/kliques/${data.id}${data.messageId ? `?m=${data.messageId}` : ""}`;
    case "dm":
      return `/messages/${data.conversationId}${data.messageId ? `?m=${data.messageId}` : ""}`;
    case "group":
      return `/communities/${data.communitySlug}?g=${data.subSlug}`;
    case "channel":
      return `/communities/${data.communitySlug}?${new URLSearchParams({ ...(data.subSlug ? { g: data.subSlug } : {}), c: data.channelSlug, ...(data.messageId ? { m: data.messageId } : {}) })}`;
    default:
      return "/";
  }
}

/* --------------------------- browsers ---------------------------- */

const LABEL_MAX = 80;

export function webPushPublicKey(): string | null {
  return webPushConfig()?.publicKey ?? null;
}

export async function registerWebPush(viewer: IUser, sub: { endpoint: string; keys: { p256dh: string; auth: string } }, label: string) {
  if (!webPushConfig()) return { registered: false };
  // a browser belongs to whoever is signed in on it now
  await WebPushSubscription.updateOne({ endpoint: sub.endpoint }, { $set: { userId: viewer._id, keys: sub.keys, label: label.slice(0, LABEL_MAX) } }, { upsert: true });
  return { registered: true };
}

export async function removeWebPush(viewer: IUser, endpoint: string) {
  await WebPushSubscription.deleteOne({ endpoint, userId: viewer._id });
  return { removed: true };
}

async function deliverWeb(ids: string[], p: PushPayload) {
  const cfg = webPushConfig();
  if (!cfg) return;
  const subs = await WebPushSubscription.find({ userId: { $in: ids } }).lean<IWebPushSubscription[]>();
  if (!subs.length) return;
  const payload = JSON.stringify({ title: clip(p.title, 60), body: clip(p.body), url: urlFor(p.data), tag: `${p.data.type}:${p.data.id ?? p.data.conversationId ?? p.data.channelSlug ?? ""}` });
  const dead: string[] = [];
  await Promise.all(
    subs.map(async (s) => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: s.keys }, payload, { vapidDetails: cfg, TTL: 60 * 60 * 6, urgency: "high" });
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode;
        // the browser unsubscribed or the subscription expired: forget it
        if (status === 404 || status === 410) dead.push(s.endpoint);
        else console.warn("[push] web send failed:", status ?? (err as Error)?.message);
      }
    }),
  );
  if (dead.length) await WebPushSubscription.deleteMany({ endpoint: { $in: dead } });
}

/* ---------------------------- phones ----------------------------- */

async function deliver(userIds: (Types.ObjectId | string)[], p: PushPayload) {
  const ids = [...new Set(userIds.map(sid))];
  if (!ids.length) return;
  await Promise.all([deliverPhones(ids, p), deliverWeb(ids, p)]);
}

async function deliverPhones(ids: string[], p: PushPayload) {
  const rows = await PushToken.find({ userId: { $in: ids } }).select("token platform features").lean<{ token: string; platform: "ios" | "android"; features?: string[] }[]>();
  if (!rows.length) return;
  const headers: Record<string, string> = { "Content-Type": "application/json", Accept: "application/json" };
  const key = expoAccessToken();
  if (key) headers.Authorization = `Bearer ${key}`;

  for (let i = 0; i < rows.length; i += 100) {
    const chunk = rows.slice(i, i + 100);
    // a picture only when there's a real one (no profile photo: no picture, not the logo again beside the app's own icon)
    // richContent shows on Android as is; on iPhone the app's notification extension adds it (mutableContent lets it run)
    const rich = p.image ? { richContent: { image: p.image } } : {};
    // a chat alert rides in the data: iPhone's extension draws it from there; Android apps that can draw it themselves
    // get the data only (the app shows it), older ones the normal alert
    // (a push holds about 4KB in all: the message copy that opens the chat at once is left out when it won't fit)
    let data: Record<string, string> = p.chat ? { ...p.data, klq: JSON.stringify(p.chat) } : p.data;
    if (p.chat && JSON.stringify(data).length > 3300) data = { ...data, message: "" };
    const messages = chunk.map((r) =>
      p.chat && r.platform === "android" && r.features?.includes("chat-alerts")
        ? { to: r.token, data, priority: "high" }
        : { to: r.token, title: clip(p.title, 60), body: clip(p.body), data, sound: "default", priority: "high", channelId: "default", ...rich, mutableContent: true },
    );
    try {
      await sendExpo(messages, headers);
    } catch (err) {
      console.warn("[push] send failed:", (err as Error)?.message);
    }
  }
}

/** how many phone addresses one account keeps (its newest): a few phones, never every old install */
const KEEP_TOKENS = 5;
/**
 * Expo's answer that means an address will never work again (the app was uninstalled): forget it. Not
 * "InvalidCredentials" or "MismatchSenderId": those mean OUR push keys are wrong, and every phone would answer it, so
 * deleting on them would wipe everyone's notifications until they opened the app again. They're logged instead.
 */
const DEAD = new Set(["DeviceNotRegistered"]);

type ExpoMessage = { to: string } & Record<string, unknown>;
type ExpoAnswer = { data?: { status: string; details?: { error?: string } }[]; errors?: { code?: string; details?: Record<string, string[]> }[] };

/**
 * One request to Expo. Addresses from different builds of the app (an old test build, a new one) can't go in the same
 * request: Expo turns the whole request down, so NOBODY in it got the push (Dec 2026: why someone stopped getting
 * notifications until they reinstalled). Then each build's addresses are sent on their own.
 */
async function sendExpo(messages: ExpoMessage[], headers: Record<string, string>, split = true): Promise<void> {
  const res = await fetch(ENDPOINT, { method: "POST", headers, body: JSON.stringify(messages) });
  const json = (await res.json().catch(() => ({}))) as ExpoAnswer;
  const mixed = json.errors?.find((e) => e.code === "PUSH_TOO_MANY_EXPERIENCE_IDS");
  if (mixed?.details && split) {
    for (const tokens of Object.values(mixed.details)) {
      const group = messages.filter((m) => tokens.includes(m.to));
      if (group.length) await sendExpo(group, headers, false).catch((e) => console.warn("[push] send failed:", (e as Error)?.message));
    }
    return;
  }
  if (json.errors?.length) console.warn("[push] Expo turned the request down:", json.errors.map((e) => e.code).join(", "));
  // a bad key or an app without its Firebase or Apple setup: nothing arrives, so say why in the logs
  for (const t of json.data ?? []) if (t.status === "error" && !DEAD.has(t.details?.error ?? "")) console.warn("[push] Expo refused a push:", t.details?.error);
  // phones that uninstalled the app, or addresses from a build that can never get them: forget them
  const dead = (json.data ?? []).flatMap((t, idx) => (t.status === "error" && DEAD.has(t.details?.error ?? "") ? [messages[idx].to] : []));
  if (dead.length) await PushToken.deleteMany({ token: { $in: dead } });
}

/** only a full https link works in a phone alert */
const webPic = (u?: string | null) => (u && /^https:\/\//.test(u) ? u : null);

/** the slug of the community an alert is about, if any */
const slugOf = (data?: Record<string, string>) => data?.communitySlug || /^\/communities\/([^/?#]+)/.exec(data?.href ?? "")?.[1] || null;

/** alerts that are a person talking to you: drawn as a chat (their face, Klique on its corner) */
const CHAT_CATEGORIES: NotifyCategory[] = ["messages", "mentions", "friends"];

/**
 * The alert's picture: the one given (an event's cover), else the face of who did it, else the community's picture,
 * else none at all (no profile photo: no picture, not a stand-in). A person with a face writing to you: a chat alert.
 */
async function alertPicture(p: PushPayload, meta?: NotifyMeta): Promise<{ image: string | null; chat: ChatAlert | null }> {
  if (!meta) return { image: null, chat: null };
  if (meta.image !== undefined) return { image: webPic(meta.image), chat: null };
  if (meta.actorId) {
    const actor = await User.findById(meta.actorId).select("avatarUrl displayName").lean<{ _id: Types.ObjectId; avatarUrl?: string | null; displayName?: string }>().catch(() => null);
    const avatar = webPic(actor?.avatarUrl);
    if (!actor || !avatar) return { image: null, chat: null };
    if (!CHAT_CATEGORIES.includes(meta.category)) return { image: avatar, chat: null };
    const name = actor.displayName ?? "";
    const group = p.data.type === "dm" ? (p.title !== name ? p.title : null) : p.data.type === "channel" || p.data.type === "group" || p.data.type === "crew" ? p.title : null;
    const text = name && p.body.startsWith(`${name}: `) ? p.body.slice(name.length + 2) : p.body;
    const thread = p.data.conversationId || p.data.channelId || p.data.crewId || meta.ref || `user:${sid(actor._id)}`;
    // Android's round face with the Klique mark on its corner is drawn by the server (/api/push/face)
    const face = `${appUrl()}/api/push/face/${sid(actor._id)}?v=${faceVersion(avatar)}`;
    return { image: avatar, chat: { kind: "chat", thread, sender: { id: sid(actor._id), name, avatar, face }, group, text: clip(text, 400), title: clip(p.title, 60), body: clip(p.body) } };
  }
  const slug = slugOf(p.data);
  if (slug) {
    const c = await Community.findOne({ slug }).select("coverImage").lean<{ coverImage?: string | null }>().catch(() => null);
    return { image: webPic(c?.coverImage), chat: null };
  }
  return { image: null, chat: null };
}

/** a short tag for the avatar, so a new profile photo gets a new face picture (not the cached one) */
function faceVersion(url: string) {
  let h = 0;
  for (let i = 0; i < url.length; i++) h = (h * 31 + url.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

/* ------------------------- the inbox ----------------------------- */

/** For a link into a community with explicit content: a notification that tells nothing about what happened there. */
async function explicitScrub(p: PushPayload, meta?: NotifyMeta): Promise<{ payload: PushPayload; meta?: NotifyMeta }> {
  // a link into it, or a chat in it (a channel mention carries the community's slug, not a link)
  const slug = slugOf(p.data);
  if (!slug || !(await isExplicitSlug(slug))) return { payload: p, meta };
  // nothing of what was said rides along either (no message copy, no chat alert)
  const { message: _message, klq: _klq, ...data } = p.data;
  void _message;
  void _klq;
  return {
    payload: { title: "New activity in one of your communities", body: "", data },
    meta: meta ? { ...meta, many: () => "New activity in one of your communities", image: null } : meta,
  };
}

/** What kind of notification this is, for the person's settings and for bundling. */
export interface NotifyMeta {
  category: NotifyCategory;
  /** bundle with an unread notification that has the same key ("crew-req:<id>") instead of adding a new line */
  groupKey?: string;
  /** the wording once `n` have bundled, e.g. n => `${n} people want to join your crew` */
  many?: (n: number) => string;
  /** what changed, so open pages can refresh themselves: "crew:<id>", "community:<id>", "topic:<id>"… */
  ref?: string;
  /**
   * With `groupKey`: push only the first one of a bundle (while it sits unread, later ones just update the
   * inbox line). For chatty things like crew chat.
   */
  pushOnce?: boolean;
  /**
   * With `pushOnce`: buzz again once this many seconds have passed since the bundle's last buzz, even if it's still
   * unread (Dec 2026, board comments: nothing reliably reads their line when the post is opened, so it can't stay
   * quiet for ever). Without it a bundle stays quiet until it's read.
   */
  rebuzzAfter?: number;
  /**
   * Sent whatever the person's notification switches say (Dec 2026): only for what they must act on to keep something
   * they paid for (a paid group about to lapse, or lapsed). Never for anything social.
   */
  always?: boolean;
  /** who did it: their face shows on the inbox line ("Ngozi and 2 others") */
  actorId?: Types.ObjectId | string;
  /** a picture for the inbox line (an event's cover) */
  image?: string | null;
  /** answered right from the inbox line: Accept / Decline, Going */
  action?: NotifyAction;
  /**
   * A phone alert only, for when the app is closed ("Tobi is live"): not kept in the notifications page, and no
   * banner inside the app (its pages already show it, like LIVE on Home and in the community).
   */
  noInbox?: boolean;
  /**
   * A reaction (love, like, emoji): one line per thing for its owner, read or not. A new person updates it and puts it
   * back on top, unread; each person counts once (see notifyReaction).
   */
  reaction?: boolean;
}

/** notices that are one person reaching another: a block stops them (fanOut) */
const SOCIAL = new Set<string>(["mentions", "likes", "replies", "crews", "friends", "messages"]);

const INBOX_DAYS = 60;
/** a push-only chat buzzes once, then stays quiet this long unless the chat is read in between */
const BUZZ_ONCE_SEC = 15 * 60;

/** Read the chat: its next message buzzes again (the push-only "once per bundle" above). */
export function pushBundleRead(groupKey: string, userId: Types.ObjectId | string) {
  return cacheDel(`buzzed:${groupKey}:${sid(userId)}`).catch(() => {});
}

/** from this many people at once, the lines are written in bulk (an @everyone in a big community) */
const BULK_FROM = 25;

async function toInbox(ids: string[], p: PushPayload, meta: NotifyMeta) {
  const href = urlFor(p.data);
  const expiresAt = new Date(Date.now() + INBOX_DAYS * 24 * 60 * 60 * 1000);
  // many at once (Dec 2026, @everyone to thousands): one read for whose bundle is open, then one bulk write a thousand
  // lines at a time, instead of a read and a write per person all at once. The same lines as one by one below.
  if (!meta.reaction && ids.length >= BULK_FROM) {
    const open = meta.groupKey ? await Notification.find({ userId: { $in: ids }, groupKey: meta.groupKey, read: false }).select("userId count actorIds").lean<{ _id: Types.ObjectId; userId: Types.ObjectId; count: number; actorIds?: Types.ObjectId[] }[]>() : [];
    const openBy = new Map(open.map((o) => [sid(o.userId), o]));
    const ops = ids.map((userId) => {
      const o = openBy.get(userId);
      if (!o) return { insertOne: { document: { userId, category: meta.category, title: p.title, body: p.body, href, groupKey: meta.groupKey ?? null, expiresAt, actorIds: meta.actorId ? [meta.actorId] : [], image: meta.image ?? null, action: meta.action ?? null } } };
      const count = o.count + 1;
      const actorIds = meta.actorId ? [String(meta.actorId), ...(o.actorIds ?? []).map(String).filter((a) => a !== String(meta.actorId))].slice(0, 3) : o.actorIds;
      return { updateOne: { filter: { _id: o._id }, update: { $set: { title: meta.many?.(count) ?? p.title, body: p.body, href, expiresAt, actorIds, ...(meta.image !== undefined ? { image: meta.image } : {}), action: count > 1 && meta.action?.kind !== "event" ? null : (meta.action ?? null) }, $inc: { count: 1 } } } };
    });
    // unordered: one bad line never stops the rest (each chunk is tried whatever happened to the one before)
    for (let i = 0; i < ops.length; i += 1000) {
      try {
        await Notification.bulkWrite(ops.slice(i, i + 1000) as never, { ordered: false });
      } catch (e) {
        console.warn("[notify] some bell lines didn't save:", (e as Error)?.message);
      }
    }
    return;
  }
  await Promise.all(
    ids.map(async (userId) => {
      if (meta.reaction && meta.groupKey && meta.actorId) {
        const line = await Notification.findOne({ userId, groupKey: meta.groupKey }).sort({ updatedAt: -1 }).select("count actorIds seenIds").lean<{ _id: Types.ObjectId; count: number; actorIds?: Types.ObjectId[]; seenIds?: Types.ObjectId[] }>();
        if (line) {
          const who = String(meta.actorId);
          if ((line.seenIds ?? []).some((s) => String(s) === who)) return;
          const count = line.count + 1;
          const actorIds = [who, ...(line.actorIds ?? []).map(String).filter((a) => a !== who)].slice(0, 3);
          await Notification.updateOne({ _id: line._id }, { $set: { title: meta.many?.(count) ?? p.title, body: p.body, href, expiresAt, actorIds, read: false }, $inc: { count: 1 }, $addToSet: { seenIds: meta.actorId } });
          return;
        }
        await Notification.create({ userId, category: meta.category, title: p.title, body: p.body, href, groupKey: meta.groupKey, expiresAt, actorIds: [meta.actorId], seenIds: [meta.actorId], image: meta.image ?? null, action: null });
        return;
      }
      if (meta.groupKey) {
        const open = await Notification.findOne({ userId, groupKey: meta.groupKey, read: false }).select("count actorIds").lean<{ _id: Types.ObjectId; count: number; actorIds?: Types.ObjectId[] }>();
        if (open) {
          const count = open.count + 1;
          // the newest three different people, newest first
          const actorIds = meta.actorId ? [String(meta.actorId), ...(open.actorIds ?? []).map(String).filter((a) => a !== String(meta.actorId))].slice(0, 3) : open.actorIds;
          await Notification.updateOne({ _id: open._id }, { $set: { title: meta.many?.(count) ?? p.title, body: p.body, href, expiresAt, actorIds, ...(meta.image !== undefined ? { image: meta.image } : {}), action: count > 1 && meta.action?.kind !== "event" ? null : (meta.action ?? null) }, $inc: { count: 1 } });
          return;
        }
      }
      await Notification.create({ userId, category: meta.category, title: p.title, body: p.body, href, groupKey: meta.groupKey ?? null, expiresAt, actorIds: meta.actorId ? [meta.actorId] : [], image: meta.image ?? null, action: meta.action ?? null });
    }),
  );
}

/**
 * Tell people about something, the way each of them asked: an inbox entry (the bell), a push to their phone
 * and browsers, or neither (Settings → Notifications). Open tabs get a realtime ping either way, so whatever
 * they're looking at refreshes itself. Without `meta` it's a plain push (kept for old callers).
 */
async function fanOut(userIds: (Types.ObjectId | string)[], payload: PushPayload, metaIn?: NotifyMeta) {
  let ids = [...new Set(userIds.map(sid))];
  if (!ids.length) return;
  // something someone did to you socially (a reply, a mention, a comment, a love, a klique, a message): never to a
  // person they blocked or who blocked them (Dec 2026: one check here, so no feature can forget it). Not for decisions
  // that concern you (a timeout, a request answered, a payout, a refund): those reach you whoever made them
  if (metaIn?.actorId && SOCIAL.has(metaIn.category)) {
    const actor = sid(metaIn.actorId);
    const { Block } = await import("../models/Safety");
    const rows = await Block.find({ $or: [{ blockerId: { $in: ids }, blockedId: actor }, { blockerId: actor, blockedId: { $in: ids } }] }).select("blockerId blockedId").lean<{ blockerId: Types.ObjectId; blockedId: Types.ObjectId }[]>();
    if (rows.length) {
      const off = new Set(rows.map((r) => (sid(r.blockerId) === actor ? sid(r.blockedId) : sid(r.blockerId))));
      ids = ids.filter((id) => !off.has(id));
      if (!ids.length) return;
    }
  }
  // a community with explicit content: the notification says nothing of it (no text, no picture), on any screen
  // a ||spoiler|| never shows in a notification (it can't be tapped open there)
  // custom emoji read :name: (a notification can't show the picture, and its code is gibberish)
  const scrubbed = await explicitScrub({ ...payload, title: emojiPlain(hideSpoilers(payload.title)), body: emojiPlain(hideSpoilers(payload.body)) }, metaIn);
  const p = scrubbed.payload;
  const meta = scrubbed.meta;
  // an explicit community's alert has no picture (its scrub sets image: null, which wins over who did it)
  const pic = await alertPicture(p, meta);
  p.image = pic.image;
  p.chat = pic.chat;
  const alert = { title: p.title, body: p.body, href: urlFor(p.data) };
  if (!meta) {
    publish(ids.map((id) => rtChannel.user(id)), { type: "notify", category: "system", ref: null, inbox: false, alert });
    return deliver(ids, p);
  }
  const rows = await User.find({ _id: { $in: ids } }).select("notifyPrefs").lean<Pick<IUser, "_id" | "notifyPrefs">[]>();
  const inApp: string[] = [];
  let push: string[] = [];
  for (const u of rows) {
    // something they have to act on to keep what they paid for (Dec 2026): always, whatever their switches say
    const pref = meta.always ? { inApp: true, push: true } : notifyPrefsOf(u.notifyPrefs)[meta.category];
    if (pref.inApp) inApp.push(sid(u._id));
    if (pref.push) push.push(sid(u._id));
  }
  if (meta.pushOnce && meta.groupKey && push.length) {
    // already buzzed for this bundle and they haven't looked yet: don't buzz again
    const open = await Notification.find({ userId: { $in: push }, groupKey: meta.groupKey, read: false }).select("userId pushedAt createdAt").lean<{ _id: Types.ObjectId; userId: Types.ObjectId; pushedAt?: Date | null; createdAt: Date }[]>();
    const cutoff = meta.rebuzzAfter ? Date.now() - meta.rebuzzAfter * 1000 : null;
    const skip = new Set(open.filter((o) => cutoff === null || +new Date(o.pushedAt ?? o.createdAt) > cutoff).map((o) => sid(o.userId)));
    push = push.filter((id) => !skip.has(id));
    // buzzing again on a line still unread: remember when, so the next one waits its turn
    const again = open.filter((o) => !skip.has(sid(o.userId))).map((o) => o._id);
    if (again.length) await Notification.updateMany({ _id: { $in: again } }, { $set: { pushedAt: new Date() } });
  }
  if (meta.noInbox && meta.pushOnce && meta.groupKey && push.length) {
    // chat that isn't saved (klique chat): one buzz per chat until they read it, as with a saved bundle. Remembered
    // for a while in the cache; reading the chat forgets it (pushBundleRead)
    const key = meta.groupKey;
    const seen = await Promise.all(push.map((id) => cacheGet<number>(`buzzed:${key}:${id}`).catch(() => null)));
    push = push.filter((_, i) => !seen[i]);
    await Promise.all(push.map((id) => cacheSet(`buzzed:${key}:${id}`, 1, BUZZ_ONCE_SEC).catch(() => {})));
  }
  if (meta.noInbox) {
    // the phone's own alert (it shows only while the app is closed); nothing saved, no banner in the app. The desktop
    // app has no browser push, so it gets the alert over the live connection (DesktopAlerts: only while it's not in front)
    if (push.length) {
      await deliver(push, p);
      publish(push.map((id) => rtChannel.user(id)), { type: "notify", category: meta.category, ref: meta.ref ?? null, inbox: false, alert });
    }
    return;
  }
  await Promise.all([inApp.length ? toInbox(inApp, p, meta) : null, push.length ? deliver(push, p) : null]);
  const event = { type: "notify" as const, category: meta.category, ref: meta.ref ?? null, inbox: inApp.length > 0 };
  const alerted = new Set(push);
  const quiet = ids.filter((id) => !alerted.has(id));
  if (push.length) publish(push.map((id) => rtChannel.user(id)), { ...event, alert });
  if (quiet.length) publish(quiet.map((id) => rtChannel.user(id)), event);
}

/** Send after the response has gone out (and keep serverless functions alive until it's done). */
export function notify(userIds: (Types.ObjectId | string)[], payload: PushPayload, meta?: NotifyMeta) {
  if (!userIds.length) return;
  const run = () => fanOut(userIds, payload, meta).catch((err) => console.warn("[notify]", (err as Error)?.message));
  try {
    after(run);
  } catch {
    void run();
  }
}

/** Await-able version for the reminder job (it already runs inside its own request). */
export const notifyNow = fanOut;

/**
 * True the first time this happens (a love, a like, a reaction from one person on one thing), false after: taking it back
 * and giving it again doesn't notify again (it buzzed their phone each time, and counted the same person twice in
 * "Amara and 12 others"). Remembered 60 days; with no cache, every time counts as the first (the old way).
 */
export async function firstTime(key: string): Promise<boolean> {
  const seen = await cacheGet<number>(`first:${key}`).catch(() => null);
  if (seen) return false;
  await cacheSet(`first:${key}`, 1, 60 * 24 * 60 * 60).catch(() => {});
  return true;
}

type ReactionWords = { one: (name: string) => string; many: (n: number) => string };

/**
 * Someone reacted (a love, a like, an emoji) to `ownerId`'s thing: one line per thing in the owner's inbox, each person
 * counted once. Taking it off and putting it back, or switching emoji, never tells them again (remembered in the cache,
 * and checked against the line itself so it holds when the cache is down).
 */
export async function notifyReaction(ownerId: Types.ObjectId | string, actor: Pick<IUser, "_id" | "displayName">, groupKey: string, payload: PushPayload, words: ReactionWords, meta: Omit<NotifyMeta, "groupKey" | "many" | "actorId" | "reaction">) {
  if (sid(ownerId) === sid(actor._id)) return;
  // blocked either way: no "loved your post" from them
  if (await (await import("./blocks")).blockedEitherWay(ownerId, actor._id)) return;
  if (await Notification.exists({ userId: ownerId, groupKey, seenIds: actor._id })) return;
  if (!(await firstTime(`${groupKey}:${sid(actor._id)}`))) {
    // told before, took it off, put it back: counted on the line again, quietly
    const line = await Notification.findOne({ userId: ownerId, groupKey }).sort({ updatedAt: -1 }).select("_id").lean<{ _id: Types.ObjectId }>();
    if (line) {
      await Notification.updateOne({ _id: line._id }, { $addToSet: { seenIds: actor._id }, $inc: { count: 1 } }, { timestamps: false });
      await retitle(line._id, words);
    }
    return;
  }
  // the phone buzzes for the first one only, until they've looked (a post going well doesn't buzz 200 times)
  notify([ownerId], payload, { ...meta, groupKey, many: words.many, actorId: actor._id, reaction: true, pushOnce: true });
}

/** They took their reaction off: they leave the owner's line, and a line with nobody left goes. */
export async function withdrawReaction(ownerId: Types.ObjectId | string, actorId: Types.ObjectId | string, groupKey: string, words: ReactionWords) {
  if (sid(ownerId) === sid(actorId)) return;
  const line = await Notification.findOneAndUpdate({ userId: ownerId, groupKey, seenIds: actorId }, { $pull: { seenIds: actorId, actorIds: actorId }, $inc: { count: -1 } }, { returnDocument: "after", timestamps: false }).select("count").lean<{ _id: Types.ObjectId; count: number }>();
  if (!line) return;
  if (line.count <= 0) await Notification.deleteOne({ _id: line._id });
  else await retitle(line._id, words);
  publish([rtChannel.user(ownerId)], { type: "notify", category: "read", ref: null, inbox: true });
}

/** A reaction line's wording after someone joined or left it: "Amara loved your post" or "3 people loved your post". */
async function retitle(id: Types.ObjectId, words: ReactionWords) {
  const line = await Notification.findById(id).select("count actorIds seenIds").lean<{ count: number; actorIds?: Types.ObjectId[]; seenIds?: Types.ObjectId[] }>();
  if (!line) return;
  const first = line.actorIds?.[0] ?? line.seenIds?.[0];
  if (line.count > 1 || !first) return void (await Notification.updateOne({ _id: id }, { $set: { title: words.many(line.count) } }, { timestamps: false }));
  const u = await User.findById(first).select("displayName").lean<Pick<IUser, "displayName">>();
  await Notification.updateOne({ _id: id }, { $set: { title: words.one(u?.displayName ?? "Someone"), ...(line.actorIds?.length ? {} : { actorIds: [first] }) } }, { timestamps: false });
}
