/**
 * What Klique notifies you about, grouped into categories you can switch on or off, separately for the in-app
 * inbox (the bell) and for push (phone and browser). The rule everywhere: only things meant for you, or that
 * need your decision. Ordinary chat never notifies; it shows as unread dots and counts instead.
 */
import { GIFTS_ANY_ENABLED, GIFT_EARNINGS_ENABLED } from "./gifts";

export const NOTIFY_CATEGORIES = [
  { id: "mentions", label: "Mentions and replies in chat", hint: "Someone @mentions you, or replies to one of your messages, in a channel or your klique's chat." },
  { id: "likes", label: "Likes and reactions", hint: "Someone loves your post, likes your board post or comment, or reacts to your comment. Several on one arrive as one notification." },
  { id: "replies", label: "Topic comments", hint: "New comments on your topics, and replies to your comments. Several on one topic arrive as one notification." },
  { id: "crews", label: "Kliques", hint: "Requests to join your klique, being let in or not, changes to the meetup, and a reminder an hour before you meet. New messages in your klique chats buzz your phone once (they show in the klique's chat, not here)." },
  { id: "admin", label: "Communities you run", hint: "People asking to join your private communities (one notification per community, however many ask). Site admins: ads waiting for review." },
  { id: "community", label: "Your communities", hint: "Your request to join was approved, you were added to a group, or made (or no longer) an admin." },
  { id: "events", label: "Events", hint: "New events in your communities and groups, events you're going to changing time or place, being cancelled or removed, and \"starting soon\"." },
  { id: "shop", label: "Shops", hint: "New items and sales in the shops of communities you're in (at most one a day from each shop)." },
  { id: "ads", label: "Your ads", hint: "Your ad was approved, needs changes, started, ends tomorrow, or ended (with its results)." },
  { id: "points", label: "Hype and styles", hint: "Hype you bought, were given or had taken back, and a frame or name style ending in 3 days, renewed, or ended." },
  { id: "gifts", label: "Awards", hint: "Someone sent an award to your post, comment, board post or community chat message, and your award earnings being paid out." },
  { id: "friends", label: "Friends and message requests", hint: "Friend requests, when someone accepts yours, and someone you're not friends with messaging you first." },
  { id: "messages", label: "Direct messages", hint: "New DMs. These already show in Messages, so this is push only.", pushOnly: true },
] as const;

/** the categories people see in settings and filters: Awards only while awards or their earnings are on (lib/gifts) */
export const SHOWN_NOTIFY_CATEGORIES = NOTIFY_CATEGORIES.filter((c) => GIFTS_ANY_ENABLED || GIFT_EARNINGS_ENABLED || c.id !== "gifts");

export type NotifyCategory = (typeof NOTIFY_CATEGORIES)[number]["id"];
export type NotifyChannelPrefs = { inApp: boolean; push: boolean };
export type NotifyPrefs = Record<NotifyCategory, NotifyChannelPrefs>;

export const NOTIFY_CATEGORY_IDS = NOTIFY_CATEGORIES.map((c) => c.id) as NotifyCategory[];

/** Everything on to start with: it's all addressed to you, and bundled so it never floods. */
export function notifyPrefsOf(stored: unknown): NotifyPrefs {
  const s = (stored && typeof stored === "object" ? stored : {}) as Partial<Record<string, Partial<NotifyChannelPrefs>>>;
  const out = {} as NotifyPrefs;
  for (const c of NOTIFY_CATEGORIES) {
    const v = s[c.id] ?? {};
    out[c.id] = { inApp: "pushOnly" in c ? false : v.inApp !== false, push: v.push !== false };
  }
  return out;
}
