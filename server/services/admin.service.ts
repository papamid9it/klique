import "server-only";
import { withChoice } from "@/lib/shop";
import { emojiPlain } from "@/lib/emoji-tokens";
import { activePlan } from "@/lib/plans";
import { Subscription, type ISubscription } from "../models/Subscription";
import { notify } from "./push.service";
import { cardWords } from "@/lib/cards";
import { forgetAdultCommunities } from "../policies/adult";
import { unhideAfterReview } from "./safety.service";
import { Payment, Payout } from "../models/Money";
import { Promotion } from "../models/Promotion";
import { HypePurchase } from "../models/Wallet";
import { HomeStyleReport } from "../models/HomeStyleReport";
import { FeedComment, FeedPost, FeedVote, type IFeedPost } from "../models/FeedPost";
import { Reaction } from "../models/Reaction";
import { EVENT_FINDER_ON, VOICE_ENABLED } from "@/lib/constants";
import { liveProviders, PROVIDER_LABEL } from "./payments-setting";
import { Types } from "mongoose";
import { publish, rtChannel } from "./realtime";
import type {
  AdminCommunityRow,
  AdminEventFilter,
  AdminEventRow,
  AdminOverviewDTO,
  AdminSummaryDTO,
  AdminUserDTO,
  AdminUserDetailDTO,
  AdminUserFilter,
  AuditEntryDTO,
  Paginated,
  ReportAction,
  ReportDTO,
  ReportStatus,
  ReportTargetDTO,
  SystemStatusDTO,
  UserBrief,
} from "@/lib/types";
import { ablyKey, adminEmails, appUrl, cronSecret, googleConfig, isProd, livekitConfig, r2Config, smtpConfig, webPushConfig } from "../env";
import { badRequest, conflict, forbidden, notFound } from "../http/errors";
import { Channel, ChannelMessage, type IChannel, type IChannelMessage } from "../models/Channel";
import { Community, type ICommunity } from "../models/Community";
import { Event, type IEvent } from "../models/Event";
import { Ad, type IAd } from "../models/Ad";
import { AdminAction, type IAdminAction } from "../models/AdminAction";
import { EventDraft } from "../models/EventDraft";
import { Membership } from "../models/Membership";
import { Message, type IMessage } from "../models/Message";
import { Post, type IPost } from "../models/Post";
import { Report, type IReport } from "../models/Safety";
import { Subcommunity, type ISubcommunity } from "../models/Subcommunity";
import { User, type IUser } from "../models/User";
import { isSiteAdmin } from "../policies/hosting";
import { loadBriefs, toBrief } from "../serializers";
import { escapeRegex, sid } from "./helpers";
import { purgeCommunity } from "./communities.service";
import { purgeEvent } from "./events.service";
import { deleteUploads } from "./media.service";
import { AdCampaign } from "../models/AdCampaign";
import { Crew, type ICrew } from "../models/Crew";
import { standingOf } from "../policies/standing";
import { purgeCrews } from "./crews.service";
import { ShopItem, type IShopItem } from "../models/ShopItem";

/** Everything here is for site admins only (ADMIN_EMAILS). */
export function assertAdmin(viewer: IUser) {
  if (!isSiteAdmin(viewer)) throw forbidden("Admins only.");
}

/* ------------------------------ reports ----------------------------- */

/** What was reported, for the admins: custom emoji read :name: */
async function describeTarget(r: IReport, briefs: Map<string, UserBrief>): Promise<ReportTargetDTO> {
  const t = await describeTargetRaw(r, briefs);
  return { ...t, body: emojiPlain(t.body) };
}

