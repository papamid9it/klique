import { withApi } from "@/server/http/api";
import { payoutReceipt } from "@/server/services/money.service";

/** A paid payout's receipt: the community's owner and admins, and Klique's admins (Dec 2026). */
export const GET = withApi<{ id: string }, "required">({ auth: "required" }, async ({ params, viewer }) => payoutReceipt(viewer, params.id));
