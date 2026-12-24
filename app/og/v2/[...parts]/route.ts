import type { NextRequest } from "next/server";
import { clientIp } from "@/server/http/api";
import { rateLimit } from "@/server/http/rate-limit";
import { renderOg } from "@/lib/og/render";
import { HOME_OG, ogForRoute, privateOg, type OgResult } from "@/server/services/og.service";

/*
 * A link preview picture (server/services/og.service, lib/og): /og/v2/<kind>/<key>/<version>, or /og/v2/private and
 * /og/v2/home. Whatever address is asked for, what it shows is checked again here as a signed-out visitor would see it:
 * guessing an address for something private only ever gets the plain "Private on Klique" picture. The CDN keeps each
 * one for ten minutes, so one made private stops showing from our side within about that.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ parts: string[] }> }) {
  const [kind = "private", rawKey = "", version = ""] = (await params).parts ?? [];
  const key = decodeURIComponent(rawKey);
  let found: OgResult;
  try {
    // an invite key is checked against the database: not too often from one address
    if (kind === "invite" || kind === "qr") rateLimit(`og-key:${clientIp(req)}`, 60, 60_000);
    found = kind === "home" ? HOME_OG : kind === "private" ? privateOg() : await ogForRoute(kind, key);
  } catch {
    found = privateOg();
  }
  const { body, type, missing } = await renderOg(found.data).catch(async () => renderOg(privateOg().data));
  const current = found.image.endsWith(`/${version}`) || found.data.kind === "private" || found.data.kind === "home";
  return new Response(body as unknown as BodyInit, {
    headers: {
      "content-type": type,
      // a photo that didn't load this time, or an old version: try again soon
      "cache-control": missing || !current ? "public, max-age=60, s-maxage=60" : "public, max-age=600, s-maxage=600, stale-while-revalidate=60",
      "x-robots-tag": "noindex",
    },
  });
}
