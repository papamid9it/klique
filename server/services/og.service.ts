import "server-only";
import { createHash } from "node:crypto";
import { Types } from "mongoose";
import { formatDateShort } from "@/lib/format";
import { placeLabel } from "@/lib/places";
import { money, onSale, priceNow, discountPct } from "@/lib/shop";
import { connectDb } from "../db";
import { Community, type ICommunity } from "../models/Community";
import { shopSetting } from "./shop-setting";
import { FeedPost, type IFeedPost } from "../models/FeedPost";
import { ShopItem, type IShopItem } from "../models/ShopItem";
import { User } from "../models/User";
import { getEvent } from "./events.service";
import { inviteActive, loadInvite } from "./spaces.service";
import { getProfile } from "./users.service";

/*
 * Link previews in other apps (Dec 2026, the approved "Klique link previews" design): what each kind of link shows,
 * worked out as a signed-out visitor would see it. Anything not public to them (a private community and everything in
 * it, 18+, deleted, a hidden or blocked profile) is the plain "Private on Klique" card, with no name, caption, cover
 * or count. The one exception is a working invite key (an invite link, or a private community's QR key): that shows
 * the community's name, picture and members, and nothing else.
 *
 * A post's preview never names who posted it, only its community (Jonah, Dec 2026); usernames are on profiles only.
 * Each picture's address carries a short version made from what it draws, so it changes when the cover, name, price or
 * look changes (the CDN keeps each version; nothing private or named is in an address).
 */

export type OgCommunity = { name: string; picture: string | null };
export type OgData =
  | { kind: "post"; community: OgCommunity; cover: string | null; video: boolean; photos: number }
  | { kind: "community"; name: string; picture: string | null; cover: string | null; members: number | null }
  | { kind: "event"; title: string; weekday: string; day: string; month: string; where: string; cover: string | null }
  | { kind: "product"; shop: string; look: Partial<Record<"front" | "back" | "cards" | "tags" | "btn", string>> | null; name: string; price: string; was: string | null; pct: number | null; photo: string | null; soldOut: boolean }
  | { kind: "shop"; shop: string; look: Partial<Record<"front" | "back" | "cards" | "tags" | "btn", string>> | null; picture: string | null }
  | { kind: "profile"; name: string; handle: string; avatar: string | null }
  | { kind: "invite"; name: string; picture: string | null; members: number | null }
  | { kind: "private" }
  | { kind: "home" };

export interface OgResult {
  data: OgData;
  title: string;
  description: string;
  alt: string;
  /** the picture's address (path), with its version */
  image: string;
}

const PRIVATE: OgResult = { data: { kind: "private" }, title: "Private on Klique", description: "Ask a member for an invite.", alt: "Private on Klique", image: "/og/v2/private" };
export const HOME_OG: OgResult = { data: { kind: "home" }, title: "Klique", description: "Find your klique: communities, chats and events near you.", alt: "Klique, find your klique", image: "/og/v2/home" };
export const privateOg = () => PRIVATE;

const ver = (d: OgData) => createHash("sha1").update(JSON.stringify(d)).digest("base64url").slice(0, 10);
const withImage = (r: Omit<OgResult, "image">, kind: string, key: string): OgResult => ({ ...r, image: `/og/v2/${kind}/${encodeURIComponent(key)}/${ver(r.data)}` });
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

type C = Pick<ICommunity, "_id" | "slug" | "name" | "coverImage" | "privacy" | "adult" | "explicit" | "memberCount" | "memberCountHidden" | "description" | "shop" | "qrCode">;
const PUBLIC_FIELDS = "slug name coverImage privacy adult explicit memberCount memberCountHidden description shop qrCode";
/** its member count for a link preview: null while its owner hides it (Dec 2026; the picture's version changes with it) */
const membersOf = (c: Pick<ICommunity, "memberCount" | "memberCountHidden">) => (c.memberCountHidden ? null : (c.memberCount ?? 0));
/** a community anyone may see: public and not 18+ */
const isOpen = (c: Pick<ICommunity, "privacy" | "adult"> | null): c is C => !!c && c.privacy === "public" && !c.adult;
/** an 18+ community's picture never goes on a preview */
const pictureOf = (c: Pick<ICommunity, "coverImage" | "explicit" | "adult">) => (c.adult || c.explicit ? null : (c.coverImage ?? null));

