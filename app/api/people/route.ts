import { readQuery, withApi } from "@/server/http/api";
import { listPeople } from "@/server/services/users.service";
import { peopleQuery } from "@/server/validators/schemas";

// a name search across everyone: limited per visitor (Dec 2026), so it can't be hammered to list people
export const GET = withApi({ auth: "optional", limit: { name: "people", max: 60, windowMs: 60_000 } }, async ({ req, viewer }) => listPeople(viewer, readQuery(req, peopleQuery)));
