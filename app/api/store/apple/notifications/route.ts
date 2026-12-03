import { NextResponse, type NextRequest } from "next/server";
import { connectDb } from "@/server/db";
import { appleNotification } from "@/server/services/store-subscriptions.service";

/**
 * Apple's App Store Server Notifications (V2): a subscription renewed, was cancelled, failed to renew, was refunded…
 * Set this address in App Store Connect → App Information → App Store Server Notifications (production, and sandbox
 * for testing). Nothing in the message is believed: its subscription is looked up with Apple (store-subscriptions).
 * Apple retries until it gets a 200, so anything we can't use is still answered 200; only an outage answers 500.
 */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as { signedPayload?: unknown } | null;
  if (!body || typeof body.signedPayload !== "string" || body.signedPayload.length > 200_000) return NextResponse.json({ ok: true });
  await connectDb();
  try {
    await appleNotification(body.signedPayload);
  } catch (e) {
    console.warn("[store] Apple notification failed", e instanceof Error ? e.message : e);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
