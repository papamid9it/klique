import { stripFormat } from "@/lib/textFormat";
import { emojiPlain } from "@/lib/emoji-tokens";
import "server-only";
import { Types } from "mongoose";
import { z } from "zod";
import { automodOf, linksIn, looksLikeScam, mentionCount, wordRegex, type AutoModAction, type AutoModConfig } from "@/lib/automod";
import { ApiError, forbidden } from "../http/errors";
import { Channel, ChannelMessage, type IChannel } from "../models/Channel";
import { Community, type ICommunity } from "../models/Community";
import { Membership, type IMembership } from "../models/Membership";
import { ModAction } from "../models/ModAction";
import { User, type IUser } from "../models/User";
import { isSiteAdmin } from "../policies/hosting";
import { resolveSpaceFor } from "./spaces.service";
import type { Space, SpaceAccess } from "../policies/access";
import { sid } from "./helpers";
import { notify } from "./push.service";

/**
 * AutoMod (lib/automod): checks what people write before it's saved, and watches joins for raids. A hit runs the
 * rule's action: block it (they see why), a note in the alert channel (posted as "AutoMod", with a BOT tag), and/or
 * a timeout. Every hit goes in the moderation log. Owners, admins, site admins, exempt roles and channels are skipped.
 */

const RULE_LABEL = { scam: "Suspicious link", anyLink: "Link (links are off)", blocked: "Blocked link", newMember: "Link from a new member", words: "Blocked word", mentions: "Too many mentions", flood: "Repeated messages" } as const;
type Rule = keyof typeof RULE_LABEL;

/** The pop-up's words (Dec 2026): the rule's name, why in a line, and what the message had */
const RULE_NAME: Record<Rule, string> = { scam: "Scam links", anyLink: "Links", blocked: "Blocked sites", newMember: "Links from new members", words: "Banned words", mentions: "Mass mentions", flood: "Repeated messages" };
const REASON: Record<Rule, (community: string, wait: number) => string> = {
  scam: (c) => `${c} blocks links that look like scams.`,
  anyLink: (c) => `${c} doesn't allow links here.`,
  blocked: (c) => `${c} blocks links to this site.`,
  newMember: (c, wait) => `New members in ${c} must wait ${wait >= 60 ? `${Math.round(wait / 60)} hour${wait >= 120 ? "s" : ""}` : `${wait} minute${wait === 1 ? "" : "s"}`} before posting links.`,
  words: (c) => `${c} blocked a word in your message.`,
  mentions: (c) => `${c} stops mass mentions.`,
  flood: (c) => `${c} stops repeated messages.`,
};
const HAD: Record<Rule, string> = { scam: "a link that looks like a scam", anyLink: "a link", blocked: "a link to a blocked site", newMember: "a link", words: "a blocked word", mentions: "too many mentions", flood: "the same text again" };

const BLOCK_MESSAGE: Record<Rule, string> = {
  scam: "AutoMod stopped this: it looks like a scam link.",
  anyLink: "AutoMod stopped this: links aren't allowed in this community.",
  blocked: "AutoMod stopped this: links to that site aren't allowed here.",
  newMember: "AutoMod stopped this: new members can't post links here yet.",
  words: "AutoMod stopped this: it has a word this community doesn't allow.",
  mentions: "AutoMod stopped this: too many people mentioned at once.",
  flood: "AutoMod stopped this: you've sent that a few times already.",
};

