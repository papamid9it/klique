import { withApi } from "@/server/http/api";
import { resolvePayoutAccount } from "@/server/services/money.service";

/** The name on a Nigerian bank account, as the bank has it (Settings → Payout method, after 10 digits). */
export const GET = withApi({ auth: "required" }, async ({ req, viewer }) =>
  resolvePayoutAccount(viewer, { bankCode: req.nextUrl.searchParams.get("bankCode") ?? undefined, accountNumber: req.nextUrl.searchParams.get("accountNumber") ?? undefined }),
);
