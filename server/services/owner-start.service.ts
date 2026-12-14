import { Community } from "../models/Community";
import { forbidden } from "../http/errors";
import type { IUser } from "../models/User";
import { resolveSpace } from "./spaces.service";

/* The new owner's start card (Dec 2026): its "well done" sheets, each seen once on any device. */

export const START_SHEETS = ["invited", "ready"] as const;
export type StartSheet = (typeof START_SHEETS)[number];

/** The owner saw a "well done" sheet: it doesn't show again, on this phone or any other. */
export async function markStartSeen(viewer: IUser, slug: string, sheet: StartSheet) {
  const { community: c } = await resolveSpace(slug);
  if (String(c.ownerId) !== String(viewer._id)) throw forbidden("Only the owner sees this.");
  await Community.updateOne({ _id: c._id }, { $addToSet: { goalsSeen: sheet } });
  return { seen: sheet };
}