async function describeTargetRaw(r: IReport, briefs: Map<string, UserBrief>): Promise<ReportTargetDTO> {
  const none: ReportTargetDTO = { title: "This was deleted", body: "", images: [], author: null, href: null, gone: true, removable: false };
  const by = (id: Types.ObjectId | null | undefined) => (id ? (briefs.get(sid(id)) ?? null) : null);
  switch (r.targetType) {
    case "user": {
      const u = await User.findById(r.targetId).lean<IUser>();
      if (!u) return none;
      return { title: `${u.displayName} (@${u.handle})${u.suspendedAt ? " · suspended" : ""}`, body: u.bio, images: [u.avatarUrl, u.bannerUrl].filter((x): x is string => !!x), author: toBrief(u), href: `/?profile=${u.handle}`, gone: false, removable: false };
    }
    case "feedPost": {
      const p = await FeedPost.findById(r.targetId).lean<IFeedPost>();
      if (!p) return none;
      const c = await Community.findById(p.communityId).select("slug name").lean<Pick<ICommunity, "slug" | "name">>();
      const author = (await loadBriefs([p.authorId])).get(sid(p.authorId)) ?? null;
      return { title: `Post in ${c?.name ?? "a community"}`, body: p.title ? `${p.title}\n\n${p.caption}` : p.caption, images: p.media.map((m) => (m.kind === "video" ? (m.poster ?? m.url) : m.url)), author, href: c ? `/p/${sid(p._id)}` : null, gone: false, removable: true };
    }
    case "topic": {
      // a board post (Dec 2026)
      const { Topic } = await import("../models/Topic");
      const t = await Topic.findById(r.targetId).lean<{ title: string; body?: string; communityId: Types.ObjectId; authorId: Types.ObjectId; media?: { kind: string; url: string; poster?: string | null }[] }>();
      if (!t) return none;
      const c = await Community.findById(t.communityId).select("slug name").lean<Pick<ICommunity, "slug" | "name">>();
      const author = (await loadBriefs([t.authorId])).get(sid(t.authorId)) ?? null;
      return { title: `Board post in ${c?.name ?? "a community"}`, body: `${t.title}${t.body ? `\n\n${t.body}` : ""}`, images: (t.media ?? []).map((m) => (m.kind === "video" ? (m.poster ?? m.url) : m.url)), author, href: c ? `/communities/${c.slug}?view=topics&t=${sid(r.targetId)}` : null, gone: false, removable: true };
    }
    case "feedComment": {
      // a comment on a photo or video post (Dec 2026)
      const cm = await FeedComment.findById(r.targetId).lean<{ postId: Types.ObjectId; communityId: Types.ObjectId; authorId: Types.ObjectId; body: string; image?: string | null; deletedAt?: Date | null }>();
      if (!cm || cm.deletedAt) return none;
      const c = await Community.findById(cm.communityId).select("name").lean<Pick<ICommunity, "name">>();
      const author = (await loadBriefs([cm.authorId])).get(sid(cm.authorId)) ?? null;
      return { title: `Comment on a post in ${c?.name ?? "a community"}`, body: cm.body, images: cm.image ? [cm.image] : [], author, href: `/p/${sid(cm.postId)}?c=${sid(r.targetId)}`, gone: false, removable: true };
    }
    case "crewMessage": {
      // a message in a klique's chat (Dec 2026)
      const { CrewMessage } = await import("../models/Crew");
      const m = await CrewMessage.findById(r.targetId).lean<{ crewId: Types.ObjectId; userId: Types.ObjectId; body: string; images?: string[]; deletedAt?: Date | null }>();
      if (!m || m.deletedAt) return none;
      const k = await Crew.findById(m.crewId).select("title").lean<Pick<ICrew, "title">>();
      const author = (await loadBriefs([m.userId])).get(sid(m.userId)) ?? null;
      return { title: `Message in the klique "${k?.title ?? "a klique"}"`, body: m.body, images: m.images ?? [], author, href: `/kliques/${sid(m.crewId)}`, gone: false, removable: true };
    }
    case "post": {
      const p = await Post.findById(r.targetId).lean<IPost>();
      if (!p) return none;
      const c = await Community.findById(p.communityId).select("slug name").lean<Pick<ICommunity, "slug" | "name">>();
      const author = (await loadBriefs([p.authorId])).get(sid(p.authorId)) ?? null;
      return { title: `Group update in ${c?.name ?? "a community"}`, body: p.body, images: p.imageUrl ? [p.imageUrl] : [], author, href: c ? `/communities/${c.slug}` : null, gone: false, removable: true };
    }
    case "event": {
      const e = await Event.findById(r.targetId).lean<IEvent>();
      if (!e) return none;
      const author = (await loadBriefs([e.hostId])).get(sid(e.hostId)) ?? null;
      return { title: `Event: ${e.title}`, body: e.description, images: e.coverImage ? [e.coverImage] : [], author, href: `/events/${sid(e._id)}`, gone: false, removable: true };
    }
    case "shopOrder": {
      // a buyer's "problem with this order" (Dec 2026): the order itself, its stage, and the shop
      const { ShopOrder } = await import("../models/ShopOrder");
      const o = await ShopOrder.findById(r.targetId).lean<{ number: number; communityId: Types.ObjectId; lines: { name: string; qty: number; price: number; choice?: string[] }[]; total: number; stage: string; doneBy?: string | null; createdAt: Date; conversationId: Types.ObjectId }>();
      if (!o) return { ...none, title: "This order is gone" };
      const c = await Community.findById(o.communityId).select("slug name ownerId").lean<Pick<ICommunity, "slug" | "name" | "ownerId">>();
      const author = c ? ((await loadBriefs([c.ownerId])).get(sid(c.ownerId)) ?? null) : null;
      const what = o.lines.map((l) => `${withChoice(l.name, l.choice)} × ${l.qty} (₦${(l.qty * l.price).toLocaleString("en-NG")})`).join(", ");
      return { title: `Order complaint: #${o.number} from ${c?.name ?? "a shop"}`, body: `${what} · ₦${o.total.toLocaleString("en-NG")} · ${o.stage}${o.doneBy ? ` (${o.doneBy === "auto" ? "closed after 3 days" : o.doneBy === "buyer" ? "buyer confirmed" : "shop marked done"})` : ""} · made ${o.createdAt.toISOString().slice(0, 10)}. Paid outside Klique.${r.details ? ` “${r.details}”` : ""}`, images: [], author, href: c ? `/communities/${c.slug}/shop` : null, gone: false, removable: false };
    }
    case "shopPurchase": {
      // a buyer's "problem with this purchase" (Dec 2026): what they bought, for how much, from which shop
      const { ShopPurchase, ShopItem } = await import("../models/ShopItem");
      const p = await ShopPurchase.findById(r.targetId).lean<{ itemId: Types.ObjectId; communityId: Types.ObjectId; hype: number; paymentId: Types.ObjectId | null; createdAt: Date }>();
      if (!p) return { ...none, title: "This purchase was refunded or is gone" };
      const [x, c] = await Promise.all([ShopItem.findById(p.itemId).select("name images imageUrl").lean<{ name: string; images?: string[]; imageUrl?: string | null }>(), Community.findById(p.communityId).select("slug name ownerId").lean<Pick<ICommunity, "slug" | "name" | "ownerId">>()]);
      const author = c ? ((await loadBriefs([c.ownerId])).get(sid(c.ownerId)) ?? null) : null;
      return { title: `Purchase complaint: ${x?.name ?? "a product"} from ${c?.name ?? "a shop"}`, body: `${p.hype ? `${p.hype.toLocaleString("en-NG")} Hype` : "Free"} · bought ${p.createdAt.toISOString().slice(0, 10)}${r.details ? ` · “${r.details}”` : ""}`, images: x?.images?.length ? x.images.slice(0, 1) : x?.imageUrl ? [x.imageUrl] : [], author, href: c ? `/communities/${c.slug}/shop` : null, gone: false, removable: false, refundable: !!p.hype && !!p.paymentId };
    }
    case "causeGift": {
      // a giver's "problem with this gift" (Dec 2026): how much, to which cause, in which community. Klique sees who
      // gave it (the giver complained); the owner never learns it from here
      const { DonationButton, Payment } = await import("../models/Money");
      const g = await Payment.findById(r.targetId).lean<{ buttonId: Types.ObjectId | null; communityId: Types.ObjectId; hype?: number; status: string; refundedAt?: Date | null; message?: string; createdAt: Date }>();
      if (!g || g.status === "refunded" || g.refundedAt) return { ...none, title: "This contribution was refunded or is gone" };
      const [b, c] = await Promise.all([g.buttonId ? DonationButton.findById(g.buttonId).select("title imageUrl").lean<{ title: string; imageUrl?: string | null }>() : null, Community.findById(g.communityId).select("slug name ownerId").lean<Pick<ICommunity, "slug" | "name" | "ownerId">>()]);
      const author = c ? ((await loadBriefs([c.ownerId])).get(sid(c.ownerId)) ?? null) : null;
      return { title: `Contribution complaint: ${b?.title ?? "a cause"} in ${c?.name ?? "a community"}`, body: `${(g.hype ?? 0).toLocaleString("en-NG")} Hype · contributed ${g.createdAt.toISOString().slice(0, 10)}${g.message === "anonymous" ? " · anonymously" : ""}${r.details ? ` · “${r.details}”` : ""}`, images: b?.imageUrl ? [b.imageUrl] : [], author, href: c ? `/communities/${c.slug}` : null, gone: false, removable: false, refundable: !!g.hype };
    }
    case "community": {
      const c = await Community.findById(r.targetId).lean<ICommunity>();
      if (!c) return none;
      const author = (await loadBriefs([c.ownerId])).get(sid(c.ownerId)) ?? null;
      return { title: `Community: ${c.name}`, body: c.description, images: c.coverImage ? [c.coverImage] : [], author, href: `/communities/${c.slug}`, gone: false, removable: false };
    }
    case "subcommunity": {
      const s = await Subcommunity.findById(r.targetId).lean<ISubcommunity>();
      if (!s) return none;
      const c = await Community.findById(s.communityId).select("slug name ownerId").lean<Pick<ICommunity, "slug" | "name" | "ownerId">>();
      return { title: `Group: ${s.name}${c ? ` in ${c.name}` : ""}`, body: s.description, images: [], author: c ? by(c.ownerId) ?? (await loadBriefs([c.ownerId])).get(sid(c.ownerId)) ?? null : null, href: c ? `/communities/${c.slug}?g=${s.slug}` : null, gone: false, removable: false };
    }
    case "channelMessage": {
      const m = await ChannelMessage.findById(r.targetId).lean<IChannelMessage>();
      if (!m) return none;
      const [ch, c] = await Promise.all([Channel.findById(m.channelId).select("slug name topicId").lean<Pick<IChannel, "slug" | "name" | "topicId">>(), Community.findById(m.communityId).select("slug name").lean<Pick<ICommunity, "slug" | "name">>()]);
      const author = (await loadBriefs([m.authorId])).get(sid(m.authorId)) ?? null;
      return { title: ch?.topicId ? `Comment on the post "${ch.name}" in ${c?.name ?? "a community"}` : `Message in ${c?.name ?? "a community"} #${ch?.name ?? "channel"}`, body: m.deletedAt ? "" : [m.body, cardWords(m.cards)].filter(Boolean).join("\n"), images: m.deletedAt ? [] : [...(m.images ?? []), ...(m.stickerUrl ? [m.stickerUrl] : []), ...(m.cards ?? []).flatMap((x) => [x.image, x.thumbnail].filter((u): u is string => !!u))], author, href: c && ch ? (ch.topicId ? `/communities/${c.slug}?view=topics&t=${sid(ch.topicId)}` : `/communities/${c.slug}?c=${ch.slug}`) : null, gone: !!m.deletedAt, removable: !m.deletedAt };
    }
    case "klique": {
      const k = await Crew.findById(r.targetId).lean<ICrew>();
      if (!k) return none;
      const author = (await loadBriefs([k.hostId])).get(sid(k.hostId)) ?? null;
      return { title: `Klique: ${k.title}${k.womenOnly ? " · women only" : ""}`, body: [`From ${k.area}`, k.note].filter(Boolean).join("\n\n"), images: k.coverImage ? [k.coverImage] : [], author, href: `/kliques/${sid(k._id)}`, gone: false, removable: true };
    }
    case "live": {
      const { LiveStream } = await import("../models/Live");
      const l = await LiveStream.findById(r.targetId).lean<import("../models/Live").ILiveStream>();
      if (!l) return none;
      const c = await Community.findById(l.communityId).select("slug name").lean<Pick<ICommunity, "slug" | "name">>();
      const author = (await loadBriefs([l.hostId])).get(sid(l.hostId)) ?? null;
      const watch = l.provider === "twitch" ? `https://www.twitch.tv/${l.channel}` : `https://www.youtube.com/watch?v=${l.channel}`;
      const on = l.status !== "ended";
      return { title: `Live stream${on ? "" : " (ended)"}: ${l.title || "no title"} in ${c?.name ?? "a community"}`, body: `On ${l.provider === "twitch" ? "Twitch" : "YouTube"}: ${watch}`, images: [], author, href: c ? `/communities/${c.slug}?live=1` : null, gone: !on, removable: on };
    }
    case "shopItem": {
      const x = await ShopItem.findById(r.targetId).lean<IShopItem>();
      if (!x) return none;
      const c = await Community.findById(x.communityId).select("slug name ownerId").lean<Pick<ICommunity, "slug" | "name" | "ownerId">>();
      const author = c ? ((await loadBriefs([c.ownerId])).get(sid(c.ownerId)) ?? null) : null;
      return { title: `Shop product: ${x.name} in ${c?.name ?? "a community"}${x.hidden ? " · hidden" : ""}`, body: [`₦${x.price.toLocaleString("en-NG")}`, x.description].filter(Boolean).join(" · "), images: x.images?.length ? x.images : x.imageUrl ? [x.imageUrl] : [], author, href: c ? `/communities/${c.slug}?view=shop&item=${sid(x._id)}` : null, gone: false, removable: true };
    }
    case "shopReview": {
      const { ShopReview } = await import("../models/ShopItem");
      const v = await ShopReview.findById(r.targetId).lean<import("../models/ShopItem").IShopReview>();
      if (!v) return none;
      const [x, c] = await Promise.all([ShopItem.findById(v.itemId).select("name").lean<Pick<IShopItem, "name">>(), Community.findById(v.communityId).select("slug name").lean<Pick<ICommunity, "slug" | "name">>()]);
      const author = (await loadBriefs([v.userId])).get(sid(v.userId)) ?? null;
      return { title: `Shop review (${v.stars}★) of ${x?.name ?? "a product"} in ${c?.name ?? "a community"}`, body: v.body || "(no words)", images: [], author, href: c ? `/communities/${c.slug}?view=shop&item=${sid(v.itemId)}` : null, gone: false, removable: true };
    }
    case "ad": {
      const a = await Ad.findById(r.targetId).lean<IAd>();
      if (!a) return none;
      return { title: `Ad: ${a.name}${a.status === "paused" ? " · paused" : ""}`, body: [a.advertiser, a.title, a.body].filter(Boolean).join(" · "), images: a.imageUrl ? [a.imageUrl] : [], author: null, href: "/admin/ads", gone: false, removable: a.status === "active" };
    }
    case "message": {
      const m = await Message.findById(r.targetId).lean<IMessage>();
      if (!m) return none;
      const author = (await loadBriefs([m.senderId])).get(sid(m.senderId)) ?? null;
      // A direct message: only the reported message itself is shown, never the rest of the conversation.
      return { title: "Direct message", body: m.deletedAt ? "" : m.body, images: m.deletedAt ? [] : [...(m.images ?? []), ...(m.stickerUrl ? [m.stickerUrl] : [])], author, href: null, gone: !!m.deletedAt, removable: !m.deletedAt };
    }
  }
}

