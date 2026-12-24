import { postOg } from "@/server/services/og.service";

/** A post's old share picture address (links shared before Dec 2026): it goes to the new picture (server/services/og.service). */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = await postOg(id);
  return new Response(null, { status: 307, headers: { location: new URL(r.image, req.url).toString(), "cache-control": "public, max-age=600, s-maxage=600" } });
}
