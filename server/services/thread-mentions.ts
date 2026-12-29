import type { Types } from "mongoose";
import { Channel, ChannelMessage } from "../models/Channel";
import { sid } from "./helpers";

const ZERO = "000000000000000000000000";
/** threads quiet for longer than this aren't looked at (their mentions are still on the bell) */
const RECENT_MS = 30 * 86_400_000;
/** at most this many unread threads are counted per call, newest first */
const MAX_THREADS = 40;

/**
 * Unread mentions of you inside threads, added up per room (Dec 2026, like Discord): a mention in a thread shows on its
 * room and on Home, not only on the bell. A thread follows its room in who can see it, so the rooms passed in must be
 * ones you can see. Reading the thread (its own read mark) clears it.
 *  - `readOf`: your last read message in a thread, if any
 *  - `notThem`: authors left out (you, and people blocked either way), the same as the rooms' own counts
 *  - `quiet`: you suppress @everyone in this community (then only a real @mention of you counts)
 */
export async function threadMentions(
  viewerId: Types.ObjectId,
  rooms: { _id: Types.ObjectId }[],
  readOf: (threadId: string) => string | null | undefined,
  notThem: { $nin: Types.ObjectId[] },
  quiet: (communityId: string) => boolean,
): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!rooms.length) return out;
  const threads = await Channel.find({ parentChannelId: { $in: rooms.map((r) => r._id) }, lastMessageId: { $ne: null }, lastMessageAt: { $gte: new Date(Date.now() - RECENT_MS) } })
    .sort({ lastMessageAt: -1 })
    .limit(500)
    .select("_id parentChannelId communityId lastMessageId")
    .lean<{ _id: Types.ObjectId; parentChannelId: Types.ObjectId; communityId: Types.ObjectId; lastMessageId: Types.ObjectId }[]>();
  const unread = threads
    .filter((t) => {
      const read = readOf(sid(t._id));
      return !read || sid(t.lastMessageId) > read;
    })
    .slice(0, MAX_THREADS);
  await Promise.all(
    unread.map(async (t) => {
      const n = await ChannelMessage.countDocuments(
        { channelId: t._id, deletedAt: null, _id: { $gt: readOf(sid(t._id)) ?? ZERO }, authorId: notThem, ...(quiet(sid(t.communityId)) ? { mentions: viewerId } : { $or: [{ mentions: viewerId }, { massMention: "everyone" }] }) },
        { limit: 100 },
      );
      if (n) out.set(sid(t.parentChannelId), (out.get(sid(t.parentChannelId)) ?? 0) + n);
    }),
  );
  return out;
}
