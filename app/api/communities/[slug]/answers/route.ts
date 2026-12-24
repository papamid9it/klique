import { readQuery, withApi } from "@/server/http/api";
import { listAnswers } from "@/server/services/screening.service";
import { resolveSpaceFor } from "@/server/services/spaces.service";
import { joinAnswersQuery } from "@/server/validators/schemas";

type P = { slug: string };

/** Owners and admins: everyone's answers to the entry questions, newest first (?page=, ?q= to search, ?question=<id> for one question). */
export const GET = withApi<P, "required">({ auth: "required" }, async ({ req, params, viewer }) => {
  const { page, q, question } = readQuery(req, joinAnswersQuery);
  const { space, access } = await resolveSpaceFor(viewer, params.slug);
  return listAnswers(space, access, page, q, question);
});