export async function listReports(status: ReportStatus, page: number): Promise<{ items: ReportDTO[]; page: number; hasMore: boolean }> {
  const size = 20;
  // most urgent first: a minor or non-consensual (2), then anything from an 18+ community (1)
  const rows = await Report.find({ status })
    .sort({ priority: -1, createdAt: status === "open" ? 1 : -1 })
    .skip((page - 1) * size)
    .limit(size + 1)
    .lean<IReport[]>();
  const hasMore = rows.length > size;
  const list = rows.slice(0, size);
  const briefs = await loadBriefs(list.map((r) => r.reporterId));
  const counts = await Report.aggregate<{ _id: { t: string; id: Types.ObjectId }; n: number }>([
    { $match: { status: "open", targetId: { $in: list.map((r) => r.targetId) } } },
    { $group: { _id: { t: "$targetType", id: "$targetId" }, n: { $sum: 1 } } },
  ]);
  const countOf = new Map(counts.map((c) => [`${c._id.t}:${sid(c._id.id)}`, c.n]));
  const items = await Promise.all(
    list.map(async (r): Promise<ReportDTO> => ({
      id: sid(r._id),
      status: r.status,
      targetType: r.targetType,
      targetId: sid(r.targetId),
      reason: r.reason,
      priority: r.priority ?? 0,
      details: r.details,
      createdAt: r.createdAt.toISOString(),
      reporter: briefs.get(sid(r.reporterId)) ?? null,
      openCount: countOf.get(`${r.targetType}:${sid(r.targetId)}`) ?? (r.status === "open" ? 1 : 0),
      target: await describeTarget(r, briefs),
    })),
  );
  return { items, page, hasMore };
}

export async function reportCounts(): Promise<Record<ReportStatus, number>> {
  const rows = await Report.aggregate<{ _id: ReportStatus; n: number }>([{ $group: { _id: "$status", n: { $sum: 1 } } }]);
  const out: Record<ReportStatus, number> = { open: 0, reviewing: 0, actioned: 0, dismissed: 0 };
  for (const r of rows) out[r._id] = r.n;
  return out;
}

/** Close every open report about the same thing, so the queue doesn't show it again. */
async function closeAll(r: IReport, status: "actioned" | "dismissed") {
  await Report.updateMany({ targetType: r.targetType, targetId: r.targetId, status: { $in: ["open", "reviewing"] } }, { status });
}

async function removeTarget(r: IReport, admin: IUser) {
  switch (r.targetType) {
    case "post": {
      const p = await Post.findById(r.targetId).lean<IPost>();
      if (!p) return;
      await Post.deleteOne({ _id: p._id });
      deleteUploads([p.imageUrl]);
      return;
    }
    case "event": {
      const e = await Event.findById(r.targetId).lean<IEvent>();
      if (e) await (await import("./ad-campaigns.service")).stopAdsFor({ eventIds: [e._id] }, "klique", `Klique removed "${e.title}" after a report.`).catch(() => 0);
      if (e) await purgeEvent(e);
      return;
    }
    case "channelMessage": {
      const m = await ChannelMessage.findById(r.targetId).lean<IChannelMessage>();
      if (!m || m.deletedAt) return;
      await ChannelMessage.updateOne({ _id: m._id }, { body: "", mentions: [], images: [], sticker: null, stickerUrl: null, pinnedAt: null, pinnedById: null, deletedAt: new Date(), deletedById: admin._id });
      deleteUploads([...(m.images ?? []), m.stickerUrl], { force: true }); // removed by a moderator: saved copies go too
      return;
    }
    case "message": {
      const m = await Message.findById(r.targetId).lean<IMessage>();
      if (!m || m.deletedAt) return;
      await Message.updateOne({ _id: m._id }, { $set: { body: "", sticker: null, stickerUrl: null, images: [], deletedAt: new Date() } });
      deleteUploads([...(m.images ?? []), m.stickerUrl], { force: true }); // removed by a moderator: saved copies go too
      return;
    }
    case "feedPost": {
      const p = await FeedPost.findById(r.targetId).lean<IFeedPost>();
      if (!p) return;
      const comments = await FeedComment.find({ postId: p._id }).distinct("_id");
      // its comments' pictures go with it, by their own keys (Dec 2026)
      deleteUploads(await FeedComment.find({ postId: p._id, image: { $type: "string" } }).distinct("image"));
      await Promise.all([Reaction.deleteMany({ targetType: "feedComment", targetId: { $in: comments } }), FeedComment.deleteMany({ postId: p._id }), FeedVote.deleteMany({ postId: p._id }), FeedPost.deleteOne({ _id: p._id })]);
      deleteUploads(p.media.flatMap((m) => [m.url, m.poster]), { force: true });
      return;
    }
    case "topic": {
      // the same as its author or a moderator deleting it (its comments, likes, follows and chat go with it)
      const { Topic } = await import("../models/Topic");
      const t = await Topic.findById(r.targetId).select("communityId").lean<{ communityId: Types.ObjectId }>();
      const c = t ? await Community.findById(t.communityId).select("slug").lean<{ slug: string }>() : null;
      if (!c) return;
      const { resolveSpaceFor } = await import("./spaces.service");
      const { space, access } = await resolveSpaceFor(admin, c.slug);
      await (await import("./topics.service")).deleteTopic(admin, space, access, sid(r.targetId));
      return;
    }
    case "feedComment": {
      const cm = await FeedComment.findById(r.targetId).select("postId communityId deletedAt").lean<{ postId: Types.ObjectId; communityId: Types.ObjectId; deletedAt?: Date | null }>();
      const c = cm && !cm.deletedAt ? await Community.findById(cm.communityId).select("slug").lean<{ slug: string }>() : null;
      if (!cm || !c) return;
      const { resolveSpaceFor } = await import("./spaces.service");
      const { space, access } = await resolveSpaceFor(admin, c.slug);
      await (await import("./feed.service")).deleteComment(admin, space, access, sid(cm.postId), sid(r.targetId));
      return;
    }
    case "crewMessage": {
      const { CrewMessage } = await import("../models/Crew");
      const m = await CrewMessage.findById(r.targetId).select("crewId deletedAt images stickerUrl").lean<{ crewId: Types.ObjectId; deletedAt?: Date | null; images?: string[]; stickerUrl?: string | null }>();
      if (!m || m.deletedAt) return;
      await CrewMessage.updateOne({ _id: r.targetId }, { $set: { body: "", sticker: null, stickerUrl: null, images: [], mentions: [], deletedAt: new Date() } });
      deleteUploads([...(m.images ?? []), m.stickerUrl], { force: true }); // removed by a moderator: saved copies go too
      return;
    }
    case "klique": {
      await purgeCrews({ _id: r.targetId });
      return;
    }
    case "live": {
      // removing a stream ends it in Klique (the video itself is on Twitch or YouTube); suspend its host to stop more
      const { LiveStream } = await import("../models/Live");
      const l = await LiveStream.findOneAndUpdate({ _id: r.targetId, status: { $in: ["waiting", "live"] } }, { $set: { status: "ended", endedAt: new Date(), endedById: admin._id } }).lean<{ communityId: Types.ObjectId }>();
      if (l) publish([rtChannel.community(l.communityId)], { type: "live", communityId: sid(l.communityId), on: false });
      return;
    }
    case "shopItem":
      // a reported product is hidden from buyers (its owner sees it, marked hidden, and can fix or remove it)
      await ShopItem.updateOne({ _id: r.targetId }, { $set: { hidden: true } });
      return;
    case "shopReview": {
      // a review that breaks the rules is deleted (the item's rating follows: it's worked out from what's left)
      const { ShopReview } = await import("../models/ShopItem");
      await ShopReview.deleteOne({ _id: r.targetId });
      return;
    }
    case "ad":
      // reported ads are paused, not deleted, so the advertiser's record and numbers survive
      await Ad.updateOne({ _id: r.targetId }, { status: "paused" });
      return;
    default:
      throw badRequest("That can't be removed from here. Suspend the person responsible instead, or open it and deal with it there.");
  }
}