export async function postOg(id: string): Promise<OgResult> {
  if (!Types.ObjectId.isValid(id)) return PRIVATE;
  await connectDb();
  const p = await FeedPost.findOne({ _id: id, hiddenAt: null }).select("communityId caption title media explicit spoiler").lean<Pick<IFeedPost, "communityId" | "caption" | "title" | "media" | "explicit" | "spoiler">>();
  if (!p || p.explicit) return PRIVATE;
  const c = await Community.findById(p.communityId).select(PUBLIC_FIELDS).lean<C>();
  if (!isOpen(c)) return PRIVATE;
  const first = p.media?.[0];
  const video = first?.kind === "video";
  const cover = p.spoiler || !first ? null : video ? (first.poster ?? null) : first.url;
  const text = oneLine(p.title || p.caption || "");
  return withImage(
    {
      data: { kind: "post", community: { name: c.name, picture: pictureOf(c) }, cover, video, photos: p.media?.length ?? 0 },
      title: c.name,
      description: clip(text, 200) || (video ? "Watch on Klique" : "See it on Klique"),
      alt: video ? `Video from ${c.name}` : `Post from ${c.name}`,
    },
    "post",
    id,
  );
}

export async function communityOg(slug: string): Promise<OgResult> {
  await connectDb();
  const c = await Community.findOne({ slug: slug.toLowerCase() }).select(PUBLIC_FIELDS).lean<C>();
  if (!isOpen(c)) return PRIVATE;
  return withImage(
    {
      data: { kind: "community", name: c.name, picture: pictureOf(c), cover: pictureOf(c), members: membersOf(c) },
      title: c.name,
      description: clip(oneLine(c.description ?? ""), 200) || (membersOf(c) === null ? "Join on Klique." : `${(c.memberCount ?? 0).toLocaleString("en-US")} members. Join on Klique.`),
      alt: `${c.name} on Klique`,
    },
    "community",
    c.slug,
  );
}

/** an invite (a link's code, or a private community's QR key): its community's name, picture and members only */
function inviteResult(c: C, key: string, kind: "invite" | "qr"): OgResult {
  return withImage(
    { data: { kind: "invite", name: c.name, picture: pictureOf(c), members: membersOf(c) }, title: `Join ${c.name} on Klique`, description: "You're invited to join a private community on Klique.", alt: `Invite to ${c.name}, a private community` },
    kind,
    key,
  );
}

export async function inviteOg(code: string): Promise<OgResult> {
  if (!code || code.length > 64) return PRIVATE;
  await connectDb();
  const loaded = await loadInvite(code).catch(() => null);
  if (!loaded || !inviteActive(loaded.invite).active) return PRIVATE;
  const { community, sub } = loaded.space;
  // a group inside a community, or 18+: the plain card
  if (sub || community.adult) return PRIVATE;
  if (community.privacy === "public") return communityOg(community.slug);
  return inviteResult(community as unknown as C, code, "invite");
}

/** a community's QR link (/c/<slug>, a private one's with ?k=<key>): the same answer for a wrong key and no community */
export async function qrOg(slug: string, key: string | null): Promise<OgResult> {
  await connectDb();
  const c = await Community.findOne({ slug: slug.toLowerCase() }).select(PUBLIC_FIELDS).lean<C>();
  if (!c || c.adult) return PRIVATE;
  if (c.privacy === "public") return communityOg(c.slug);
  if (!key || !c.qrCode || key !== c.qrCode) return PRIVATE;
  return inviteResult(c, `${c.slug}~${key}`, "qr");
}

export async function eventOg(id: string): Promise<OgResult> {
  await connectDb();
  try {
    const e = await getEvent(null, id);
    const at = new Date(e.startsAt);
    const part = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { ...o, timeZone: e.timeZone || "Africa/Lagos" }).format(at);
    const where = e.online ? "Online" : [e.venue, placeLabel(e)].filter(Boolean).join(", ");
    return withImage(
      {
        data: { kind: "event", title: clip(e.title, 70), weekday: part({ weekday: "long" }), day: part({ day: "numeric" }), month: part({ month: "long" }), where: clip(where, 60), cover: e.coverImage ?? null },
        title: e.title,
        description: `${formatDateShort(e.startsAt, e.timeZone)} · ${where}`,
        alt: `${e.title}, ${part({ day: "numeric", month: "long" })}`,
      },
      "event",
      id,
    );
  } catch {
    return PRIVATE;
  }
}

