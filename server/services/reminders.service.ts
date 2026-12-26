import "server-only";
import { Event, type IEvent } from "../models/Event";
import { JobRun } from "../models/JobRun";
import { Rsvp } from "../models/Rsvp";
import { when } from "./events.service";
import { notifyNow } from "./push.service";
import { runCrewReminders } from "./crews.service";
import { runAdLifecycle } from "./ad-campaigns.service";
import { runStyleLifecycle } from "./wallet.service";
import { runPlanLifecycle, runPlanReminders } from "./subscriptions.service";

/**
 * "Starting soon" reminders to everyone going, on their phones (mobile app) and browsers (desktop and web app).
 * Each event is reminded once: it is claimed before its notifications go out.
 */
const LEAD_MS = 75 * 60 * 1000;

export async function runReminders(): Promise<{ events: number; notified: number }> {
  const now = new Date();
  // with a time: about an hour before. With no time (Dec 2026): on the morning of its day, once its 9am has come
  // (it's saved as 9am in its own zone), for up to three hours, worded without a time
  const due = await Event.find({
    cancelled: false,
    review: null,
    reminderSentAt: null,
    $or: [
      { timeSet: { $ne: false }, startsAt: { $gt: now, $lte: new Date(+now + LEAD_MS) } },
      { timeSet: false, startsAt: { $lte: now, $gt: new Date(+now - 3 * 60 * 60 * 1000) } },
    ],
  })
    .limit(200)
    .lean<IEvent[]>();

  let notified = 0;
  for (const e of due) {
    // claim it first so two overlapping runs can't both send
    const claimed = await Event.updateOne({ _id: e._id, reminderSentAt: null }, { $set: { reminderSentAt: now } });
    if (!claimed.modifiedCount) continue;
    const going = await Rsvp.find({ eventId: e._id, status: "going" }).select("userId").lean<{ userId: IEvent["_id"] }[]>();
    await notifyNow(
      going.map((g) => g.userId),
      e.timeSet === false
        ? { title: "Today", body: e.title, data: { type: "event", id: String(e._id) } }
        : { title: "Starting soon", body: `${e.title} · ${when(e.startsAt, e.timeZone)}`, data: { type: "event", id: String(e._id) } },
      // push only (Dec 2026): a reminder isn't kept in Notifications
      { category: "events", ref: `event:${String(e._id)}`, image: e.coverImage ?? null, action: { kind: "event", eventId: String(e._id) }, noInbox: true },
    );
    notified += going.length;
  }
  // shop sales set to start later: members hear when they start (Dec 2026)
  await (await import("./shop.service")).startDueSales(now).catch((e) => console.warn("[shop sales]", (e as Error).message));
  // sent orders: a reminder a day before, then closed as done 3 days after Sent (Dec 2026)
  await (await import("./shop-orders.service")).runOrderClosing(now).catch((e) => console.warn("[shop orders]", (e as Error).message));
  // the evening before (Dec 2026, Jonah): 6pm where the event is, "Tomorrow at 7pm" / "Tomorrow"
  notified += await runEveReminders(now).catch((e) => (console.warn("[eve reminders]", (e as Error).message), 0));
  // Event reminders bots: the week's events, Monday mornings
  await (await import("./event-digest.service")).runEventDigests(now).catch((e) => console.warn("[event digest]", (e as Error).message));
  // kliques hear about an hour before their own meetup time
  notified += await runCrewReminders(now);
  // ads: "ends tomorrow" and "ended" (with results)
  notified += await runAdLifecycle(now);
  // Hype: styles from before unlocks existed, "ends in 3 days", auto-renew or take off
  notified += await runStyleLifecycle(now);
  // Lite/Pro: plans that ran out go back to Free
  notified += await runPlanLifecycle(now);
  // and "ends in 3 days" / "ends tomorrow" for plans that don't renew by themselves
  notified += await runPlanReminders(now);
  // threads nobody replied to (older than 10 minutes) go
  await (await import("./channels.service")).sweepEmptyThreads().catch((e) => console.warn("[threads] sweep:", (e as Error).message));
  await (await import("./channels.service")).sweepLiveChats().catch((e) => console.warn("[live] chat sweep:", (e as Error).message));
  // a klique's chat is about to disappear by itself: its files go from storage first
  await (await import("./crew-chat-purge")).sweepExpiringCrewFiles(now).catch((e) => console.warn("[kliques] file sweep:", (e as Error).message));
  return { events: due.length, notified };
}

