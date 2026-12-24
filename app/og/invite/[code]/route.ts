import { inviteOg } from "@/server/services/og.service";

/** An invite's old share picture address (links shared before Dec 2026): it goes to the new picture (server/services/og.service). */
export async function GET(req: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const r = await inviteOg(code);
  return new Response(null, { status: 307, headers: { location: new URL(r.image, req.url).toString(), "cache-control": "public, max-age=600, s-maxage=600" } });
}
