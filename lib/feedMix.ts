import type { CrewCardDTO, EventDTO } from "./types";

/**
 * What goes between posts in the Home feed, on the web and in the phone app. Now and then, at a random spot, an event
 * or a klique shows up like a post (and now and then an ad). It looks random to people but stays put for one `seed`,
 * so nothing moves around while they scroll and more posts load. A new seed is a new mix: each visit feels different.
 */
export type FeedSlot = { kind: "klique"; klique: CrewCardDTO } | { kind: "event"; event: EventDTO } | { kind: "ad"; ad: number };

/** Posts between two cards: at least, and at most (Home is about posts; an event comes now and then, like an ad). */
const GAP_MIN = 7;
const GAP_MAX = 10;
/** How often each kind comes up; a kind with nothing left gives its turn to another. Events most often. */
const CHANCE = { event: 0.6, klique: 0.4 };
/** Once: communities to join, after this many posts. */
export const COMMUNITIES_AT = 9;
/** The first row of kliques, how often it comes back, and how many one row shows. */
const KLIQUES_ROW_AT = 4;
const KLIQUES_ROW_EVERY = 15;
const KLIQUES_PER_ROW = 8;

/** Random numbers that repeat for the same seed (mulberry32). */
function randomFrom(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const hash = (s: string, seed: number) => {
  let h = (2166136261 ^ seed) >>> 0;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return h;
};

/** Shuffled the same way for a seed, whatever else is in the list, so hiding one card doesn't reshuffle the rest. */
const shuffled = <T extends { id: string }>(list: T[], seed: number) => [...list].sort((a, b) => hash(a.id, seed) - hash(b.id, seed));

/** A seed for this visit. */
export const newFeedSeed = () => Math.floor(Math.random() * 2 ** 31);

/** Planned this far ahead every time, so more posts loading never changes what's above them. */
const PLANNED_POSTS = 1000;
/**
 * Ads in the feed (Dec 2026): a fixed, simple rule, on the website and in the app. The first right after post 1, then
 * after every 6 more (7, 13, 19…), only while an ad is running (none: no gap is left). Events and kliques keep to the
 * posts in between and never push an ad out.
 */
export const FEED_AD_FIRST = 1;
export const FEED_AD_EVERY = 6;
/** how many ads come before post number `n` + 1 (the ads a grid has shown above the post tapped at index `n`) */
export const adsBefore = (n: number) => (n >= FEED_AD_FIRST ? Math.floor((n - FEED_AD_FIRST) / FEED_AD_EVERY) + 1 : 0);
/** the post numbers an ad comes after, up to `upTo` */
const adPositions = (upTo: number) => Array.from({ length: Math.max(0, Math.floor((upTo - FEED_AD_FIRST) / FEED_AD_EVERY) + 1) }, (_, i) => FEED_AD_FIRST + i * FEED_AD_EVERY);

/** Where every card and row goes, in post order. `avoid`: post numbers that already have something after them. */
/** `eventsInOrder`: the events come already arranged (the server's Home lists): use them as they are, not shuffled. */
export function mixFeed(posts: number, kliques: CrewCardDTO[], events: EventDTO[], ads: number, seed: number, avoid: number[] = [], eventsInOrder = false) {
  const slots = new Map<number, FeedSlot>();
  const rows = new Map<number, CrewCardDTO[]>();
  const random = randomFrom(seed);
  const mixed = shuffled(kliques, seed);
  // half the kliques for rows and half for single cards, so each gets some and none shows twice
  const rowPool = mixed.filter((_, i) => i % 2 === 1);
  const pool = { klique: mixed.filter((_, i) => i % 2 === 0), event: eventsInOrder ? [...events] : shuffled(events, seed) };
  const rowAt: number[] = [];
  for (let n = KLIQUES_ROW_AT; n <= PLANNED_POSTS && rowPool.length; n += KLIQUES_ROW_EVERY) {
    let at = n;
    while (avoid.includes(at) || avoid.includes(at - 1)) at++;
    rowAt.push(at);
    const row = rowPool.splice(0, KLIQUES_PER_ROW);
    if (at <= posts) rows.set(at, row);
  }
  // ads first, at their fixed places (a short feed: the first after its last post); then the rest keep clear of them
  const adAt = ads > 0 && posts > 0 ? adPositions(Math.max(posts, FEED_AD_FIRST)) : [];
  let adNo = 0;
  for (const at of adAt) slots.set(Math.min(at, posts), { kind: "ad", ad: adNo++ % ads });
  const busy = (n: number) => [n - 1, n, n + 1].some((x) => avoid.includes(x) || rowAt.includes(x) || adAt.includes(x));
  let last: FeedSlot["kind"] | null = null;
  let n = 0;
  while (n <= PLANNED_POSTS) {
    n += GAP_MIN + Math.floor(random() * (GAP_MAX - GAP_MIN + 1));
    while (busy(n)) n++;
    const roll = random();
    const wish: "event" | "klique" = roll < CHANCE.event ? "event" : "klique";
    // the same kind twice running only when nothing else is left
    const order: ("event" | "klique")[] = [wish, wish === "event" ? "klique" : "event"];
    const can = (k: "event" | "klique") => pool[k].length > 0;
    const kind = order.find((k) => can(k) && k !== last) ?? order.find(can);
    if (!kind) continue;
    last = kind;
    const slot: FeedSlot = kind === "event" ? { kind, event: pool.event.shift()! } : { kind, klique: pool.klique.shift()! };
    if (n <= posts && !slots.has(n)) slots.set(n, slot);
  }
  return { slots, rows };
}

/** Reels between two cards: at least, and at most. Fewer than on Home: reels are for watching. */
const REEL_GAP_MIN = 6;
const REEL_GAP_MAX = 9;
/** Between reels: events a little more often than kliques (ads have their own fixed places: FEED_AD_FIRST/EVERY). */
const REEL_CHANCE = { event: 0.6, klique: 0.4 };

/**
 * What goes between reels: ads at their fixed places, taking turns (a different one each time, then round again) for
 * as long as you scroll; now and then an event or a klique, each once. It stays put for one `seed`, like Home's.
 */
export function mixReels(reels: number, kliques: CrewCardDTO[], events: EventDTO[], ads: number, seed: number, firstAd = 0) {
  const slots = new Map<number, FeedSlot>();
  const random = randomFrom(seed);
  const left = { klique: shuffled(kliques, seed), event: shuffled(events, seed) };
  // ads in the order they came (the server's fair pick already differs per visit), from `firstAd`: opened from a grid,
  // the same ad as that grid's next sponsored tile, so a slot shows one ad in both (Dec 2026, like Snapchat)
  let adNo = firstAd;
  // ads at their fixed places (after reel 1, 7, 13…; a shorter feed: after its last), keyed by the reel they follow
  const adAt = ads > 0 && reels > 0 ? adPositions(Math.max(reels, FEED_AD_FIRST)).map((n) => Math.min(n, reels) - 1) : [];
  for (const i of adAt) slots.set(i, { kind: "ad", ad: adNo++ % ads });
  const has = (k: "event" | "klique") => left[k].length > 0;
  let at = REEL_GAP_MIN + Math.floor(random() * (REEL_GAP_MAX - REEL_GAP_MIN + 1));
  while (at <= PLANNED_POSTS && at < reels) {
    // events and kliques keep clear of the ads
    while (adAt.some((i) => Math.abs(i - at) <= 1)) at++;
    if (at >= reels) break;
    const roll = random();
    const wanted = roll < REEL_CHANCE.event ? "event" : "klique";
    const kind = ([wanted, "event", "klique"] as const).find(has);
    if (!kind) break;
    if (kind === "event") slots.set(at, { kind, event: left.event.shift()! });
    else slots.set(at, { kind, klique: left.klique.shift()! });
    at += REEL_GAP_MIN + Math.floor(random() * (REEL_GAP_MAX - REEL_GAP_MIN + 1));
  }
  return slots;
}