/** a moment's wall clock in a zone: its day ("2026-12-25") and hour */
function wall(d: Date, zone: string): { day: string; hour: number } {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return { day: `${get("year")}-${get("month")}-${get("day")}`, hour: Number(get("hour")) };
}
/** "7pm", "7:30pm" in the event's zone */
function clockShort(d: Date, zone: string) {
  const s = d.toLocaleTimeString("en-GB", { timeZone: zone, hour: "numeric", minute: "2-digit", hour12: true }).replace(/\s/g, "").toLowerCase();
  return s.replace(":00", "");
}
const EVE_HOUR = 18;

/**
 * The evening before (6pm in the event's own zone): "Tomorrow at 7pm" (or just "Tomorrow" with no set time) to everyone
 * going. Once per event (claimed first); moving the event to another day sends it again (events.service clears it).
 */
export async function runEveReminders(now = new Date()): Promise<number> {
  // tomorrow's events start between 6 and 30 hours after 6pm today, wherever they are
  const rows = await Event.find({ cancelled: false, review: null, eveReminderSentAt: null, startsAt: { $gt: new Date(+now + 4 * 3600_000), $lte: new Date(+now + 31 * 3600_000) } })
    .select("_id title startsAt timeZone timeSet coverImage")
    .limit(300)
    .lean<Pick<IEvent, "_id" | "title" | "startsAt" | "timeZone" | "timeSet" | "coverImage">[]>();
  let notified = 0;
  for (const e of rows) {
    const zone = e.timeZone || "Africa/Lagos";
    const here = wall(now, zone);
    if (here.hour < EVE_HOUR) continue;
    // its day is the day after today where it is
    const next = new Date(`${here.day}T12:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    if (wall(e.startsAt, zone).day !== next.toISOString().slice(0, 10)) continue;
    const claimed = await Event.updateOne({ _id: e._id, eveReminderSentAt: null }, { $set: { eveReminderSentAt: now } });
    if (!claimed.modifiedCount) continue;
    const going = await Rsvp.find({ eventId: e._id, status: "going" }).select("userId").lean<{ userId: IEvent["_id"] }[]>();
    if (!going.length) continue;
    const title = e.timeSet === false ? "Tomorrow" : `Tomorrow at ${clockShort(e.startsAt, zone)}`;
    await notifyNow(
      going.map((g) => g.userId),
      { title, body: e.title, data: { type: "event", id: String(e._id) } },
      { category: "events", ref: `event-eve:${String(e._id)}`, image: e.coverImage ?? null, action: { kind: "event", eventId: String(e._id) }, noInbox: true },
    );
    notified += going.length;
  }
  return notified;
}

/* ------------------------------------------------------------------ */
/* Run without an outside scheduler                                    */
/* ------------------------------------------------------------------ */

const EVERY_MS = 5 * 60 * 1000;
let lastCheck = 0;

/**
 * Called after API requests: at most every 5 minutes across all servers, run the reminder job. So reminders go
 * out while people are using klique even with no cron set up. A cron hitting /api/cron/reminders still works
 * and covers quiet hours.
 */
export async function maybeRunReminders() {
  const now = Date.now();
  if (now - lastCheck < 60_000) return; // this server checked a moment ago
  lastCheck = now;
  // one atomic claim in the database decides which server runs it
  const claimed = await JobRun.findOneAndUpdate(
    { _id: "reminders", lastRunAt: { $lt: new Date(now - EVERY_MS) } },
    { $set: { lastRunAt: new Date(now) } },
    { returnDocument: "after" },
  ).lean();
  if (!claimed) {
    // first run ever: create the row (a duplicate key from a racing server just means it won)
    const exists = await JobRun.exists({ _id: "reminders" });
    if (exists) return;
    try {
      await JobRun.create({ _id: "reminders", lastRunAt: new Date(now) });
    } catch {
      return;
    }
  }
  await runReminders();
}
