import type { Types } from "mongoose";
import { Crew, CrewMessage, type ICrewMessage } from "../models/Crew";
import { Event } from "../models/Event";
import { Reaction } from "../models/Reaction";
import { deleteUploads } from "./media.service";

/**
 * A klique's chat disappears by itself a day after it happens (MongoDB deletes it at `expiresAt`), which would leave its
 * pictures, videos and files in storage for good (the nightly sweep only checks an upload until it's first seen in
 * use). So just before: the files of messages expiring in the next 15 minutes go from storage, and the messages lose
 * them. Run every few minutes (the reminders job). Returns how many messages had files.
 */
export async function sweepExpiringCrewFiles(now = new Date()): Promise<number> {
  const soon = new Date(+now + 15 * 60 * 1000);
  const rows = await CrewMessage.find({ expiresAt: { $lte: soon }, "images.0": { $exists: true } }).select("_id images").limit(500).lean<Pick<ICrewMessage, "_id" | "images">[]>();
  if (rows.length) {
    deleteUploads(rows.flatMap((r) => r.images ?? []));
    await CrewMessage.updateMany({ _id: { $in: rows.map((r) => r._id) } }, { $set: { images: [] } });
  }
  // the kliques themselves disappear too: their cover pictures go first (not one an event also uses as its picture)
  const crews = await Crew.find({ expiresAt: { $lte: soon }, coverImage: { $nin: [null, ""] } }).select("_id coverImage").limit(500).lean<{ _id: Types.ObjectId; coverImage: string }[]>();
  if (crews.length) {
    const covers = crews.map((c) => c.coverImage);
    const eventCovers = new Set(await Event.find({ coverImage: { $in: covers } }).distinct("coverImage"));
    deleteUploads(covers.filter((c) => !eventCovers.has(c)));
    await Crew.updateMany({ _id: { $in: crews.map((c) => c._id) } }, { $set: { coverImage: null } });
  }
  return rows.length + crews.length;
}

/** Delete crew chat messages with their pictures and reactions (crews called off, events deleted, accounts closed). */
export async function purgeCrewChat(where: Record<string, unknown>) {
  const rows = await CrewMessage.find(where).select("_id images").lean<Pick<ICrewMessage, "_id" | "images">[]>();
  if (!rows.length) return;
  const ids = rows.map((r) => r._id);
  deleteUploads(rows.flatMap((r) => r.images ?? []));
  await Promise.all([Reaction.deleteMany({ targetType: "crew", targetId: { $in: ids } }), CrewMessage.deleteMany({ _id: { $in: ids } })]);
}
