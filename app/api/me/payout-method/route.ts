import { readJson, withApi } from "@/server/http/api";
import { myPayoutMethod, setMyPayoutMethod } from "@/server/services/money.service";
import { payoutRequestSchema } from "@/server/validators/schemas";

/** Your payout method for community money (causes, contributions, shop, paid groups): one for all your communities. */
export const GET = withApi({ auth: "required" }, async ({ viewer }) => myPayoutMethod(viewer));

export const PUT = withApi({ auth: "required" }, async ({ req, viewer }) => setMyPayoutMethod(viewer, await readJson(req, payoutRequestSchema)));
