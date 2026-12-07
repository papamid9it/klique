import sharp from "sharp";
import { Types } from "mongoose";
import { appUrl } from "../env";
import { User } from "../models/User";

const SIZE = 192;
const BADGE = 76;
const RING = 6;

/** a picture from the web, or null (slow, missing or too big) */
async function fetchImage(url: string): Promise<Buffer | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    return buf.length > 8 * 1024 * 1024 ? null : buf;
  } catch {
    return null;
  }
}

const circle = (d: number, fill = "#fff") => Buffer.from(`<svg width="${d}" height="${d}"><circle cx="${d / 2}" cy="${d / 2}" r="${d / 2}" fill="${fill}"/></svg>`);

/**
 * Someone's profile photo as a round face with the Klique mark on its bottom-right corner (a white ring around the
 * mark, so it stands off the photo), for Android chat alerts. Null when they have no photo, or it can't be fetched:
 * the alert then shows without a face.
 */
export async function pushFace(userId: string): Promise<Buffer | null> {
  if (!Types.ObjectId.isValid(userId)) return null;
  const user = await User.findById(userId).select("avatarUrl").lean<{ avatarUrl?: string | null }>();
  const url = user?.avatarUrl;
  if (!url || !/^https:\/\//.test(url)) return null;
  const [photo, logo] = await Promise.all([fetchImage(url), fetchImage(`${appUrl()}/notify-logo.png`)]);
  if (!photo) return null;
  try {
    const face = await sharp(photo, { failOn: "none" })
      .rotate()
      .resize(SIZE, SIZE, { fit: "cover" })
      .composite([{ input: circle(SIZE), blend: "dest-in" }])
      .png()
      .toBuffer();
    if (!logo) return face;
    const inner = BADGE - RING * 2;
    const mark = await sharp(logo).resize(inner, inner, { fit: "cover" }).composite([{ input: circle(inner), blend: "dest-in" }]).png().toBuffer();
    const badge = await sharp(circle(BADGE)).composite([{ input: mark, left: RING, top: RING }]).png().toBuffer();
    return await sharp(face)
      .composite([{ input: badge, left: SIZE - BADGE, top: SIZE - BADGE }])
      .png()
      .toBuffer();
  } catch {
    return null;
  }
}
