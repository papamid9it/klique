import { z } from "zod";
import { created, readJson, readQuery, withApi } from "@/server/http/api";
import { createOrder, listShopOrders, shopOrdersCsv } from "@/server/services/shop-orders.service";

type P = { slug: string };
const stage = z.enum(["new", "packed", "sent", "done", "cancelled"]);
// the filter's dates (Dec 2026): made or finished, from and to (days)
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional();
const dates = { by: z.enum(["made", "done"]).optional(), from: day, to: day };

/** The shop's Orders: ?stage= (or all), ?q= (buyer or #number), ?by=made|done&from=&to= (days), ?before= for the next page. */
export const GET = withApi<P, "required">({ auth: "required" }, async ({ req, params, viewer }) => {
  // ?csv=1: every order as a CSV (for accounting)
  if (new URL(req.url).searchParams.get("csv")) {
    const f = readQuery(req, z.object({ stage: z.union([stage, z.literal("all")]).optional(), ...dates }).passthrough());
    const body = await shopOrdersCsv(viewer, params.slug, f);
    return new Response(body, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${params.slug}-orders-${new Date().toISOString().slice(0, 10)}.csv"`, "Cache-Control": "no-store" } }) as never;
  }
  const q = readQuery(req, z.object({ stage: z.union([stage, z.literal("all")]).optional(), q: z.string().max(60).optional(), before: z.string().max(80).optional(), ...dates }));
  return listShopOrders(viewer, params.slug, q);
});

/** Make an order in a buyer's chat. */
export const POST = withApi<P, "required">({ auth: "required" }, async ({ req, params, viewer }) => {
  const body = await readJson(req, z.object({ conversationId: z.string().max(40), lines: z.array(z.object({ itemId: z.string().max(40).nullable().optional(), name: z.string().max(120).optional(), qty: z.number().int().min(1).max(999), price: z.number().int().min(0).max(100_000_000).optional(), choice: z.array(z.string().max(40)).max(2).nullable().optional() })).min(1).max(20), note: z.string().max(500).optional() }));
  return created(await createOrder(viewer, params.slug, body));
});
