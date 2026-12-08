import "server-only";
import { isChatVoice } from "@/lib/media-size";
import { badRequest, forbidden } from "../http/errors";
import { keyFromUrl } from "./r2";

/**
 * Voice notes in a message (Dec 2026): one on its own, one of our own uploads, and only where they're allowed (private
 * and group chats and kliques always; a community room when its owner switched them on). Nothing to check without one.
 */
export function assertVoiceNote(images: string[] | undefined, allowed: boolean): void {
  if (!images?.some((u) => isChatVoice(u))) return;
  if (!allowed) throw forbidden("Voice notes are off in this room.");
  if (images.length !== 1) throw badRequest("A voice note is sent on its own.");
  if (!keyFromUrl(images[0])) throw badRequest("Record the voice note here to send it.");
}
