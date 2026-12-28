import "server-only";
import { after } from "next/server";
import { previewLinks } from "@/lib/embed-links";
import type { LinkPreviewDTO } from "@/lib/types";
import { previewFor } from "./unfurl.service";

/**
 * Link previews for a text (Dec 2026, the same as chat's): the links by the one rule (bare domains too, as https://),
 * fetched after the text is saved so nothing waits on them, each saved with the text. A link that can't be fetched
 * gets no card (it stays a plain link); Klique post links are drawn from the post itself and never fetched.
 * `save` writes them (only while the text is still the same) and says whether it did, then `done` tells the pages.
 */
export function previewsLater(body: string, save: (found: LinkPreviewDTO[]) => Promise<boolean>, done: () => void) {
  const links = previewLinks(body);
  if (!links.length) return;
  after(async () => {
    const found = (await Promise.all(links.map((u) => previewFor(u).then((p) => (p ? { ...p, url: u } : null), () => null)))).filter((p): p is LinkPreviewDTO => !!p);
    if (await save(found).catch(() => false)) done();
  });
}

/** while a text's previews are on their way, and what an edit does to them */
export const pendingFor = (body: string) => (previewLinks(body).length ? { embedsPending: true } : {});
export const relinked = (before: string, next: string) => previewLinks(before).join(" ") !== previewLinks(next).join(" ");

/**
 * Previews of our own pages, kept honest (Dec 2026): a link to a Klique event or board post saved its picture and title
 * when it was sent, so once the event or post was deleted the chat still showed them. Read back, those cards now say
 * the thing was deleted, with no picture (the link opens the site's "not found"). Klique posts never get a saved
 * preview (the chat draws them live, shared-post.service). One look-up per kind for a whole page of messages.
 */
const OWN_HOST = /^https?:\/\/(www\.)?getklique\.app/i;
const eventIdOf = (url: string) => (OWN_HOST.test(url) ? url.match(/\/events\/([a-f0-9]{24})(?:[/?#]|$)/i)?.[1] ?? null : null);
const topicIdOf = (url: string) => (OWN_HOST.test(url) ? url.match(/[?&]t=([a-f0-9]{24})(?:&|#|$)/i)?.[1] ?? null : null);

export async function liveOwnEmbeds<T extends { embeds?: LinkPreviewDTO[] }>(rows: T[]): Promise<T[]> {
  const all = rows.flatMap((r) => r.embeds ?? []);
  const events = [...new Set(all.map((e) => eventIdOf(e.url)).filter((x): x is string => !!x))];
  const topics = [...new Set(all.map((e) => topicIdOf(e.url)).filter((x): x is string => !!x))];
  if (!events.length && !topics.length) return rows;
  const [{ Event }, { Topic }] = await Promise.all([import("../models/Event"), import("../models/Topic")]);
  const [liveEvents, liveTopics] = await Promise.all([
    events.length ? Event.find({ _id: { $in: events } }).select("_id").lean<{ _id: unknown }[]>() : Promise.resolve([]),
    topics.length ? Topic.find({ _id: { $in: topics } }).select("_id").lean<{ _id: unknown }[]>() : Promise.resolve([]),
  ]);
  const alive = new Set([...liveEvents, ...liveTopics].map((x) => String(x._id)));
  const gone = (e: LinkPreviewDTO): LinkPreviewDTO | null => {
    const ev = eventIdOf(e.url);
    if (ev && !alive.has(ev)) return { ...e, title: "This event was deleted", description: "", image: null, imageWidth: null, imageHeight: null, videoUrl: null };
    const tp = topicIdOf(e.url);
    if (tp && !alive.has(tp)) return { ...e, title: "This post was deleted", description: "", image: null, imageWidth: null, imageHeight: null, videoUrl: null };
    return null;
  };
  return rows.map((r) => (r.embeds?.length ? { ...r, embeds: r.embeds.map((e) => gone(e) ?? e) } : r));
}
