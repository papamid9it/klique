import { z } from "zod";
import { withApi } from "@/server/http/api";
import { askSeller } from "@/server/services/shop.service";

/**
 * Message the seller about this item: "Hi, I'm interested in …" with the size and colour picked (Dec 2026), once per
 * buyer, item and choice; then just the chat. The body is optional (older apps send none).
 */
export const POST = withApi<{ slug: string; id: string }, "required">({ auth: "required" }, async ({ req, params, viewer }) => {
  const raw = await req.json().catch(() => null);
  const body = z.object({ choice: z.array(z.string().max(40)).max(2).nullable().optional() }).safeParse(raw ?? {});
  return askSeller(viewer, params.slug, params.id, body.success ? body.data.choice : null);
});