async function authorOf(r: IReport): Promise<Types.ObjectId | null> {
  switch (r.targetType) {
    case "shopOrder": {
      const { ShopOrder } = await import("../models/ShopOrder");
      const o = await ShopOrder.findById(r.targetId).select("communityId").lean<{ communityId: Types.ObjectId }>();
      const c = o ? await Community.findById(o.communityId).select("ownerId").lean<Pick<ICommunity, "ownerId">>() : null;
      return c?.ownerId ?? null;
    }
    case "causeGift": {
      const { Payment } = await import("../models/Money");
      const g = await Payment.findById(r.targetId).select("communityId").lean<{ communityId: Types.ObjectId }>();
      const c = g ? await Community.findById(g.communityId).select("ownerId").lean<Pick<ICommunity, "ownerId">>() : null;
      return c?.ownerId ?? null;
    }
    case "shopPurchase": {
      const { ShopPurchase } = await import("../models/ShopItem");
      const p = await ShopPurchase.findById(r.targetId).select("communityId").lean<{ communityId: Types.ObjectId }>();
      const c = p ? await Community.findById(p.communityId).select("ownerId").lean<Pick<ICommunity, "ownerId">>() : null;
      return c?.ownerId ?? null;
    }
    case "user":
      return r.targetId;
    case "post":
      return (await Post.findById(r.targetId).select("authorId").lean<Pick<IPost, "authorId">>())?.authorId ?? null;
    case "event":
      return (await Event.findById(r.targetId).select("hostId").lean<Pick<IEvent, "hostId">>())?.hostId ?? null;
    case "community":
      return (await Community.findById(r.targetId).select("ownerId").lean<Pick<ICommunity, "ownerId">>())?.ownerId ?? null;
    case "subcommunity": {
      const s = await Subcommunity.findById(r.targetId).select("communityId").lean<Pick<ISubcommunity, "communityId">>();
      return s ? ((await Community.findById(s.communityId).select("ownerId").lean<Pick<ICommunity, "ownerId">>())?.ownerId ?? null) : null;
    }
    case "channelMessage":
      return (await ChannelMessage.findById(r.targetId).select("authorId").lean<Pick<IChannelMessage, "authorId">>())?.authorId ?? null;
    case "message":
      return (await Message.findById(r.targetId).select("senderId").lean<Pick<IMessage, "senderId">>())?.senderId ?? null;
    case "feedPost":
      return (await FeedPost.findById(r.targetId).select("authorId").lean<Pick<IFeedPost, "authorId">>())?.authorId ?? null;
    case "topic": {
      const { Topic } = await import("../models/Topic");
      return (await Topic.findById(r.targetId).select("authorId").lean<{ authorId: Types.ObjectId }>())?.authorId ?? null;
    }
    case "feedComment":
      return (await FeedComment.findById(r.targetId).select("authorId").lean<{ authorId: Types.ObjectId }>())?.authorId ?? null;
    case "crewMessage": {
      const { CrewMessage } = await import("../models/Crew");
      return (await CrewMessage.findById(r.targetId).select("userId").lean<{ userId: Types.ObjectId }>())?.userId ?? null;
    }
    case "klique":
      return (await Crew.findById(r.targetId).select("hostId").lean<Pick<ICrew, "hostId">>())?.hostId ?? null;
    case "live": {
      const { LiveStream } = await import("../models/Live");
      return (await LiveStream.findById(r.targetId).select("hostId").lean<{ hostId: Types.ObjectId }>())?.hostId ?? null;
    }
    case "shopItem": {
      // the shop is the community's: its owner answers for it
      const x = await ShopItem.findById(r.targetId).select("communityId").lean<{ communityId: Types.ObjectId }>();
      return x ? ((await Community.findById(x.communityId).select("ownerId").lean<Pick<ICommunity, "ownerId">>())?.ownerId ?? null) : null;
    }
    case "shopReview": {
      const { ShopReview } = await import("../models/ShopItem");
      return (await ShopReview.findById(r.targetId).select("userId").lean<{ userId: Types.ObjectId }>())?.userId ?? null;
    }
    case "ad":
      return null;
  }
}

export async function actOnReport(admin: IUser, id: string, action: ReportAction, note = "") {
  const r = await Report.findById(id).lean<IReport>();
  if (!r) throw notFound("That report is gone.");
  // two admins on the same queue (Dec 2026): the first decision stands; the second is told, and nothing is undone
  if (r.status === "actioned" || r.status === "dismissed") throw conflict(`Another admin already ${r.status === "dismissed" ? "dismissed" : "acted on"} this one.`);
  const target = await describeTarget(r, new Map());
  const label = target.title.slice(0, 200);
  const mod = await import("./shop-moderation.service");
  if (action === "reviewing") {
    await Report.updateOne({ _id: r._id }, { status: "reviewing" });
    // a buyer's purchase complaint: they hear Klique is looking at it (Dec 2026)
    if (r.targetType === "shopPurchase") await mod.tellComplainers(r.targetId, "Klique is looking at your complaint", "We'll tell you how it ends.");
    if (r.targetType === "causeGift") await (await import("./causes.service")).tellGiftComplainers(r.targetId, "Klique is looking at your complaint", "We'll tell you how it ends.");
    return { status: "reviewing" as const };
  }
  if (action === "dismiss") {
    await closeAll(r, "dismissed");
    await unhideAfterReview(r.targetType, r.targetId);
    await logAction(admin, "report.dismiss", r.targetType, r.targetId, label, note || r.reason, target.gone ? null : target.href, r.communityId);
    if (r.targetType === "shopPurchase") await mod.tellComplainers(r.targetId, "Your complaint was looked at", note ? `No refund: ${note}` : "Klique looked into it and decided there's nothing to refund.");
    if (r.targetType === "causeGift") await (await import("./causes.service")).tellGiftComplainers(r.targetId, "Your complaint was looked at", note ? `No refund: ${note}` : "Klique looked into it and decided there's nothing to refund.");
    return { status: "dismissed" as const };
  }
  // a purchase complaint upheld (Dec 2026): its Hype goes back to the buyer (they're told in refundPurchase)
  if (action === "refund") {
    if (r.targetType !== "shopPurchase" && r.targetType !== "causeGift") throw badRequest("Only a purchase or a contribution can be refunded.");
    // a gift (Dec 2026): the same refund as from the person or the cause, so once however it's reached; the giver is told
    if (r.targetType === "causeGift") await (await import("./admin-refunds.service")).refundCauseGift(admin, r.targetId, note || "Klique upheld your complaint.");
    else await mod.refundPurchase(admin, sid(r.targetId), note);
    await closeAll(r, "actioned");
    return { status: "actioned" as const };
  }
  // ask the shop's owner to take a product down: hidden from buyers until they act or appeal
  if (action === "takedown") {
    let itemId: Types.ObjectId | null = r.targetType === "shopItem" ? r.targetId : null;
    if (r.targetType === "shopPurchase") {
      const { ShopPurchase } = await import("../models/ShopItem");
      itemId = (await ShopPurchase.findById(r.targetId).select("itemId").lean<{ itemId: Types.ObjectId }>())?.itemId ?? null;
    }
    if (!itemId) throw badRequest("There's no product to take down.");
    await mod.askTakedown(admin, sid(itemId), note || `Reported for ${r.reason}`);
    if (r.targetType === "shopPurchase") await mod.tellComplainers(r.targetId, "The product was taken down", "Klique asked the shop to take it down after your complaint.");
    await closeAll(r, "actioned");
    return { status: "actioned" as const };
  }
  if (action === "remove" || action === "remove-and-suspend") {
    await removeTarget(r, admin);
    await logAction(admin, "content.delete", r.targetType, r.targetId, label, note || `Reported for ${r.reason}`, null, r.communityId);
  }
  if (action === "suspend" || action === "remove-and-suspend") {
    const who = await authorOf(r);
    if (!who) throw notFound("We couldn't find who's responsible.");
    await setSuspended(admin, sid(who), true, note || `Reported for ${r.reason}`);
  }
  await closeAll(r, "actioned");
  return { status: "actioned" as const };
}

/* ----------------------------- audit log ---------------------------- */

export async function logAction(
  admin: IUser,
  action: string,
  targetType: IAdminAction["targetType"],
  targetId: Types.ObjectId | string | null,
  targetLabel: string,
  note = "",
  href: string | null = null,
  communityId: Types.ObjectId | string | null = null,
) {
  // the community it concerns (Dec 2026): its moderation history in Admin; a community's own actions are its own
  const community = communityId ?? (targetType === "community" ? targetId : null);
  await AdminAction.create({ adminId: admin._id, action, targetType, targetId, targetLabel: targetLabel.slice(0, 200), note: note.slice(0, 300), href, communityId: community });
}

async function toAudit(rows: IAdminAction[]): Promise<AuditEntryDTO[]> {
  const admins = await loadBriefs(rows.map((r) => r.adminId));
  return rows.map((r) => ({
    id: sid(r._id),
    admin: admins.get(sid(r.adminId)) ?? null,
    action: r.action,
    targetType: r.targetType,
    targetId: r.targetId ? sid(r.targetId) : null,
    targetLabel: r.targetLabel,
    note: r.note,
    createdAt: r.createdAt.toISOString(),
    href: r.href ?? null,
  }));
}

export async function listAudit(q: { page: number; action?: string; q?: string }): Promise<Paginated<AuditEntryDTO>> {
  const size = 30;
  const filter: Record<string, unknown> = {};
  if (q.action) filter.action = new RegExp(`^${escapeRegex(q.action)}`);
  if (q.q) filter.targetLabel = new RegExp(escapeRegex(q.q), "i");
  const rows = await AdminAction.find(filter).sort({ createdAt: -1 }).skip((q.page - 1) * size).limit(size + 1).lean<IAdminAction[]>();
  return { items: await toAudit(rows.slice(0, size)), page: q.page, hasMore: rows.length > size };
}

/* ------------------------------ people ------------------------------ */

const toAdminUser = (u: IUser): AdminUserDTO => ({
  ...toBrief(u),
  email: u.email,
  emailVerified: !!u.emailVerifiedAt,
  isAdmin: isSiteAdmin(u),
  suspended: !!u.suspendedAt,
  extras: (["kliqueStart", "kliqueIn", "communityCreate", "communityJoin"] as const).flatMap((kind) => {
    const e = u.extraLimits?.[kind];
    return e && +new Date(e.until) > Date.now() ? [{ kind, n: e.n, until: new Date(e.until).toISOString() }] : [];
  }),
  suspendedReason: u.suspendedReason ?? "",
  gender: u.gender ?? "unspecified",
  createdAt: u.createdAt.toISOString(),
});

const DAY = 24 * 60 * 60 * 1000;
/** communities at least this big count as "large" on the overview */
const LARGE_COMMUNITY = 100;

/** Everyone, newest first, narrowed by a filter and a name / handle / email search. */
export async function listUsers(q: { filter: AdminUserFilter; q: string; page: number }): Promise<Paginated<AdminUserDTO>> {
  const size = 25;
  const and: Record<string, unknown>[] = [];
  const text = q.q.trim();
  if (text) {
    const rx = new RegExp(escapeRegex(text.replace(/^@/, "")), "i");
    and.push({ $or: [{ handle: rx }, { displayName: rx }, { email: rx }] });
  }
  if (q.filter === "new") and.push({ createdAt: { $gte: new Date(Date.now() - 7 * DAY) } });
  if (q.filter === "admins") and.push({ email: { $in: [...adminEmails()] } });
  if (q.filter === "suspended") and.push({ suspendedAt: { $ne: null } });
  if (q.filter === "unverified") and.push({ emailVerifiedAt: null });
  const rows = await User.find(and.length ? { $and: and } : {})
    .sort({ createdAt: -1 })
    .skip((q.page - 1) * size)
    .limit(size + 1)
    .lean<IUser[]>();
  return { items: rows.slice(0, size).map(toAdminUser), page: q.page, hasMore: rows.length > size };
}

