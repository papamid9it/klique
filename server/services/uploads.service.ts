import "server-only";
import { AD_VIDEO_MAX_MB, AD_VIDEO_MAX_SECONDS, AD_VIDEO_MIN_SECONDS } from "@/lib/ads";
import { CHAT_FILE_TYPES, VOICE_BYTES_PER_SECOND, VOICE_TYPES } from "@/lib/uploads";
import { randomBytes } from "node:crypto";
import { r2Config, type UploadKind } from "../env";
import { ApiError } from "../http/errors";
import { rateLimitShared } from "../http/rate-limit";
import type { IUser } from "../models/User";
import { isSiteAdmin } from "../policies/hosting";
import type { UploadSignatureDTO, UploadStatusDTO } from "@/lib/types";
import { UPLOAD_SPECS, VARIANT_SUFFIX, type UploadVariant } from "@/lib/uploads";
import { presignPut, publicUrlFor } from "./r2";
import { UploadLog } from "../models/UploadLog";

const sid = (v: unknown) => String(v);
const EXT: Record<string, string> = { ...CHAT_FILE_TYPES, ...VOICE_TYPES, "image/webp": "webp", "image/jpeg": "jpg", "image/gif": "gif", "image/png": "png", "application/json": "json", "video/mp4": "mp4", "video/webm": "webm" };

export function uploadStatus(): UploadStatusDTO {
  const on = !!r2Config();
  return { avatar: on, photo: on, video: on, effect: on };
}

/**
 * Short-lived permission to put one upload (its main file plus its small copy or still frame) straight into R2.
 * The device has already resized and compressed the files; this checks their declared types and sizes against
 * the rules for that kind and signs a link for each, locked to that type and exact size.
 * Works the same for the web app, a phone app or a desktop app.
 */
