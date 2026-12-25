/**
 * Formatting helpers. Everything is rendered in Africa/Lagos (WAT, UTC+1, no
 * DST — also correct for Abuja) unless an event's or klique's own zone is given,
 * and composed manually from stable Intl parts, so the server and the browser
 * always produce identical text.
 */
import { DEFAULT_ZONE, zoneLabel } from "./timezones";
import { EVENT_DAYS_AHEAD } from "./constants";

const TZ = DEFAULT_ZONE;

/** one formatter per zone (an event's or klique's own zone; Lagos when it has none) */
const formatters = new Map<string, Intl.DateTimeFormat>();
const partsFor = (zone: string): Intl.DateTimeFormat => {
  const had = formatters.get(zone);
  if (had) return had;
  let f: Intl.DateTimeFormat;
  try {
    f = new Intl.DateTimeFormat("en-GB", { timeZone: zone, weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true });
  } catch {
    f = parts; // a zone this runtime doesn't know: Lagos
  }
  formatters.set(zone, f);
  return f;
};

const parts = new Intl.DateTimeFormat("en-GB", {
  timeZone: TZ,
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});

interface LagosParts {
  weekday: string;
  day: string;
  month: string;
  year: string;
  hour: string;
  minute: string;
  period: "AM" | "PM";
}

function lagosParts(input: string | Date, zone?: string | null): LagosParts {
  const d = typeof input === "string" ? new Date(input) : input;
  const map: Record<string, string> = {};
  for (const p of (zone && zone !== TZ ? partsFor(zone) : parts).formatToParts(d)) map[p.type] = p.value;
  return {
    weekday: map.weekday,
    day: map.day,
    month: map.month,
    year: map.year,
    hour: map.hour,
    minute: map.minute,
    period: (map.dayPeriod ?? "").toUpperCase() === "PM" ? "PM" : "AM",
  };
}

export function formatNaira(amount: number | null | undefined): string {
  if (!amount || amount <= 0) return "Free";
  return "₦" + Math.round(amount).toLocaleString("en-US");
}

/** "₦5,000", "GH₵80", "$12" — in the event's own currency; "Free" for 0. */
export function formatPrice(amount: number | null | undefined, currency = "NGN"): string {
  if (!amount || amount <= 0) return "Free";
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency, currencyDisplay: "narrowSymbol", maximumFractionDigits: 0 }).format(amount);
  } catch {
    return `${currency} ${Math.round(amount).toLocaleString("en-US")}`;
  }
}

/** Currencies offered when hosting. The country's own comes first. */
export const CURRENCIES = ["NGN", "GHS", "KES", "ZAR", "XOF", "EGP", "UGX", "TZS", "RWF", "MAD", "GBP", "EUR", "USD", "CAD", "AED"];

/** An event's price: "Free" (0), "Price TBC" (not known yet: null), or the amount. */
export function eventPrice(amount: number | null | undefined, currency = "NGN"): string {
  if (amount === null || amount === undefined) return "Price TBC";
  return formatPrice(amount, currency);
}

export function isFree(amount: number | null | undefined) {
  return !amount || amount <= 0;
}

/** " EST": the zone's short name, for a time in a zone other than Lagos (empty for Lagos and no zone) */
export const zoneSuffix = (input: string | Date, zone?: string | null) => (zone && zone !== TZ ? ` ${zoneLabel(zone, input)}`.trimEnd() : "");

