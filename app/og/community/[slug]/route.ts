import { communityOg } from "@/server/services/og.service";

/** A community's old share picture address (links shared before Dec 2026): it goes to the new picture (server/services/og.service). */
export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const r = await communityOg(slug);
  return new Response(null, { status: 307, headers: { location: new URL(r.image, req.url).toString(), "cache-control": "public, max-age=600, s-maxage=600" } });
}
