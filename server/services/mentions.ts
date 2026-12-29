import type { Types } from "mongoose";
import type { MentionDTO } from "@/lib/types";
import { extractMentionHandles } from "@/lib/mentions";
import type { IChannel } from "../models/Channel";
import { User, type IUser } from "../models/User";
import { loadBriefs } from "../serializers";
import { hiddenUserIds } from "./blocks";
import { roomReaders } from "./room-readers";
import { sid } from "./helpers";

/**
 * Turn "@handle" tokens in a message into user ids — but only people who could actually read the
 * channel (members of its space; the guest list for a private channel) and who haven't blocked,
 * or been blocked by, the author. Anyone else is left as plain text, so tagging can't reveal who
 * exists or who is in a private room.
 */
export async function resolveMentions(author: IUser, channel: IChannel, body: string): Promise<Types.ObjectId[]> {
  const handles = extractMentionHandles(body);
  if (!handles.length) return [];
  const [users, hidden] = await Promise.all([
    User.find({ handle: { $in: handles } }).select("_id").lean<{ _id: Types.ObjectId }[]>(),
    hiddenUserIds(author._id),
  ]);
  const hiddenSet = new Set(hidden.map(sid));
  const candidates = users.filter((u) => !hiddenSet.has(sid(u._id)));
  if (!candidates.length) return [];

  // only people who can see the room (room-readers: the same rule as opening it, role list included)
  return roomReaders(channel, { only: candidates.map((u) => u._id) });
}

export async function mentionBriefs(ids: Types.ObjectId[]): Promise<Map<string, MentionDTO>> {
  const briefs = await loadBriefs(ids);
  return new Map([...briefs].map(([id, b]) => [id, { id: b.id, handle: b.handle, displayName: b.displayName }]));
}