/** The first rule this text breaks, or null. */
async function firstHit(cfg: AutoModConfig, communityId: Types.ObjectId, viewer: IUser, text: string, channelId: Types.ObjectId | null): Promise<{ rule: Rule; action: AutoModAction } | null> {
  if (cfg.links.on) {
    if (cfg.links.scamFilter && looksLikeScam(text)) return { rule: "scam", action: cfg.links.action };
    const hosts = linksIn(text);
    if (hosts.length) {
      // links switched off altogether: any link at all
      if (cfg.links.blockAll) return { rule: "anyLink", action: cfg.links.action };
      if (cfg.links.blockList.length && hosts.some((h) => cfg.links.blockList.some((d) => h === d || h.endsWith(`.${d}`)))) return { rule: "blocked", action: cfg.links.action };
      if (cfg.links.newMemberMinutes > 0) {
        const m = await Membership.findOne({ userId: viewer._id, communityId, subcommunityId: null }).select("createdAt").lean<Pick<IMembership, "createdAt">>();
        if (m && Date.now() - +m.createdAt < cfg.links.newMemberMinutes * 60_000) return { rule: "newMember", action: cfg.links.action };
      }
    }
  }
  if (cfg.words.on) {
    const rx = wordRegex(cfg.words.list);
    if (rx?.test(text)) return { rule: "words", action: cfg.words.action };
  }
  if (cfg.mentions.on && mentionCount(text) > cfg.mentions.max) return { rule: "mentions", action: cfg.mentions.action };
  if (cfg.flood.on && channelId && text.trim()) {
    // the same text again and again, anywhere in the community, in the last 2 minutes
    const same = await ChannelMessage.countDocuments({ communityId, authorId: viewer._id, deletedAt: null, body: text.trim(), createdAt: { $gt: new Date(Date.now() - 120_000) } });
    if (same + 1 >= cfg.flood.repeats) return { rule: "flood", action: cfg.flood.action };
  }
  return null;
}

/**
 * Check something about to be written in a community. Throws (with the reason) when a rule blocks it; otherwise
 * returns, after any alert or timeout its rule asks for.
 */
export async function checkAutoMod(space: Space, viewer: IUser, access: SpaceAccess, input: { text: string; channelId?: Types.ObjectId | null; /** the room it's in, when `channelId` is left out (an edit: not counted as a repeat) */ roomId?: Types.ObjectId | null; where: string }): Promise<void> {
  const community = space.community;
  if (!community.automod) return;
  const cfg = automodOf(community.automod);
  if (!cfg.enabled || !input.text.trim()) return;
  // who skips it: the community's owner and admins (in its groups too); a group's own owner and admins don't (Dec 2026)
  const runsCommunity = space.sub ? access.parentRole === "owner" || access.parentRole === "admin" : access.canManage;
  if (runsCommunity || isSiteAdmin(viewer)) return;
  if (access.roleIds?.some((id) => cfg.exemptRoleIds.includes(id))) return;
  // a room in "Skip these" (an edit there too, Dec 2026)
  const room = input.channelId ?? input.roomId ?? null;
  if (room && cfg.exemptChannelIds.includes(sid(room))) return;
  // the words without their marks: b**a**d is still bad
  const hit = await firstHit(cfg, community._id, viewer, stripFormat(input.text, { keepSpoilers: true }), input.channelId ?? null);
  if (!hit) return;
  await act(community, cfg, viewer, hit.rule, hit.action, input.text, input.where);
  // they're told why, and of any timeout that came with it (Dec 2026): the apps show it in a pop-up from `errors`;
  // the message itself stays as before for older apps. Never the exact word or site.
  if (hit.action.block) {
    const timeout = hit.action.timeoutSec ? ` You're also timed out here for ${label(hit.action.timeoutSec)}: you can still read.` : "";
    throw new ApiError(422, `${BLOCK_MESSAGE[hit.rule]}${timeout}`, {
      code: "automod",
      errors: {
        rule: hit.rule,
        ruleName: RULE_NAME[hit.rule],
        reason: REASON[hit.rule](community.name, cfg.links.newMemberMinutes),
        had: HAD[hit.rule],
        ...(hit.action.timeoutSec ? { timeoutSec: String(hit.action.timeoutSec), timeoutFor: label(hit.action.timeoutSec), timeoutUntil: new Date(Date.now() + hit.action.timeoutSec * 1000).toISOString() } : {}),
      },
    });
  }
}

