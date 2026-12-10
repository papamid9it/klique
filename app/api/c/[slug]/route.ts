import { withApi } from "@/server/http/api";
import { scanCommunityQr } from "@/server/services/community-qr.service";

type P = { slug: string };

/** A scanned community QR code: its join card (a private one needs the code in ?k=). */
export const GET = withApi<P, "optional">({ auth: "optional", limit: { name: "community-qr-scan", max: 60, windowMs: 60_000 } }, async ({ params, viewer, req }) =>
  scanCommunityQr(viewer, params.slug, new URL(req.url).searchParams.get("k")),
);
