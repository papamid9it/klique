import type { Metadata } from "next";
import { SHARE_IMAGE } from "./share-image";

type Share = { title: string; description: string } | null;

/** Title, description and share picture for a page whose picture comes from an /og/… route. */
function withImage(s: Share, image: string, alt: string): Metadata {
  if (!s) return {};
  const images = [{ url: image, width: SHARE_IMAGE.width, height: SHARE_IMAGE.height, type: SHARE_IMAGE.type, alt }];
  return {
    title: s.title,
    description: s.description,
    openGraph: { title: s.title, description: s.description, images },
    twitter: { card: "summary_large_image", title: s.title, description: s.description, images },
  };
}

// a klique: a link people share (WhatsApp shows its card), but not for search engines: small meetups, gone in days
export const crewMetadata = (id: string, s: Share): Metadata => ({ ...withImage(s, `/og/klique/${id}`, "A klique on klique."), robots: { index: false, follow: false } });
export const topicMetadata = (slug: string, id: string, s: Share) => withImage(s, `/og/topic/${slug}/${id}`, "A topic on klique.");
export const communityMetadata = (slug: string, s: Share) => withImage(s, `/og/community/${slug}`, "A community on klique.");
export const postMetadata = (id: string, s: Share) => withImage(s, `/og/post/${id}`, "A post on klique.");
// a working link, but not one for search engines
export const inviteMetadata = (code: string, s: Share): Metadata => ({ ...withImage(s, `/og/invite/${code}`, "An invite on klique."), robots: { index: false } });

/**
 * A page's link preview (Dec 2026, server/services/og.service): its title and words, and its 1200×630 JPEG picture
 * whose address changes when what it shows changes. Private things get the plain "Private on Klique" one.
 */
export function ogMetadata(r: { title: string; description: string; alt: string; image: string }, opts: { type?: "website" | "profile" | "article"; noindex?: boolean } = {}): Metadata {
  const images = [{ url: r.image, width: 1200, height: 630, type: "image/jpeg", alt: r.alt }];
  return {
    title: r.title,
    description: r.description,
    openGraph: { type: opts.type ?? "website", title: r.title, description: r.description, images },
    twitter: { card: "summary_large_image", title: r.title, description: r.description, images },
    ...(opts.noindex ? { robots: { index: false, follow: false } } : {}),
  };
}
