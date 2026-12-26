import { z } from "zod";
import { readJson, withApi } from "@/server/http/api";
import { getOrder, setOrderStage } from "@/server/services/shop-orders.service";

type P = { id: string };

/** One order (its buyer, or whoever runs the shop). */
export const GET = withApi<P, "required">({ auth: "required" }, async ({ params, viewer }) => getOrder(viewer, params.id));

/** The shop moves it on: packed, sent or done. */
export const PATCH = withApi<P, "required">({ auth: "required" }, async ({ req, params, viewer }) => {
  const { stage } = await readJson(req, z.object({ stage: z.enum(["packed", "sent", "done"]) }));
  return setOrderStage(viewer, params.id, stage);
});