export async function userDetail(userId: string): Promise<AdminUserDetailDTO> {
  const u = await User.findById(userId).lean<IUser>();
  if (!u) throw notFound("We couldn't find that person.");
  const [communities, communitiesOwned, memberships, events, eventsHosted, reportsAgainst, reportsFiled, history] = await Promise.all([
    Community.find({ ownerId: u._id }).sort({ memberCount: -1 }).limit(5).select("slug name memberCount").lean<Pick<ICommunity, "slug" | "name" | "memberCount">[]>(),
    Community.countDocuments({ ownerId: u._id }),
    Membership.countDocuments({ userId: u._id, status: "active", subcommunityId: null }),
    Event.find({ hostId: u._id }).sort({ startsAt: -1 }).limit(5).select("title startsAt cancelled").lean<Pick<IEvent, "_id" | "title" | "startsAt" | "cancelled">[]>(),
    Event.countDocuments({ hostId: u._id }),
    Report.countDocuments({ targetType: "user", targetId: u._id }),
    Report.countDocuments({ reporterId: u._id }),
    AdminAction.find({ targetType: "user", targetId: u._id }).sort({ createdAt: -1 }).limit(10).lean<IAdminAction[]>(),
  ]);
  return {
    user: toAdminUser(u),
    googleLinked: !!u.googleId,
    hasPassword: u.hasPassword !== false,
    stats: { communitiesOwned, memberships, eventsHosted, reportsAgainst, reportsFiled },
    communities: communities.map((c) => ({ slug: c.slug, name: c.name, memberCount: c.memberCount })),
    events: events.map((e) => ({ id: sid(e._id), title: e.title, startsAt: e.startsAt.toISOString(), cancelled: e.cancelled })),
    runs: u.suspendedAt ? await whatTheyRun(u._id) : null,
    history: await toAudit(history),
    hype: u.giftHype ?? 0,
    // their points (earned reputation), given or taken here too (Dec 2026: moved from Admin → Points)
    points: u.points ?? 0,
    plan: await planOf(u),
  };
}

/** their plan now and how they got it (Admin → People, "Remove plan") */
async function planOf(u: IUser): Promise<AdminUserDetailDTO["plan"]> {
  const id = activePlan(u);
  if (id === "free") return null;
  const sub = await Subscription.findOne({ userId: u._id }).select("source status store").lean<Pick<ISubscription, "source" | "status" | "store">>();
  return { id, until: u.planUntil ? new Date(u.planUntil).toISOString() : null, source: sub?.source ?? null, store: sub?.source === "store" ? (sub.store?.platform ?? null) : null, renews: sub?.status === "active" };
}

async function findUser(userId: string): Promise<IUser> {
  const u = await User.findById(userId).lean<IUser>();
  if (!u) throw notFound("We couldn't find that person.");
  return u;
}

export async function setSuspended(admin: IUser, userId: string, on: boolean, reason = ""): Promise<AdminUserDTO> {
  if (userId === sid(admin._id)) throw badRequest("You can't suspend yourself.");
  const target = await findUser(userId);
  if (on && isSiteAdmin(target)) throw forbidden("Admins can't be suspended from here. Remove them from ADMIN_EMAILS first.");
  // Suspending also signs them out everywhere (tokenVersion bump invalidates every session).
  const u = await User.findByIdAndUpdate(
    userId,
    on ? { suspendedAt: new Date(), suspendedReason: reason.slice(0, 300), $inc: { tokenVersion: 1 } } : { suspendedAt: null, suspendedReason: "" },
    { returnDocument: "after" },
  ).lean<IUser>();
  // suspended: the sign-in screen tells them. Back again: they'll see this when they next open Klique.
  if (!on && target.suspendedAt) notify([u!._id], { title: "Your account is back", body: "Your suspension was lifted. Welcome back.", data: { href: "/" } }, { category: "admin", ref: `restored:${sid(u!._id)}` });
  await logAction(admin, on ? "user.suspend" : "user.restore", "user", u!._id, `@${u!.handle}`, on ? reason : "", `/?profile=${u!.handle}`);
  return toAdminUser(u!);
}

/** Correct someone's gender: the only way to change it once it's set. Logged, with the reason. */
export async function setGender(admin: IUser, userId: string, gender: "woman" | "man" | "unspecified", reason = ""): Promise<AdminUserDTO> {
  const before = await findUser(userId);
  const u = await User.findByIdAndUpdate(userId, { gender }, { returnDocument: "after" }).lean<IUser>();
  await logAction(admin, "user.gender", "user", u!._id, `@${u!.handle}`, `${before.gender ?? "unspecified"} to ${gender}${reason ? `: ${reason}` : ""}`, `/?profile=${u!.handle}`);
  return toAdminUser(u!);
}

/** Sign someone out on every device (e.g. a stolen phone). */
export async function revokeSessions(admin: IUser, userId: string): Promise<AdminUserDTO> {
  await findUser(userId);
  const u = await User.findByIdAndUpdate(userId, { $inc: { tokenVersion: 1 } }, { returnDocument: "after" }).lean<IUser>();
  await logAction(admin, "user.signout", "user", u!._id, `@${u!.handle}`, "", `/?profile=${u!.handle}`);
  return toAdminUser(u!);
}

/* ------------------------------ events ------------------------------ */

export async function listAdminEvents(q: { filter: AdminEventFilter; q: string; page: number }): Promise<Paginated<AdminEventRow>> {
  const size = 25;
  const now = new Date();
  const and: Record<string, unknown>[] = [];
  if (q.q.trim()) and.push({ title: new RegExp(escapeRegex(q.q.trim()), "i") });
  if (q.filter === "upcoming") and.push({ cancelled: false, startsAt: { $gte: now } });
  if (q.filter === "past") and.push({ cancelled: false, startsAt: { $lt: now } });
  if (q.filter === "cancelled") and.push({ cancelled: true });
  if (q.filter === "imported") and.push({ sourceUrl: { $nin: [null, ""] } });
  const rows = await Event.find(and.length ? { $and: and } : {})
    .sort(q.filter === "upcoming" ? { startsAt: 1 } : { startsAt: -1 })
    .skip((q.page - 1) * size)
    .limit(size + 1)
    .lean<IEvent[]>();
  const list = rows.slice(0, size);
  const [hosts, communities] = await Promise.all([
    loadBriefs(list.map((e) => e.hostId)),
    Community.find({ _id: { $in: list.map((e) => e.communityId).filter(Boolean) } }).select("slug name").lean<Pick<ICommunity, "_id" | "slug" | "name">[]>(),
  ]);
  const cById = new Map(communities.map((c) => [sid(c._id), { slug: c.slug, name: c.name }]));
  return {
    items: list.map((e) => ({
      id: sid(e._id),
      title: e.title,
      startsAt: e.startsAt.toISOString(),
      cancelled: e.cancelled,
      audience: e.audience,
      coverImage: e.coverImage,
      goingCount: e.goingCount,
      country: e.country,
      city: e.city,
      online: e.online,
      host: hosts.get(sid(e.hostId)) ?? null,
      community: e.communityId ? (cById.get(sid(e.communityId)) ?? null) : null,
      imported: !!e.sourceUrl,
      createdAt: e.createdAt.toISOString(),
    })),
    page: q.page,
    hasMore: rows.length > size,
  };
}

export async function setEventCancelled(admin: IUser, id: string, cancelled: boolean, note = "") {
  const e = await Event.findByIdAndUpdate(id, { cancelled }, { returnDocument: "after" }).lean<IEvent>();
  if (!e) throw notFound("That event is gone.");
  await logAction(admin, cancelled ? "event.cancel" : "event.restore", "event", e._id, e.title, note, `/events/${sid(e._id)}`);
  // Klique cancelling it: its ads stop, with the days left owed back (Dec 2026)
  if (cancelled) await (await import("./ad-campaigns.service")).stopAdsFor({ eventIds: [e._id] }, "klique", `Klique cancelled "${e.title}".`).catch(() => 0);
  return { cancelled: e.cancelled };
}

export async function adminDeleteEvent(admin: IUser, id: string, note = "") {
  const e = await Event.findById(id).lean<IEvent>();
  if (!e) throw notFound("That event is gone.");
  await (await import("./ad-campaigns.service")).stopAdsFor({ eventIds: [e._id] }, "klique", `Klique removed "${e.title}".`).catch(() => 0);
  await purgeEvent(e);
  await logAction(admin, "event.delete", "event", e._id, e.title, note, null);
  return { deleted: true };
}

/* ---------------------------- communities --------------------------- */

