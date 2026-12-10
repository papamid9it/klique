import { withApi } from "@/server/http/api";
import { finishJoinTip } from "@/server/services/onboarding.service";

/** The first-time "join your first community" tour on Home is done or skipped (once per account, any device). */
export const POST = withApi({ auth: "required" }, async ({ viewer }) => finishJoinTip(viewer));
