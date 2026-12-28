import "server-only";
import { AppSetting } from "../models/AppSetting";

/*
 * Klique HQ, switched in Admin → System (no deploy), Dec 2026: for now everyone is put in it and nobody can leave,
 * while people are new to the app. Later Jonah switches either off:
 *  - autoJoin off: new accounts aren't put in it (everyone already in stays in)
 *  - locked off: anyone can leave it, like any other community (and join again from its page)
 * Klique's own events (posted in HQ) still show to everyone either way: that's by where they're posted, not by who's in.
 */

const KEY = "kliqueHq";
export type HqSetting = { autoJoin: boolean; locked: boolean };
const ON: HqSetting = { autoJoin: true, locked: true };

// read on every signup and community page: kept for half a minute per server (a change shows within that)
let cache: { at: number; value: HqSetting } | null = null;

export async function hqSetting(): Promise<HqSetting> {
  if (cache && Date.now() - cache.at < 30_000) return cache.value;
  const row = await AppSetting.findById(KEY).lean<{ value?: Partial<HqSetting> }>();
  const value = { ...ON, ...(row?.value ?? {}) };
  cache = { at: Date.now(), value };
  return value;
}

export async function setHqSetting(patch: Partial<HqSetting>): Promise<HqSetting> {
  const next = { ...(await hqSetting()), ...patch };
  await AppSetting.updateOne({ _id: KEY }, { $set: { value: next } }, { upsert: true });
  cache = { at: Date.now(), value: next };
  return next;
}