export async function listAdminCommunities(q: { q: string; sort: "members" | "new"; page: number; adult?: "1" | "0"; verification?: "1" }): Promise<Paginated<AdminCommunityRow>> {
  const size = 25;
  const filter = {
    ...(q.q.trim() ? { $or: [{ name: new RegExp(escapeRegex(q.q.trim()), "i") }, { slug: new RegExp(escapeRegex(q.q.trim()), "i") }] } : {}),
    ...(q.adult === "1" ? { adult: true } : {}),
    ...(q.verification === "1" ? { "verificationRequest.status": "pending" as const } : {}),
  };
  const rows = await Community.find(filter)
    // who's been waiting longest comes first
    .sort(q.verification === "1" ? { "verificationRequest.requestedAt": 1 } : q.sort === "new" ? { createdAt: -1 } : { memberCount: -1, createdAt: -1 })
    .skip((q.page - 1) * size)
    .limit(size + 1)
    .lean<ICommunity[]>();
  const list = rows.slice(0, size);
  const owners = await loadBriefs(list.map((c) => c.ownerId));
  return {
    items: list.map((c) => ({
      id: sid(c._id),
      slug: c.slug,
      name: c.name,
      interest: c.interest,
      privacy: c.privacy,
      memberCount: c.memberCount,
      coverImage: c.coverImage,
      country: c.country,
      city: c.city,
      owner: owners.get(sid(c.ownerId)) ?? null,
      createdAt: c.createdAt.toISOString(),
      adult: !!c.adult,
      explicit: !!c.explicit,
      verified: !!c.verified || !!c.official,
      official: !!c.official,
      verificationPending: c.verificationRequest?.status === "pending",
      standing: (() => {
        const s = standingOf(c);
        return s ? { state: s.state, until: s.until ? new Date(s.until).toISOString() : null, reason: s.reason } : null;
      })(),
    })),
    page: q.page,
    hasMore: rows.length > size,
  };
}

/** Take a community's 18+ flag off (which also ends explicit content), or just its explicit flag. */
export async function adminCommunityFlags(admin: IUser, id: string, input: { adult?: false; explicit?: false; verified?: boolean; rejectVerification?: true; note?: string }) {
  const c = await (Types.ObjectId.isValid(id) ? Community.findById(id) : Community.findOne({ slug: id.toLowerCase() })).lean<ICommunity>();
  if (!c) throw notFound("That community is gone.");
  // the "Verified" check: only site admins give or take it (Klique HQ always keeps it)
  if (input.verified !== undefined) {
    if (c.official && !input.verified) throw badRequest("Klique HQ is always verified.");
    await Community.updateOne({ _id: c._id }, { $set: { verified: input.verified, verificationRequest: null } });
    await logAction(admin, input.verified ? "community.verify" : "community.unverify", "community", c._id, c.name, input.note || "", `/communities/${c.slug}`);
    if (input.verified && !c.verified) notify([c.ownerId], { title: `Congratulations! ${c.name} is verified`, body: "Your community now has the Verified check by its name.", data: { href: `/communities/${c.slug}` } }, { category: "community", ref: `community:${sid(c._id)}` });
    return { verified: input.verified };
  }
  // turning an application down: they can fix what's wrong and apply again
  if (input.rejectVerification) {
    if (c.verificationRequest?.status !== "pending") throw badRequest("This community isn't waiting to be verified.");
    await Community.updateOne({ _id: c._id }, { $set: { verificationRequest: { status: "rejected", requestedAt: c.verificationRequest.requestedAt, note: input.note || "" } } });
    await logAction(admin, "community.verify_reject", "community", c._id, c.name, input.note || "", `/communities/${c.slug}`);
    notify([c.ownerId], { title: `${c.name} wasn't verified this time`, body: input.note || "You can apply again from your community's settings.", data: { href: `/communities/${c.slug}?settings=overview` } }, { category: "community", ref: `community:${sid(c._id)}` });
    return { verified: false };
  }
  const set = input.adult === false ? { adult: false, explicit: false } : input.explicit === false ? { explicit: false } : null;
  if (!set) throw badRequest("Nothing to change.");
  await Community.updateOne({ _id: c._id }, { $set: set });
  forgetAdultCommunities();
  await logAction(admin, input.adult === false ? "community.unadult" : "community.unexplicit", "community", c._id, c.name, input.note || "", `/communities/${c.slug}`);
  return { ...set };
}

/**
 * Act on a community that broke the rules, as Discord's Trust & Safety does, in steps: warn its owner (a message from
 * the Klique Team), restrict it (out of Discover and search, causes paused), suspend it for a while or until lifted
 * (also read only, nobody joins), or lift what's on it. Banning is deleting it (below), with its owner's account
 * suspended too if asked. The owner is told each time, with the reason, and it all goes in the audit log.
 */
export async function adminCommunityStanding(admin: IUser, id: string, input: { action: "warn" | "restrict" | "suspend" | "lift"; days?: number | null; reason: string }) {
  const c = await (Types.ObjectId.isValid(id) ? Community.findById(id) : Community.findOne({ slug: id.toLowerCase() })).lean<ICommunity>();
  if (!c) throw notFound("That community is gone.");
  if (c.official && input.action !== "warn") throw forbidden("Klique HQ can't be restricted or suspended.");
  const reason = input.reason.trim().slice(0, 300);
  if (input.action !== "lift" && !reason) throw badRequest("Say why: the owner sees it.");
  const href = `/communities/${c.slug}`;
  const until = input.days ? new Date(Date.now() + input.days * 24 * 60 * 60 * 1000) : null;
  const when = until ? ` until ${until.toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "Africa/Lagos" })}` : "";
  if (input.action === "warn") {
    notify([c.ownerId], { title: `A warning from the Klique Team about ${c.name}`, body: reason, data: { href } }, { category: "admin", ref: `standing:${sid(c._id)}` });
  } else if (input.action === "lift") {
    await Community.updateOne({ _id: c._id }, { $set: { standing: null } });
    if (standingOf(c)) notify([c.ownerId], { title: `${c.name} is back to normal`, body: "The Klique Team lifted what was on your community. Thanks for sorting it out.", data: { href } }, { category: "admin", ref: `standing:${sid(c._id)}` });
  } else {
    await Community.updateOne({ _id: c._id }, { $set: { standing: { state: input.action === "restrict" ? "restricted" : "suspended", until, reason, at: new Date() } } });
    // its ads can't run while it's restricted or suspended: stopped, with the days left owed back (Klique's doing)
    await (await import("./ad-campaigns.service")).stopAdsFor({ communityId: c._id }, "klique", `Klique ${input.action === "restrict" ? "restricted" : "suspended"} ${c.name}, so its ads can't run.`).catch(() => 0);
    notify(
      [c.ownerId],
      input.action === "restrict"
        ? { title: `${c.name} is restricted${when}`, body: `It's out of Discover and search, and its causes are paused. Reason: ${reason}`, data: { href } }
        : { title: `${c.name} is suspended${when}`, body: `It's read only and nobody can join. Reason: ${reason}`, data: { href } },
      { category: "admin", ref: `standing:${sid(c._id)}` },
    );
  }
  await logAction(admin, `community.${input.action}`, "community", c._id, c.name, [reason, input.days ? `${input.days} days` : ""].filter(Boolean).join(" · "), href);
  return { standing: input.action === "warn" ? (standingOf(c) ? c.standing : null) : input.action === "lift" ? null : { state: input.action === "restrict" ? "restricted" : "suspended", until: until?.toISOString() ?? null, reason } };
}

export async function adminDeleteCommunity(admin: IUser, id: string, note = "", banOwner = false) {
  const c = await Community.findById(id).lean<ICommunity>();
  if (!c) throw notFound("That community is gone.");
  if (c.official) throw forbidden("Official Klique communities can't be deleted: Klique's own events live there.");
  await (await import("./ad-campaigns.service")).stopAdsFor({ communityId: c._id }, "klique", `Klique deleted ${c.name}.`).catch(() => 0);
  await purgeCommunity(c);
  await logAction(admin, "community.delete", "community", c._id, c.name, note, null);
  // banned for good: its owner's account goes too, when asked (they're told on the sign-in screen)
  if (banOwner && sid(c.ownerId) !== sid(admin._id)) await setSuspended(admin, sid(c.ownerId), true, `Owner of ${c.name}, removed for breaking the rules. ${note}`.trim()).catch(() => {});
  return { deleted: true };
}

/* ----------------------------- overview ----------------------------- */

/** The tab counts in the admin menu. */
export async function adminSummary(): Promise<AdminSummaryDTO> {
  // ads: new requests, changes to running ads, and money that came in for an ad that couldn't start (refund it)
  const [reports, pendingDrafts, pendingAds, pendingPayouts, pendingVerification] = await Promise.all([reportCounts(), EventDraft.countDocuments({ status: "pending" }), AdCampaign.countDocuments({ $or: [{ status: "pending" }, { status: "paid", revision: { $ne: null } }, { latePayment: { $ne: null } }] }), Payout.countDocuments({ status: "requested" }), Community.countDocuments({ "verificationRequest.status": "pending" })]);
  // everything waiting on an admin: the account bar's badge (Dec 2026)
  // the event finder switched off: its waiting drafts aren't anyone's job (they stay in the database)
  const drafts = EVENT_FINDER_ON ? pendingDrafts : 0;
  // the to-do list (Dec 2026, Home): feedback (child safety apart) and appeals counted too, each with how long the
  // oldest has waited, and what the waiting payouts add up to
  const { Feedback } = await import("../models/Feedback");
  const { Appeal } = await import("../models/Appeal");
  const oldest = async (q: Promise<{ at?: Date | null } | null>) => ((await q)?.at ? new Date((await q)!.at!).toISOString() : null);
  const adWaiting: Record<string, unknown> = { $or: [{ status: "pending" }, { status: "paid", revision: { $ne: null } }, { latePayment: { $ne: null } }] };
  const [feedback, safety, appeals, urgentReports, payoutSum, o] = await Promise.all([
    Feedback.countDocuments({ doneAt: null, kind: { $ne: "safety" } }),
    Feedback.countDocuments({ doneAt: null, kind: "safety" }),
    Appeal.countDocuments({ status: "open" }),
    Report.countDocuments({ status: "open", priority: { $gte: 2 } }),
    Payout.aggregate<{ n: number }>([{ $match: { status: "requested" } }, { $group: { _id: null, n: { $sum: "$amount" } } }]),
    Promise.all([
      oldest(Report.findOne({ status: "open" }).sort({ createdAt: 1 }).select("createdAt").lean<{ createdAt: Date }>().then((r) => (r ? { at: r.createdAt } : null))),
      oldest(Feedback.findOne({ doneAt: null }).sort({ createdAt: 1 }).select("createdAt").lean<{ createdAt: Date }>().then((r) => (r ? { at: r.createdAt } : null))),
      oldest(Appeal.findOne({ status: "open" }).sort({ createdAt: 1 }).select("createdAt").lean<{ createdAt: Date }>().then((r) => (r ? { at: r.createdAt } : null))),
      oldest(Community.findOne({ "verificationRequest.status": "pending" }).sort({ "verificationRequest.requestedAt": 1 }).select("verificationRequest").lean<{ verificationRequest?: { requestedAt?: Date } }>().then((r) => (r ? { at: r.verificationRequest?.requestedAt ?? null } : null))),
      oldest(AdCampaign.findOne(adWaiting).sort({ updatedAt: 1 }).select("updatedAt").lean<{ updatedAt: Date }>().then((r) => (r ? { at: r.updatedAt } : null))),
      oldest(Payout.findOne({ status: "requested" }).sort({ createdAt: 1 }).select("createdAt").lean<{ createdAt: Date }>().then((r) => (r ? { at: r.createdAt } : null))),
    ]),
  ]);
  const total = (reports.open ?? 0) + drafts + pendingAds + pendingPayouts + pendingVerification + feedback + safety + appeals;
  return {
    reports,
    pendingDrafts: drafts,
    pendingAds,
    pendingPayouts,
    pendingVerification,
    feedback,
    safety,
    appeals,
    urgentReports,
    payoutsWaiting: payoutSum[0]?.n ?? 0,
    oldest: { reports: o[0], feedback: o[1], appeals: o[2], verification: o[3], ads: o[4], payouts: o[5] },
    total,
  };
}

