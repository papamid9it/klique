import "server-only";
import { Types } from "mongoose";
import { LOOK_PARTS, ownedKey, type LookPart } from "@/lib/shop-looks";
import type { AdminLookUsageDTO, AdminLookShopDTO } from "@/lib/types";
import { Community } from "../models/Community";
import { HypeEntry } from "../models/Gift";
import { escapeRegex, sid } from "./helpers";

/*
 * Who has which shop look (Dec 2026, Admin → Shop; read only). "Using": the look is on at least one part of
 * the shop now. "Owns": the shop holds at least one of its parts (bought, or taken while it was free) but wears none
 * of them now. A shop keeps what it owns even after a look leaves the store or its price goes up.
 */

const hasLook = { "shop.look": { $type: "object" } };

/** every look's counts: shops using it now, and shops that own some of it without using it */
export async function lookUsage(): Promise<AdminLookUsageDTO> {
  const rows = await Community.aggregate<{ _id: string; using: number; owns: number }>([
    { $match: hasLook },
    { $project: { on: { $ifNull: ["$shop.look.on", {}] }, owned: { $ifNull: ["$shop.look.owned", []] } } },
    {
      $project: {
        wearing: { $setUnion: [{ $filter: { input: { $map: { input: { $objectToArray: "$on" }, as: "p", in: "$$p.v" } }, as: "k", cond: { $eq: [{ $type: "$$k" }, "string"] } } }, []] },
        holding: { $setUnion: [{ $map: { input: { $filter: { input: "$owned", as: "o", cond: { $eq: [{ $type: "$$o" }, "string"] } } }, as: "o", in: { $arrayElemAt: [{ $split: ["$$o", ":"] }, 0] } } }, []] },
      },
    },
    { $project: { keys: { $setUnion: ["$wearing", "$holding"] }, wearing: 1 } },
    { $unwind: "$keys" },
    { $group: { _id: "$keys", using: { $sum: { $cond: [{ $in: ["$keys", "$wearing"] }, 1, 0] } }, owns: { $sum: { $cond: [{ $in: ["$keys", "$wearing"] }, 0, 1] } } } },
  ]);
  return Object.fromEntries(rows.map((r) => [r._id, { using: r.using, owns: r.owns }]));
}

const PAGE = 20;

/**
 * The communities with one look, a page at a time (newest first by id): `using` it now, or `owns` it without wearing
 * it. `q` searches the name and link. When it was bought: the first time the shop paid towards it (the Hype history),
 * or the date the shop has kept since Dec 2026; a look taken while free has neither.
 */
export async function lookShops(key: string, tab: "using" | "owns", q: string, cursor: string | null): Promise<{ items: AdminLookShopDTO[]; nextCursor: string | null }> {
  const usingIt = { $or: LOOK_PARTS.map((p) => ({ [`shop.look.on.${p}`]: key })) };
  const ownsIt = { "shop.look.owned": { $in: LOOK_PARTS.map((p) => ownedKey(key, p)) } };
  const filter: Record<string, unknown> = { ...hasLook, ...(tab === "using" ? usingIt : { ...ownsIt, $nor: usingIt.$or }) };
  const search = q.trim().slice(0, 60);
  if (search) filter.$and = [{ $or: [{ name: new RegExp(escapeRegex(search), "i") }, { slug: new RegExp(escapeRegex(search), "i") }] }];
  if (cursor && Types.ObjectId.isValid(cursor)) filter._id = { $lt: new Types.ObjectId(cursor) };
  const rows = await Community.find(filter)
    .sort({ _id: -1 })
    .limit(PAGE + 1)
    .select("name slug coverImage ownerId shop.look")
    .lean<{ _id: Types.ObjectId; name: string; slug: string; coverImage: string | null; ownerId: Types.ObjectId; shop?: { look?: { on?: Partial<Record<LookPart, string | null>>; owned?: unknown[]; paid?: Record<string, number>; since?: Record<string, Date> } } }[]>();
  const page = rows.slice(0, PAGE);
  // the first payment towards this look, from each owner's Hype history (indexed by person; at most one page of them)
  const firsts = await Promise.all(
    page.map((c) =>
      HypeEntry.findOne({ userId: c.ownerId, kind: "shop", ref: new RegExp(`^shop-look:${sid(c._id)}:(?:.*,)?${escapeRegex(key)}:`) })
        .sort({ createdAt: 1 })
        .select("createdAt")
        .lean<{ createdAt: Date }>(),
    ),
  );
  const items = page.map((c, i): AdminLookShopDTO => {
    const look = c.shop?.look ?? {};
    const owned = new Set((look.owned ?? []).filter((x): x is string => typeof x === "string"));
    const parts = LOOK_PARTS.filter((p) => owned.has(ownedKey(key, p)));
    const wearing = LOOK_PARTS.filter((p) => look.on?.[p] === key);
    const since = look.since?.[key] ?? firsts[i]?.createdAt ?? null;
    return { id: sid(c._id), slug: c.slug, name: c.name, picture: c.coverImage, whole: parts.length === LOOK_PARTS.length, parts, wearing, paid: Math.max(0, Math.round(look.paid?.[key] ?? 0)), since: since ? new Date(since).toISOString() : null };
  });
  return { items, nextCursor: rows.length > PAGE ? sid(page[page.length - 1]._id) : null };
}
