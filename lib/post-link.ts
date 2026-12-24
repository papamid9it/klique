import { linkMatches } from "./automod";

/*
 * A Klique post shared in a chat (Dec 2026, the approved "Shared posts in chat" design): the message carries only the
 * post's link (getklique.app/p/<id>, also typed or pasted, also in old messages), and the chat draws the post's card in
 * its place, from what the server says *this* viewer may see. Nothing about the post is saved in the message. Pure:
 * used by the server, the website and the phone app.
 */

const OUR_HOSTS = new Set(["getklique.app", "www.getklique.app"]);
const POST_PATH = /^\/p\/([a-f0-9]{24})\/?$/i;

export interface PostLink {
  id: string;
  url: string;
  start: number;
  end: number;
}

/** every Klique post link in a message, in order (`hosts`: other addresses of our own site, like a local one) */
export function postLinksIn(body: string, hosts: string[] = []): PostLink[] {
  if (!body || !body.includes("/p/")) return [];
  const out: PostLink[] = [];
  for (const m of linkMatches(body)) {
    let u: URL;
    try {
      u = new URL(m.url);
    } catch {
      continue;
    }
    const host = u.hostname.toLowerCase();
    if (!OUR_HOSTS.has(host) && !hosts.includes(host)) continue;
    const id = u.pathname.match(POST_PATH)?.[1]?.toLowerCase();
    if (id) out.push({ id, url: m.url, start: m.start, end: m.end });
  }
  return out;
}

/** the first post link in a message: the one drawn as a card (the rest stay links) */
export const sharedPostIn = (body: string, hosts: string[] = []): PostLink | null => postLinksIn(body, hosts)[0] ?? null;

/** is this address one of our post links (its link preview isn't fetched or drawn: the card is) */
export const isPostUrl = (url: string, hosts: string[] = []) => postLinksIn(url, hosts).length > 0;

/** the words typed with the shared post, without its link ("" when the message is only the link) */
export function wordsWithPost(body: string, link: PostLink): string {
  return (body.slice(0, link.start) + body.slice(link.end)).replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** what a chat list, a reply quote or a notification says for a shared post */
export function sharedPostLabel(kind: "video" | "photo" | "text" | null | undefined): string {
  return kind === "video" ? "Shared a video" : kind === "photo" ? "Shared a photo" : "Shared a post";
}

/**
 * A message's text for the chat list, a reply quote and a push: "Shared a post" when it's just a post link (the
 * server doesn't look the post up for these, so it doesn't say video or photo), or the typed words with "· Shared a
 * post" when there are some.
 */
export function previewWithPost(body: string, hosts: string[] = []): string {
  const link = sharedPostIn(body, hosts);
  if (!link) return body;
  const words = wordsWithPost(body, link);
  return words ? `${words} · ${sharedPostLabel(null)}` : sharedPostLabel(null);
}