/** an ObjectId for a moment: windows a collection by its _id index (an _id starts with its creation time) */
const idAt = (d: Date) => Types.ObjectId.createFromTime(Math.floor(+d / 1000));
const dayKey = (date: unknown) => ({ $dateToString: { format: "%Y-%m-%d", date } });
const perDay = (match: object, date: unknown = "$createdAt") => [{ $match: match }, { $group: { _id: dayKey(date), n: { $sum: 1 } } }];
const sumOf = (match: object, field: string) => [{ $match: match }, { $group: { _id: null, n: { $sum: field } } }];
const first = (rows: { n: number }[]) => rows[0]?.n ?? 0;

/** Who uses which Home style, from devices seen in the last 30 days: people on each, and the split by device kind. */
async function homeStyles(since: Date): Promise<AdminOverviewDTO["homeStyles"]> {
  const rows = await HomeStyleReport.aggregate<{ _id: { platform: string; style: string }; n: number }>([
    { $match: { seenAt: { $gte: since } } },
    { $group: { _id: { platform: "$platform", style: "$style" }, n: { $sum: 1 } } },
  ]);
  const people = await HomeStyleReport.aggregate<{ _id: string; n: number }>([
    { $match: { seenAt: { $gte: since } } },
    { $group: { _id: { userId: "$userId", style: "$style" } } },
    { $group: { _id: "$_id.style", n: { $sum: 1 } } },
  ]);
  const count = (platform: string, style: string) => rows.find((r) => r._id.platform === platform && r._id.style === style)?.n ?? 0;
  const of = (style: string) => people.find((r) => r._id === style)?.n ?? 0;
  return {
    casual: of("casual"),
    communities: of("communities"),
    byPlatform: (["phone", "site", "desktop"] as const).map((platform) => ({ platform, casual: count(platform, "casual"), communities: count(platform, "communities") })),
  };
}

/** People who posted, commented or sent a message (community chat or DM) between these moments. */
async function activePeople(from: Date, to: Date): Promise<number> {
  const _id = { $gte: idAt(from), $lt: idAt(to) };
  const lists = await Promise.all([FeedPost.distinct("authorId", { _id }), FeedComment.distinct("authorId", { _id }), ChannelMessage.distinct("authorId", { _id }), Message.distinct("senderId", { _id })]);
  return new Set(lists.flat().map(String)).size;
}

/** What Klique earned between these moments, in naira: Hype packs, ads and promotions, and its fee on community money. */
async function revenueBetween(from: Date, to: Date) {
  const paid = { $gte: from, $lt: to };
  const [hype, ads, promos, fees] = await Promise.all([
    HypePurchase.aggregate<{ n: number }>(sumOf({ status: "paid", paidAt: paid }, "$amount")),
    AdCampaign.aggregate<{ n: number }>(sumOf({ paidAt: paid }, "$amount")),
    Promotion.aggregate<{ n: number }>(sumOf({ status: "paid", paidAt: paid }, "$amount")),
    Payment.aggregate<{ n: number }>(sumOf({ status: "paid", paidAt: paid }, "$fee")),
  ]);
  // promotions are kept in kobo
  const out = { hype: first(hype), ads: first(ads) + Math.round(first(promos) / 100), fees: first(fees) };
  return { ...out, total: out.hype + out.ads + out.fees };
}

export const OVERVIEW_RANGES = [7, 30, 90] as const;

/** `days`: how far back the chart goes (7, 30 or 90). */
export async function adminOverview(days: (typeof OVERVIEW_RANGES)[number] = 30): Promise<AdminOverviewDTO> {
  const now = Date.now();
  const d7 = new Date(now - 7 * DAY);
  const d14 = new Date(now - 14 * DAY);
  const start = new Date(new Date(now - (days - 1) * DAY).toISOString().slice(0, 10));
  const fromId = { _id: { $gte: idAt(start) } };
  const today = new Date(now);
  const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
  const prevStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1));
  // last month up to the same point, so the comparison is fair early in the month
  const prevEnd = new Date(Math.min(+monthStart, +prevStart + (now - +monthStart)));
  const min = LARGE_COMMUNITY;
  const [
    total, new7d, newPrev7d, suspended, unverified, active7d, activePrev7d,
    upcoming, thisWeek, created7d, imported,
    communities, communitiesNew7d, large,
    openReports, urgentReports, pendingDrafts, pendingAds, pendingPayouts,
    signupDays, postDays, chatDays, dmDays,
    revenue, revenuePrev, recent,
  ] = await Promise.all([
    User.countDocuments({}),
    User.countDocuments({ createdAt: { $gte: d7 } }),
    User.countDocuments({ createdAt: { $gte: d14, $lt: d7 } }),
    User.countDocuments({ suspendedAt: { $ne: null } }),
    User.countDocuments({ emailVerifiedAt: null }),
    activePeople(d7, today),
    activePeople(d14, d7),
    Event.countDocuments({ cancelled: false, startsAt: { $gte: new Date(now) } }),
    Event.countDocuments({ cancelled: false, startsAt: { $gte: new Date(now), $lt: new Date(now + 7 * DAY) } }),
    Event.countDocuments({ createdAt: { $gte: d7 } }),
    Event.countDocuments({ sourceUrl: { $nin: [null, ""] } }),
    Community.countDocuments({}),
    Community.countDocuments({ createdAt: { $gte: d7 } }),
    Community.countDocuments({ memberCount: { $gte: min } }),
    Report.countDocuments({ status: "open" }),
    Report.countDocuments({ status: "open", priority: { $gte: 2 } }),
    // the event finder switched off (lib/constants EVENT_FINDER_ON): no drafts waiting on anyone
    EVENT_FINDER_ON ? EventDraft.countDocuments({ status: "pending" }) : 0,
    AdCampaign.countDocuments({ status: "pending" }),
    Payout.countDocuments({ status: "requested" }),
    User.aggregate<{ _id: string; n: number }>(perDay({ createdAt: { $gte: start } })),
    FeedPost.aggregate<{ _id: string; n: number }>(perDay(fromId, { $toDate: "$_id" })),
    ChannelMessage.aggregate<{ _id: string; n: number }>(perDay(fromId, { $toDate: "$_id" })),
    Message.aggregate<{ _id: string; n: number }>(perDay(fromId, { $toDate: "$_id" })),
    revenueBetween(monthStart, new Date(now + 1)),
    revenueBetween(prevStart, prevEnd),
    AdminAction.find().sort({ createdAt: -1 }).limit(14).lean<IAdminAction[]>(),
  ]);
  const map = (rows: { _id: string; n: number }[]) => new Map(rows.map((d) => [d._id, d.n]));
  const [su, po, ch, dm] = [map(signupDays), map(postDays), map(chatDays), map(dmDays)];
  const series = Array.from({ length: days }, (_, i) => {
    const day = new Date(+start + i * DAY).toISOString().slice(0, 10);
    return { day, signups: su.get(day) ?? 0, posts: po.get(day) ?? 0, messages: (ch.get(day) ?? 0) + (dm.get(day) ?? 0) };
  });
  return {
    people: { total, new7d, newPrev7d, suspended, unverified, active7d, activePrev7d },
    events: { upcoming, thisWeek, created7d, imported },
    communities: { total: communities, new7d: communitiesNew7d, large },
    queue: { openReports, urgentReports, pendingDrafts, pendingAds, pendingPayouts },
    revenue: { ...revenue, prevTotal: revenuePrev.total },
    days,
    series,
    recent: await toAudit(recent),
    hostMinMembers: min,
    homeStyles: await homeStyles(new Date(now - 30 * DAY)),
  };
}

/* ------------------------------ system ------------------------------ */

