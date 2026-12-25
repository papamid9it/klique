import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { cdn } from "../cdn";
import { splitFocal } from "../focal";
import { LOOK_SCENES } from "../shop-looks-art";
import { LOOK_FONT_FILE, lookFontFits, lookSign, shopLook } from "../shop-looks";
import { drawKey } from "../look-design";
import type { OgData } from "@/server/services/og.service";
import { OG_SIZE, OgCard, type OgPics } from "./cards";

/*
 * Draws a link preview picture (lib/og/cards) and makes it a JPEG well under 300 KB (WhatsApp skips bigger ones).
 * Photos are fetched small and turned into JPEG first (our uploads are WebP, which the drawing can't use); one that
 * doesn't load leaves the clean version, never a broken picture. Figtree for the words, Noto Sans for any letter it
 * lacks (₦, Yoruba's ẹ ọ ṣ…), emoji as pictures.
 */

type Font = { name: string; data: ArrayBuffer; weight?: 400 | 600 | 700 | 800; style?: "normal" };
let base: Promise<Font[]> | null = null;
const bytes = (b: Buffer) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
// each font file is read by its own literal path, so the bundler can see exactly which files the server needs (a path
// built from parts made it trace the whole project)
function baseFonts() {
  base ??= Promise.all([
    readFile(join(process.cwd(), "assets", "og", "figtree-800.ttf")).then((b): Font => ({ name: "Figtree", data: bytes(b), weight: 800 })),
    readFile(join(process.cwd(), "assets", "og", "figtree-600.ttf")).then((b): Font => ({ name: "Figtree", data: bytes(b), weight: 600 })),
    readFile(join(process.cwd(), "assets", "og", "noto-sans-700.ttf")).then((b): Font => ({ name: "Noto Sans", data: bytes(b), weight: 700 })),
  ]).catch((e) => {
    base = null;
    throw e;
  });
  return base;
}

async function loadSharp() {
  try {
    return (await import("sharp")).default;
  } catch {
    return null;
  }
}
type Sharp = NonNullable<Awaited<ReturnType<typeof loadSharp>>>;

/** a photo cut to w×h around the part its owner chose (lib/focal), as a JPEG data address; null if it won't load */
async function photo(url: string | null, w: number, h: number, sharp: Sharp | null): Promise<string | null> {
  if (!url || !sharp) return null;
  try {
    const get = (ms: number) => fetch(cdn(url, { w: Math.min(1280, Math.max(320, w)) }), { signal: AbortSignal.timeout(ms) });
    const res = await get(5000).catch(() => get(3000));
    if (!res.ok) return null;
    const img = sharp(Buffer.from(await res.arrayBuffer())).rotate();
    const { width: rawW = 0, height: rawH = 0, orientation = 1 } = await img.metadata();
    const [W, H] = orientation >= 5 ? [rawH, rawW] : [rawW, rawH];
    if (!W || !H) return null;
    const { x, y, z } = splitFocal(url).focal;
    const aspect = w / h;
    const cropW = Math.max(1, Math.round(Math.min(W, H * aspect) / z));
    const cropH = Math.max(1, Math.min(H, Math.round(cropW / aspect)));
    const jpg = await sharp(await img.toBuffer())
      .extract({ left: Math.round(((W - cropW) * x) / 100), top: Math.round(((H - cropH) * y) / 100), width: cropW, height: cropH })
      .resize(w, h, { fit: "cover" })
      .jpeg({ quality: 76 })
      .toBuffer();
    return `data:image/jpeg;base64,${jpg.toString("base64")}`;
  } catch {
    return null;
  }
}

const sceneOf = (k: string | undefined) => {
  const s = k ? LOOK_SCENES[drawKey(k) ?? k] : null;
  if (!s) return null;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 146" width="1200" height="487">${s.replaceAll("__U__", "og")}</svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
};

/** the pictures a card needs, loaded side by side */
async function picsFor(d: OgData, sharp: Sharp | null): Promise<{ pics: OgPics; extra: Font[] }> {
  const none: OgPics = { main: null, round: null, scene: null, font: null };
  switch (d.kind) {
    case "post": {
      const [main, round] = await Promise.all([photo(d.cover, 432, 630, sharp), photo(d.community.picture, 200, 200, sharp)]);
      return { pics: { ...none, main, round }, extra: [] };
    }
    case "community":
    case "invite": {
      const [main, round] = await Promise.all([photo(d.picture, 1200, 630, sharp), photo(d.picture, 220, 220, sharp)]);
      return { pics: { ...none, main, round }, extra: [] };
    }
    case "event":
      return { pics: { ...none, main: await photo(d.cover, 1200, 630, sharp) }, extra: [] };
    case "profile":
      return { pics: { ...none, round: await photo(d.avatar, 330, 330, sharp) }, extra: [] };
    case "product":
      return { pics: { ...none, main: await photo(d.photo, 432, 300, sharp), scene: sceneOf(d.look?.front) }, extra: [] };
    case "shop": {
      const front = d.look?.front;
      const sign = front ? lookSign(shopLook(front)?.sign ?? "") : null;
      const fontFile = sign && lookFontFits(sign.family, d.shop) ? LOOK_FONT_FILE[sign.family] : undefined;
      const [round, font] = await Promise.all([photo(d.picture, 220, 220, sharp), fontFile ? readFile(join(process.cwd(), "public", "fonts", "looks", `${fontFile}.ttf`)).then(bytes, () => null) : Promise.resolve(null)]);
      return { pics: { ...none, round, scene: sceneOf(front), font: font ? "LookSign" : null }, extra: font ? [{ name: "LookSign", data: font, weight: 400 }] : [] };
    }
    default:
      return { pics: none, extra: [] };
  }
}

/** a JPEG under ~280 KB */
async function toJpeg(png: ArrayBuffer, sharp: Sharp | null): Promise<{ body: Uint8Array; type: string }> {
  if (!sharp) return { body: new Uint8Array(png), type: "image/png" };
  let q = 82;
  let out = await sharp(Buffer.from(png)).jpeg({ quality: q, mozjpeg: true }).toBuffer();
  while (out.length > 280_000 && q > 50) {
    q -= 12;
    out = await sharp(Buffer.from(png)).jpeg({ quality: q, mozjpeg: true }).toBuffer();
  }
  return { body: new Uint8Array(out), type: "image/jpeg" };
}

export async function renderOg(d: OgData): Promise<{ body: Uint8Array; type: string; missing: boolean }> {
  const sharp = await loadSharp();
  const [fonts, { pics, extra }] = await Promise.all([baseFonts(), picsFor(d, sharp)]);
  const draw = async (p: OgPics, emoji: boolean) => {
    const res = new ImageResponse(<OgCard d={d} pics={p} />, { ...OG_SIZE, fonts: [...fonts, ...extra], ...(emoji ? { emoji: "twemoji" as const } : {}) });
    return res.arrayBuffer();
  };
  // a picture that won't draw, or emoji that won't load: the same card without them
  const png = await draw(pics, true)
    .catch(() => draw(pics, false))
    .catch(() => draw({ main: null, round: null, scene: null, font: null }, false));
  const wanted = d.kind === "post" ? !!d.cover : d.kind === "event" ? !!d.cover : d.kind === "product" ? !!d.photo : false;
  return { ...(await toJpeg(png, sharp)), missing: wanted && !pics.main };
}
