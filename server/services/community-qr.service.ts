import "server-only";
import { randomBytes } from "node:crypto";
import type { CommunityCardDTO } from "@/lib/types";
import { forbidden, notFound } from "../http/errors";
import { Community } from "../models/Community";
import type { IUser } from "../models/User";
import { toCommunityCards } from "../serializers";
import { resolveSpaceFor } from "./spaces.service";

/*
 * A community's QR code (Dec 2026). It's a link: getklique.app/c/<slug>. A public community's is just that; a private
 * one's carries a key (?k=…), so only people given the code can find it to ask to join (the owner still approves each
 * one). Its owner and admins can make a new code, and old codes stop working. Scanning it (the phone app's camera) or
 * opening it (the website) shows a join card.
 */

const SITE = "https://getklique.app";
const newCode = () => randomBytes(9).toString("base64url");

export type CommunityQrDTO = { url: string; private: boolean; canRenew: boolean };

/** The QR's link, for someone who can see the community (a private one's members). Its key is made the first time. */
export async function communityQr(viewer: IUser | null, slug: string): Promise<CommunityQrDTO> {
  const { space, access } = await resolveSpaceFor(viewer, slug);
  if (space.sub) throw notFound("Groups don't have a QR code.");
  const c = space.community;
  const isPrivate = c.privacy === "private";
  if (isPrivate && !access.isMember) throw forbidden("Only members can share this community's QR code.");
  let code = c.qrCode ?? null;
  if (isPrivate && !code) {
    code = newCode();
    // made once: two people asking at the same moment get the same key
    await Community.updateOne({ _id: c._id, qrCode: null }, { $set: { qrCode: code } });
    code = (await Community.findById(c._id).select("qrCode").lean<{ qrCode: string | null }>())?.qrCode ?? code;
  }
  return { url: `${SITE}/c/${c.slug}${isPrivate ? `?k=${code}` : ""}`, private: isPrivate, canRenew: isPrivate && access.canManage };
}

/** A new code for a private community (owner and admins): the old QR codes stop working. */
export async function renewCommunityQr(viewer: IUser, slug: string): Promise<CommunityQrDTO> {
  const { space, access } = await resolveSpaceFor(viewer, slug);
  if (space.sub || space.community.privacy !== "private") throw notFound("Only private communities have a code to change.");
  if (!access.canManage) throw forbidden("Only the owner and admins can make a new code.");
  await Community.updateOne({ _id: space.community._id }, { $set: { qrCode: newCode() } });
  return communityQr(viewer, slug);
}

/**
 * What a scanned (or opened) QR shows before joining: the community's card. A private one needs its current key,
 * else "this code doesn't work any more".
 */
export async function scanCommunityQr(viewer: IUser | null, slug: string, key: string | null): Promise<{ community: CommunityCardDTO; private: boolean }> {
  const c = await Community.findOne({ slug: slug.toLowerCase() }).lean();
  if (!c) throw notFound("That community doesn't exist any more.");
  if (c.privacy === "private" && (!key || !c.qrCode || key !== c.qrCode)) throw notFound("This QR code doesn't work any more. Ask for a new one.");
  const [card] = await toCommunityCards([c], viewer);
  return { community: card, private: c.privacy === "private" };
}
