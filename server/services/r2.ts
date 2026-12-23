import "server-only";
import { AwsClient } from "aws4fetch";
import { r2PreviousPublicUrls, r2Config } from "../env";

/**
 * Cloudflare R2 through its S3-compatible API. Only this file talks to it: signed upload links for the
 * browser, deletes, and listing for the nightly clean-up. The secret key never leaves the server.
 */

type Config = NonNullable<ReturnType<typeof r2Config>>;
let cached: { key: string; client: AwsClient } | null = null;

function client(cfg: Config) {
  const key = `${cfg.accessKeyId}:${cfg.secretAccessKey}`;
  if (!cached || cached.key !== key) cached = { key, client: new AwsClient({ accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey, service: "s3", region: "auto" }) };
  return cached.client;
}

const objectUrl = (cfg: Config, key: string, bucket = cfg.bucket) => `${cfg.endpoint}/${bucket}/${key.split("/").map(encodeURIComponent).join("/")}`;

/**
 * Where paid files live (shop digital items, Dec 2026): R2_PRIVATE_BUCKET, a bucket with NO public access, so a file
 * can only be fetched through a short-lived signed link. Without it they go in the main bucket under keys nobody can
 * guess (klique/shop-digital/…), which is weaker: set R2_PRIVATE_BUCKET in production.
 */
export const privateBucket = (): string | null => {
  const cfg = r2Config();
  return cfg ? process.env.R2_PRIVATE_BUCKET?.trim() || cfg.bucket : null;
};
export const isPrivateKey = (key: string) => key.startsWith("klique/shop-digital/");

export const publicUrlFor = (cfg: Config, key: string) => `${cfg.publicUrl}/${key}`;

