/**
 * AutoMod (community settings → AutoMod): rules that check every chat message, board post and comment, and feed
 * post and comment, before it's saved. Each rule has its own action: block it, alert a mod channel, and/or time
 * the person out. Owners, admins and site admins are never checked; exempt roles and channels can be too. Raid
 * protection watches joins instead.
 */
export interface AutoModAction {
  /** stop the message (the person sees why) */
  block: boolean;
  /** post a note in the alert channel */
  alert: boolean;
  /** time them out for this long (seconds; 0 = no) */
  timeoutSec: number;
}

export interface AutoModConfig {
  enabled: boolean;
  /** where alerts go (a channel id), or none */
  alertChannelId: string | null;
  exemptRoleIds: string[];
  exemptChannelIds: string[];
  links: { on: boolean; scamFilter: boolean; /** no links at all (owners, admins and skipped roles still can) */ blockAll: boolean; blockList: string[]; newMemberMinutes: number; action: AutoModAction };
  words: { on: boolean; list: string[]; action: AutoModAction };
  mentions: { on: boolean; max: number; action: AutoModAction };
  flood: { on: boolean; repeats: number; action: AutoModAction };
  raid: { on: boolean; joins: number; minutes: number; mode: "pause" | "approval"; lockMinutes: number };
}

const act = (block: boolean, alert: boolean, timeoutSec = 0): AutoModAction => ({ block, alert, timeoutSec });

/**
 * Before an owner sets anything (Dec 2026, Jonah): everything off, no timeouts. Each rule does nothing until it's
 * switched on, and then only blocks until they pick more. Settings a community already saved keep their values.
 */
export const DEFAULT_AUTOMOD: AutoModConfig = {
  enabled: false,
  alertChannelId: null,
  exemptRoleIds: [],
  exemptChannelIds: [],
  links: { on: false, scamFilter: false, blockAll: false, blockList: [], newMemberMinutes: 0, action: act(true, false) },
  words: { on: false, list: [], action: act(true, false) },
  mentions: { on: false, max: 8, action: act(true, false) },
  flood: { on: false, repeats: 4, action: act(true, false) },
  raid: { on: false, joins: 15, minutes: 5, mode: "approval", lockMinutes: 30 },
};

const int = (v: unknown, min: number, max: number, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : d);
const bool = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);
const strs = (v: unknown, max: number, len = 60) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").map((x) => x.trim().toLowerCase().slice(0, len)).filter(Boolean).slice(0, max) : []);
const TIMEOUTS = [0, 60, 300, 600, 3600, 86_400, 604_800];
const action = (v: unknown, d: AutoModAction): AutoModAction => {
  const o = (v && typeof v === "object" ? v : {}) as Partial<AutoModAction>;
  const t = int(o.timeoutSec, 0, 604_800, d.timeoutSec);
  return { block: bool(o.block, d.block), alert: bool(o.alert, d.alert), timeoutSec: TIMEOUTS.includes(t) ? t : d.timeoutSec };
};

/** Stored settings over the defaults, with anything odd dropped. */
export function automodOf(v: unknown): AutoModConfig {
  const o = (v && typeof v === "object" ? v : {}) as Partial<Record<keyof AutoModConfig, Record<string, unknown>>> & { enabled?: unknown; alertChannelId?: unknown; exemptRoleIds?: unknown; exemptChannelIds?: unknown };
  const d = DEFAULT_AUTOMOD;
  const sec = <K extends "links" | "words" | "mentions" | "flood">(k: K) => (o[k] ?? {}) as Record<string, unknown>;
  const raid = (o.raid ?? {}) as Record<string, unknown>;
  return {
    enabled: bool(o.enabled, d.enabled),
    alertChannelId: typeof o.alertChannelId === "string" && /^[a-f0-9]{24}$/i.test(o.alertChannelId) ? o.alertChannelId : null,
    exemptRoleIds: strs(o.exemptRoleIds, 50, 24).filter((x) => /^[a-f0-9]{24}$/.test(x)),
    exemptChannelIds: strs(o.exemptChannelIds, 100, 24).filter((x) => /^[a-f0-9]{24}$/.test(x)),
    links: { on: bool(sec("links").on, d.links.on), scamFilter: bool(sec("links").scamFilter, d.links.scamFilter), blockAll: bool(sec("links").blockAll, d.links.blockAll), blockList: strs(sec("links").blockList, 200, 100).map((x) => x.replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "")), newMemberMinutes: int(sec("links").newMemberMinutes, 0, 60 * 24 * 30, d.links.newMemberMinutes), action: action(sec("links").action, d.links.action) },
    words: { on: bool(sec("words").on, d.words.on), list: strs(sec("words").list, 500, 60), action: action(sec("words").action, d.words.action) },
    mentions: { on: bool(sec("mentions").on, d.mentions.on), max: int(sec("mentions").max, 2, 50, d.mentions.max), action: action(sec("mentions").action, d.mentions.action) },
    flood: { on: bool(sec("flood").on, d.flood.on), repeats: int(sec("flood").repeats, 2, 20, d.flood.repeats), action: action(sec("flood").action, d.flood.action) },
    raid: { on: bool(raid.on, d.raid.on), joins: int(raid.joins, 3, 500, d.raid.joins), minutes: int(raid.minutes, 1, 120, d.raid.minutes), mode: raid.mode === "pause" ? "pause" : "approval", lockMinutes: int(raid.lockMinutes, 5, 24 * 60, d.raid.lockMinutes) },
  };
}

