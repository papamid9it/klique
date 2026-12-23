/**
 * What each kind of upload accepts. Shared by the server (signing) and every client (checking and compressing
 * before upload). Files are resized and compressed on the device, then go straight to Cloudflare R2.
 */
export type UploadKind = "avatar" | "photo" | "video" | "effect" | "emoji" | "file" | "voice";

/**
 * Files in chats (Dec 2026): documents, sheets, slides, archives and audio, by type and extension. Programs and
 * installers (exe, apk, msi, bat, sh, dmg…) are never on this list. How big one can be is the sender's plan.
 */
export const CHAT_FILE_TYPES: Record<string, string> = {
  "application/pdf": "pdf",
  "application/msword": "doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.ms-excel": "xls",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "application/vnd.ms-powerpoint": "ppt",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx",
  "application/vnd.oasis.opendocument.text": "odt",
  "application/vnd.oasis.opendocument.spreadsheet": "ods",
  "application/rtf": "rtf",
  "text/plain": "txt",
  "text/csv": "csv",
  "application/epub+zip": "epub",
  "application/zip": "zip",
  "application/x-zip-compressed": "zip",
  "application/x-rar-compressed": "rar",
  "application/vnd.rar": "rar",
  "application/x-7z-compressed": "7z",
  "audio/mpeg": "mp3",
  "audio/mp4": "m4a",
  "audio/x-m4a": "m4a",
  "audio/aac": "aac",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/ogg": "ogg",
};
/**
 * Voice notes in chats (Dec 2026): recorded on the device (AAC in .m4a on phones and Safari, Opus in .webm on other
 * browsers), about 32 kbps. How long one can be is the sender's plan (Admin → Plans); the server checks it when signing.
 */
export const VOICE_TYPES: Record<string, string> = { "audio/mp4": "m4a", "audio/webm": "webm", "audio/ogg": "ogg", "audio/aac": "aac" };
/** the most a voice note's file may weigh per second (256 kbps: eight times what the apps record; some browsers ignore the bitrate asked for) */
export const VOICE_BYTES_PER_SECOND = 32_000;
/** shorter than this, a recording is thrown away (a tap on the mic, not a message) */
export const VOICE_MIN_SECONDS = 1;

/** the extensions that may go, for pickers that give a name but no type */
export const CHAT_FILE_EXTS = [...new Set(Object.values(CHAT_FILE_TYPES))];
/** a file's type from its name, when the picker didn't say (null: not one we take) */
export const chatFileType = (name: string, given?: string | null): string | null => {
  if (given && CHAT_FILE_TYPES[given]) return given;
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  return Object.entries(CHAT_FILE_TYPES).find(([, e]) => e === ext)?.[0] ?? null;
};

/** The files one upload is made of: the picture or video itself, plus a small copy (photos) or a still frame (videos). */
export type UploadVariant = "main" | "sm" | "poster";

export interface UploadSpec {
  label: string;
  resource: "image" | "video" | "file";
  folder: string;
  /** what people may pick (checked before compressing) */
  formats: readonly string[];
  /** largest file someone may pick, before compression */
  maxPickBytes: number;
  /** what the device must produce, per variant: allowed types and the largest size after compression */
  variants: Partial<Record<UploadVariant, { types: readonly string[]; maxBytes: number }>>;
}

const MB = 1024 * 1024;
const STILL = ["image/webp", "image/jpeg"] as const;

export const UPLOAD_SPECS: Record<UploadKind, UploadSpec> = {
  avatar: {
    label: "Profile picture",
    resource: "image",
    folder: "avatars",
    formats: ["jpg", "jpeg", "png", "webp", "gif", "avif", "heic", "heif"],
    maxPickBytes: 25 * MB,
    variants: { main: { types: [...STILL, "image/gif"], maxBytes: 3 * MB } },
  },
  photo: {
    label: "Photo",
    resource: "image",
    folder: "photos",
    formats: ["jpg", "jpeg", "png", "webp", "gif", "avif", "heic", "heif"],
    maxPickBytes: 40 * MB,
    variants: { main: { types: [...STILL, "image/gif"], maxBytes: 8 * MB }, sm: { types: STILL, maxBytes: 1 * MB } },
  },
  video: {
    label: "Video",
    resource: "video",
    folder: "videos",
    formats: ["mp4", "mov", "webm", "m4v"],
    maxPickBytes: 500 * MB,
    variants: { main: { types: ["video/mp4", "video/webm"], maxBytes: 100 * MB }, poster: { types: STILL, maxBytes: 1 * MB } },
  },
  /** a file in a chat (Dec 2026): sent as it is, no compressing; its size is held to the sender's plan when it's signed */
  file: {
    label: "File",
    resource: "file",
    folder: "files",
    formats: Object.values(CHAT_FILE_TYPES),
    maxPickBytes: 5 * 1024 * MB,
    variants: { main: { types: Object.keys(CHAT_FILE_TYPES), maxBytes: 5 * 1024 * MB } },
  },
  /** a voice note in a chat (Dec 2026): sent as recorded; its length and size are held to the sender's plan when it's signed */
  voice: {
    label: "Voice note",
    resource: "file",
    folder: "voice",
    formats: Object.values(VOICE_TYPES),
    maxPickBytes: 60 * MB,
    variants: { main: { types: Object.keys(VOICE_TYPES), maxBytes: 60 * MB } },
  },
  /** a community's custom emoji: small, square-ish, transparent; GIFs stay animated (at most 256 KB) */
  emoji: {
    label: "Emoji",
    resource: "image",
    folder: "emoji",
    // Dec 2026, standard and light: still PNG, WebP or JPG under 1 MB, shrunk to fit 128×128 (never cropped) and sent
    // as WebP (PNG where the browser can't make WebP), at most 256 KB. Animated: a GIF of at most 256 KB, as it is, in
    // communities whose owner has Pro (the server checks the plan).
    formats: ["png", "webp", "jpg", "jpeg", "gif"],
    maxPickBytes: 1 * MB,
    variants: { main: { types: ["image/webp", "image/png", "image/gif"], maxBytes: 256 * 1024 } },
  },
  /** profile effects (site admins only): a Lottie, .json or .lottie. Uploaded through the server (/api/admin/effect-files), which checks it. */
  effect: {
    label: "Profile effect",
    resource: "file",
    folder: "effects",
    formats: ["json", "lottie"],
    maxPickBytes: 8 * MB,
    variants: { main: { types: ["application/json"], maxBytes: 8 * MB } },
  },
};

/** How big things get after compression. */
export const MEDIA_LIMITS = {
  avatarPx: 1024,
  photoPx: 1920,
  photoSmallPx: 640,
  videoLongEdgePx: 1280,
  videoMaxSeconds: 5 * 60,
  posterPx: 1280,
};

/** File-name endings for the variants, so every copy of an upload sits next to the original. */
export const VARIANT_SUFFIX: Record<UploadVariant, string> = { main: "", sm: "_sm", poster: "_poster" };

export const extOf = (name: string) => (name.split(".").pop() ?? "").toLowerCase();

/** null when the file is fine to pick, otherwise what to tell the person. */
export function checkFile(kind: UploadKind, file: { name: string; size: number }): string | null {
  const spec = UPLOAD_SPECS[kind];
  if (!spec.formats.includes(extOf(file.name))) return `Use ${spec.formats.slice(0, 4).join(", ").toUpperCase()}${spec.formats.length > 4 ? " or similar" : ""}.`;
  if (file.size > spec.maxPickBytes) return `That file is over ${Math.round(spec.maxPickBytes / MB)} MB.`;
  return null;
}
