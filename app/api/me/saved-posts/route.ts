import { readQuery, withApi } from "@/server/http/api";
import { savedPosts } from "@/server/services/feed.service";
import { pageQuery } from "@/server/validators/common";

/** Your saved posts, newest saved first (your profile's Saved tab). */
export const GET = withApi<Record<string, never>, "required">({ auth: "required" }, async ({ req, viewer }) => savedPosts(viewer, readQuery(req, pageQuery).page));
