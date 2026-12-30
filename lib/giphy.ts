/**
 * GIPHY stickers for the sticker picker: search by word, or trending when nothing's typed. Asked straight from the
 * browser (GIPHY's keys are made for apps), so it costs Klique's server nothing; the pictures come from GIPHY too.
 * Without NEXT_PUBLIC_GIPHY_API_KEY the tab simply doesn't show. Rated PG-13 at most. (The phone app has its own copy.)
 */
const KEY = process.env.NEXT_PUBLIC_GIPHY_API_KEY ?? "";
export const giphyOn = !!KEY;

/** `url`: what's sent (GIPHY's 200px-wide animated WebP, about 270 KB); `thumb`: the tray's (100px, about half that) */
export type GiphySticker = { id: string; url: string; thumb: string; width: number; height: number; title: string };

type Rendition = { webp?: string; url?: string; width?: string; height?: string };
type Raw = { id: string; title?: string; images?: { fixed_width?: Rendition; fixed_width_small?: Rendition } };

/** GIPHY's clean link for one of a sticker's sizes (no tracking part), the WebP when there is one */
function clean(id: string, f: Rendition | undefined): string | null {
  const raw = f?.webp || f?.url;
  const file = raw ? /\/([\w.-]+\.(?:gif|webp))(?:\?|$)/i.exec(raw)?.[1] : null;
  return file && /^[A-Za-z0-9]{6,40}$/.test(id) ? `https://media.giphy.com/media/${id}/${file}` : (raw ?? null);
}

/**
 * Trending, kept for the visit and for 30 minutes on this device (GIPHY's beta key allows about 100 searches an hour;
 * opening the picker again, or the next page load, is free and instant). Searches are kept for the visit too.
 */
type Page = { items: GiphySticker[]; more: boolean };
let trending: Page | null = null;
const searches = new Map<string, Page>();
const TRENDING_KEY = "kq:giphy:trending";
/** GIFs (Dec 2026: a post comment's picture), kept apart from the stickers */
let gifTrending: Page | null = null;
const gifSearches = new Map<string, Page>();
const TRENDING_FOR = 30 * 60 * 1000;
function storedTrending(): Page | null {
  try {
    const raw = sessionStorage.getItem(TRENDING_KEY);
    const v = raw ? (JSON.parse(raw) as { at: number; page: Page }) : null;
    return v && Date.now() - v.at < TRENDING_FOR && v.page.items.every((x) => x.thumb) ? v.page : null;
  } catch {
    return null;
  }
}
let asking: Promise<Page> | null = null;

export async function giphyStickers(q: string, offset = 0): Promise<Page> {
  if (!KEY) return { items: [], more: false };
  const term = q.trim().toLowerCase();
  if (!term && !offset) {
    trending ??= storedTrending();
    if (trending) return trending;
    // one request even if the tray asks while the warm-up is still on its way
    asking ??= askGiphy("", 0).then(
      (page) => {
        trending = page;
        try {
          sessionStorage.setItem(TRENDING_KEY, JSON.stringify({ at: Date.now(), page }));
        } catch {
          /* storage full or blocked: kept for the visit only */
        }
        return page;
      },
      (e) => Promise.reject(e),
    ).finally(() => (asking = null));
    return asking;
  }
  if (!offset && searches.has(term)) return searches.get(term)!;
  const page = await askGiphy(q, offset);
  if (!offset) searches.set(term, page);
  return page;
}

/**
 * The sticker tray opened (on any tab): trending is fetched now and its first pictures start downloading, so the GIPHY
 * tab is already full when it's picked. Costs one request a visit at most.
 */
export function warmGiphy() {
  if (!KEY || typeof window === "undefined") return;
  void giphyStickers("").then(
    (p) => p.items.slice(0, 12).forEach((x) => void Object.assign(new Image(), { decoding: "async", src: x.thumb })),
    () => {},
  );
}

async function askGiphy(q: string, offset: number, kind: "stickers" | "gifs" = "stickers"): Promise<{ items: GiphySticker[]; more: boolean }> {
  const term = q.trim();
  const base = `https://api.giphy.com/v1/${kind}/${term ? "search" : "trending"}`;
  const params = new URLSearchParams({ api_key: KEY, limit: "24", offset: String(offset), rating: "pg-13", lang: "en", ...(term ? { q: term } : {}) });
  const res = await fetch(`${base}?${params}`);
  // say why, so a bad key or the beta key's hourly limit is obvious
  if (res.status === 401 || res.status === 403) throw new Error("GIPHY didn't accept Klique's key. Check the GIPHY key is right.");
  if (res.status === 429) throw new Error("GIFs are busy, try again soon.");
  if (!res.ok) throw new Error(`GIPHY isn't answering right now (${res.status}).`);
  const body = (await res.json()) as { data: Raw[]; pagination?: { total_count?: number; count?: number; offset?: number } };
  const items = body.data.flatMap((g) => {
    const f = g.images?.fixed_width;
    // sent: the same clean link the server keeps. The tray shows the 100px copy (as the phone app does): 24 at a time,
    // so about half the download (roughly 3 MB instead of 6.5 MB a page)
    const url = clean(g.id, f);
    return url ? [{ id: g.id, url, thumb: clean(g.id, g.images?.fixed_width_small) ?? url, width: Number(f?.width) || 200, height: Number(f?.height) || 200, title: g.title ?? "" }] : [];
  });
  const total = body.pagination?.total_count ?? 0;
  return { items, more: offset + items.length < Math.min(total, 500) };
}

/** GIPHY's GIFs (Dec 2026): for a post comment's picture. Trending or a search, kept for the visit like the stickers. */
export async function giphyGifs(q: string, offset = 0): Promise<Page> {
  if (!KEY) return { items: [], more: false };
  const term = q.trim().toLowerCase();
  if (!offset && !term && gifTrending) return gifTrending;
  if (!offset && term && gifSearches.has(term)) return gifSearches.get(term)!;
  const page = await askGiphy(q, offset, "gifs");
  if (!offset) {
    if (term) gifSearches.set(term, page);
    else gifTrending = page;
  }
  return page;
}
