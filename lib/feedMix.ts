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
const CHANCE = { event: 0.5, klique: 0.3, ad: 0.2 };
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
/** the first ad (when one is running) comes after this many posts */
export const FIRST_AD_AFTER = 3;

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
  const busy = (n: number) => [n - 1, n, n + 1].some((x) => avoid.includes(x) || rowAt.includes(x));
  let adNo = 0;
  let last: FeedSlot["kind"] | null = null;
  let n = 0;
  // a running ad shows early (Dec 2026: with one card in five an ad, it could sit 40+ posts down, and a short feed
  // never showed one): the first ad comes after the 3rd post, or after the last one when there are fewer; never first.
  // Later ones come now and then, as before
  if (ads > 0 && posts > 0) {
    n = FIRST_AD_AFTER;
    while (busy(n)) n++;
    slots.set(Math.min(n, posts), { kind: "ad", ad: adNo++ % ads });
    last = "ad";
  }
  while (n <= PLANNED_POSTS) {
    n += GAP_MIN + Math.floor(random() * (GAP_MAX - GAP_MIN + 1));
    while (busy(n)) n++;
    const roll = random();
    const wish: FeedSlot["kind"] = roll < CHANCE.event ? "event" : roll < CHANCE.event + CHANCE.klique ? "klique" : "ad";
    // the same kind twice running only when nothing else is left
    const order: FeedSlot["kind"][] = [wish, ...(["event", "klique", "ad"] as const).filter((k) => k !== wish)];
    const can = (k: FeedSlot["kind"]) => (k === "ad" ? ads > 0 : pool[k].length > 0);
    const kind = order.find((k) => can(k) && k !== last) ?? order.find(can);
    if (!kind) continue;
    last = kind;
    const slot: FeedSlot = kind === "event" ? { kind, event: pool.event.shift()! } : kind === "klique" ? { kind, klique: pool.klique.shift()! } : { kind, ad: adNo++ % ads };
    if (n <= posts) slots.set(n, slot);
  }
  return { slots, rows };
}

/** Reels between two cards: at least, and at most. Fewer than on Home: reels are for watching. */
const REEL_GAP_MIN = 6;
const REEL_GAP_MAX = 9;
/** Between reels ads come up more often than on Home (full screen, like Snapchat's), events and kliques less. */
const REEL_CHANCE = { ad: 0.4, event: 0.35, klique: 0.25 };

/**
 * What goes between reels now and then: an ad, an event or a klique. Ads take turns (a different one each time, then
 * round again) for as long as you scroll; an event or a klique shows once. It stays put for one `seed`, like Home's.
 */
export function mixReels(reels: number, kliques: CrewCardDTO[], events: EventDTO[], ads: number, seed: number) {
  const slots = new Map<number, FeedSlot>();
  const random = randomFrom(seed);
  const left = { klique: shuffled(kliques, seed), event: shuffled(events, seed) };
  // which ad starts differs per seed, so a new visit doesn't always open on the same one
  let adNo = ads ? Math.floor(random() * ads) : 0;
  const has = (k: FeedSlot["kind"]) => (k === "ad" ? ads > 0 : left[k].length > 0);
  // a running ad comes after the 3rd reel, or after the last one when there are fewer (never first); the rest as before
  let first = 0;
  if (ads > 0 && reels > 0) {
    first = Math.min(FIRST_AD_AFTER, reels) - 1;
    slots.set(first, { kind: "ad", ad: adNo++ % ads });
  }
  let at = first + REEL_GAP_MIN + Math.floor(random() * (REEL_GAP_MAX - REEL_GAP_MIN + 1));
  while (at <= PLANNED_POSTS && at < reels) {
    const roll = random();
    const wanted = roll < REEL_CHANCE.ad ? "ad" : roll < REEL_CHANCE.ad + REEL_CHANCE.event ? "event" : "klique";
    const kind = ([wanted, "ad", "event", "klique"] as const).find(has);
    if (!kind) break;
    if (kind === "event") slots.set(at, { kind, event: left.event.shift()! });
    else if (kind === "klique") slots.set(at, { kind, klique: left.klique.shift()! });
    else slots.set(at, { kind, ad: adNo++ % ads });
    at += REEL_GAP_MIN + Math.floor(random() * (REEL_GAP_MAX - REEL_GAP_MIN + 1));
  }
  return slots;
}
