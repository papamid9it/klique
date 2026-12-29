/**
 * What Klique notifies you about, grouped into categories you can switch on or off, separately for the in-app
 * inbox (the bell) and for push (phone and browser). The rule everywhere: only things meant for you, or that
 * need your decision. Ordinary chat never notifies; it shows as unread dots and counts instead.
 */

export const NOTIFY_CATEGORIES = [
  { id: "mentions", label: "Mentions and replies in chat", hint: "Someone @mentions you, or replies to one of your messages, in a channel or your klique's chat. And a room you're in waking up after a quiet day (at most one of those a day)." },
  { id: "likes", label: "Likes and reactions", hint: "Someone loves your post, likes your board post or comment, or reacts to your comment. Several on one arrive as one notification." },
  { id: "replies", label: "Topic comments", hint: "New comments on your topics and posts you follow, and replies to your comments. Several on one arrive as one notification, and your phone buzzes once for them." },
  { id: "crews", label: "Kliques", hint: "Requests to join your klique, being let in or not, changes to the meetup, and a reminder an hour before you meet. New messages in your klique chats buzz your phone once (they show in the klique's chat, not here)." },
  { id: "admin", label: "Communities you run", hint: "People asking to join your private communities, sales in your shop, contributions to your causes and a cause reaching its goal, and people joining, renewing or leaving your paid groups (group owners too). Several arrive as one notification. Site admins: ads waiting for review." },
  { id: "community", label: "Your communities", hint: "Your request to join was approved, you were added to a group, made (or no longer) an admin, a timeout, someone going live, paid groups: renewals, price changes and refunds when a group is deleted (a warning that you're about to lose a group you paid for always comes, even with this off), and a cause you contributed to reaching its goal." },
  { id: "events", label: "Events", hint: "New events in your communities and groups, events you're going to changing time or place, being cancelled or removed, and \"starting soon\"." },
  { id: "shop", label: "Shops", hint: "New items and sales in the shops of communities you're in (at most one a day from each shop), and how a problem you reported with a purchase or an order is going." },
  { id: "ads", label: "Your ads", hint: "Your ad was approved, needs changes, started, ends tomorrow, or ended (with its results)." },
  { id: "points", label: "Hype and styles", hint: "Hype you bought, were given, had refunded or had taken back, and a frame or name style ending in 3 days, renewed, or ended." },
  { id: "friends", label: "Friends and message requests", hint: "Friend requests, when someone accepts yours, and someone you're not friends with messaging you first." },
  { id: "messages", label: "Direct messages", hint: "New DMs and shop chats (orders too). A busy group chat buzzes once until you read it. These already show in Messages, so this is push only.", pushOnly: true },
] as const;

/** the categories people see in settings and filters */
export const SHOWN_NOTIFY_CATEGORIES = NOTIFY_CATEGORIES;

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
