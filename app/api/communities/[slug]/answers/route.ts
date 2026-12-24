import { readQuery, withApi } from "@/server/http/api";
import { listAnswers, newAnswersCount } from "@/server/services/screening.service";
import { resolveSpaceFor } from "@/server/services/spaces.service";
import { joinAnswersQuery } from "@/server/validators/schemas";

type P = { slug: string };

/** Owners and admins: everyone's answers to the entry questions, newest first (?page=, ?q= to search, ?question=<id> for one question, ?count=1 for how many are new). */
export const GET = withApi<P, "required">({ auth: "required" }, async ({ req, params, viewer }) => {
  const { page, q, question, count } = readQuery(req, joinAnswersQuery);
  const { space, access } = await resolveSpaceFor(viewer, params.slug);
  // ?count=1: just how many are new for you (opening the list marks them seen)
  if (count) return newAnswersCount(viewer, space, access);
  return listAnswers(viewer, space, access, page, q, question);
});
