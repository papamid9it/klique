import ApiClient from "@/app/ApiCore";
import type { CityId, InterestId } from "@/lib/constants";
import type { DateFilter } from "@/lib/dates";
import type { AttendeesDTO, Envelope, EventDTO, Paginated, RsvpStatus, HostingOptionsDTO } from "@/lib/types";

const api = new ApiClient();

export interface EventListParams {
  /** where to look, e.g. "continent:africa" (see lib/places.ts) */
  where?: string;
  interest?: InterestId;
  price?: "any" | "free" | "paid";
  format?: "any" | "in-person" | "online" | "stream";
  /** one calendar day, YYYY-MM-DD */
  day?: string;
  date?: DateFilter;
  q?: string;
  /** limit to one community (and optionally one of its groups) */
  community?: string;
  sub?: string;
  /** "going" | "saved" | "hosted" | "mine" (hosted or going) need a signed-in user */
  scope?: "all" | "going" | "saved" | "hosted" | "mine" | "submitted";
  past?: boolean;
  page?: number;
}

export interface EventInput {
  title: string;
  description?: string;
  interest?: InterestId;
  country: string;
  region: string;
  city: CityId;
  neighborhood?: string;
  online?: boolean;
  /** "" or null clears it */
  ticketUrl?: string | null;
  ticketLabel?: string;
  onlineUrl?: string | null;
  /** streamed live on Klique (an online event in a community) */
  streamed?: boolean;
  venue: string;
  /** ISO 8601 */
  startsAt: string;
  endsAt?: string | null;
  /** the zone startsAt/endsAt were typed in (IANA) */
  timeZone?: string;
  priceNaira?: number | null;
  currency?: string;
  capacity?: number | null;
  coverImage?: string | null;
  /** chipping in toward it (null switches it off) */
  contribution?: { label: string; unitPrice: number; maxQuantity: number } | null;
  /** host inside a community / one of its groups (you must be a member) */
  communitySlug?: string;
  subSlug?: string;
}

export interface EventsOverviewDTO {
  where: string;
  total: number;
  online: number;
  places: { scope: string; count: number }[];
  days: Record<string, number>;
}

export const EventService = {
  overview: (params: { where?: string; interest?: InterestId } = {}) => api.get<Envelope<EventsOverviewDTO>>("/api/events/overview", { ...params }, { ttl: 30 }),
  list: (params: EventListParams = {}) =>
    api.get<Envelope<Paginated<EventDTO>>>("/api/events", { ...params, past: params.past ? "true" : undefined }, { ttl: 20 }),
  get: (id: string) => api.get<Envelope<EventDTO>>(`/api/events/${id}`, undefined, { ttl: 15 }),
  create: (input: EventInput) => api.post<Envelope<EventDTO>>("/api/events", input),
  hosting: () => api.get<Envelope<HostingOptionsDTO>>("/api/events/hosting"),
  update: (id: string, patch: Partial<Omit<EventInput, "communitySlug" | "subSlug">> & { cancelled?: boolean }) =>
    api.patch<Envelope<EventDTO>>(`/api/events/${id}`, patch),
  remove: (id: string) => api.delete<Envelope<{ deleted: boolean }>>(`/api/events/${id}`),
  /** an owner or admin deciding on a member's event (a reason is needed to turn it down) */
  review: (id: string, decision: "approve" | "reject", reason = "") => api.post<Envelope<EventDTO>>(`/api/events/${id}/review`, { decision, reason }),
  /** "Decline all from this person": every suggestion of theirs waiting in this event's community (Dec 2026) */
  declineAllFrom: (id: string, reason: string) => api.post<Envelope<{ declined: number }>>(`/api/events/${id}/review`, { decision: "reject_all", reason }),

  rsvp: (id: string, status: RsvpStatus = "going") => api.post<Envelope<EventDTO>>(`/api/events/${id}/rsvp`, { status }),
  cancelRsvp: (id: string) => api.delete<Envelope<EventDTO>>(`/api/events/${id}/rsvp`),
  save: (id: string) => api.post<Envelope<EventDTO>>(`/api/events/${id}/save`),
  unsave: (id: string) => api.delete<Envelope<EventDTO>>(`/api/events/${id}/save`),
  /** its community's owner pins it, so it comes first on the community's events */
  pin: (id: string, on: boolean) => api.post<Envelope<{ id: string; pinned: boolean }>>(`/api/events/${id}/pin`, { on }),
  attendees: (id: string, after?: string) => api.get<Envelope<AttendeesDTO>>(`/api/events/${id}/attendees`, after ? { after } : undefined),
};

export interface EventsOverviewDTO {
  where: string;
  total: number;
  online: number;
  places: { scope: string; count: number }[];
  days: Record<string, number>;
}
