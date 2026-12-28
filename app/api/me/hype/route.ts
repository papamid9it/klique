import { z } from "zod";
import { readQuery, withApi } from "@/server/http/api";
import { getHypeWallet } from "@/server/services/hype.service";

const query = z.object({ before: z.string().datetime().optional() });

/** Your Hype: balance, top-up options and history (`?before=` for older history). */
export const GET = withApi({ auth: "required" }, async ({ req, viewer }) => getHypeWallet(viewer, readQuery(req, query).before));
