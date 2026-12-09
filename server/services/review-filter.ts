import type { QueryFilter } from "mongoose";
import type { IEvent } from "../models/Event";

/**
 * A member's event still waiting for approval, and still to come (Dec 2026). Once it has started (or ended, for one
 * over several days) there's nothing left to approve, so it stops counting and showing. The one rule behind the
 * "To review" badge, its list, the per-member limit on waiting suggestions and the admin digest, so they can't disagree.
 */
export const awaitingReview = (now = new Date()): QueryFilter<IEvent> => ({ review: "pending", cancelled: false, $or: [{ startsAt: { $gte: now } }, { endsAt: { $gte: now } }] });
