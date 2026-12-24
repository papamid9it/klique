/**
 * Custom emoji in message text: stored as `<:name:id>` (Discord-style), so an emoji keeps working anywhere it's
 * allowed and falls back to `:name:` once it's deleted. Typing `:name:` in a community turns into that community's
 * emoji when it has one by that name.
 */
export const EMOJI_TOKEN = /<:([a-z0-9_]{2,32}):([a-f0-9]{24})>/g;
export const EMOJI_NAME = /^[a-z0-9_]{2,32}$/;
/** emoji ids in a text */
export const emojiIdsIn = (text: string) => [...new Set([...text.matchAll(EMOJI_TOKEN)].map((m) => m[2]))];

/** the most emoji a message can have and still show them big, like Discord */
export const JUMBO_MAX = 10;
const PICTO = /\p{Extended_Pictographic}/gu;
// what joins and tweaks emoji (zero-width joiner, variation selector, skin tones, keycaps, flags' letters)
const GLUE = /[‍️⃣\u{1F3FB}-\u{1F3FF}\u{1F1E6}-\u{1F1FF}\u{E0020}-\u{E007F}]/gu;
/**
 * Whether a message is only emoji (custom and/or normal ones, with spaces) and at most JUMBO_MAX of them: then they
 * show big. Plain text, even a number, never counts.
 */
export function isEmojiOnly(text: string) {
  const custom = [...text.matchAll(EMOJI_TOKEN)].length;
  const rest = text.replace(EMOJI_TOKEN, "");
  const normal = (rest.match(PICTO) ?? []).length;
  if (!custom && !normal) return false;
  if (custom + normal > JUMBO_MAX) return false;
  return !rest.replace(PICTO, "").replace(GLUE, "").trim();
}

/** Custom emoji as `:name:`, for plain text that can't show pictures (a push notification, a share). */
export const emojiPlain = (text: string) => text.replace(EMOJI_TOKEN, ":$1:");

/**
 * A preview's first `n` characters, never cutting a custom emoji's `<:name:id>` in half (one counts as 2), so the list
 * still shows it as a picture. Longer texts end in "…".
 */
export function clipKeepingEmoji(text: string, n: number): string {
  let out = "";
  let shown = 0;
  let last = 0;
  for (const m of text.matchAll(EMOJI_TOKEN)) {
    const at = m.index ?? 0;
    const words = text.slice(last, at);
    if (shown + words.length > n) return `${(out + words.slice(0, n - shown)).trimEnd()}…`;
    out += words;
    shown += words.length;
    if (shown + 2 > n) return `${out.trimEnd()}…`;
    out += m[0];
    shown += 2;
    last = at + m[0].length;
  }
  const rest = text.slice(last);
  if (shown + rest.length > n) return `${(out + rest.slice(0, n - shown)).trimEnd()}…`;
  return out + rest;
}

// The chat box shows custom emoji as `:name:` (Dec 2026: it showed `<:name:id>`, a long code). Every emoji put in a
// box is remembered here, so its `:name:` turns back into the right emoji when the message goes out, wherever it
// came from (another community's, for Pro). Only the apps use this.
const inBox = new Map<string, string>();

/** For a chat box: custom emoji as `:name:` (each remembered, to turn back on send). */
export function shortenEmoji(text: string): string {
  return text.replace(EMOJI_TOKEN, (token, name: string) => {
    inBox.set(name, token);
    return `:${name}:`;
  });
}

/** A chat box's text as it's sent: each `:name:` that came from a picked or edited emoji is that emoji again. */
export function expandEmoji(text: string): string {
  if (!inBox.size) return text;
  return text.replace(/:([a-z0-9_]{2,32}):/g, (m, name: string) => inBox.get(name) ?? m);
}