/* ------------------------------ matching ------------------------------ */

/** links written out: http(s)://… or www.… */
const FULL_LINK = /\bhttps?:\/\/[^\s<>"']+|\bwww\.[^\s<>"']+/gi;
/**
 * A bare name.ending ("example.tv", "shop.ng/item") where the ending is a real top-level domain (every country's, and
 * the common ones), typed in small letters: "e.g.", "3.5", "photo.png", "end.It was" and "Mr.Smith" aren't links.
 * Endings that are mostly file names (.md, .py, .js…) are left out (Dec 2026).
 */
const BARE_LINK = /(^|[^\w@.-])((?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+)([A-Za-z]{2,24})(?![\w-])(\/[^\s<>"']*)?/g;
/** two-letter endings that are everyday words ("abeg.na", "u.no", "pls.do"): a link only with a path after ("site.na/x") */
const WORDY = new Set("na no do it me to in is am at be by my us as go id la ma mo ne nu pe re".split(" "));
const TLDS = new Set("ac ad ae af ag ai al am ao aq ar as at au aw ax az ba bb bd be bf bg bh bi bj bm bn bo br bs bt bw by bz ca cc cd cf cg ch ci ck cl cm cn co cr cu cv cw cx cy cz de dj dk dm do dz ec ee eg er es et eu fi fj fk fm fo fr ga gd ge gf gg gh gi gl gm gn gp gq gr gs gt gu gw gy hk hm hn hr ht hu id ie il im in io iq ir is it je jm jo jp ke kg kh ki km kn kp kr kw ky kz la lb lc li lk lr ls lt lu lv ly ma mc me mg mh mk ml mm mn mo mp mq mr ms mt mu mv mw mx my mz na nc ne nf ng ni nl no np nr nu nz om pa pe pf pg ph pk pm pn pr pt pw qa re ro ru rw sa sb sc sd se sg si sk sl sm sn sr ss st sv sx sy sz tc td tf tg th tj tk tl tm tn to tr tt tv tw tz ua ug uk us uy uz va vc ve vg vi vn vu wf ws ye yt za zm zw com net org edu gov mil int info biz app dev xyz link site online click live shop store top tech blog news art club design page cloud space website fun icu vip pro today world life media agency studio digital network email games bet win social chat group africa lagos abuja nyc london berlin tokyo io ai me tv gg co".split(" "));

/** One link found in a text: where it is, as written, and as a full address (bare ones get https://). */
export type LinkMatch = { start: number; end: number; text: string; url: string };

/**
 * Every link in a text, in order (Dec 2026): written out ("https://…", "http://…", "www.…") or bare with a real ending
 * ("example.com", "shop.ng/item", "EXAMPLE.COM"), by the same rules as the link filter, so "e.g.", "1.5", "photo.jpg",
 * "abeg.na" and emails aren't links. Trailing punctuation is left out. Chat uses it to make links tappable and to
 * fetch their previews.
 */
export function linkMatches(text: string): LinkMatch[] {
  const out: LinkMatch[] = [];
  const trim = (raw: string) => raw.replace(/[.,!?;:)\]'"]+$/, "");
  for (const m of text.matchAll(FULL_LINK)) {
    const raw = trim(m[0]);
    const start = m.index ?? 0;
    // "someone@www.x.com" is an email
    if (start > 0 && text[start - 1] === "@") continue;
    out.push({ start, end: start + raw.length, text: raw, url: /^https?:\/\//i.test(raw) ? raw : `https://${raw}` });
  }
  const covered = (i: number) => out.some((l) => i >= l.start && i < l.end);
  for (const m of text.matchAll(BARE_LINK)) {
    const labels = m[2].slice(0, -1).split(".");
    if (labels.every((l) => /^\d+$/.test(l))) continue;
    const tld = m[3].toLowerCase();
    if (!TLDS.has(tld)) continue;
    if (m[3] !== tld && (tld.length < 3 || m[3] !== m[3].toUpperCase())) continue;
    if (WORDY.has(tld) && !m[4]) continue;
    const start = (m.index ?? 0) + m[1].length;
    if (covered(start)) continue;
    const raw = trim(`${m[2]}${m[3]}${m[4] ?? ""}`);
    out.push({ start, end: start + raw.length, text: raw, url: `https://${raw}` });
  }
  return out.sort((a, b) => a.start - b.start);
}

/** A chat message's tappable bits, in order: links (as linkMatches finds them) and @tags. */
export type ChatToken = { start: number; end: number; link?: LinkMatch; tag?: string };
export function chatTokens(text: string): ChatToken[] {
  const links = linkMatches(text);
  const out: ChatToken[] = links.map((link) => ({ start: link.start, end: link.end, link }));
  for (const m of text.matchAll(/(?<![\w@])@([a-zA-Z0-9_]{3,20})(?![\w])/g)) {
    const start = m.index ?? 0;
    if (links.some((l) => start >= l.start && start < l.end)) continue;
    out.push({ start, end: start + m[0].length, tag: m[1] });
  }
  return out.sort((a, b) => a.start - b.start);
}

/**
 * Posts', comments' and board posts' tappable bits, in order (Dec 2026): links as linkMatches finds them (so "google.com"
 * and "www.x.com" count too, as https://), then @names and #words in what's left. The one rule for links everywhere:
 * chat (chatTokens), posts and comments, boards and descriptions, on the website and the app.
 */
export type RichToken = { start: number; end: number; link?: LinkMatch; mention?: string; hashtag?: string };
export function richTokens(text: string): RichToken[] {
  const links = linkMatches(text);
  const out: RichToken[] = links.map((link) => ({ start: link.start, end: link.end, link }));
  const inLink = (i: number) => links.some((l) => i >= l.start && i < l.end);
  for (const m of text.matchAll(/(?<![\w@])@([a-zA-Z0-9][a-zA-Z0-9_-]{1,39})(?![\w-])|(?<![\w#&/])#([a-zA-Z][a-zA-Z0-9_]{1,29})(?![\w])/g)) {
    const start = m.index ?? 0;
    if (inLink(start)) continue;
    out.push({ start, end: start + m[0].length, ...(m[1] ? { mention: m[1] } : { hashtag: m[2] }) });
  }
  return out.sort((a, b) => a.start - b.start);
}

/** The links in a text, as hostnames ("example.com"). */
export function linksIn(text: string): string[] {
  const hosts = (text.match(FULL_LINK) ?? []).map((u) => u.replace(/^https?:\/\//i, "").replace(/^www\./i, "").split(/[/?#]/)[0].toLowerCase());
  // what's left, without the written-out links: bare names with a real ending
  const rest = text.replace(FULL_LINK, " ");
  for (const m of rest.matchAll(BARE_LINK)) {
    const labels = m[2].slice(0, -1).split(".");
    // "3.5", "1.2.3": numbers, not names
    if (labels.every((l) => /^\d+$/.test(l))) continue;
    const tld = m[3].toLowerCase();
    if (!TLDS.has(tld)) continue;
    // "end.It was", "Mr.Smith": a capital ending is a sentence, not a link (except a long one like EXAMPLE.COM)
    if (m[3] !== tld && (tld.length < 3 || m[3] !== m[3].toUpperCase())) continue;
    if (WORDY.has(tld) && !m[4]) continue;
    hosts.push(`${m[2]}${tld}`.toLowerCase());
  }
  return hosts;
}

/** Well-known scams: "free nitro / crypto / airdrop", "double your money", IP-grabber and look-alike links. */
const SCAM_TEXT = [/\b(free|claim|get)\b.{0,25}\b(nitro|airdrop|crypto|usdt|bitcoin|btc|eth|giveaway|gift ?card)\b/i, /\b(double|triple|multiply)\b.{0,15}\b(your )?(money|crypto|btc|investment)\b/i, /\b(forex|binary|crypto)\b.{0,30}\b(whatsapp|telegram) me\b/i, /\bsend me (your )?(otp|pin|bvn)\b/i];
const SCAM_HOSTS = ["grabify.link", "iplogger.org", "iplogger.com", "2no.co", "yip.su", "bit.do", "discord-nitro", "steamcommunlty", "dlscord", "discorcl"];
export function looksLikeScam(text: string): boolean {
  if (SCAM_TEXT.some((r) => r.test(text))) return true;
  return linksIn(text).some((h) => SCAM_HOSTS.some((s) => h.includes(s)));
}

/** "bad*" → matches "badword"; whole words, any case. */
export function wordRegex(list: string[]): RegExp | null {
  const parts = list.map((w) => w.trim()).filter(Boolean).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, (c) => (c === "*" ? "*" : `\\${c}`)).replace(/\*/g, "\\S*"));
  return parts.length ? new RegExp(`(?<![\\p{L}\\p{N}_])(?:${parts.join("|")})(?![\\p{L}\\p{N}_])`, "iu") : null;
}

/** How many @people a text pings (each handle once; @everyone etc. too). */
export function mentionCount(text: string): number {
  return new Set((text.match(/(?<![\w@])@[\w.]{2,30}/g) ?? []).map((m) => m.toLowerCase())).size;
}
