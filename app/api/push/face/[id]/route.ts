import { withApi } from "@/server/http/api";
import { pushFace } from "@/server/services/push-face.service";

/**
 * A person's face for a phone chat alert (Android): their photo in a circle with the Klique mark on its corner, like
 * Discord's. Public (the phone fetches it with no sign-in) and cached hard: the link carries a tag of the photo, so a
 * new profile photo gets a new link.
 */
export const GET = withApi<{ id: string }, "none">({ auth: "none", limit: { name: "push-face", max: 120, windowMs: 60_000 } }, async ({ params }) => {
  const png = await pushFace(params.id);
  if (!png) return new Response(null, { status: 404, headers: { "Cache-Control": "public, max-age=300" } });
  return new Response(new Uint8Array(png), { headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=604800, s-maxage=2592000, immutable" } });
});
