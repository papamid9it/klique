import { withApi } from "@/server/http/api";
import { giphyKey } from "@/server/services/app-config.service";

/**
 * The GIPHY key for the phone app (Dec 2026): kept only in Vercel (NEXT_PUBLIC_GIPHY_API_KEY, the same one the website
 * uses), so the app needs nothing saved before an update and a new key is just a Vercel change. A GIPHY key is made to
 * live inside apps and web pages (the website already ships it), so handing it to a signed-in app is fine. Null when
 * it isn't set: the app hides its GIPHY tab.
 */
export const GET = withApi({ auth: "required", limit: { name: "giphy-key", max: 30, windowMs: 60_000 } }, async () => ({ key: giphyKey() }));
