import { Ad } from "../models/Ad";
import { Community } from "../models/Community";
import { Crew, CrewMessage } from "../models/Crew";
import { SavedSticker } from "../models/SavedSticker";
import { EventDraft } from "../models/EventDraft";
import { ChannelMessage } from "../models/Channel";
import { Event } from "../models/Event";
import { Message } from "../models/Message";
import { Post } from "../models/Post";
import { FeedComment, FeedPost } from "../models/FeedPost";
import { Topic } from "../models/Topic";
import { User } from "../models/User";
import { parseUpload, uploadBase } from "./media.service";
import { deleteObject } from "./r2";
import { UploadLog } from "../models/UploadLog";
import { ProfileEffect } from "../models/ProfileEffect";
import { AdCampaign } from "../models/AdCampaign";
import { BotApp } from "../models/BotApp";
import { ShopItem } from "../models/ShopItem";
import { r2Config } from "../env";
import { CommunityEmoji } from "../models/CommunityEmoji";
import { Webhook } from "../models/Webhook";
import { Conversation } from "../models/Conversation";
import mongoose from "mongoose";

/** the old award catalogue and awards sent (Dec 2026: removed, records kept): their pictures stay in use */
const OLD_AWARD_COLLECTIONS = ["gifts", "giftsends"];

/**
 * The nightly sweep for orphaned uploads. A file reaches R2 the moment someone picks it, so
 * a cancelled form or a picture swapped before saving leaves a file nothing points at. This looks only at the
 * uploads THIS site handed out links for (UploadLog), never at a listing of the bucket: the bucket is shared with
 * other copies of the site (dev, previews), and their files are none of this one's business. An upload a day old
 * that the database still uses is just struck off the log; one nobody uses is deleted (its exact keys only).
 *
 * Built to fail safe: if any part of the inventory can't be read, nothing is deleted.
 */

const MIN_AGE_MS = 24 * 60 * 60 * 1000;
const MAX_DELETES_PER_RUN = 1000;

export interface SweepResult {
  dryRun: boolean;
  scanned: number;
  referenced: number;
  orphaned: number;
  deleted: number;
  /** a few of the orphans, for checking a dry run by eye */
  sample: string[];
  errors: string[];
}

