import "server-only";

/** The GIPHY key, read when asked (a change in Vercel takes effect on its next deploy); null when it isn't set. Never logged. */
export function giphyKey(): string | null {
  const k = (process.env["NEXT_PUBLIC_GIPHY_API_KEY"] ?? "").trim();
  return k && /^[A-Za-z0-9]{16,64}$/.test(k) ? k : null;
}
