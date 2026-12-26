import { z } from "zod";
import { readJson, withApi } from "@/server/http/api";
import { complainAboutOrder } from "@/server/services/shop-orders.service";

/** "Problem with this order": the buyer tells Klique, with the order attached. */
export const POST = withApi<{ id: string }, "required">({ auth: "required" }, async ({ req, params, viewer }) => complainAboutOrder(viewer, params.id, await readJson(req, z.object({ reason: z.string().max(40), details: z.string().max(1000).optional() }))));