/** Every upload the database still points at, as base keys (one per upload, whatever its variants). */
async function referencedKeys(): Promise<Set<string>> {
  const out = new Set<string>();
  const add = (url: string | null | undefined) => {
    const a = url ? parseUpload(url) : null;
    if (a) out.add(a.base);
  };
  const base = r2Config()?.publicUrl ?? "";
  const has = { $regex: `^${base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/` };

  for await (const u of User.find({ $or: [{ avatarUrl: has }, { bannerUrl: has }] }).select("avatarUrl bannerUrl").lean().cursor()) {
    add(u.avatarUrl);
    add(u.bannerUrl);
  }
  // profile photos and videos (and videos' still frames)
  for await (const u of User.find({ "media.0": { $exists: true } }).select("media").lean().cursor()) for (const m of u.media ?? []) {
    add(m.url);
    add(m.poster);
  }
  for await (const c of Community.find({ coverImage: has }).select("coverImage").lean().cursor()) add(c.coverImage);
  for await (const e of Event.find({ coverImage: has }).select("coverImage").lean().cursor()) add(e.coverImage);
  for await (const k of Crew.find({ coverImage: has }).select("coverImage").lean().cursor()) add(k.coverImage);
  for await (const p of Post.find({ imageUrl: has }).select("imageUrl").lean().cursor()) add(p.imageUrl);
  for await (const t of Topic.find({ $or: [{ imageUrl: has }, { "media.0": { $exists: true } }] }).select("imageUrl media").lean().cursor()) {
    add(t.imageUrl);
    for (const m of t.media ?? []) {
      add(m.url);
      add(m.poster);
    }
  }
  // community posts (the Posts section): their pictures and videos, with the videos' still frames
  for await (const p of FeedPost.find({ "media.0": { $exists: true } }).select("media").lean().cursor()) {
    for (const m of p.media) {
      add(m.url);
      add(m.poster);
    }
  }
  for await (const m of ChannelMessage.find({ "images.0": { $exists: true } }).select("images").lean().cursor()) m.images.forEach(add);
  for await (const m of Message.find({ "images.0": { $exists: true } }).select("images").lean().cursor()) m.images.forEach(add);
  // stickers: saved ones, and ones sent in chats (the message they were taken from may be long gone)
  for await (const s of SavedSticker.find().select("url").lean().cursor()) add(s.url);
  for await (const m of ChannelMessage.find({ stickerUrl: has }).select("stickerUrl").lean().cursor()) add(m.stickerUrl);
  for await (const m of Message.find({ stickerUrl: has }).select("stickerUrl").lean().cursor()) add(m.stickerUrl);
  for await (const m of CrewMessage.find({ stickerUrl: has }).select("stickerUrl").lean().cursor()) add(m.stickerUrl);
  for await (const c of FeedComment.find({ $or: [{ stickerUrl: has }, { image: has }] }).select("stickerUrl image").lean().cursor()) {
    add(c.stickerUrl);
    add((c as { image?: string | null }).image);
  }
  for await (const m of CrewMessage.find({ "images.0": { $exists: true } }).select("images").lean().cursor()) (m.images ?? []).forEach(add);
  for await (const a of Ad.find({ imageUrl: has }).select("imageUrl").lean().cursor()) add(a.imageUrl);
  for await (const d of EventDraft.find({ coverImage: has }).select("coverImage").lean().cursor()) add(d.coverImage);
  // communities' custom emoji, and webhooks' pictures
  for await (const e of CommunityEmoji.find().select("url").lean().cursor()) add(e.url);
  for await (const w of Webhook.find({ avatarUrl: has }).select("avatarUrl").lean().cursor()) add(w.avatarUrl);
  // group chats' photos (Messages)
  for await (const c of Conversation.find({ "group.image": has }).select("group.image").lean<{ group?: { image?: string | null } }>().cursor()) add(c.group?.image);
  // the old award catalogue and awards sent (awards were removed in Dec 2026: their records and pictures are kept, so
  // read straight from the collections), profile effects, ads waiting for review, bots
  for (const name of OLD_AWARD_COLLECTIONS) for await (const g of mongoose.connection.collection(name).find({ artUrl: has }).project<{ artUrl?: string | null }>({ artUrl: 1 })) add(g.artUrl);
  for await (const e of ProfileEffect.find().select("fileUrl previewUrl").lean().cursor()) {
    add(e.fileUrl);
    add(e.previewUrl);
  }
  for await (const a of AdCampaign.find({ imageUrl: has }).select("imageUrl").lean().cursor()) add(a.imageUrl);
  for await (const b of BotApp.find({ avatarUrl: has }).select("avatarUrl").lean().cursor()) add(b.avatarUrl);
  // shop items: their photos, and digital items' private files (kept as keys, not links)
  for await (const x of ShopItem.find({ $or: [{ "images.0": { $exists: true } }, { imageUrl: has }, { "files.0": { $exists: true } }] }).select("images imageUrl files").lean().cursor()) {
    add(x.imageUrl);
    (x.images ?? []).forEach(add);
    for (const f of x.files ?? []) if (f.key) out.add(uploadBase(f.key));
  }
  return out;
}

/**
 * Is any of these exact links (or, for shop files, keys) used anywhere the nightly sweep looks? For throwing away one
 * upload straight off (uploads.service discardUpload): every place, matched exactly (no pattern searches), each search
 * given a few seconds. Any search that fails or runs out of time counts as "used", so the file is kept (the nightly
 * sweep looks again).
 */