const lookOf = (c: C) => {
  const on = (c.shop as { look?: { on?: Record<string, string | null> } } | undefined)?.look?.on;
  if (!on) return null;
  const out = Object.fromEntries(Object.entries(on).filter(([, v]) => !!v)) as Partial<Record<"front" | "back" | "cards" | "tags" | "btn", string>>;
  return Object.keys(out).length ? out : null;
};

export async function shopOg(slug: string): Promise<OgResult> {
  await connectDb();
  // the looks made in Admin → Shop, so the picture draws them
  await shopSetting();
  const c = await Community.findOne({ slug: slug.toLowerCase() }).select(PUBLIC_FIELDS).lean<C>();
  if (!isOpen(c) || !c.shop?.on) return PRIVATE;
  const name = c.shop.name || "Shop";
  return withImage({ data: { kind: "shop", shop: name, look: lookOf(c), picture: pictureOf(c) }, title: `${name} · ${c.name}`, description: `${c.name}'s shop on Klique.`, alt: `${name}, a shop on Klique` }, "shop", c.slug);
}

export async function productOg(id: string): Promise<OgResult> {
  if (!Types.ObjectId.isValid(id)) return PRIVATE;
  await connectDb();
  // the looks made in Admin → Shop, so the picture draws them
  await shopSetting();
  const x = await ShopItem.findOne({ _id: id, hidden: false, removedAt: null, storageHidden: { $ne: true } }).lean<IShopItem>();
  if (!x) return PRIVATE;
  const c = await Community.findById(x.communityId).select(PUBLIC_FIELDS).lean<C>();
  if (!isOpen(c) || !c.shop?.on) return PRIVATE;
  const shown = { price: x.price, salePrice: x.salePrice, saleEndsAt: x.saleEndsAt ? x.saleEndsAt.toISOString() : null };
  const digital = x.kind === "digital";
  const fmt = (n: number) => (digital ? (n ? `${Math.ceil(n / 10).toLocaleString("en-NG")} Hype` : "Free") : money(n, x.currency));
  const sale = onSale(shown);
  const price = fmt(priceNow(shown));
  const shop = c.shop.name || "Shop";
  return withImage(
    {
      data: { kind: "product", shop, look: lookOf(c), name: clip(x.name, 60), price, was: sale ? fmt(x.price) : null, pct: sale ? discountPct(x.price, x.salePrice ?? x.price) : null, photo: x.images?.[0] ?? x.imageUrl ?? null, soldOut: !!x.soldOut },
      title: `${x.name}, ${price}`,
      description: `${shop} · ${c.name}'s shop on Klique.`,
      alt: `${x.name}, ${price}`,
    },
    "product",
    id,
  );
}

export async function profileOg(handle: string): Promise<OgResult> {
  await connectDb();
  try {
    // a suspended account: nothing about it
    const u = await User.findOne({ handle: handle.toLowerCase() }).select("suspendedAt").lean<{ suspendedAt?: Date | null }>();
    if (!u || u.suspendedAt) return PRIVATE;
    const v = await getProfile(null, handle);
    if (!v.visible) return PRIVATE;
    const p = v.profile;
    return withImage({ data: { kind: "profile", name: p.displayName, handle: p.handle, avatar: p.avatarUrl ?? null }, title: `${p.displayName} (@${p.handle}) on Klique`, description: p.bio ? clip(oneLine(p.bio), 200) : `@${p.handle} on Klique.`, alt: `${p.displayName} on Klique` }, "profile", p.handle);
  } catch {
    return PRIVATE;
  }
}

/** a picture's route: the same check again, as a signed-out visitor, whatever address was asked for */
export async function ogForRoute(kind: string, key: string): Promise<OgResult> {
  switch (kind) {
    case "post":
      return postOg(key);
    case "community":
      return communityOg(key);
    case "invite":
      return inviteOg(key);
    case "qr": {
      const [slug, k] = key.split("~");
      return qrOg(slug ?? "", k ?? null);
    }
    case "event":
      return eventOg(key);
    case "shop":
      return shopOg(key);
    case "product":
      return productOg(key);
    case "profile":
      return profileOg(key);
    case "home":
      return HOME_OG;
    default:
      return PRIVATE;
  }
}
