/**
 * GIPHY stickers for the sticker picker: search by word, or trending when nothing's typed. Asked straight from the
 * browser (GIPHY's keys are made for apps), so it costs Klique's server nothing; the pictures come from GIPHY too.
 * Without NEXT_PUBLIC_GIPHY_API_KEY the tab simply doesn't show. Rated PG-13 at most. (The phone app has its own copy.)
 */
const KEY = process.env.NEXT_PUBLIC_GIPHY_API_KEY ?? "";
export const giphyOn = !!KEY;

export type GiphySticker = { id: string; url: string; width: number; height: number; title: string };

type Raw = { id: string; title?: string; images?: { fixed_width?: { webp?: string; url?: string; width?: string; height?: string } } };

/** Trending, kept for the visit (GIPHY's beta key allows about 100 searches an hour; opening the picker again is free). */
let trending: { items: GiphySticker[]; more: boolean } | null = null;

export async function giphyStickers(q: string, offset = 0): Promise<{ items: GiphySticker[]; more: boolean }> {
  if (!KEY) return { items: [], more: false };
  if (!q.trim() && !offset && trending) return trending;
  const page = await askGiphy(q, offset);
  if (!q.trim() && !offset) trending = page;
  return page;
}

async function askGiphy(q: string, offset: number): Promise<{ items: GiphySticker[]; more: boolean }> {
  const term = q.trim();
  const base = term ? "https://api.giphy.com/v1/stickers/search" : "https://api.giphy.com/v1/stickers/trending";
  const params = new URLSearchParams({ api_key: KEY, limit: "24", offset: String(offset), rating: "pg-13", lang: "en", ...(term ? { q: term } : {}) });
  const res = await fetch(`${base}?${params}`);
  // say why, so a bad key or the beta key's hourly limit is obvious
  if (res.status === 401 || res.status === 403) throw new Error("GIPHY didn't accept Klique's key. Check the GIPHY key is right.");
  if (res.status === 429) throw new Error("GIFs are busy, try again soon.");
  if (!res.ok) throw new Error(`GIPHY isn't answering right now (${res.status}).`);
  const body = (await res.json()) as { data: Raw[]; pagination?: { total_count?: number; count?: number; offset?: number } };
  const items = body.data.flatMap((g) => {
    const f = g.images?.fixed_width;
    const raw = f?.webp || f?.url;
    // the same clean link the server keeps (no tracking part): what shows in the tray is already loaded when it's sent
    const file = raw ? /\/([\w.-]+\.(?:gif|webp))(?:\?|$)/i.exec(raw)?.[1] : null;
    const url = file && /^[A-Za-z0-9]{6,40}$/.test(g.id) ? `https://media.giphy.com/media/${g.id}/${file}` : raw;
    return url ? [{ id: g.id, url, width: Number(f?.width) || 200, height: Number(f?.height) || 200, title: g.title ?? "" }] : [];
  });
  const total = body.pagination?.total_count ?? 0;
  return { items, more: offset + items.length < Math.min(total, 500) };
}
