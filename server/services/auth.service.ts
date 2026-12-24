import { joinKlique } from "./klique.service";
import { unreadNotificationCount } from "./notifications.service";
import type { z } from "zod";
import { ApiError } from "../http/errors";
import { dummyHash, hashPassword, verifyPassword } from "../auth/password";
import { signSession } from "../auth/session";
import { User, type IUser } from "../models/User";
import { assertNotSuspended } from "../policies/account";
import type { loginSchema, signupSchema } from "../validators/schemas";
import { toMe } from "../serializers";
import { assertPlace } from "./helpers";
import { sendVerification } from "./account.service";
import { unreadTotal } from "./messaging.service";
import type { UserMe } from "@/lib/types";
import { MIN_SIGNUP_AGE, tooYoungText } from "@/lib/constants";
import { ageOn } from "../policies/adult";
import { cacheDel, cacheGet, cacheSet } from "../cache";

export interface AuthResult {
  user: UserMe;
  /** For native/desktop clients: send as `Authorization: Bearer <token>`. Web uses the cookie. */
  token: string;
}

export async function signup(input: z.infer<typeof signupSchema>): Promise<AuthResult & { _id: string }> {
  const [emailTaken, handleTaken] = await Promise.all([
    User.exists({ email: input.email }),
    User.exists({ handle: input.handle }),
  ]);
  assertPlace(input, true);
  if ((ageOn(new Date(`${input.dob}T00:00:00Z`)) ?? 0) < MIN_SIGNUP_AGE) throw new ApiError(422, tooYoungText(), { errors: { dob: tooYoungText() }, code: "too_young" });
  const errors: Record<string, string> = {};
  if (emailTaken) errors.email = "An account with that email already exists.";
  if (handleTaken) errors.handle = "That handle is already taken.";
  if (Object.keys(errors).length) throw new ApiError(409, Object.values(errors)[0], { errors, code: "duplicate" });

  // two sign-ups with the same email or handle at the same moment: the second hears it's taken, not a crash
  const user = await User.create({
    joinTip: "pending",
    email: input.email,
    passwordHash: await hashPassword(input.password),
    displayName: input.displayName,
    handle: input.handle,
    country: input.country,
    region: input.region,
    city: input.city,
    dob: new Date(`${input.dob}T00:00:00Z`),
    dobSetAt: new Date(),
  }).catch((e: { code?: number; keyPattern?: Record<string, unknown> }) => {
    if (e?.code !== 11000) throw e;
    const field = e.keyPattern && "handle" in e.keyPattern ? "handle" : "email";
    const msg = field === "handle" ? "That handle is already taken." : "An account with that email already exists.";
    throw new ApiError(409, msg, { errors: { [field]: msg }, code: "duplicate" });
  });
  const lean = user.toObject() as IUser;
  await joinKlique(user._id); // everyone's in Klique, from the start
  await sendVerification(lean);
  return { _id: String(user._id), user: toMe(lean, 0), token: await signSession(String(user._id), user.tokenVersion) };
}

/**
 * Wrong passwords for one account, from anywhere (Dec 2026): after 10 in 15 minutes it pauses, whatever IP they come
 * from (the per-IP limit alone let someone guess from many addresses). Only failures count, and "Forgot your password?"
 * always works, so it can't be used to lock someone out for long.
 */
const LOGIN_FAILS = 10;
const LOGIN_PAUSE_SEC = 15 * 60;
const failKey = (email: string) => `login-fail:${email.trim().toLowerCase()}`;

export async function login(input: z.infer<typeof loginSchema>): Promise<AuthResult & { _id: string }> {
  const fails = (await cacheGet<number>(failKey(input.email)).catch(() => null)) ?? 0;
  if (fails >= LOGIN_FAILS) throw new ApiError(429, "Too many wrong passwords for this account. Try again in 15 minutes, or choose “Forgot your password?”.", { code: "login_paused" });
  const user = await User.findOne({ email: input.email }).select("+passwordHash").lean<IUser>();

  if (user && !user.passwordHash) {
    throw new ApiError(401, "This account signs in with Google. Use \"Continue with Google\", or choose \"Forgot your password?\" to set a password.", { code: "use_google" });
  }

  // Always run one bcrypt comparison so timing doesn't reveal whether the email exists.
  const ok = await verifyPassword(input.password, user?.passwordHash ?? (await dummyHash()));
  if (!user || !ok) {
    await cacheSet(failKey(input.email), fails + 1, LOGIN_PAUSE_SEC).catch(() => {});
    throw new ApiError(401, "That email and password don't match.", { code: "bad_credentials" });
  }
  if (fails) void cacheDel(failKey(input.email)).catch(() => {});
  assertNotSuspended(user);

  return {
    _id: String(user._id),
    user: toMe(user, await unreadTotal(user._id), await unreadNotificationCount(user._id)),
    token: await signSession(String(user._id), user.tokenVersion),
  };
}

/** Invalidate every token issued to this user (used by "sign out everywhere"). */
export async function revokeAllSessions(userId: string) {
  await User.updateOne({ _id: userId }, { $inc: { tokenVersion: 1 } });
}
