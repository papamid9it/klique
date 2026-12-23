import ApiClient from "@/app/ApiCore";
import { AD_VIDEO_MAX_MB, AD_VIDEO_MAX_SECONDS } from "@/lib/ads";
import { ApiRequestError } from "@/app/ApiCore";
import { compressImage, compressVideo, CompressError, type Compressed, type VideoLimits } from "@/lib/media-compress";
import { chatFileType, checkFile, type UploadKind } from "@/lib/uploads";
import { chatFileUrl, voiceUrl } from "@/lib/media-size";
import type { Envelope, UploadedFileDTO, UploadSignatureDTO, UploadStatusDTO } from "@/lib/types";

const api = new ApiClient();

export interface UploadOptions {
  /** 0 → 1 across compressing and uploading */
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
  /** a video for a chat: the sender's plan's length and size (the server checks them again) */
  chat?: VideoLimits;
  /** a video ad (Dec 2026): 3 seconds to a minute, up to 100 MB (lib/ads), whatever the plan */
  ad?: boolean;
  /** an avatar this many pixels square instead of the usual 1024 (bot and webhook pictures: 256, Dec 2026) */
  avatarPx?: number;
}

/** The file shape this service needs. A web `File`, or `{ uri, name, size, type }` wrapped for React Native / Electron. */
export type UploadableFile = Blob & { name: string };

function put(url: string, headers: Record<string, string>, blob: Blob, onBytes: (loaded: number) => void, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => onBytes(e.loaded);
    xhr.onerror = () => reject(new ApiRequestError(0, "Couldn't reach the upload service. Check your connection.", "network"));
    xhr.onabort = () => reject(new ApiRequestError(0, "Upload cancelled.", "aborted"));
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new ApiRequestError(xhr.status, "The upload failed. Please try again.", "upload_failed")));
    signal?.addEventListener("abort", () => xhr.abort());
    xhr.send(blob);
  });
}

/**
 * Pictures and videos. The device resizes and compresses the file first, the server signs one link per file,
 * and the files go straight to Cloudflare R2. The returned URL is what gets saved on a profile, topic,
 * community or message. Same flow on web and desktop (Electron); a phone app does its own compression.
 */
export const UploadService = {
  /** which kinds this server can take right now (an unconfigured kind falls back to pasting a link) */
  status: () => api.get<Envelope<UploadStatusDTO>>("/api/uploads/status"),
  sign: (kind: UploadKind, files: { variant: "main" | "sm" | "poster"; type: string; size: number }[], chat?: { seconds?: number | null; purpose?: "chat" | "ad" }) => api.post<Envelope<UploadSignatureDTO>>("/api/uploads/sign", { kind, files, ...(chat ? { purpose: chat.purpose ?? "chat", ...(chat.seconds ? { seconds: Math.round(chat.seconds) } : {}) } : {}) }),

  /**
   * A file for a chat (Dec 2026): sent as it is (no compressing), up to the sender's plan's size (the server checks).
   * Returns the link with its name and size after "#" (lib/media-size chatFileUrl).
   */
  async uploadChatFile(file: File, opts: UploadOptions = {}): Promise<string> {
    const type = chatFileType(file.name, file.type);
    if (!type) throw new ApiRequestError(400, "That kind of file can't be sent. Documents, sheets, slides, zips and audio can.", "invalid_file");
    const sig = (await UploadService.sign("file", [{ variant: "main", type, size: file.size }], {})).data;
    const item = sig.items[0];
    const blob = file.type === type ? file : new Blob([file], { type });
    await put(item.uploadUrl, item.headers, blob, (n) => opts.onProgress?.(n / file.size), opts.signal);
    opts.onProgress?.(1);
    return chatFileUrl(item.url, file.name, file.size);
  },

  /**
   * A voice note (Dec 2026): sent as recorded, as long as the sender's plan allows (the server checks the length and
   * that the size fits it). Returns the link with its length and waveform after "#" (lib/media-size voiceUrl).
   */
  async uploadVoice(blob: Blob, seconds: number, levels: number[], opts: UploadOptions = {}): Promise<string> {
    const type = (blob.type || "audio/webm").split(";")[0].trim();
    const sig = (await UploadService.sign("voice", [{ variant: "main", type, size: blob.size }], { seconds: Math.max(1, Math.round(seconds)) })).data;
    const item = sig.items[0];
    await put(item.uploadUrl, item.headers, blob.type === type ? blob : new Blob([blob], { type }), (n) => opts.onProgress?.(n / blob.size), opts.signal);
    return voiceUrl(item.url, seconds, levels);
  },

  async upload(kind: UploadKind, file: UploadableFile, opts: UploadOptions = {}): Promise<UploadedFileDTO> {
    // a chat video's size is held to the sender's plan instead (checked by the caller and when compressed)
    const limits: VideoLimits | undefined = opts.chat ?? (opts.ad ? { maxSeconds: AD_VIDEO_MAX_SECONDS, maxBytes: AD_VIDEO_MAX_MB * 1024 * 1024, tooLong: `Video ads can be up to ${AD_VIDEO_MAX_SECONDS} seconds. Trim it and try again.`, tooBig: `Video ads can be up to ${AD_VIDEO_MAX_MB} MB. Try a shorter one.` } : undefined);
    const problem = limits && kind === "video" ? (file.type.startsWith("video/") ? null : "That isn't a video.") : checkFile(kind, file);
    if (problem) throw new ApiRequestError(400, problem, "invalid_file");
    // profile effects go through the server, which checks them (EffectService.uploadFile)
    if (kind === "effect") throw new ApiRequestError(400, "Upload profile effects in Admin → Profile effects.", "invalid_file");

    // 1. shrink on the device (videos take a while, so they get most of the progress bar)
    const share = kind === "video" ? 0.7 : 0.15;
    let done: Compressed;
    try {
      opts.onProgress?.(0.02);
      done = kind === "video" ? await compressVideo(file, (p) => opts.onProgress?.(p * share), limits) : await compressImage(kind, file, opts.avatarPx);
    } catch (e) {
      if (e instanceof CompressError) throw new ApiRequestError(400, e.message, "invalid_file");
      throw new ApiRequestError(400, kind === "video" ? "Couldn't compress that video. Try a different file." : "Couldn't process that picture. Try a different file.", "invalid_file");
    }
    if (opts.signal?.aborted) throw new ApiRequestError(0, "Upload cancelled.", "aborted");
    opts.onProgress?.(share);

    // 2. one signed link per file, locked to its type and size
    const sig = (await UploadService.sign(kind, done.files.map((f) => ({ variant: f.variant, type: f.blob.type, size: f.blob.size })), limits && kind === "video" ? { seconds: done.duration, purpose: opts.ad ? "ad" : "chat" } : undefined)).data;

    // 3. upload them all, with one progress bar across the bytes
    const total = done.files.reduce((n, f) => n + f.blob.size, 0);
    const sent = new Map<string, number>();
    const report = () => opts.onProgress?.(share + (1 - share) * ([...sent.values()].reduce((a, b) => a + b, 0) / total));
    await Promise.all(
      done.files.map((f) => {
        const item = sig.items.find((i) => i.variant === f.variant)!;
        return put(item.uploadUrl, item.headers, f.blob, (n) => (sent.set(f.variant, n), report()), opts.signal);
      }),
    );
    opts.onProgress?.(1);

    const url = (v: "main" | "sm" | "poster") => sig.items.find((i) => i.variant === v)?.url ?? null;
    return { url: url("main")!, width: done.width, height: done.height, duration: done.duration, poster: url("poster") };
  },
};
