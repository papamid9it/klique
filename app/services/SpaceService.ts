import ApiClient from "@/app/ApiCore";
import { emitAppEvent } from "@/lib/appEvents";
import type { GroupPower } from "@/lib/roles";
import type { Envelope, InviteDTO, JoinResult, MembershipRequestDTO, Paginated, PostDTO, Role, ScreeningDTO, MembersPage, JoinAnswersPage, EntryAnswer } from "@/lib/types";

const api = new ApiClient();

/**
 * A "space" is a community OR a group (subcommunity) inside one. Both expose the
 * same sub-resources, so these calls take `(slug, subSlug?)`: omit `subSlug` for a community.
 */
const changed = <T,>(res: T): T => {
  emitAppEvent("membership");
  return res;
};

const base = (slug: string, subSlug?: string) =>
  subSlug ? `/api/communities/${slug}/groups/${subSlug}` : `/api/communities/${slug}`;

export const SpaceService = {
  // both tell the rest of the app (crew pages and the like) that your memberships changed
  join: (slug: string, subSlug?: string, input: { message?: string; answers?: Record<string, string | boolean> } = {}) =>
    api.post<Envelope<JoinResult>>(`${base(slug, subSlug)}/join`, input).then(changed),
  /** a community's entry questions (answered before joining) */
  screening: (slug: string) => api.get<Envelope<ScreeningDTO>>(`/api/communities/${slug}/screening`),
  /** owners and admins: save the entry questions and the on/off switch */
  setScreening: (slug: string, input: ScreeningDTO) => api.put<Envelope<ScreeningDTO>>(`/api/communities/${slug}/screening`, input),
  /** owners and admins: everyone's answers to the entry questions, newest first */
  joinAnswers: (slug: string, page = 1, q?: string, question?: string) =>
    api.get<Envelope<JoinAnswersPage>>(`/api/communities/${slug}/answers`, { page, q, question }),
  /** owners and admins: how many answered since you last opened Join answers */
  newAnswers: (slug: string) => api.get<Envelope<{ count: number }>>(`/api/communities/${slug}/answers`, { count: "1" }),
  /** one person's join answers (owners and admins get them; anyone else an empty list) */
  answersOf: (slug: string, handle: string) => api.get<Envelope<{ answers: EntryAnswer[] }>>(`/api/communities/${slug}/answers/${encodeURIComponent(handle)}`),
  /** Also cancels a pending join request. */
  leave: (slug: string, subSlug?: string) =>
    api.post<Envelope<{ left: boolean; cancelledRequest: boolean }>>(`${base(slug, subSlug)}/leave`).then(changed),

  /** `filter`: online now, the owner, admins and moderators, or people who joined in the last two weeks */
  members: (slug: string, subSlug?: string, page = 1, q?: string, filter?: "online" | "admins" | "new" | "timedout") =>
    api.get<Envelope<MembersPage>>(`${base(slug, subSlug)}/members`, { page, q, filter }),
  changeRole: (slug: string, userId: string, role: Exclude<Role, "owner">, subSlug?: string) =>
    api.patch<Envelope<{ userId: string; role: Role }>>(`${base(slug, subSlug)}/members/${userId}`, { role }),
  /** Stop someone writing in Posts and on Boards (seconds: how long, null: until it's lifted, 0: lift it). */
  /** Stop someone suggesting events here (seconds: how long, null: until lifted, 0: lift it). Dec 2026. */
  setEventBan: (slug: string, userId: string, seconds: number | null, reason = "") =>
    api.post<Envelope<{ userId: string; eventBan: { until: string | null; reason: string | null } | null }>>(`/api/communities/${slug}/members/${userId}/event-ban`, { seconds, reason }),
  setPostBan: (slug: string, userId: string, seconds: number | null, reason = "") =>
    api.post<Envelope<{ userId: string; postBan: { until: string | null; reason: string | null } | null }>>(`/api/communities/${slug}/members/${userId}/post-ban`, { seconds, reason }),
  /** A group's owner: the title someone has in the group, and what it lets them do. */
  setGroupMod: (slug: string, subSlug: string, userId: string, input: { title: string; powers: GroupPower[] }) =>
    api.put<Envelope<{ userId: string; title: string | null; powers: GroupPower[] }>>(`${base(slug, subSlug)}/members/${userId}/mod`, input),
  /** Owner only: make this member the owner (you become an admin). */
  /** a group: the person asked accepts (true) or says no; its owner can take the offer back (false) (Dec 2026) */
  answerHandover: (slug: string, subSlug: string, accept: boolean) => api.post<Envelope<{ accepted: boolean }>>(`/api/communities/${slug}/groups/${subSlug}/handover`, { accept }),
  transferOwnership: (slug: string, userId: string, subSlug?: string) =>
    api.post<Envelope<{ ownerId: string }>>(`${base(slug, subSlug)}/members/${userId}/owner`),
  removeMember: (slug: string, userId: string, opts: { ban?: boolean; subSlug?: string } = {}) =>
    api.delete<Envelope<{ removed: boolean }>>(`${base(slug, opts.subSlug)}/members/${userId}`, { ban: opts.ban ? "true" : undefined }),

  requests: (slug: string, page?: { after?: string | null; limit?: number }) => api.get<Envelope<MembershipRequestDTO[]>>(`${base(slug)}/requests${page ? `?${new URLSearchParams({ ...(page.limit ? { limit: String(page.limit) } : {}), ...(page.after ? { after: page.after } : {}) })}` : ""}`),
  decideRequest: (slug: string, requestId: string, action: "approve" | "reject") =>
    api.post<Envelope<{ requestId: string; action: string }>>(`${base(slug)}/requests/${requestId}`, { action }),

  invites: (slug: string, subSlug?: string) => api.get<Envelope<InviteDTO[]>>(`${base(slug, subSlug)}/invites`),
  createInvite: (slug: string, subSlug?: string, input: { expiresInDays?: number; maxUses?: number } = {}) =>
    api.post<Envelope<InviteDTO>>(`${base(slug, subSlug)}/invites`, input),
  revokeInvite: (slug: string, inviteId: string, subSlug?: string) =>
    api.delete<Envelope<{ revoked: boolean }>>(`${base(slug, subSlug)}/invites/${inviteId}`),

  posts: (slug: string, subSlug?: string, page = 1) =>
    api.get<Envelope<Paginated<PostDTO>>>(`${base(slug, subSlug)}/posts`, { page }),
  createPost: (slug: string, input: { body: string; imageUrl?: string | null }, subSlug?: string) =>
    api.post<Envelope<PostDTO>>(`${base(slug, subSlug)}/posts`, input),
  deletePost: (slug: string, postId: string, subSlug?: string) =>
    api.delete<Envelope<{ deleted: boolean }>>(`${base(slug, subSlug)}/posts/${postId}`),
};
