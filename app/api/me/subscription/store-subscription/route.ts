import { readJson, withApi } from "@/server/http/api";
import { mySubscription } from "@/server/services/subscriptions.service";
import { verifyStoreSubscription } from "@/server/services/store-subscriptions.service";
import { storeSubscriptionSchema } from "@/server/validators/schemas";
import { User, type IUser } from "@/server/models/User";

/**
 * A Lite or Pro subscription the phone app bought, upgraded or restored (Dec 2026: auto-renewing in Apple's and Google's
 * stores). Only what the store itself says counts. Answers with the person's plan as it now is.
 */
export const POST = withApi({ auth: "required" }, async ({ req, viewer }) => {
  await verifyStoreSubscription(viewer, await readJson(req, storeSubscriptionSchema));
  const me = (await User.findById(viewer._id).lean<IUser>()) ?? viewer;
  return mySubscription(me);
});