async function act(community: ICommunity, cfg: AutoModConfig, viewer: IUser, rule: Rule, action: AutoModAction, text: string, where: string) {
  const snippet = emojiPlain(text).replace(/\s+/g, " ").slice(0, 120);
  const did = [action.block ? "blocked it" : "let it through", action.timeoutSec ? `timed them out for ${label(action.timeoutSec)}` : ""].filter(Boolean).join(" and ");
  // the moderation log, filed under the owner (AutoMod acts for them)
  void ModAction.create({ communityId: community._id, actorId: community.ownerId, action: "automod", targetType: "member", targetId: viewer._id, label: `${RULE_LABEL[rule]} in ${where} (${did}): ${snippet}`, authorId: viewer._id }).catch(() => {});
  if (action.timeoutSec) {
    await Membership.updateOne({ userId: viewer._id, communityId: community._id, subcommunityId: null, role: { $ne: "owner" } }, { $set: { timeoutUntil: new Date(Date.now() + action.timeoutSec * 1000), timeoutReason: `AutoMod: ${RULE_LABEL[rule]}`, timeoutById: community.ownerId } });
    notify([viewer._id], { title: `You're timed out in ${community.name} for ${label(action.timeoutSec)}`, body: `AutoMod: ${RULE_LABEL[rule].toLowerCase()}. You can still read.`, data: { href: `/communities/${community.slug}` } }, { category: "community", ref: `timeout:${sid(community._id)}` });
  }
  if (action.alert) await alert(community, cfg, `⚠️ ${RULE_LABEL[rule]} from @${viewer.handle} in ${where}: I ${did}. "${snippet}"`);
}

/** Post a note in the alert channel as "AutoMod" (nothing when there's no alert channel). */
async function alert(community: Pick<ICommunity, "_id" | "ownerId">, cfg: AutoModConfig, body: string) {
  if (!cfg.alertChannelId) return;
  try {
    const [channel, owner] = await Promise.all([Channel.findOne({ _id: cfg.alertChannelId, communityId: community._id }).lean<IChannel>(), User.findById(community.ownerId).lean<IUser>()]);
    if (!channel || !owner) return;
    const { postWebhookMessage } = await import("./channels.service");
    // never a ping (Dec 2026): the "@handle" in an alert is just text, so the rule-breaker isn't told they were reported
    await postWebhookMessage({ _id: community._id, name: "AutoMod", avatarUrl: null, allowMassMention: false }, owner, channel, body.slice(0, 2000), undefined, undefined, undefined, { noMentions: true });
  } catch (e) {
    console.warn("[automod] couldn't post an alert:", (e as Error).message);
  }
}

const label = (s: number) => (s < 120 ? `${s} seconds` : s < 3600 ? `${Math.round(s / 60)} minutes` : s < 86_400 ? `${Math.round(s / 3600)} hour${s === 3600 ? "" : "s"}` : s < 604_800 ? `${Math.round(s / 86_400)} day${s === 86_400 ? "" : "s"}` : "1 week");

/* ------------------------------ raids ------------------------------ */

/** Is joining locked by raid protection right now? "pause": nobody joins; "approval": joins become requests. */
/**
 * The community's filters on something written outside its rooms but in its name (Dec 2026): its kliques' chats, and
 * what a buyer writes in its shop's chats. Looks the community up and checks as checkAutoMod does (its owner, admins and
 * exempt roles skip it). Nothing to check without a community.
 */
export async function checkCommunityAutoMod(communityId: Types.ObjectId | null | undefined, viewer: IUser, text: string, where: string): Promise<void> {
  if (!communityId || !text.trim()) return;
  const c = await Community.findById(communityId).select("slug automod").lean<{ slug: string; automod?: unknown }>();
  if (!c?.automod) return;
  // the buyer of a shop needn't be a member: the space and their standing in it, without the gates for entering
  const { resolveSpace } = await import("./spaces.service");
  const { spaceAccess } = await import("../policies/access");
  const space = await resolveSpace(c.slug);
  const access = await spaceAccess(space, viewer);
  await checkAutoMod(space, viewer, access, { text, where });
}

export function raidLock(community: Pick<ICommunity, "raidUntil" | "raidMode">): "pause" | "approval" | null {
  return community.raidUntil && +new Date(community.raidUntil) > Date.now() ? (community.raidMode ?? "approval") : null;
}

