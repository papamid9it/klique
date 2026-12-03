import { NextResponse, type NextRequest } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { connectDb } from "@/server/db";
import { googleNotification } from "@/server/services/store-subscriptions.service";

/**
 * Google Play's real-time developer notifications, pushed by Pub/Sub: a subscription renewed, was cancelled, went on
 * hold, was revoked… Set up in Play Console → Monetization setup → Real-time developer notifications, with a Pub/Sub
 * push subscription to this address plus `?token=<GOOGLE_RTDN_TOKEN>` (a long random secret set on the server).
 * Nothing in the message is believed: its purchase token is looked up with Google (store-subscriptions).
 * Pub/Sub retries anything but a 2xx, so what we can't use is still answered 200; only an outage answers 500.
 */
function allowed(req: NextRequest) {
  const want = process.env.GOOGLE_RTDN_TOKEN ?? "";
  if (!want) return true; // not set: still safe (every token is checked with Google), just open to noise
  const given = Buffer.from(req.nextUrl.searchParams.get("token") ?? "");
  const secret = Buffer.from(want);
  return given.length === secret.length && timingSafeEqual(given, secret);
}

export async function POST(req: NextRequest) {
  if (!allowed(req)) return NextResponse.json({ ok: false }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { message?: { data?: unknown } } | null;
  const data = body?.message?.data;
  if (typeof data !== "string" || data.length > 100_000) return NextResponse.json({ ok: true });
  await connectDb();
  try {
    await googleNotification({ data });
  } catch (e) {
    console.warn("[store] Google notification failed", e instanceof Error ? e.message : e);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
