import ApiClient from "@/app/ApiCore";
import type { Envelope, RealtimeTokenDTO } from "@/lib/types";

const api = new ApiClient();

/** Realtime (Ably) auth. The native/desktop apps use the same call. */
export const RealtimeService = {
  /** `rooms`: the rooms open now, so their own channels are in the token */
  token: (rooms: string[] = []) => api.get<Envelope<RealtimeTokenDTO>>("/api/realtime/token", rooms.length ? { rooms: rooms.join(",") } : undefined),
};
