import "server-only";
import type { z } from "zod";
import type { Types } from "mongoose";
import type { EntryAnswer, JoinAnswersPage, ScreeningDTO } from "@/lib/types";
import { ApiError, badRequest } from "../http/errors";
import { Community, type ICommunity } from "../models/Community";
import { Membership, type IMembership } from "../models/Membership";
import { User, type IUser } from "../models/User";
import { loadBriefs } from "../serializers";
import { escapeRegex, sid } from "./helpers";
import { assertCanManage, type Space, type SpaceAccess } from "../policies/access";
import type { screeningSchema } from "../validators/schemas";

/**
 * Entry questions, like a membership screening: a community's owner and admins write up to 5 (a short answer, one
 * of a few choices, or an "I agree to the rules" box; each required or not) and switch them on. Then anyone joining
 * answers first: a public community lets them in right after (the answers are kept with their membership), a private
 * one sends the answers with the join request. Changing the questions never touches people already in.
 * (Groups don't have them: nobody asks to join a group, its admins add people.)
 */

export const screeningOf = (c: Pick<ICommunity, "screening">): ScreeningDTO => ({
  enabled: !!c.screening?.enabled && (c.screening?.questions?.length ?? 0) > 0,
  questions: (c.screening?.questions ?? []).map((q) => ({ id: q.id, kind: q.kind, prompt: q.prompt, options: q.options ?? [], required: q.required !== false })),
});

/** The questions, for anyone who can see the community (to answer them before joining). */
export function getScreening(space: Space): ScreeningDTO {
  // a private community's questions are shown too: they're what people answer to ask to join
  return screeningOf(space.community);
}

/** Owners and admins: save the questions and the switch. */
export async function setScreening(space: Space, access: SpaceAccess, input: z.infer<typeof screeningSchema>): Promise<ScreeningDTO> {
  assertCanManage(access);
  if (space.sub) throw badRequest("Groups don't have entry questions.");
  const ids = new Set<string>();
  for (const q of input.questions) {
    if (ids.has(q.id)) throw badRequest("Two questions have the same id.");
    ids.add(q.id);
    if (q.kind === "choice" && q.options.length < 2) throw badRequest(`Give "${q.prompt}" at least 2 choices.`);
  }
  if (input.enabled && !input.questions.length) throw badRequest("Add at least one question before switching them on.");
  const screening = { enabled: input.enabled, questions: input.questions.map((q) => ({ ...q, options: q.kind === "choice" ? q.options : [] })) };
  await Community.updateOne({ _id: space.community._id }, { $set: { screening } });
  return screeningOf({ screening });
}

/**
 * Check someone's answers against the questions (when they're on): every required one answered, a choice one of
 * the choices, "I agree" ticked. Returns them as what each question said and what they answered, to keep.
 */
export function checkAnswers(c: Pick<ICommunity, "screening">, given: Record<string, string | boolean> | undefined): EntryAnswer[] {
  const s = screeningOf(c);
  if (!s.enabled) return [];
  // joined from somewhere that can't ask them (a post, an event, a live stream): say so, so that place opens the
  // community's own page, where the questions are (code "screening", Dec 2026)
  if (!given && s.questions.some((q) => q.required)) throw new ApiError(400, "Answer a few questions to join.", { code: "screening" });
  const out: EntryAnswer[] = [];
  for (const q of s.questions) {
    const v = given?.[q.id];
    if (q.kind === "agree") {
      if (v !== true && q.required) throw badRequest(`Please tick "${q.prompt}" to join.`);
      if (v === true) out.push({ prompt: q.prompt, answer: "Agreed" });
      continue;
    }
    const text = typeof v === "string" ? v.trim() : "";
    if (!text) {
      if (q.required) throw badRequest(`Please answer "${q.prompt}" to join.`);
      continue;
    }
    if (q.kind === "choice" && !q.options.includes(text)) throw badRequest(`Pick one of the choices for "${q.prompt}".`);
    out.push({ prompt: q.prompt, answer: text.slice(0, 500) });
  }
  return out;
}

/**
 * Answers as shown to the owner and admins: an "I agree" question they agreed to is marked, so it reads
 * "✓ Agreed" (agreeing is stored as the answer "Agreed").
 */
