import { withApi } from "@/server/http/api";
import { communityQr, renewCommunityQr } from "@/server/services/community-qr.service";

type P = { slug: string };

/** The community's QR code link (a private one's members only). */
export const GET = withApi<P, "optional">({ auth: "optional" }, async ({ params, viewer }) => communityQr(viewer, params.slug));

/** A new code for a private community: old QR codes stop working (owner and admins). */
export const POST = withApi<P, "required">({ auth: "required", limit: { name: "community-qr", max: 10, windowMs: 60 * 60_000 } }, async ({ params, viewer }) => renewCommunityQr(viewer, params.slug));