/** The object key for one of our public URLs (null for anything that isn't ours). */
export function keyFromUrl(url: string): string | null {
  const cfg = r2Config();
  if (!cfg) return null;
  const clean = url.split(/[?#]/)[0];
  // today's address, or one it was served from before (R2_PUBLIC_URL_PREVIOUS): the same file either way
  const base = [cfg.publicUrl, ...r2PreviousPublicUrls()].find((b) => clean.startsWith(`${b}/`));
  if (!base) return null;
  const key = decodeURIComponent(clean.slice(base.length + 1));
  return key.startsWith("klique/") ? key : null;
}

export const CACHE_FOREVER = "public, max-age=31536000, immutable";

/**
 * A link the device can PUT exactly one file to, for 10 minutes. The type, the exact size and the cache header are
 * part of the signature, so the device can't send something bigger or different from what was approved.
 */
export async function presignPut(key: string, contentType: string, size: number, opts: { bucket?: string; cache?: string } = {}): Promise<{ url: string; headers: Record<string, string> }> {
  const cfg = r2Config();
  if (!cfg) throw new Error("R2 isn't configured");
  const u = new URL(objectUrl(cfg, key, opts.bucket));
  u.searchParams.set("X-Amz-Expires", "600");
  const cache = opts.cache ?? CACHE_FOREVER;
  const headers = { "Content-Type": contentType, "Content-Length": String(size), "Cache-Control": cache };
  const signed = await client(cfg).sign(new Request(u, { method: "PUT", headers }), { aws: { signQuery: true, allHeaders: true } });
  // browsers set Content-Length themselves from the body; it still has to match the signed value
  return { url: signed.url, headers: { "Content-Type": contentType, "Cache-Control": cache } };
}

/** A link that downloads one private file for `seconds` (5 minutes by default), saved under `filename`. */
export async function presignGet(key: string, filename: string, bucket: string, seconds = 300): Promise<string> {
  const cfg = r2Config();
  if (!cfg) throw new Error("R2 isn't configured");
  const u = new URL(objectUrl(cfg, key, bucket));
  u.searchParams.set("X-Amz-Expires", String(seconds));
  u.searchParams.set("response-content-disposition", `attachment; filename="${filename.replace(/["\\\r\n]/g, "_")}"`);
  const signed = await client(cfg).sign(new Request(u, { method: "GET" }), { aws: { signQuery: true } });
  return signed.url;
}

/**
 * Write a file the server has checked itself (profile effects), cached forever like every upload. It goes up on a
 * signed link as a plain, exact-length body: sent through the signing client, Next's fetch streams the body
 * without a length, and R2 refuses that (411 Length Required).
 */
export async function putObject(key: string, body: Uint8Array, contentType: string): Promise<string> {
  const cfg = r2Config();
  if (!cfg) throw new Error("R2 isn't configured");
  const bytes = body.slice().buffer; // its own buffer, exactly this long
  const put = await presignPut(key, contentType, bytes.byteLength);
  const res = await fetch(put.url, { method: "PUT", body: bytes, headers: { ...put.headers, "Content-Length": String(bytes.byteLength) } });
  if (!res.ok) throw new Error(`R2 put ${key} failed (${res.status})`);
  return publicUrlFor(cfg, key);
}

export async function deleteObject(key: string, bucket?: string): Promise<void> {
  const cfg = r2Config();
  if (!cfg) return;
  // paid shop files live in the private bucket
  const res = await client(cfg).fetch(objectUrl(cfg, key, bucket ?? (isPrivateKey(key) ? (privateBucket() ?? cfg.bucket) : cfg.bucket)), { method: "DELETE" });
  if (!res.ok && res.status !== 404) throw new Error(`R2 delete ${key} failed (${res.status})`);
}

/** How big one of our stored files is, in bytes (null: not found, or R2 isn't set up). */
export async function objectSize(key: string): Promise<number | null> {
  const cfg = r2Config();
  if (!cfg) return null;
  const res = await client(cfg).fetch(objectUrl(cfg, key), { method: "HEAD" });
  if (!res.ok) return null;
  const n = Number(res.headers.get("content-length"));
  return Number.isFinite(n) ? n : null;
}

/** The first `n` bytes of one of our stored files (null: not found), to see what it really is. */
export async function objectStart(key: string, n = 16): Promise<Uint8Array | null> {
  const cfg = r2Config();
  if (!cfg) return null;
  const res = await client(cfg).fetch(objectUrl(cfg, key), { method: "GET", headers: { Range: `bytes=0-${n - 1}` } });
  if (!res.ok) return null;
  return new Uint8Array(await res.arrayBuffer()).slice(0, n);
}

/** Every object under a prefix, with when it was written. */
export async function listObjects(prefix: string): Promise<{ key: string; lastModified: number; size: number }[]> {
  const cfg = r2Config();
  if (!cfg) return [];
  const out: { key: string; lastModified: number; size: number }[] = [];
  let token: string | null = null;
  do {
    const u = new URL(`${cfg.endpoint}/${cfg.bucket}`);
    u.searchParams.set("list-type", "2");
    u.searchParams.set("prefix", prefix);
    u.searchParams.set("max-keys", "1000");
    if (token) u.searchParams.set("continuation-token", token);
    const res = await client(cfg).fetch(u.toString());
    if (!res.ok) throw new Error(`R2 listing failed (${res.status})`);
    const xml = await res.text();
    for (const m of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
      const block = m[1];
      const key = /<Key>([\s\S]*?)<\/Key>/.exec(block)?.[1];
      const lm = /<LastModified>([\s\S]*?)<\/LastModified>/.exec(block)?.[1];
      const size = Number(/<Size>(\d+)<\/Size>/.exec(block)?.[1] ?? 0);
      if (key) out.push({ key: key.replace(/&amp;/g, "&"), lastModified: lm ? Date.parse(lm) : 0, size });
    }
    token = /<IsTruncated>true<\/IsTruncated>/.test(xml) ? (/<NextContinuationToken>([\s\S]*?)<\/NextContinuationToken>/.exec(xml)?.[1] ?? null) : null;
  } while (token);
  return out;
}
