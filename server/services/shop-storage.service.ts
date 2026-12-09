import "server-only";
import type { Types } from "mongoose";
import { SHOP_STORAGE_GRACE_DAYS, fileSize } from "@/lib/shop";
import { Community, type ICommunity } from "../models/Community";
import { ShopItem, type IShopItem } from "../models/ShopItem";
import { sid } from "./helpers";
import { notify } from "./push.service";
import { storageCap } from "./shop.service";

/*
 * Shops over their room for digital files (Dec 2026), checked once a day (the daily cron). The room comes from the
 * community owner's plan (500 MB free, 2 GB Lite, 10 GB Pro). Over it, usually because a plan ended:
 *  - new uploads are refused straight away (shop.service signShopFile);
 *  - the owner hears about it, then again with 7 days and 1 day left of the 30 days' grace;
 *  - after the grace, the newest digital products past the room are hidden from buyers (never deleted; buyers who
 *    unlocked them keep their files), until files are removed or the plan's back. Then they show again by themselves.
 */

const DAY_MS = 86_400_000;

const tell = (c: ICommunity, title: string, body: string) =>
  notify([c.ownerId], { title, body, data: { href: `/communities/${c.slug}?settings=shop` } }, { category: "admin", ref: `shop:${sid(c._id)}` });

export async function checkShopStorage(now = new Date()): Promise<{ shops: number; over: number; hidden: number; shown: number }> {
  // the shops with any files, and how much each holds
  const usage = await ShopItem.aggregate<{ _id: Types.ObjectId; used: number }>([
    // items the seller took out (kept for their buyers) don't count toward the room
    { $match: { "files.0": { $exists: true }, removedAt: null } },
    { $unwind: "$files" },
    { $group: { _id: "$communityId", used: { $sum: "$files.size" } } },
  ]);
  // and the shops that were over before (they may have nothing left now)
  const flagged = await Community.find({ "shop.storageOverSince": { $ne: null } }).select("_id").lean<{ _id: Types.ObjectId }[]>();
  const usedBy = new Map(usage.map((u) => [sid(u._id), u.used]));
  for (const f of flagged) if (!usedBy.has(sid(f._id))) usedBy.set(sid(f._id), 0);

  let over = 0;
  let hidden = 0;
  let shown = 0;
  for (const [id, used] of usedBy) {
    const c = await Community.findById(id).select("slug name ownerId shop").lean<ICommunity>();
    if (!c?.shop) continue;
    const { cap } = await storageCap(c);
    const since = c.shop.storageOverSince ? new Date(c.shop.storageOverSince) : null;
    if (used <= cap) {
      // back within its room: everything shows again
      if (since) await Community.updateOne({ _id: c._id }, { $set: { "shop.storageOverSince": null, "shop.storageNoticeAt": null } });
      const r = await ShopItem.updateMany({ communityId: c._id, storageHidden: true }, { $set: { storageHidden: false } });
      shown += r.modifiedCount;
      continue;
    }
    over++;
    const room = fileSize(cap);
    if (!since) {
      await Community.updateOne({ _id: c._id }, { $set: { "shop.storageOverSince": now, "shop.storageNoticeAt": now } });
      tell(c, `Your shop is over its ${room} for files`, `It holds ${fileSize(used)}. New uploads are paused. Remove some files or renew your plan within ${SHOP_STORAGE_GRACE_DAYS} days, or the newest digital products will be hidden.`);
      continue;
    }
    const daysLeft = Math.ceil((+since + SHOP_STORAGE_GRACE_DAYS * DAY_MS - +now) / DAY_MS);
    const lastNotice = c.shop.storageNoticeAt ? +new Date(c.shop.storageNoticeAt) : 0;
    if (daysLeft > 0) {
      // reminders: with a week left, and on the last day
      if ((daysLeft <= 7 && lastNotice < +since + (SHOP_STORAGE_GRACE_DAYS - 7) * DAY_MS) || (daysLeft <= 1 && lastNotice < +now - DAY_MS / 2)) {
        await Community.updateOne({ _id: c._id }, { $set: { "shop.storageNoticeAt": now } });
        tell(c, `${daysLeft === 1 ? "1 day" : `${daysLeft} days`} left to free up your shop's files`, `It's over its ${room} (${fileSize(used)}). After that, the newest digital products are hidden until you remove files or renew.`);
      }
      continue;
    }
    // the grace is over: the oldest digital products that fit stay; the newest past the room are hidden
    const items = await ShopItem.find({ communityId: c._id, "files.0": { $exists: true }, removedAt: null }).select("files storageHidden createdAt").sort({ createdAt: 1 }).lean<Pick<IShopItem, "_id" | "files" | "storageHidden" | "createdAt">[]>();
    let sum = 0;
    const hide: Types.ObjectId[] = [];
    const show: Types.ObjectId[] = [];
    for (const x of items) {
      sum += (x.files ?? []).reduce((n, f) => n + (f.size ?? 0), 0);
      if (sum > cap) {
        if (!x.storageHidden) hide.push(x._id);
      } else if (x.storageHidden) show.push(x._id);
    }
    if (hide.length) await ShopItem.updateMany({ _id: { $in: hide } }, { $set: { storageHidden: true } });
    if (show.length) await ShopItem.updateMany({ _id: { $in: show } }, { $set: { storageHidden: false } });
    hidden += hide.length;
    shown += show.length;
    if (hide.length) tell(c, `${hide.length} ${hide.length === 1 ? "product is" : "products are"} hidden from your shop`, `Your shop is over its ${room} for files. Remove files or renew your plan and ${hide.length === 1 ? "it shows" : "they show"} again. Nothing was deleted, and buyers keep what they unlocked.`);
  }
  return { shops: usedBy.size, over, hidden, shown };
}