/** "4:00 PM" on the viewer's own clock (chat times; only render it in the browser) */
export function formatClock(input: string | Date): string {
  return new Date(input).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

/** "Sunday 18 October" on the viewer's own calendar (chat day headings; only render it in the browser) */
export function formatDayLocal(input: string | Date): string {
  return new Date(input).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
}

/** "4:00 PM"; in an event's or klique's own zone: "4:00 PM EST" (Lagos times carry no label) */
export function formatTime(input: string | Date, zone?: string | null): string {
  const p = lagosParts(input, zone);
  return `${p.hour}:${p.minute} ${p.period}${zoneSuffix(input, zone)}`;
}

/** { month: "OCT", day: "18", weekday: "Sun" } for date chips */
export function dateChip(input: string | Date, zone?: string | null) {
  const p = lagosParts(input, zone);
  return {
    month: p.month.slice(0, 3).toUpperCase(),
    day: p.day,
    weekday: p.weekday.slice(0, 3),
  };
}

/** "Sunday 18 October" */
export function formatDateLong(input: string | Date, zone?: string | null): string {
  const p = lagosParts(input, zone);
  return `${p.weekday} ${p.day} ${p.month}`;
}

/** "Sun 18 Oct · 4:00 PM" */
export function formatDateShort(input: string | Date, zone?: string | null): string {
  const p = lagosParts(input, zone);
  return `${p.weekday.slice(0, 3)} ${p.day} ${p.month.slice(0, 3)} · ${p.hour}:${p.minute} ${p.period}${zoneSuffix(input, zone)}`;
}

/** "SUNDAY, OCTOBER 11" — eyebrow text */
export function formatEyebrowDate(input: string | Date, zone?: string | null): string {
  const p = lagosParts(input, zone);
  return `${p.weekday}, ${p.month} ${p.day}`.toUpperCase();
}

/**
 * Small numbers stay out of sight while Klique is new: a community under 10 members or an event under 5 going
 * says "New" instead of "3 members" / "1 going". The real numbers still show to owners, hosts and staff where
 * they manage things (member lists, who's going).
 */
export const SHOW_MEMBERS_FROM = 10;
export const SHOW_GOING_FROM = 5;
export const membersShown = (n: number) => n >= SHOW_MEMBERS_FROM;
export const goingShown = (n: number) => n >= SHOW_GOING_FROM;
/** "1.2k members", or "New" */
export const membersText = (n: number) => (membersShown(n) ? `${compactCount(n)} ${n === 1 ? "member" : "members"}` : "New");
/** "24 going", or "New" */
export const goingText = (n: number) => (goingShown(n) ? `${compactCount(n)} going` : "New");

/** "Tobi is going", "Tobi and Amara are going", "Tobi and 3 friends are going": your friends on an event */
export function friendsGoingText(f: { count: number; people: { displayName: string }[] }): string {
  const first = (i: number) => f.people[i]?.displayName.split(" ")[0] ?? "A friend";
  if (f.count <= 1) return `${first(0)} is going`;
  if (f.count === 2) return `${first(0)} and ${first(1)} are going`;
  return `${first(0)} and ${f.count - 1} friends are going`;
}

/** 1k, 1.2k, 125k, 1m, 1.3m, 123m, 1b. Rounds up to the next unit rather than say "1000k". */
export function compactCount(n: number): string {
  if (n < 1000) return String(n);
  const [size, unit] = n < 999_500 ? [1e3, "k"] : n < 999_500_000 ? [1e6, "m"] : [1e9, "b"];
  const v = n / size;
  return (v < 100 ? v.toFixed(1).replace(/\.0$/, "") : String(Math.round(v))) + unit;
}

export function pluralize(n: number, one: string, many = one + "s") {
  return `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
}

/** Short relative stamp for inbox rows: "now", "5m", "3h", "Tue", "12 Oct". */
export function relativeStamp(input: string | Date, now: Date = new Date()): string {
  const d = typeof input === "string" ? new Date(input) : input;
  const diff = now.getTime() - d.getTime();
  const min = Math.floor(diff / 60_000);
  if (min < 1) return "now";
  if (min < 60) return `${min}m`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h`;
  const day = Math.floor(hr / 24);
  if (day < 7) return lagosParts(d).weekday.slice(0, 3);
  const p = lagosParts(d);
  return `${p.day} ${p.month.slice(0, 3)}`;
}

export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "?";
  return (words[0][0] + (words.length > 1 ? words[words.length - 1][0] : "")).toUpperCase();
}

/* ---------------------------- sharing ------------------------------ */

export function whatsappShareUrl(text: string, url: string): string {
  return `https://wa.me/?text=${encodeURIComponent(`${text}\n${url}`)}`;
}

/** the last day an event can start on (lib/constants EVENT_DAYS_AHEAD from today), as a date field's YYYY-MM-DD */
export function lastEventIso(): string {
  const d = new Date();
  d.setDate(d.getDate() + EVENT_DAYS_AHEAD);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** does an event have a start time (Dec 2026: the time is optional; without one only the day shows) */
export const hasTime = (e: { timeSet?: boolean | null }) => e.timeSet !== false;
/** an event's start time ("7:00 PM"), or "" when it has none */
export const eventTime = (e: { startsAt: string; timeZone?: string | null; timeSet?: boolean | null }) => (hasTime(e) ? formatTime(e.startsAt, e.timeZone) : "");
/** words joined with " · ", leaving out the empty ones */
export const dotted = (...parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join(" · ");
/** an event's day and start ("Sat 28 Dec · 7:00 PM"), or the day alone ("Sat 28 Dec") when it has no time */
export function eventDate(e: { startsAt: string | Date; timeZone?: string | null; timeSet?: boolean | null }): string {
  if (e.timeSet !== false) return formatDateShort(e.startsAt, e.timeZone);
  const p = lagosParts(e.startsAt, e.timeZone);
  return `${p.weekday.slice(0, 3)} ${p.day} ${p.month.slice(0, 3)}`;
}
