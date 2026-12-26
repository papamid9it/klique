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
