import "server-only";
import type { Types } from "mongoose";
import type { IChannel } from "../models/Channel";
import { ChannelMember } from "../models/Channel";
import { CommunityRole, type ICommunityRole } from "../models/CommunityRole";
import { Membership, type IMembership } from "../models/Membership";
import { groupPowersOf, rolePowers, seesRoom } from "../policies/access";
import { sid } from "./helpers";

type Row = Pick<IMembership, "userId" | "role" | "roleIds" | "powers">;

/** a room everyone in its space sees, with no role saying otherwise: nobody to leave out */
export const openRoom = (c: Pick<IChannel, "visibility" | "overrides" | "categoryOverrides">) => c.visibility === "all" && !c.overrides?.length && !c.categoryOverrides?.length;

/**
 * Who of the room's space can see it (Dec 2026), by the same rule as opening it (policies/access seesRoom): for tags,
 * @everyone and who hears about a message. `only`: just these people. `max`: at most this many members looked at.
 * A few queries for the whole list, never one per person.
 */
export async function roomReaders(channel: IChannel, opts: { only?: Types.ObjectId[]; max?: number } = {}): Promise<Types.ObjectId[]> {
  if (opts.only && !opts.only.length) return [];
  const group = !!channel.subcommunityId;
  const rows = await Membership.find({ communityId: channel.communityId, subcommunityId: channel.subcommunityId ?? null, status: "active", ...(opts.only ? { userId: { $in: opts.only } } : {}) })
    .select("userId role roleIds powers")
    .limit(opts.max ?? 5000)
    .lean<Row[]>();
  if (!rows.length || openRoom(channel)) return rows.map((r) => r.userId);
  // a group's room: their community standing (its roles, and its owners and admins, who oversee every group)
  const parents = group ? await Membership.find({ communityId: channel.communityId, subcommunityId: null, status: "active", userId: { $in: rows.map((r) => r.userId) } }).select("userId role roleIds").lean<Row[]>() : rows;
  const parentOf = new Map(parents.map((p) => [sid(p.userId), p]));
  const [roles, guests] = await Promise.all([
    CommunityRole.find({ communityId: channel.communityId }).select("_id position permissions").lean<Pick<ICommunityRole, "_id" | "position" | "permissions">[]>(),
    channel.visibility === "invite" ? ChannelMember.find({ channelId: channel._id, userId: { $in: rows.map((r) => r.userId) } }).select("userId").lean<{ userId: Types.ObjectId }[]>() : Promise.resolve([]),
  ]);
  const roleById = new Map(roles.map((r) => [sid(r._id), r]));
  const invited = new Set(guests.map((g) => sid(g.userId)));
  return rows
    .filter((r) => {
      const parent = parentOf.get(sid(r.userId));
      const parentRole = parent?.role ?? null;
      const overseer = group && (parentRole === "owner" || parentRole === "admin");
      const held = (parent?.roleIds ?? []).map(sid).filter((id) => roleById.has(id));
      const perms = [...rolePowers(parentRole, held.map((id) => roleById.get(id)!)).perms, ...(group ? groupPowersOf(r) : [])];
      return seesRoom(channel, { manage: r.role === "owner" || r.role === "admin" || overseer, perms, roleIds: held, invited: invited.has(sid(r.userId)) });
    })
    .map((r) => r.userId);
}