export async function signUpload(viewer: IUser, kind: UploadKind, files: { variant: UploadVariant; type: string; size: number }[], chat?: { chat?: true; ad?: true; seconds?: number }): Promise<UploadSignatureDTO> {
  const cfg = r2Config();
  if (!cfg) throw new ApiError(503, `${UPLOAD_SPECS[kind].label} uploads aren't set up yet.`, { code: "uploads_not_configured" });
  if (kind === "effect" && !isSiteAdmin(viewer)) throw new ApiError(403, "Only the Klique team uploads profile effects.");
  // effect files go through the server, which checks (and minifies) them: see /api/admin/effect-files
  if (kind === "effect") throw new ApiError(422, "Upload profile effects in Admin → Profile effects.", { code: "invalid_file" });
  await rateLimitShared(`upload:${sid(viewer._id)}`, 40, 10 * 60_000);

  const spec = UPLOAD_SPECS[kind];
  if (!files.some((f) => f.variant === "main")) throw new ApiError(422, "Nothing to upload.");
  // a chat video: as long and as big as the sender's plan allows (Free 3 min / 200 MB, Lite 20 / 1 GB, Pro 60 / 2 GB by default)
  let chatCap: number | null = null;
  // a file goes only in a chat, up to the sender's plan's size (Free 25 MB, Lite 500 MB, Pro 2 GB by default)
  if (kind === "file") {
    if (!chat?.chat) throw new ApiError(422, "Files go in chats.", { code: "invalid_file" });
    const { getPlanConfig, planOf } = await import("./subscriptions.service");
    const cfg = await getPlanConfig();
    const plan = planOf(viewer);
    const mb = cfg.chatFileMB[plan];
    chatCap = mb * 1024 * 1024;
    const main = files.find((f) => f.variant === "main");
    const nudge = plan === "pro" ? "" : ` Lite gets ${cfg.chatFileMB.lite >= 1000 ? `${cfg.chatFileMB.lite / 1000} GB` : `${cfg.chatFileMB.lite} MB`}, Pro ${cfg.chatFileMB.pro >= 1000 ? `${cfg.chatFileMB.pro / 1000} GB` : `${cfg.chatFileMB.pro} MB`}.`;
    if (main && main.size > chatCap) throw new ApiError(413, `Files in chats can be up to ${mb >= 1000 ? `${mb / 1000} GB` : `${mb} MB`} on your plan.${nudge}`, { code: "plan_limit" });
  }
  // a voice note goes only in a chat, as long as the sender's plan allows (Free 5 min, Lite and Pro 15 by default),
  // and no heavier than that length could be (VOICE_BYTES_PER_SECOND): the length is checked again from the file's size
  if (kind === "voice") {
    if (!chat?.chat) throw new ApiError(422, "Voice notes go in chats.", { code: "invalid_file" });
    const { getPlanConfig, planOf } = await import("./subscriptions.service");
    const cfg = await getPlanConfig();
    const plan = planOf(viewer);
    const mins = cfg.voiceMinutes[plan];
    const seconds = chat.seconds ?? 0;
    const nudge = plan === "pro" ? "" : ` Pro gets ${cfg.voiceMinutes.pro} min.`;
    if (!seconds || seconds < 0.5) throw new ApiError(422, "That voice note is too short.", { code: "too_short" });
    if (seconds > mins * 60 + 2) throw new ApiError(413, `Voice notes can be up to ${mins} min on your plan.${nudge}`, { code: "plan_limit" });
    chatCap = Math.ceil((Math.min(seconds, mins * 60) + 2) * VOICE_BYTES_PER_SECOND) + 64 * 1024;
    const main = files.find((f) => f.variant === "main");
    if (main && main.size > chatCap) throw new ApiError(413, "That voice note is bigger than it should be for its length. Try again.", { code: "too_large" });
  }
  // a video ad: 3 seconds to a minute, up to 100 MB (lib/ads), whatever the plan
  if (chat?.ad) {
    if (kind !== "video") throw new ApiError(422, "That upload isn't allowed.", { code: "invalid_file" });
    if (chat.seconds !== undefined && chat.seconds > AD_VIDEO_MAX_SECONDS + 1) throw new ApiError(413, `Video ads can be up to ${AD_VIDEO_MAX_SECONDS} seconds. Trim it and try again.`, { code: "too_long" });
    if (chat.seconds !== undefined && chat.seconds < AD_VIDEO_MIN_SECONDS) throw new ApiError(422, `Video ads need at least ${AD_VIDEO_MIN_SECONDS} seconds.`, { code: "too_short" });
    chatCap = AD_VIDEO_MAX_MB * 1024 * 1024;
    const main = files.find((f) => f.variant === "main");
    if (main && main.size > chatCap) throw new ApiError(413, `Video ads can be up to ${AD_VIDEO_MAX_MB} MB. Try a shorter one.`, { code: "too_large" });
  }
  if (chat?.chat && kind === "video") {
    const { getPlanConfig, planOf } = await import("./subscriptions.service");
    const cfg = await getPlanConfig();
    const plan = planOf(viewer);
    const mins = cfg.chatVideoMinutes[plan];
    chatCap = cfg.chatVideoMB[plan] * 1024 * 1024;
    const nudge = plan === "pro" ? "" : ` Lite gets ${cfg.chatVideoMinutes.lite} min, Pro ${cfg.chatVideoMinutes.pro} min.`;
    if (chat.seconds && chat.seconds > mins * 60 + 5) throw new ApiError(413, `Videos in chats can be up to ${mins} min on ${plan === "free" ? "Free" : plan === "lite" ? "Lite" : "Pro"}.${nudge}`, { code: "plan_limit" });
    const main = files.find((f) => f.variant === "main");
    if (main && main.size > chatCap) throw new ApiError(413, `Videos in chats can be up to ${cfg.chatVideoMB[plan] >= 1000 ? `${cfg.chatVideoMB[plan] / 1000} GB` : `${cfg.chatVideoMB[plan]} MB`} on your plan.${nudge}`, { code: "plan_limit" });
  }
  const seen = new Set<string>();
  for (const f of files) {
    const rule = spec.variants[f.variant];
    if (!rule || seen.has(f.variant)) throw new ApiError(422, "That upload isn't allowed.", { code: "invalid_file" });
    seen.add(f.variant);
    if (!rule.types.includes(f.type)) throw new ApiError(422, "That file type isn't allowed.", { code: "invalid_file" });
    const max = chatCap && f.variant === "main" ? chatCap : rule.maxBytes;
    if (!Number.isInteger(f.size) || f.size <= 0 || f.size > max) {
      throw new ApiError(413, `That ${spec.resource} is still over ${Math.round(max / 1024 / 1024)} MB after compressing. Try a shorter or smaller one.`, { code: "too_large" });
    }
  }

  const month = new Date().toISOString().slice(0, 7);
  const base = `klique/${spec.folder}/${month}/${randomBytes(12).toString("base64url")}`;
  const keys = files.map((f) => `${base}${VARIANT_SUFFIX[f.variant]}.${EXT[f.type]}`);
  // noted, so the nightly sweep can clear it if it's never used (a form cancelled after picking a picture)
  await UploadLog.create({ _id: base, keys, userId: String(viewer._id) }).catch((err: unknown) => console.warn("[uploads] couldn't note upload:", (err as Error)?.message));
  const items = await Promise.all(
    files.map(async (f) => {
      const key = `${base}${VARIANT_SUFFIX[f.variant]}.${EXT[f.type]}`;
      const put = await presignPut(key, f.type, f.size);
      return { variant: f.variant, uploadUrl: put.url, headers: put.headers, url: publicUrlFor(cfg, key) };
    }),
  );
  return { kind, resource: spec.resource, items };
}

/**
 * A file picked and then dropped before it was sent (removed from the message box, or the chat left with it unsent):
 * deleted now rather than at the nightly sweep. Only by the person who uploaded it, only within a day, only its own
 * exact keys, and never one a message already uses.
 */
export async function discardUpload(viewer: IUser, url: string): Promise<{ discarded: boolean }> {
  const { parseUpload } = await import("./media.service");
  const parsed = parseUpload(url);
  if (!parsed) return { discarded: false };
  const log = await UploadLog.findOne({ _id: parsed.base, userId: String(viewer._id), createdAt: { $gte: new Date(Date.now() - 24 * 60 * 60 * 1000) } }).lean();
  if (!log) return { discarded: false };
  const { ChannelMessage } = await import("../models/Channel");
  const { Message } = await import("../models/Message");
  const { CrewMessage } = await import("../models/Crew");
  const like = new RegExp(parsed.base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const used = await Promise.all([ChannelMessage.exists({ images: like }), Message.exists({ images: like }), CrewMessage.exists({ images: like })]);
  if (used.some(Boolean)) return { discarded: false };
  const { deleteObject } = await import("./r2");
  await Promise.all(log.keys.map((k) => deleteObject(k).catch(() => undefined)));
  await UploadLog.deleteOne({ _id: log._id });
  return { discarded: true };
}