/** What's switched on, for the System page. Never returns a secret, only whether one is set. */
export async function systemStatus(): Promise<SystemStatusDTO> {
  const live = await liveProviders();
  const r2 = r2Config();
  const smtp = smtpConfig();
  const redis = !!(process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL);
  return {
    checks: [
      { id: "email", label: "Email sending", ok: !!smtp, detail: smtp ? `Sending through ${smtp.host}` : "SMTP isn't set up: emails are printed to the server log and email verification is off." },
      { id: "google", label: "Sign in with Google", ok: !!googleConfig(), detail: googleConfig() ? "Google sign-in is on." : "GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET aren't set.", optional: true },
      { id: "uploads", label: "Picture & video uploads", ok: !!r2, detail: r2 ? `Stored in Cloudflare R2 (bucket “${r2.bucket}”), resized and compressed on the device first.` : "R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET and R2_PUBLIC_URL aren't all set, so uploads are off (people can still paste picture links)." },
      { id: "realtime", label: "Live chat updates", ok: !!ablyKey(), detail: ablyKey() ? "Ably is connected." : "ABLY_API_KEY isn't set: chats refresh by polling.", optional: true },
      { id: "voice", label: "Voice channels", ok: VOICE_ENABLED && !!livekitConfig(), detail: !VOICE_ENABLED ? "Coming soon: switched off in lib/constants.ts (VOICE_ENABLED)." : livekitConfig() ? "LiveKit is connected." : "LiveKit isn't set up, so voice channels are off.", optional: true },
      { id: "cache", label: "Shared cache & rate limits", ok: redis, detail: redis ? "Upstash Redis is connected." : "No Redis: rate limits are per server instance.", optional: true },
      { id: "webpush", label: "Browser notifications", ok: !!webPushConfig(), detail: webPushConfig() ? "Desktop and web-app notifications are on." : "VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY aren't set, so desktop and browser notifications are off." },
      { id: "report", label: "Report email", ok: !!(process.env.NEXT_PUBLIC_REPORT_EMAIL?.trim() || process.env.NEXT_PUBLIC_SUPPORT_EMAIL?.trim()), detail: process.env.NEXT_PUBLIC_REPORT_EMAIL?.trim() ? `Shown for abuse and safety reports: ${process.env.NEXT_PUBLIC_REPORT_EMAIL.trim()}` : "NEXT_PUBLIC_REPORT_EMAIL isn't set, so abuse and safety reports point to the support email.", optional: true },
      { id: "support", label: "Support email", ok: !!process.env.NEXT_PUBLIC_SUPPORT_EMAIL?.trim(), detail: process.env.NEXT_PUBLIC_SUPPORT_EMAIL?.trim() ? `Shown on Terms and Privacy: ${process.env.NEXT_PUBLIC_SUPPORT_EMAIL.trim()}` : "NEXT_PUBLIC_SUPPORT_EMAIL isn't set, so Terms and Privacy have no contact address." },
      { id: "payments", label: "Payments on the website", ok: true, detail: live.length ? `On with ${live.map((p) => PROVIDER_LABEL[p]).join(" and ")}. Switch them in Payments below.` : "Off: buying happens in the phone app (Google Play and Apple). Switch it on in Payments below.", optional: true },
      { id: "cron", label: "Scheduled jobs", ok: !!cronSecret(), detail: cronSecret() ? "CRON_SECRET is set: reminders, cleanup and the other daily jobs can run." : "CRON_SECRET isn't set, so reminders, cleanup and the other daily jobs won't run." },
    ],
    admins: [...adminEmails()],
    appUrl: appUrl(),
    environment: isProd() ? "production" : "development",
  };
}

/* ------------------------- a community's own reports ------------------------- */

/** what an owner's Reports tab never shows: reports about the community itself, people's profiles, complaints about its
 * own shop or money (those are about the people running it), and child-safety reports (Klique only) */
const OWNER_HIDDEN_TYPES = ["community", "user", "shopPurchase", "causeGift", "shopOrder", "ad"];


/**
 * Reports about things inside a community (Dec 2026, Jonah), for its owner and admins, newest first, a page at a time
 * (`before`: the last one's time). Never who reported. Klique still sees and decides every one in Admin → Reports; this
 * is so the people who run it can act too (remove it, time someone out). One row per reported thing.
 */
export async function communityReports(viewer: IUser, slug: string, opts: { before?: string | null; limit?: number } = {}): Promise<{ items: import("@/lib/types").CommunityReportDTO[]; next: string | null }> {
  const { resolveSpaceFor } = await import("./spaces.service");
  const { space, access } = await resolveSpaceFor(viewer, slug);
  if (space.sub || !(access.role === "owner" || access.role === "admin" || isSiteAdmin(viewer))) throw forbidden("Only this community's owner and admins can see its reports.");
  const limit = Math.max(1, Math.min(50, opts.limit ?? 20));
  const before = opts.before ? new Date(opts.before) : null;
  const match = { communityId: space.community._id, status: { $in: ["open", "reviewing"] }, targetType: { $nin: OWNER_HIDDEN_TYPES }, reason: { $ne: "minor" }, ...(before && !Number.isNaN(+before) ? { createdAt: { $lt: before } } : {}) };
  // one row per thing: its newest report, and how many there are
  const rows = await Report.aggregate<{ _id: { t: string; id: Types.ObjectId }; last: IReport; count: number; at: Date }>([
    { $match: match },
    { $sort: { createdAt: -1 } },
    { $group: { _id: { t: "$targetType", id: "$targetId" }, last: { $first: "$$ROOT" }, count: { $sum: 1 }, at: { $first: "$createdAt" } } },
    { $sort: { at: -1 } },
    { $limit: limit + 1 },
  ]);
  const page = rows.slice(0, limit);
  const items = await Promise.all(
    page.map(async (r) => ({ id: String(r.last._id), targetType: r.last.targetType, reason: r.last.reason, details: r.last.details ?? "", count: r.count, createdAt: r.at.toISOString(), target: await describeTarget(r.last, new Map()) })),
  );
  return { items, next: rows.length > limit ? page[page.length - 1].at.toISOString() : null };
}

/** A suspended person's communities (with their shop, money and admins), upcoming events and live kliques (Dec 2026). */
async function whatTheyRun(userId: Types.ObjectId): Promise<NonNullable<AdminUserDetailDTO["runs"]>> {
  const { communityOwed } = await import("./money.service");
  const owned = await Community.find({ ownerId: userId }).sort({ memberCount: -1 }).limit(50).select("_id slug name memberCount shop").lean<(Pick<ICommunity, "_id" | "slug" | "name" | "memberCount"> & { shop?: { on?: boolean } | null })[]>();
  const communities = await Promise.all(
    owned.map(async (c) => {
      const [owed, adminRows] = await Promise.all([
        communityOwed(c._id),
        Membership.find({ communityId: c._id, subcommunityId: null, status: "active", role: "admin" }).select("userId").limit(10).lean<{ userId: Types.ObjectId }[]>(),
      ]);
      const briefs = await loadBriefs(adminRows.map((a) => a.userId));
      return { slug: c.slug, name: c.name, memberCount: c.memberCount ?? 0, shopOpen: !!c.shop?.on, available: owed.available, requested: owed.requested, admins: adminRows.flatMap((a) => { const b = briefs.get(sid(a.userId)); return b ? [{ handle: b.handle, displayName: b.displayName }] : []; }) };
    }),
  );
  const [upcoming, kliques] = await Promise.all([
    Event.find({ hostId: userId, cancelled: false, startsAt: { $gte: new Date() } }).sort({ startsAt: 1 }).limit(20).select("title startsAt").lean<Pick<IEvent, "_id" | "title" | "startsAt">[]>(),
    Crew.find({ hostId: userId, meetupAt: { $gte: new Date(Date.now() - 24 * 60 * 60_000) } }).sort({ meetupAt: 1 }).limit(20).select("title meetupAt memberCount").lean<Pick<ICrew, "_id" | "title" | "meetupAt" | "memberCount">[]>(),
  ]);
  return {
    communities,
    upcomingEvents: upcoming.map((e) => ({ id: sid(e._id), title: e.title, startsAt: e.startsAt.toISOString() })),
    kliques: kliques.map((k) => ({ id: sid(k._id), title: k.title, meetupAt: k.meetupAt.toISOString(), memberCount: k.memberCount })),
  };
}

/**
 * Klique hands a community over (Dec 2026, a suspended owner's, or any that needs it): to one of its active members,
 * who becomes its owner, as the owner's own hand-over does; the old owner stays an admin (if they're still in it). Its
 * money and payouts go to the new owner from now on (a payout the old owner already asked for is decided in Payouts).
 */
export async function adminHandOver(admin: IUser, slug: string, handle: string): Promise<{ owner: string }> {
  const { resolveSpace } = await import("./spaces.service");
  const space = await resolveSpace(slug);
  const c = space.community;
  const next = await User.findOne({ handle: handle.replace(/^@/, "").toLowerCase() }).lean<IUser>();
  if (!next) throw notFound("We couldn't find anyone with that handle.");
  if (sid(next._id) === sid(c.ownerId)) throw conflict("They already own it.");
  if (next.suspendedAt) throw badRequest("They're suspended too. Pick someone else.");
  const row = await Membership.findOne({ userId: next._id, communityId: c._id, subcommunityId: null, status: "active" }).select("_id").lean<{ _id: Types.ObjectId }>();
  if (!row) throw badRequest("They have to be a member of the community first.");
  await Membership.updateOne({ _id: row._id }, { $set: { role: "owner" } });
  await Membership.updateOne({ userId: c.ownerId, communityId: c._id, subcommunityId: null }, { $set: { role: "admin" } });
  await Community.updateOne({ _id: c._id }, { $set: { ownerId: next._id, payoutBank: null } });
  const old = await User.findById(c.ownerId).select("handle").lean<{ handle: string }>();
  await logAction(admin, "community.owner", "community", c._id, c.name, `Handed over by Klique from @${old?.handle ?? "?"} to @${next.handle}`, `/communities/${c.slug}`, c._id);
  notify([next._id], { title: `You now own ${c.name}`, body: "Klique handed it over to you. Its money (shop sales, paid groups, causes) and payouts are yours from now on.", data: { href: `/communities/${c.slug}` } }, { category: "community", ref: `community:${sid(c._id)}` });
  return { owner: next.handle };
}
