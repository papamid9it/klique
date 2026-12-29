import { suspendedText } from "@/lib/constants";
import { unstable_rethrow } from "next/navigation";
import { after, NextResponse, type NextRequest } from "next/server";
import { ZodError, type ZodType } from "zod";
import { connectDb } from "../db";
import { allowedOrigins, r2Config, r2PreviousPublicUrls } from "../env";
import { tokenFromRequest, verifySession } from "../auth/session";
import { User, type IUser } from "../models/User";
import { ApiError, unauthorized } from "./errors";
import { rateLimit, rateLimitShared } from "./rate-limit";

/** signed-out requests a minute from one address (see withApi) */
const ANON_PER_MINUTE = 300;
import { maybeRunReminders } from "../services/reminders.service";
import { getCategories } from "../services/categories.service";
import { isAdult } from "../policies/adult";
import { MIN_AGE } from "@/lib/constants";
import type { Envelope } from "@/lib/types";

/* ------------------------------------------------------------------ */
/* Responses                                                           */
/* ------------------------------------------------------------------ */

/**
 * Pictures saved with an old address (R2_PUBLIC_URL_PREVIOUS, e.g. the bucket's r2.dev one) go out on today's
 * (R2_PUBLIC_URL, our own domain), so every picture anyone sees is served through Cloudflare and checked by its CSAM
 * Scanning Tool. Nothing saved is changed: only what's sent. Only "…/klique/…" upload paths are touched.
 */
function withCurrentMedia(json: string): string {
  const now = r2Config()?.publicUrl;
  if (!now) return json;
  let out = json;
  for (const old of r2PreviousPublicUrls()) if (old !== now) out = out.split(`${old}/klique/`).join(`${now}/klique/`);
  return out;
}

export function respond<T>(data: T, init?: { status?: number; message?: string }) {
  const body: Envelope<T> = { success: true, data, ...(init?.message ? { message: init.message } : {}) };
  if (!r2PreviousPublicUrls().length) return NextResponse.json(body, { status: init?.status ?? 200, headers: { "Cache-Control": "no-store" } });
  return new NextResponse(withCurrentMedia(JSON.stringify(body)), { status: init?.status ?? 200, headers: { "Cache-Control": "no-store", "Content-Type": "application/json" } });
}

export const created = <T>(data: T, message?: string) => respond(data, { status: 201, message });

