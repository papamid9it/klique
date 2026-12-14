/**
 * A chat picture's size, kept on its link (`…photo.webp#s=1200x800`) when it's sent, so every chat can hold exactly
 * its space before it loads (like Discord): nothing moves when it arrives. The part after `#` never reaches the
 * server or storage (file clean-up ignores it). Pictures sent before this have no size: they get a fixed frame.
 */

/** The link with its size added (a size we don't know leaves it as it is). */
export function withSize(url: string, width?: number | null, height?: number | null): string {
  if (!width || !height || width < 1 || height < 1) return url;
  const [base, frag] = url.split("#");
  const rest = (frag ?? "").split("&").filter((p) => p && !p.startsWith("s="));
  return `${base}#${[...rest, `s=${Math.round(width)}x${Math.round(height)}`].join("&")}`;
}

/** Its size, if the link carries one. */
export function sizeOf(url: string): { width: number; height: number } | null {
  const m = /[#&]s=(\d{1,5})x(\d{1,5})(?:&|$)/.exec(url);
  if (!m) return null;
  const width = Number(m[1]);
  const height = Number(m[2]);
  return width > 0 && height > 0 ? { width, height } : null;
}

/** The address itself, without what's after `#`. */
export const plainUrl = (url: string) => url.split("#")[0];

/** Width over height a single chat picture may take: taller or wider ones are shown whole inside that frame. */
export const CHAT_TALLEST = 1 / 2;
export const CHAT_WIDEST = 2.4;
export const chatAspect = (url: string) => {
  const s = sizeOf(url);
  return s ? Math.min(CHAT_WIDEST, Math.max(CHAT_TALLEST, s.width / s.height)) : null;
};

/** Pictures in one chat message (like Discord: up to 10). */
export const CHAT_IMAGES_MAX = 10;

/**
 * How several pictures sit, like Discord's mosaic: how many go in each row, top to bottom. A row of one is wide (2:1),
 * the rest are squares. Three is its own shape (one big on the left, two stacked on the right), shown as [3] here.
 */
export function chatRows(n: number): number[] {
  switch (n) {
    case 2: return [2];
    case 3: return [3];
    case 4: return [2, 2];
    case 5: return [2, 3];
    case 6: return [3, 3];
    case 7: return [1, 3, 3];
    case 8: return [2, 3, 3];
    case 9: return [3, 3, 3];
    case 10: return [1, 3, 3, 3];
    default: return n > 0 ? [n] : [];
  }
}

/**
 * A video in a chat message (Dec 2026): it rides in the message's pictures, on its own, as one of our video uploads.
 * Its still (the poster) sits beside it in storage, named after it.
 */
export const isChatVideo = (url: string | null | undefined) => !!url && !isChatVoice(url) && (/\/videos\//.test(url) || /\.(mp4|mov|m4v|webm)(\?|#|$)/i.test(url));
/**
 * A message with several photos and videos (an album, Dec 2026): "3 photos", "2 videos" or "7 photos and videos"; null
 * for one item (its own word is used then).
 */
export function albumWord(images: readonly string[] | null | undefined): string | null {
  if (!images || images.length < 2) return null;
  const videos = images.filter((u) => isChatVideo(u)).length;
  return videos === images.length ? `${videos} videos` : videos ? `${images.length} photos and videos` : `${images.length} photos`;
}

/**
 * A voice note in a chat message (Dec 2026): it rides in the message's pictures on its own, as one of our voice
 * uploads, with its length and the shape of its sound after "#" (`…/voice/…/x.m4a#voice=12.4&w=…`), so the bubble
 * draws its waveform and length before the sound loads.
 */
export const isChatVoice = (url: string | null | undefined) => !!url && /\/voice\//.test(url.split("#")[0]);
/** how many bars a voice note's waveform has */
export const VOICE_BARS = 40;
const WAVE_CHARS = "0123456789abcdefghijklmnopqrstuv";
/** levels (0 to 1, any number of them) squeezed into VOICE_BARS bars: the loudest in each stretch */
export function voiceBars(levels: number[]): number[] {
  if (!levels.length) return Array.from({ length: VOICE_BARS }, () => 0.15);
  return Array.from({ length: VOICE_BARS }, (_, i) => {
    const from = Math.floor((i * levels.length) / VOICE_BARS);
    const to = Math.max(from + 1, Math.floor(((i + 1) * levels.length) / VOICE_BARS));
    let top = 0;
    for (let j = from; j < to && j < levels.length; j++) top = Math.max(top, levels[j] ?? 0);
    return Math.min(1, Math.max(0, Number.isFinite(top) ? top : 0));
  });
}
/** The link with its length (seconds) and waveform added. */
export function voiceUrl(url: string, seconds: number, levels: number[]): string {
  const wave = voiceBars(levels).map((v) => WAVE_CHARS[Math.min(31, Math.round(v * 31))]).join("");
  return `${url.split("#")[0]}#voice=${Math.max(0, Math.round(seconds * 10) / 10)}&w=${wave}`;
}
/** Its length and waveform (a link without them: a flat line and an unknown length until it loads). */
export function voiceInfo(url: string): { url: string; seconds: number | null; bars: number[] } {
  const [plain, frag = ""] = url.split("#");
  const p = new URLSearchParams(frag);
  const s = Number(p.get("voice"));
  const w = (p.get("w") ?? "").slice(0, VOICE_BARS);
  const bars = w.length === VOICE_BARS ? [...w].map((c) => Math.max(0, WAVE_CHARS.indexOf(c)) / 31) : voiceBars([]);
  return { url: plain, seconds: Number.isFinite(s) && s > 0 ? s : null, bars };
}
/** "0:07", "2:15", "15:00" */
export const voiceClock = (seconds: number | null | undefined) => {
  const s = Math.max(0, Math.floor(seconds ?? 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
/**
 * A file in a chat message (Dec 2026): it rides in the message's pictures like a video, as one of our file uploads,
 * with its name and size after "#" (as pictures carry their size).
 */
export const isChatFile = (url: string | null | undefined) => !!url && /\/files\//.test(url.split("#")[0]);
export const chatFileUrl = (url: string, name: string, size: number) => `${url}#file=${encodeURIComponent(name.slice(0, 120))}&size=${Math.round(size)}`;
export function chatFileInfo(url: string): { url: string; name: string; size: number | null } {
  const [plain, frag = ""] = url.split("#");
  const p = new URLSearchParams(frag);
  return { url: plain, name: p.get("file") || plain.split("/").pop() || "File", size: p.get("size") ? Number(p.get("size")) : null };
}
/** "2.4 MB", "820 KB" */
export const fileSizeLabel = (n: number | null) => (n == null ? "" : n >= 1024 * 1024 * 1024 ? `${(n / 1024 / 1024 / 1024).toFixed(1)} GB` : n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
export const chatVideoPoster = (url: string) => url.replace(/(\.[a-z0-9]+)?([?#].*)?$/i, "_poster.webp");