export async function usedAnywhere(urls: string[], keys: string[]): Promise<boolean> {
  if (!urls.length && !keys.length) return false;
  const any = { $in: urls };
  const checks: (() => Promise<unknown>)[] = [
    () => User.exists({ $or: [{ avatarUrl: any }, { bannerUrl: any }, { "media.url": any }, { "media.poster": any }] }).maxTimeMS(4000),
    () => Community.exists({ coverImage: any }).maxTimeMS(4000),
    () => Event.exists({ coverImage: any }).maxTimeMS(4000),
    () => Crew.exists({ coverImage: any }).maxTimeMS(4000),
    () => Post.exists({ imageUrl: any }).maxTimeMS(4000),
    () => Topic.exists({ $or: [{ imageUrl: any }, { "media.url": any }, { "media.poster": any }] }).maxTimeMS(4000),
    () => FeedPost.exists({ $or: [{ "media.url": any }, { "media.poster": any }] }).maxTimeMS(4000),
    () => ChannelMessage.exists({ $or: [{ images: any }, { stickerUrl: any }] }).maxTimeMS(4000),
    () => Message.exists({ $or: [{ images: any }, { stickerUrl: any }] }).maxTimeMS(4000),
    () => CrewMessage.exists({ $or: [{ images: any }, { stickerUrl: any }] }).maxTimeMS(4000),
    () => FeedComment.exists({ $or: [{ stickerUrl: any }, { image: any }] }).maxTimeMS(4000),
    () => SavedSticker.exists({ url: any }).maxTimeMS(4000),
    () => Ad.exists({ imageUrl: any }).maxTimeMS(4000),
    () => EventDraft.exists({ coverImage: any }).maxTimeMS(4000),
    () => CommunityEmoji.exists({ url: any }).maxTimeMS(4000),
    () => Webhook.exists({ avatarUrl: any }).maxTimeMS(4000),
    () => Conversation.exists({ "group.image": any }).maxTimeMS(4000),
    ...OLD_AWARD_COLLECTIONS.map((name) => () => mongoose.connection.collection(name).findOne({ artUrl: any }, { projection: { _id: 1 }, maxTimeMS: 4000 })),
    () => ProfileEffect.exists({ $or: [{ fileUrl: any }, { previewUrl: any }] }).maxTimeMS(4000),
    () => AdCampaign.exists({ imageUrl: any }).maxTimeMS(4000),
    () => BotApp.exists({ avatarUrl: any }).maxTimeMS(4000),
    () => ShopItem.exists({ $or: [{ images: any }, { imageUrl: any }, ...(keys.length ? [{ "files.key": { $in: keys } }] : [])] }).maxTimeMS(4000),
  ];
  const found = await Promise.all(checks.map((c) => c().then((x) => !!x, () => true)));
  return found.some(Boolean);
}

export async function sweepOrphanedUploads({ dryRun, minAgeMs = MIN_AGE_MS }: { dryRun: boolean; minAgeMs?: number }): Promise<SweepResult> {
  const result: SweepResult = { dryRun, scanned: 0, referenced: 0, orphaned: 0, deleted: 0, sample: [], errors: [] };
  if (!r2Config()) return result;
  // only this site's own uploads, a day old or more (a form someone is still filling in keeps its picture)
  const logged = await UploadLog.find({ createdAt: { $lte: new Date(Date.now() - minAgeMs) } }).sort({ createdAt: 1 }).limit(MAX_DELETES_PER_RUN).lean();
  result.scanned = logged.length;
  if (!logged.length) return result;
  const used = await referencedKeys(); // throws (and so deletes nothing) if the database can't be read
  const inUse = logged.filter((u) => used.has(u._id));
  const orphans = logged.filter((u) => !used.has(u._id));
  result.referenced = inUse.length;
  result.orphaned = orphans.length;
  result.sample = orphans.slice(0, 10).map((o) => o._id);
  if (dryRun) return result;

  // in use: nothing more to do (replacing or deleting it later clears it right away)
  if (inUse.length) await UploadLog.deleteMany({ _id: { $in: inUse.map((u) => u._id) } });
  for (const o of orphans) {
    try {
      for (const key of o.keys.length ? o.keys : [o._id]) if (key.startsWith("klique/") && uploadBase(key) === o._id) await deleteObject(key);
      await UploadLog.deleteOne({ _id: o._id });
      result.deleted++;
    } catch (e) {
      result.errors.push((e as Error).message);
    }
  }
  return result;
}