export function failure(status: number, message: string, errors?: Record<string, string>, code?: string) {
  return NextResponse.json(
    { success: false, data: null, message, ...(errors ? { errors } : {}), ...(code ? { code } : {}) },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

/* ------------------------------------------------------------------ */
/* Request parsing & validation                                        */
/* ------------------------------------------------------------------ */

const MAX_BODY_BYTES = 64 * 1024;

export async function readJson<T>(req: NextRequest, schema: ZodType<T>): Promise<T> {
  const type = req.headers.get("content-type") ?? "";
  if (!type.toLowerCase().includes("application/json")) {
    throw new ApiError(415, "Send the request body as application/json.");
  }
  const text = await req.text();
  if (text.length > MAX_BODY_BYTES) throw new ApiError(413, "That request is too large.");
  let raw: unknown;
  try {
    raw = text ? JSON.parse(text) : {};
  } catch {
    throw new ApiError(400, "The request body isn't valid JSON.");
  }
  return schema.parse(raw);
}

export function readQuery<T>(req: NextRequest, schema: ZodType<T>): T {
  return schema.parse(Object.fromEntries(req.nextUrl.searchParams.entries()));
}

function zodToErrors(err: ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of err.issues) {
    const key = issue.path.join(".") || "_";
    if (!(key in out)) out[key] = issue.message;
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Security helpers                                                    */
/* ------------------------------------------------------------------ */

export function clientIp(req: NextRequest): string {
  return (
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip") ||
    "unknown"
  );
}

/**
 * CSRF defence for cookie-authenticated browser requests. Bearer-token clients
 * (mobile/desktop) are exempt — they don't use ambient credentials.
 * Browsers always send Origin on cross-site mutating requests.
 */
function assertTrustedOrigin(req: NextRequest, usedBearer: boolean) {
  if (usedBearer) return;
  const origin = req.headers.get("origin");
  if (!origin) return;
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  let originHost = "";
  try {
    originHost = new URL(origin).host;
  } catch {
    throw new ApiError(403, "Blocked: invalid origin.", { code: "bad_origin" });
  }
  if (originHost === host) return;
  if (allowedOrigins().includes(origin.replace(/\/$/, ""))) return;
  throw new ApiError(403, "Blocked: this origin isn't allowed to call the API.", { code: "bad_origin" });
}

/** What someone with no date of birth may still do: see and change their own account (to add it), sign in or out, and delete it (the stores require deletion to always be reachable). */
function DOB_FREE(req: NextRequest) {
  const path = req.nextUrl.pathname;
  return path === "/api/me" || path === "/api/me/delete" || path.startsWith("/api/auth/") || path === "/api/realtime/token" || path === "/api/app/version" || path === "/api/app/mobile-version";
}

/* ------------------------------------------------------------------ */
/* The wrapper                                                         */
/* ------------------------------------------------------------------ */

type AuthMode = "required" | "optional" | "none";

export interface ApiContext<P, A extends AuthMode> {
  req: NextRequest;
  params: P;
  viewer: A extends "required" ? IUser : IUser | null;
  ip: string;
}

interface Options<A extends AuthMode> {
  auth: A;
  /** seconds a CDN / browser may reuse an anonymous GET response (signed-in requests are never cached) */
  publicCache?: number;
  /** per-IP limit for this endpoint */
  limit?: { name: string; max: number; windowMs: number };
}

type Handler<P, A extends AuthMode> = (ctx: ApiContext<P, A>) => Promise<Response | unknown>;

/**
 * Wraps a route handler with: origin check → rate limit → DB connection →
 * authentication → handler → uniform JSON envelope and error mapping.
 * Every endpoint goes through here, so authorization can't be forgotten at the edge —
 * resource-level checks live in server/policies and are enforced in services.
 */
export function withApi<P = Record<string, never>, A extends AuthMode = "optional">(
  opts: Options<A>,
  handler: Handler<P, A>,
) {
  return async (req: NextRequest, routeCtx: { params: Promise<P> }): Promise<Response> => {
    try {
      const ip = clientIp(req);
      const mutating = !["GET", "HEAD", "OPTIONS"].includes(req.method);
      const tok = tokenFromRequest(req);

      if (mutating) assertTrustedOrigin(req, tok?.via === "bearer");
      // the rate limit (a trip to Redis) is checked alongside the database work below, and still before the handler runs
      const limited = opts.limit ? rateLimitShared(`${opts.limit.name}:${ip}`, opts.limit.max, opts.limit.windowMs) : null;
      limited?.catch(() => undefined);

      await connectDb();
      // the admin's category list, for validators and helpers (cached): fetched alongside who's asking, not before
      const categories = getCategories();
      categories.catch(() => undefined);

      let viewer: IUser | null = null;
      if (opts.auth !== "none" && tok) {
        const claims = await verifySession(tok.token);
        if (claims) {
          const user = await User.findById(claims.sub).lean<IUser>();
          if (user && user.tokenVersion === claims.tv) viewer = user;
          // "online now" (the dot others see, and @here): at most one write a minute per person, never in the way. It runs
          // with after(): a fire-and-forget write could be frozen with the function once the answer went out, and then
          // someone who'd just come back looked offline for minutes.
          if (viewer && (!viewer.lastSeenAt || Date.now() - +viewer.lastSeenAt > 60_000)) {
            const id = viewer._id;
            const seen = () => User.updateOne({ _id: id }, { $set: { lastSeenAt: new Date() } }).then(() => undefined, () => undefined);
            try {
              after(seen);
            } catch {
              void seen();
            }
          }
          if (viewer?.suspendedAt) throw new ApiError(403, suspendedText(), { code: "suspended" });
          // no date of birth yet (a Google sign-up, or an account from before it was asked): nothing else until it's
          // given, so age rules (18+ communities, kliques) always have it. The site and app show "When's your birthday?"
          if (viewer && !viewer.dob && !DOB_FREE(req)) throw new ApiError(428, "Add your date of birth to carry on.", { code: "dob_required" });
          // Klique is for adults (the Terms: 18+). An account from before that was checked, under 18: only its own
          // account (to see this, sign out or delete it), nothing else.
          if (viewer?.dob && !isAdult(viewer) && !DOB_FREE(req)) throw new ApiError(403, `Klique is for people ${MIN_AGE} or older.`, { code: "under_age" });
        }
      }
      if (opts.auth === "required" && !viewer) throw unauthorized();
      // signed-out visitors (Dec 2026, Jonah): at most 300 requests a minute from one address, a backstop beside Vercel's
      // firewall. Kept on each server (no trip to Redis per visit). Never a signed-in person (they're counted by their
      // own limits), and never a webhook or cron (those don't come through here)
      if (!viewer) rateLimit(`anon:${ip}`, ANON_PER_MINUTE, 60_000);
      await categories;
      if (limited) await limited;

      const params = (await routeCtx.params) as P;
      const out = await handler({ req, params, viewer: viewer as ApiContext<P, A>["viewer"], ip });
      // background jobs that piggyback on traffic (event reminders); never slows or fails the response
      try {
        after(() => maybeRunReminders().catch((err) => console.warn("[reminders]", (err as Error)?.message)));
      } catch {
        /* outside a request scope (tests): skip */
      }
      const res = out instanceof Response ? out : respond(out);
      if (opts.publicCache && req.method === "GET" && !tok && res.ok) {
        res.headers.set("Cache-Control", `public, max-age=${Math.min(opts.publicCache, 15)}, s-maxage=${opts.publicCache}, stale-while-revalidate=${opts.publicCache * 4}`);
        res.headers.append("Vary", "Cookie, Authorization");
      }
      return res;
    } catch (err) {
      // Next.js signals (a route reading the request while being prerendered at build time, notFound, redirect…)
      // aren't errors: hand them back to Next instead of logging them and answering 500
      unstable_rethrow(err);
      return toErrorResponse(err);
    }
  };
}

function toErrorResponse(err: unknown): Response {
  if (err instanceof ApiError) return failure(err.status, err.message, err.errors, err.code);

  if (err instanceof ZodError) {
    const errors = zodToErrors(err);
    return failure(422, Object.values(errors)[0] ?? "Please check the highlighted fields.", errors, "validation_failed");
  }

  const e = err as { code?: number; keyPattern?: Record<string, unknown>; name?: string };
  if (e?.code === 11000) {
    const field = Object.keys(e.keyPattern ?? {})[0];
    const message =
      field === "email"
        ? "An account with that email already exists."
        : field === "handle"
          ? "That handle is already taken."
          : field === "slug"
            ? "That name is already in use — try another."
            : "That already exists.";
    const errors = field && ["email", "handle"].includes(field) ? { [field]: message } : undefined;
    return failure(409, message, errors, "duplicate");
  }
  if (e?.name === "ValidationError") return failure(422, "Some details aren't valid.", undefined, "validation_failed");
  if (e?.name === "CastError") return failure(404, "We couldn't find that.", undefined, "not_found");

  // Unknown: log for operators, never leak internals to clients.
  console.error("[api] unhandled error:", err);
  return failure(500, "Something went wrong on our side. Please try again.", undefined, "internal_error");
}
