import { NextResponse, type NextRequest } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { connectDb } from "@/server/db";
import { cronSecret } from "@/server/env";

/**
 * The one daily job (Dec 2026): Vercel's plan runs crons once a day, so everything daily runs from here, each job on
 * its own (one failing never stops the others), and the result says how each went. The old routes
 * (/api/cron/media-cleanup, event-sources, hype-topups, gift-payouts, reminders) still work on their own.
 *  - media clean-up (uploads nothing uses any more)
 *  - finding events from the saved sources
 *  - Hype top-ups that were paid but never credited
 *  - store subscriptions about to end, checked again with Apple and Google
 *  - shops over their room for digital files: notices, then hiding the newest products past it
 *  - monthly paid groups: renewals, warnings and lapses
 *  - event reminders (they also run all day while people use the site, and from cron-job.org if set up)
 *  - today's naira-dollar rate (open.er-api.com, backup currency-api)
 *  - award payouts whose payout day has come (the 10th, two months after the request: lib/gifts)
 * Pass the CRON_SECRET as `Authorization: Bearer <secret>` (Vercel's cron does) or `?secret=`.
 */
export const maxDuration = 300;

function authorised(req: NextRequest) {
  const secret = cronSecret();
  if (!secret) return false;
  const given = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? req.nextUrl.searchParams.get("secret") ?? "";
  const a = Buffer.from(given);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** run one job; whatever happens, it's reported and the rest carry on */
async function job(name: string, run: () => Promise<unknown>) {
  const started = Date.now();
  try {
    return { name, ok: true, ms: Date.now() - started, result: await run() };
  } catch (e) {
    console.error(`[cron daily] ${name} failed:`, (e as Error)?.message);
    return { name, ok: false, ms: Date.now() - started, error: (e as Error)?.message ?? "failed" };
  }
}

export async function GET(req: NextRequest) {
  if (!authorised(req)) return NextResponse.json({ success: false, message: "Not allowed." }, { status: 401 });
  await connectDb();
  const now = new Date();
  // side by side (each is independent), so a slow one doesn't hold the others back
  const jobs = await Promise.all([
    job("media-cleanup", async () => (await import("@/server/services/media-sweep")).sweepOrphanedUploads({ dryRun: false })),
    job("event-sources", async () => (await import("@/server/services/event-import.service")).nightlyFinder()),
    job("hype-topups", async () => (await import("@/server/services/gifts.service")).retryStuckTopups()),
    // gifts to causes left half way (the server stopped between taking the Hype and counting it)
    job("cause-gifts", async () => (await import("@/server/services/causes.service")).recoverCauseGifts()),
    job("store-subscriptions", async () => (await import("@/server/services/store-subscriptions.service")).checkStoreSubscriptions()),
    job("shop-storage", async () => (await import("@/server/services/shop-storage.service")).checkShopStorage(now)),
    job("group-renewals", async () => (await import("@/server/services/group-renewals.service")).renewGroupPasses(now)),
    job("reminders", async () => (await import("@/server/services/reminders.service")).runReminders()),
    // today's naira-dollar rate (lib/fx): kept unless it's missing or jumped too far
    job("fx-rate", async () => (await import("@/server/services/fx.service")).refreshFx()),
    // award payouts whose day has come (each has its own: the 10th, two months after it was asked for); checked daily
    job("gift-payouts", async () => (await import("@/server/services/gifts.service")).monthlyGiftPayouts(now)),
  ]);
  return NextResponse.json({ success: jobs.every((j) => j.ok), jobs });
}