export function shownAnswers(c: Pick<ICommunity, "screening">, answers: EntryAnswer[] | undefined): EntryAnswer[] {
  const qs = c.screening?.questions ?? [];
  const agree = new Set(qs.filter((q) => q.kind === "agree").map((q) => q.prompt));
  const known = new Set(qs.map((q) => q.prompt));
  return (answers ?? []).map((a) => ({ prompt: a.prompt, answer: a.answer, ...(a.answer === "Agreed" && (agree.has(a.prompt) || !known.has(a.prompt)) ? { agreed: true } : {}) }));
}

/**
 * Owners and admins: everyone in who answered the entry questions, newest first (Dec 2026), so the answers can be
 * read in one place instead of opening each member. A search matches their name, handle or what they wrote; a
 * question (its id) shows only that question's answers, and only the people who answered it.
 */
export async function listAnswers(viewer: IUser, space: Space, access: SpaceAccess, page: number, q?: string, questionId?: string): Promise<JoinAnswersPage> {
  assertCanManage(access);
  const size = 30;
  const questions = (space.community.screening?.questions ?? []).map((x) => ({ id: x.id, prompt: x.prompt }));
  const only = questionId ? questions.find((x) => x.id === questionId)?.prompt : undefined;
  if (questionId && !only) return { items: [], page, hasMore: false, questions };
  const filter: Record<string, unknown> = { communityId: space.community._id, subcommunityId: null, status: "active", ...(only ? { "answers.prompt": only } : { "answers.0": { $exists: true } }) };
  const text = q?.trim().replace(/^@/, "");
  if (text) {
    const rx = new RegExp(escapeRegex(text), "i");
    const people = await User.find({ $or: [{ displayName: rx }, { handle: rx }] }).select("_id").limit(1000).lean<{ _id: Types.ObjectId }[]>();
    filter.$or = [only ? { answers: { $elemMatch: { prompt: only, answer: rx } } } : { "answers.answer": rx }, { userId: { $in: people.map((u) => u._id) } }];
  }
  // the first page of the whole list: you've now seen everyone in it (the "N new" on Who can join goes)
  if (page === 1 && !text && !only) await Membership.updateOne({ userId: viewer._id, communityId: space.community._id, subcommunityId: null, status: "active" }, { $set: { "seen.answers": new Date() } });
  const rows = await Membership.find(filter).select("userId answers createdAt roleIds").sort({ createdAt: -1 }).skip((page - 1) * size).limit(size + 1).lean<IMembership[]>();
  const shown = rows.slice(0, size);
  const briefs = await loadBriefs(shown.map((m) => m.userId));
  return {
    items: shown.flatMap((m) => {
      const user = briefs.get(sid(m.userId));
      const answers = shownAnswers(space.community, m.answers).filter((a) => !only || a.prompt === only);
      return user && answers.length ? [{ user, joinedAt: m.createdAt.toISOString(), answers, roleIds: (m.roleIds ?? []).map(String) }] : [];
    }),
    page,
    hasMore: rows.length > size,
    questions,
  };
}

/**
 * Owners and admins: how many people answered since you last opened Join answers (the "N new" on Who can join).
 * Never opened: everyone who answered in the last two weeks. Counted up to 99.
 */
export async function newAnswersCount(viewer: IUser, space: Space, access: SpaceAccess): Promise<{ count: number }> {
  assertCanManage(access);
  const mine = await Membership.findOne({ userId: viewer._id, communityId: space.community._id, subcommunityId: null, status: "active" }).select("seen").lean<IMembership>();
  const since = mine?.seen?.answers ?? new Date(Date.now() - 14 * 86_400_000);
  const count = await Membership.countDocuments({ communityId: space.community._id, subcommunityId: null, status: "active", "answers.0": { $exists: true }, createdAt: { $gt: since }, userId: { $ne: viewer._id } }, { limit: 99 });
  return { count };
}

/**
 * One person's answers, for the profile pop-up inside the community. Only the owner and admins get them; anyone
 * else (and someone who didn't answer) gets an empty list, so the pop-up simply shows nothing.
 */
export async function answersOf(space: Space, access: SpaceAccess, handle: string): Promise<{ answers: EntryAnswer[] }> {
  if (!access.canManage || space.sub) return { answers: [] };
  const user = await User.findOne({ handle: handle.toLowerCase() }).select("_id").lean<{ _id: Types.ObjectId }>();
  if (!user) return { answers: [] };
  const m = await Membership.findOne({ communityId: space.community._id, subcommunityId: null, userId: user._id, status: "active" }).select("answers").lean<IMembership>();
  return { answers: shownAnswers(space.community, m?.answers) };
}
