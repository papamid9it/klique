import { readJson, withApi } from "@/server/http/api";
import { markStartSeen, START_SHEETS } from "@/server/services/owner-start.service";
import { z } from "zod";

const schema = z.object({ sheet: z.enum(START_SHEETS) });

/** The owner saw a start card "well done" sheet (5 people joined, or all four steps done): it shows once, on any device. */
export const POST = withApi<{ slug: string }, "required">({ auth: "required" }, async ({ req, params, viewer }) => {
  const { sheet } = await readJson(req, schema);
  return markStartSeen(viewer, params.slug, sheet);
});
