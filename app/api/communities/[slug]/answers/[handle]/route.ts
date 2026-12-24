import { withApi } from "@/server/http/api";
import { answersOf } from "@/server/services/screening.service";
import { resolveSpaceFor } from "@/server/services/spaces.service";

type P = { slug: string; handle: string };

/** One person's join answers, for their profile pop-up in the community: owners and admins only (others get none). */
export const GET = withApi<P, "required">({ auth: "required" }, async ({ params, viewer }) => {
  const { space, access } = await resolveSpaceFor(viewer, params.slug);
  return answersOf(space, access, decodeURIComponent(params.handle));
});
