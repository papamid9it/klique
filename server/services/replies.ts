import { albumWord, chatFileInfo, isChatFile, isChatVideo, isChatVoice } from "@/lib/media-size";
import type { Types } from "mongoose";
import { cardPreview, type MessageCard } from "@/lib/cards";
import { stickerOf } from "@/lib/reactions";
import { stripFormat } from "@/lib/textFormat";
import { clipKeepingEmoji } from "@/lib/emoji-tokens";
import type { ReplyRefDTO } from "@/lib/types";
import { previewWithPost } from "@/lib/post-link";

type Row = { _id: Types.ObjectId; body: string; sticker?: string | null; stickerUrl?: string | null; images?: string[]; pollId?: Types.ObjectId | null; deletedAt?: Date | null; cards?: MessageCard[] | null };

/** The one-line preview shown above a reply. */
function snippetOf(r: Row): string {
  if (r.deletedAt) return "Message deleted";
  // a shared Klique post quotes as "Shared a post", never its long link
  const text = stripFormat(previewWithPost(r.body)).replace(/\s+/g, " ").trim();
  if (text) return clipKeepingEmoji(text, 120);
  if (r.cards?.length) return cardPreview(r.cards).slice(0, 120);
  if (r.sticker) return `${stickerOf(r.sticker)?.emoji ?? ""} Sticker`.trim();
  if (r.stickerUrl) return "Sticker";
  if (r.images?.length && isChatVoice(r.images[0])) return "Voice note";
  if (albumWord(r.images)) return albumWord(r.images)!;
  if (r.images?.length && isChatVideo(r.images[0])) return "Video";
  if (r.images?.length && isChatFile(r.images[0])) return chatFileInfo(r.images[0]).name.slice(0, 120);
  if (r.images?.length) return r.images.length > 1 ? `${r.images.length} photos` : "Photo";
  if (r.pollId) return "📊 Poll";
  return "Message";
}

export function toReplyRef(r: Row, authorName: string): ReplyRefDTO {
  return { id: String(r._id), authorName, snippet: snippetOf(r), deleted: !!r.deletedAt };
}

/** "Photo", "Video" or the file's name: a message with media and no words, in lists and search. */
export const mediaWord = (images?: string[] | null) => (!images?.length ? "" : isChatVoice(images[0]) ? "Voice note" : albumWord(images) ? albumWord(images)! : isChatVideo(images[0]) ? "Video" : isChatFile(images[0]) ? chatFileInfo(images[0]).name : images.length > 1 ? `${images.length} photos` : "Photo");

/** What a chat list shows for a message that has no text (inbox preview). */
export function previewOf(r: { body: string; sticker?: string | null; stickerUrl?: string | null; images?: string[]; cards?: MessageCard[] | null }): string {
  // a custom emoji is never cut in half: the lists show it as a picture
  // a shared Klique post: "Shared a post" (with any words typed with it), never its long link
  if (r.body.trim()) return clipKeepingEmoji(stripFormat(previewWithPost(r.body)), 140);
  if (r.cards?.length) return cardPreview(r.cards).slice(0, 140);
  if (r.sticker) return `${stickerOf(r.sticker)?.emoji ?? ""} Sticker`.trim();
  if (r.stickerUrl) return "🖼️ Sticker";
  if (r.images?.length && isChatVoice(r.images[0])) return "🎤 Voice note";
  // an album (several photos and videos in one message): one line for all of them
  if (albumWord(r.images)) return `${r.images!.some((u) => isChatVideo(u)) ? "🎥" : "📷"} ${albumWord(r.images)}`;
  if (r.images?.length && isChatVideo(r.images[0])) return "🎥 Video";
  if (r.images?.length && isChatFile(r.images[0])) return `📎 ${chatFileInfo(r.images[0]).name}`.slice(0, 140);
  return r.images && r.images.length > 1 ? `📷 ${r.images.length} photos` : "📷 Photo";
}