/** After someone joins: too many joins too fast trips raid protection (locks joining, tells the owner and admins). */
export async function noteJoin(community: ICommunity) {
  if (!community.automod) return;
  const cfg = automodOf(community.automod);
  if (!cfg.enabled || !cfg.raid.on || raidLock(community)) return;
  const recent = await Membership.countDocuments({ communityId: community._id, subcommunityId: null, createdAt: { $gt: new Date(Date.now() - cfg.raid.minutes * 60_000) } });
  if (recent < cfg.raid.joins) return;
  const until = new Date(Date.now() + cfg.raid.lockMinutes * 60_000);
  const locked = await Community.updateOne({ _id: community._id, $or: [{ raidUntil: null }, { raidUntil: { $lt: new Date() } }] }, { $set: { raidUntil: until, raidMode: cfg.raid.mode } });
  if (!locked.modifiedCount) return;
  const what = cfg.raid.mode === "pause" ? "Joining is paused" : "New joins need approval";
  void ModAction.create({ communityId: community._id, actorId: community.ownerId, action: "automod", targetType: "community", targetId: community._id, label: `Raid protection: ${recent} joins in ${cfg.raid.minutes} min. ${what} for ${label(cfg.raid.lockMinutes * 60)}.`, authorId: null }).catch(() => {});
  const staff = await Membership.find({ communityId: community._id, subcommunityId: null, status: "active", role: { $in: ["owner", "admin"] } }).select("userId").lean<{ userId: Types.ObjectId }[]>();
  notify(staff.map((m) => m.userId), { title: `Possible raid on ${community.name}`, body: `${recent} people joined in ${cfg.raid.minutes} minutes. ${what} for ${label(cfg.raid.lockMinutes * 60)}. You can end it in Settings → AutoMod.`, data: { href: `/communities/${community.slug}?settings=automod` } }, { category: "admin", ref: `raid:${sid(community._id)}` });
  await alert(community, cfg, `🚨 Raid protection: ${recent} people joined in ${cfg.raid.minutes} minutes. ${what} for ${label(cfg.raid.lockMinutes * 60)}.`);
}

/* ------------------------------ settings ------------------------------ */

export const automodSchema = z.object({}).passthrough();

async function manage(viewer: IUser, slug: string) {
  const { space, access } = await resolveSpaceFor(viewer, slug);
  if (space.sub) throw forbidden("AutoMod belongs to the community.");
  if (!access.canManage && !isSiteAdmin(viewer)) throw forbidden("Only owners and admins can change AutoMod.");
  return space.community;
}

export async function getAutoMod(viewer: IUser, slug: string): Promise<{ config: AutoModConfig; raidUntil: string | null; raidMode: "pause" | "approval" | null }> {
  const c = await manage(viewer, slug);
  return { config: automodOf(c.automod), raidUntil: raidLock(c) ? new Date(c.raidUntil!).toISOString() : null, raidMode: raidLock(c) };
}

export async function setAutoMod(viewer: IUser, slug: string, input: unknown) {
  const c = await manage(viewer, slug);
  const config = automodOf(input);
  // the alert channel must be one of this community's
  if (config.alertChannelId && !(await Channel.exists({ _id: config.alertChannelId, communityId: c._id }))) config.alertChannelId = null;
  await Community.updateOne({ _id: c._id }, { $set: { automod: config } });
  void ModAction.create({ communityId: c._id, actorId: viewer._id, action: "automod.settings", targetType: "community", targetId: c._id, label: config.enabled ? "AutoMod settings changed" : "AutoMod turned off", authorId: null }).catch(() => {});
  return getAutoMod(viewer, slug);
}

/** End a raid lock early. */
export async function endRaidLock(viewer: IUser, slug: string) {
  const c = await manage(viewer, slug);
  await Community.updateOne({ _id: c._id }, { $set: { raidUntil: null, raidMode: null } });
  return getAutoMod(viewer, slug);
}
