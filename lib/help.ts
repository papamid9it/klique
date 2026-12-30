/**
 * Help guides (Dec 2026): one short guide per settings page, in plain words, shared by the website and the phone app
 * (`npm run sync` copies this file to the app's shared/help.ts), so the two never say different things. Each guide:
 * what it does, 3–5 steps, a tip and a few things good to know, and where its setting is. The website shows them at
 * /help and /help/<slug>; the app at its Help screens. The ? on a settings page opens its own guide.
 */

export type HelpGroup = "start" | "community" | "safety" | "money" | "you";

export interface HelpGuide {
  slug: string;
  title: string;
  /** one line: what it is */
  summary: string;
  group: HelpGroup;
  /** who can use it, when not everyone ("Owners and admins") */
  who?: string;
  steps: string[];
  tip?: string;
  good?: string[];
  /** where the setting is: a community settings page or one of your own settings pages (the website's ids) */
  community?: string;
  settings?: string;
  /** other words people search for */
  keywords?: string;
}

export const HELP_GROUPS: { id: HelpGroup; title: string }[] = [
  { id: "start", title: "Start here" },
  { id: "community", title: "Running a community" },
  { id: "safety", title: "Keeping it safe" },
  { id: "money", title: "Money" },
  { id: "you", title: "Your account" },
];

export const HELP_GUIDES: HelpGuide[] = [
  /* ------------------------------ start here ------------------------------ */
  {
    slug: "set-up-your-community",
    title: "Set up your community",
    summary: "The first things to do after you make a community.",
    group: "start",
    who: "Owners",
    steps: [
      "Open your community, tap ⋯ and choose Settings.",
      "In Profile, add a picture, a short description and the interest it's about.",
      "In Who can join, choose public (anyone joins) or private (people ask, or use an invite link).",
      "Write a Welcome message and your rules, so new members know what the place is for.",
      "Share your invite link from the community's menu.",
    ],
    tip: "A clear picture and a one-line description help people find you in Discover.",
    good: ["You can change everything later.", "For now everyone is in Klique HQ, Klique's own community, where announcements and Klique's events are."],
    community: "overview",
    keywords: "new community create start begin",
  },
  {
    slug: "make-rooms",
    title: "Make chat rooms",
    summary: "Rooms are where your members chat. Sections keep them tidy.",
    group: "start",
    who: "Owners and admins",
    steps: [
      "Go to Settings → Chat rooms.",
      "Tap New section to make a group of rooms, like Main or Events.",
      "Tap New room, give it a name and pick its section.",
      "Open a room to change who can see it and who can post in it.",
    ],
    tip: "Start with a few rooms. You can add more as people ask for them.",
    good: ["Hold a room or section (or right-click on the website) to move or delete it.", "A room only admins can post in works well for announcements."],
    community: "rooms",
    keywords: "channels channel room section category",
  },
  {
    slug: "give-roles",
    title: "Give people roles",
    summary: "Roles decide who can do what, like moderators.",
    group: "start",
    who: "Owners, and people allowed to manage roles",
    steps: [
      "Go to Settings → Roles and tap New role.",
      "Name it (for example Moderator), pick an emoji and a colour.",
      "Switch on what it can do: remove messages, time people out, manage rooms and more.",
      "Give it to someone: Settings → Members → tap the person → Roles.",
    ],
    tip: "Give each role only what it needs. You can always add more.",
    good: ["A role's emoji shows on the person's picture inside your community.", "People can only manage roles below their own."],
    community: "roles",
    keywords: "moderator mod admin permission",
  },
  {
    slug: "keep-it-safe",
    title: "Keep it safe",
    summary: "Auto-filters, timeouts and the mod log, in short.",
    group: "start",
    who: "Owners and admins",
    steps: [
      "Turn on Auto-filters and switch on the rules you want (links, words, spam).",
      "Pick a private staff room under Alerts go to, so mods see what was stopped.",
      "Time someone out from Members when they need a break.",
      "Check the Mod log to see what was removed and by whom.",
    ],
    tip: "Make a private room only your staff can see, just for alerts.",
    community: "automod",
    keywords: "safety moderation spam",
  },

  /* ------------------------------ running a community ------------------------------ */
  {
    slug: "community-profile",
    title: "Community profile",
    summary: "Name, picture, description, interest and place.",
    group: "community",
    who: "Owners and admins",
    steps: ["Go to Settings → Profile.", "Change the name, picture, cover or description.", "Pick its interest and where it is, so the right people find it.", "Tap Save."],
    good: ["Verified communities get a gold badge. Owners can ask for it at the bottom of Profile."],
    community: "overview",
    keywords: "name picture cover description verify verified",
  },
  {
    slug: "who-can-join",
    title: "Who can join",
    summary: "Public or private, invite links, questions and points.",
    group: "community",
    who: "Owners and admins",
    steps: [
      "Go to Settings → Who can join.",
      "Public or private: public lets anyone join; private means people ask or use an invite link (owners only).",
      "Waiting to join (private): let people in or say no.",
      "Points to join: set the points someone needs before they can join.",
    ],
    good: ["18+ communities are always private.", "Invite links let people in straight away, even when private."],
    community: "joining",
    keywords: "private public requests invite points join",
  },
  {
    slug: "questions-for-new-members",
    title: "Questions for new members",
    summary: "Ask up to 5 questions before someone joins.",
    group: "community",
    who: "Owners and admins",
    steps: [
      "Go to Settings → Who can join → Questions for new members.",
      "Tap Add and write a question.",
      "Pick its type: Short answer, Choice (2–8 options) or I agree.",
      "Choose if it's required, then Save. Switch on Ask new members questions.",
    ],
    tip: "An I agree question for your rules makes sure everyone has read them.",
    good: ["Read the answers in Who can join → Answers, or on a person's profile in your community.", "Only owners and admins see answers."],
    community: "joining",
    keywords: "screening questions answers agree rules",
  },
  {
    slug: "invite-links",
    title: "Invite links",
    summary: "A link that lets people join, even a private community.",
    group: "community",
    steps: ["Open the community's menu and tap Invite, or go to Settings → Who can join → Invite links.", "Copy the link or show the QR code.", "Send it to anyone you want in."],
    good: ["Owners and admins can make links that stop working after a time or a number of uses.", "Delete a link to stop it working."],
    community: "joining",
    keywords: "invite link qr code share",
  },
  {
    slug: "welcome-and-rules",
    title: "Welcome message and rules",
    summary: "What new members see first, and the rules they accept.",
    group: "community",
    who: "Owners and admins",
    steps: [
      "Go to Settings → Welcome message.",
      "Write a short welcome.",
      "Add your rules, one per line (up to 20).",
      "Choose if members must accept the rules before they can chat.",
      "Pick a few rooms to point new people to, and an optional greeting posted when someone joins.",
    ],
    good: ["Members can open the welcome screen again from the community's menu."],
    community: "welcome",
    keywords: "rules welcome greeting accept onboarding",
  },
  {
    slug: "board",
    title: "Board",
    summary: "Topics people post and reply to, like a forum.",
    group: "community",
    who: "Owners and admins",
    steps: ["Go to Settings → Board and switch it on.", "Make boards (for example Questions, Events) and pick who can post in each.", "Add tags people can put on their posts."],
    good: ["People comment under each board post, reply to comments and react with emoji. Comments show oldest first; Top puts the most reacted first."],
    community: "board",
    keywords: "board topics forum threads",
  },
  {
    slug: "posts",
    title: "Posts",
    summary: "Pictures and videos your members share.",
    group: "community",
    who: "Owners and admins",
    steps: ["Go to Settings → Posts.", "Choose who can post: everyone, or only owners and admins.", "In Tags, make labels people can put on their posts."],
    good: ["Posts can also show in Reels and on Home for people who follow your interest."],
    community: "posts",
    keywords: "posts feed photos videos reels tags",
  },
  {
    slug: "events",
    title: "Events",
    summary: "Who can suggest events in your community.",
    group: "community",
    who: "Owners and admins",
    steps: ["Go to Settings → Events.", "Switch on Members can suggest events.", "An admin approves each one before it shows.", "Auto-pause stops someone's suggestions for a week after 3 are turned down."],
    community: "events",
    keywords: "events suggest approve",
  },
  {
    slug: "groups",
    title: "Groups",
    summary: "Smaller private spaces inside your community.",
    group: "community",
    steps: ["Go to Settings → Groups.", "Make a group and add people to it.", "A group can have its own rooms, and a price in Hype to join if you like."],
    good: ["Only people in a group can see it.", "How many groups you can make depends on your plan (see Plans)."],
    community: "teams",
    keywords: "groups subcommunity private paid",
  },
  {
    slug: "tabs",
    title: "Tabs",
    summary: "Which tabs your community shows: Chat, Events, Posts, Kliques.",
    group: "community",
    who: "Owners and admins",
    steps: ["Go to Settings → Tabs.", "Switch tabs on or off.", "Members see only the tabs you keep."],
    community: "kliques",
    keywords: "tabs chat events posts kliques",
  },
  {
    slug: "members",
    title: "Members",
    summary: "See who's in, and remove, ban or time people out.",
    group: "community",
    who: "Owners, admins and moderators",
    steps: ["Go to Settings → Members.", "Search by name or filter by Online, Admins or New.", "Tap someone to see their roles and answers, or tap ⋯ to act."],
    good: ["You can only act on people below you.", "Hide who's online with the switch at the top.", "Turn off Show member count in Settings to hide how many members you have. Only the owner and admins still see the number, everywhere."],
    community: "members",
    keywords: "members remove ban kick list count number hide show member count",
  },
  {
    slug: "roles",
    title: "Roles and permissions",
    summary: "Make roles and choose what each can do.",
    group: "community",
    who: "Owners, and people allowed to manage roles",
    steps: ["Go to Settings → Roles.", "Tap a role to change its name, emoji, colour and permissions.", "Use a role's ⋯ → Move up or Move down to change its order: higher roles can manage lower ones."],
    good: ["The Admin role is built in.", "Only the owner can delete the community."],
    community: "roles",
    keywords: "roles permissions moderator rank",
  },
  {
    slug: "custom-emoji",
    title: "Custom emoji",
    summary: "Your community's own emoji for chat.",
    group: "community",
    steps: ["Go to Settings → Custom emoji.", "Upload a picture and give it a name.", "Members use it by typing :name: or from the emoji picker."],
    good: ["How many you can add depends on the owner's plan (see Plans).", "Pro members can use emoji from all their communities."],
    community: "emoji",
    keywords: "emoji custom stickers",
  },
  {
    slug: "bots-and-apps",
    title: "Bots and apps",
    summary: "Add bots, webhooks and a weekly digest.",
    group: "community",
    who: "Owners, and people allowed to manage webhooks",
    steps: ["Go to Settings → Bots and apps.", "Add a bot from its invite link, or make a webhook for a room.", "Pick which rooms each one can post in."],
    good: ["Bots are never allowed in 18+ communities.", "Make your own bot in Settings → Developers."],
    community: "webhooks",
    keywords: "bots webhooks apps integrations digest",
  },
  {
    slug: "your-community-notifications",
    title: "Your notifications for a community",
    summary: "What this community notifies you about.",
    group: "community",
    steps: ["Open the community's menu → Settings → Notifications.", "Live streams: get a notification when someone goes live there.", "Suppress @everyone and @here: those pings, and the alert when a quiet room wakes up, won't notify you.", "To quiet it all, mute the community from its menu: its chats, and new comments on board posts you follow there, stop notifying you."],
    community: "notifications",
    keywords: "mute notifications community",
  },
  {
    slug: "delete-community",
    title: "Delete a community",
    summary: "Removes the community and everything in it.",
    group: "community",
    who: "Owners only",
    steps: ["Go to Settings → Delete community.", "Type the community's name to confirm.", "Tap Delete."],
    good: ["This can't be undone."],
    community: "delete",
    keywords: "delete remove community",
  },

  /* ------------------------------ keeping it safe ------------------------------ */
  {
    slug: "auto-filters",
    title: "Auto-filters",
    summary: "Stop links, words and spam before they're posted.",
    group: "safety",
    who: "Owners and admins",
    steps: [
      "Go to Settings → Auto-filters and turn it on.",
      "Open a rule (Links, Banned words, Mass mentions, Repeated messages, Raids) and switch it on.",
      "Choose what happens: block it, alert your mods, or time them out.",
      "Under Skip these, add roles or rooms the filters should ignore.",
    ],
    tip: "Pick a private staff room for Alerts go to, so only your mods see what was stopped.",
    good: ["Everything is off until you turn it on.", "Owners and admins are never filtered.", "The person sees why their message was stopped, never the exact word.", "Every catch goes in the Mod log."],
    community: "automod",
    keywords: "automod filter links words spam raid block",
  },
  {
    slug: "timeouts-and-bans",
    title: "Timeouts and bans",
    summary: "Give someone a break, or remove them.",
    group: "safety",
    who: "Owners, admins and moderators",
    steps: [
      "Go to Settings → Members and tap ⋯ on the person.",
      "Mute: pick from 60 seconds to 1 week, and add a reason they'll see.",
      "Remove: they leave, but can join again. Ban: they can't come back.",
      "Unmute or unban from the same menu.",
    ],
    good: ["A timed-out person can still read, but can't write or react.", "They get a notification with your reason."],
    community: "members",
    keywords: "timeout mute ban kick remove punish",
  },
  {
    slug: "mass-mentions",
    title: "Who can ping everyone",
    summary: "Who can use @everyone and @here.",
    group: "safety",
    who: "Owners and admins",
    steps: ["Go to Settings → Who can ping everyone.", "Choose owners and admins only, or any member."],
    good: ["@everyone pings all members; @here pings people online now."],
    community: "mentions",
    keywords: "everyone here mention ping",
  },
  {
    slug: "mod-log",
    title: "Mod log",
    summary: "Everything removed, and who did it.",
    group: "safety",
    who: "Owners, and people allowed to see the log",
    steps: ["Go to Settings → Mod log.", "Scroll to see removals, bans, timeouts and auto-filter catches, newest first."],
    community: "modlog",
    keywords: "log history audit removed",
  },
  {
    slug: "reports",
    title: "Reports",
    summary: "What people reported in your community.",
    group: "safety",
    who: "Owners and admins",
    steps: ["Go to Settings → Reports.", "Open one to see it, then remove it or deal with whoever posted it."],
    good: ["You never see who reported. Klique sees every report too, and decides on it.", "Reports about the community itself go to Klique only."],
    community: "reports",
    keywords: "reports reported flag report complaint",
  },
  {
    slug: "blocking",
    title: "Blocking people",
    summary: "Stop someone reaching you.",
    group: "safety",
    steps: ["Open their profile and tap ⋯ → Block.", "To undo it, go to Settings → Blocked people."],
    good: [
      "They can't message you, and you won't see their posts or messages.",
      "Neither of you can comment on, love or like the other's posts, or reply to the other's comments and messages. Nobody is told who blocked whom.",
      "They can't join a klique you're in, and you're never notified about anything they do.",
    ],
    settings: "blocked",
    keywords: "block unblock",
  },
  {
    slug: "privacy",
    title: "Privacy and safety",
    summary: "Who can message you and see your profile.",
    group: "safety",
    steps: ["Go to Settings → Privacy & Safety.", "Choose who can message you and who can see your profile and events.", "Explicit content is off unless you switch it on (website only, 18+)."],
    settings: "privacy",
    keywords: "privacy messages profile hidden explicit",
  },

  /* ------------------------------ money ------------------------------ */
  {
    slug: "shop",
    title: "Your community's shop",
    summary: "Sell things to your members.",
    group: "money",
    who: "Owners and admins",
    steps: ["Go to Settings → Shop and set up your shop.", "In Categories, make groups like Jerseys or Tickets.", "Add products with a price, pictures and a category.", "Pin up to 4 products to the top: tap ⋯ on a product, then Pin to top. Move them earlier or later from the same menu.", "Change the name on your shop's sign from the shop's ⋯ → Shop name (up to 18 letters). The Shop button still says Shop.", "See what sold in Sales."],
    good: ["Buying is for members. In a public community, someone who hasn't joined sees your shop's look, how many products it has and the first four (pinned first), then Join to see the rest. A private community's shop shows nothing until they're accepted.", "A product link shared outside shows that one product with Join to buy (public communities only).", "Pinned products show first only in Newest, with a small pin. A sold-out or hidden one keeps its place but waits.", "New products get a New tag for a week, and members see New on the Shop button.", "Buyers can filter your shop by category.", "Set where the money goes in Payouts."],
    community: "shop",
    keywords: "shop sell products categories sales store pin pinned top name sign members join new",
  },
  {
    slug: "shop-looks",
    title: "Dress up your shop",
    summary: "Give your shop a look: a front with its name, a backdrop, cards, price tags and a Shop button.",
    group: "money",
    who: "The shop's owner",
    steps: [
      "Open your shop's ⋯ menu and tap Decorate your shop.",
      "Tap Preview on a look to see your whole shop in it, with your Shop button at the top. Nothing changes yet.",
      "Want parts from different looks? Tap Mix your own (or Mix parts from other looks in a preview) and pick the front, backdrop, product cards, price tags and Shop button one by one.",
      "Tap the button at the top right: Buy with the total for everything new, or Use it for looks and parts you already have.",
      "To go back to the plain shop, tap Take off.",
    ],
    tip: "Chalkboard, Picnic and Notebook are free.",
    good: [
      "You pay once with Hype and the look stays with your shop forever. Switching between looks you own is free.",
      "Buying every part of a look never costs more than the whole look, even bought one part at a time.",
      "A mix of several looks is paid in one go.",
      "Hype isn't refunded.",
    ],
    community: "shop",
    keywords: "shop look decorate decoration theme front backdrop cards price tag button hype",
  },
  {
    slug: "causes",
    title: "Causes",
    summary: "Things members can contribute Hype to.",
    group: "money",
    who: "Owners and admins",
    steps: ["Go to Settings → Causes.", "Make a cause with a goal.", "Members contribute Hype from the community's page.", "Tap Supporters on a cause to see who contributed and how much."],
    good: [
      "Someone who contributes anonymously shows as Someone, even to you.",
      "When a cause reaches its goal, you and everyone who contributed are told.",
      "Contributions aren't refunded, except by the owner within 30 days (before it's paid out), or by Klique for mistakes and fraud.",
    ],
    community: "donations",
    keywords: "causes donations contributions contribute supporters goal hype give",
  },
  {
    slug: "payouts",
    title: "Payouts",
    summary: "Where your community's money is paid.",
    group: "money",
    who: "Owners only",
    steps: ["Go to Settings → Payouts in your community.", "Add a bank account or wallet in Settings → Payout method.", "Ask for a payout when you have enough."],
    good: ["The smallest payout and hold time are shown on the page."],
    community: "payouts",
    settings: "payout",
    keywords: "payout bank money withdraw",
  },
  {
    slug: "plans",
    title: "Plans: Free, Lite and Pro",
    summary: "What each plan gives you.",
    group: "money",
    steps: ["Go to Settings → Plan & points.", "Compare what each plan includes.", "Pick a plan to upgrade. On the phone, plans are bought through the App Store or Google Play."],
    good: ["Prices are always shown on the Plans page.", "Limits like rooms, groups, bots and emoji depend on your plan."],
    settings: "plan",
    keywords: "pro lite free plan subscription upgrade price",
  },
  {
    slug: "hype",
    title: "Hype",
    summary: "Klique's coins, for shop looks, causes and paid groups.",
    group: "money",
    steps: ["Go to Settings → Hype to top up.", "Spend it on a shop look, a community's cause, a digital item or a paid group."],
    settings: "hype",
    keywords: "hype coins top up",
  },

  /* ------------------------------ your account ------------------------------ */
  {
    slug: "your-profile",
    title: "Your profile",
    summary: "Your name, picture, bio, gallery and socials.",
    group: "you",
    steps: ["Go to Settings → Profile to change your name, picture, banner and bio.", "Gallery: add up to a few photos and videos (more with Lite and Pro).", "Socials: link your other accounts."],
    settings: "profile",
    keywords: "profile name picture bio gallery socials",
  },
  {
    slug: "saved-posts",
    title: "Saved posts",
    summary: "Keep posts for later.",
    group: "you",
    steps: ["Tap the bookmark on a post or reel.", "Find them on your profile → Saved.", "Tap the bookmark again to remove one."],
    good: ["Only you can see what you've saved."],
    keywords: "saved bookmark save later",
  },
  {
    slug: "notifications",
    title: "Notifications",
    summary: "Choose what Klique notifies you about.",
    group: "you",
    steps: ["Go to Settings → Notifications.", "Switch each kind on or off: messages, mentions, events, communities you run and more."],
    good: ["You can also mute one community or chat from its menu."],
    settings: "notifications",
    keywords: "notifications push alerts mute",
  },
  {
    slug: "appearance",
    title: "Appearance and chat background",
    summary: "Your mood (colours), motion and chat look.",
    group: "you",
    steps: ["Go to Settings → Appearance to pick a mood, or follow your device.", "Chat background: pick a colour or picture for your chats."],
    settings: "appearance",
    keywords: "theme mood dark light colors background",
  },
  {
    slug: "account",
    title: "Your account",
    summary: "Email, password, signing out and deleting your account.",
    group: "you",
    steps: ["Go to Settings → My Account.", "Change your email or password.", "Sign out here, or everywhere at once.", "Delete account is at the bottom."],
    good: ["Deleting your account can't be undone."],
    settings: "account",
    keywords: "account email password sign out delete",
  },
  {
    slug: "connections-and-developers",
    title: "Connections and developers",
    summary: "Link Twitch or YouTube, or make your own bots.",
    group: "you",
    steps: ["Settings → Connections: link Twitch or YouTube to go live.", "Settings → Developers: make a bot and get its keys."],
    settings: "connections",
    keywords: "twitch youtube live bots developers api",
  },
];

/** The guide for a community settings page (its id on the website; the app's few other names are matched too). */
const APP_TABS: Record<string, string> = { channels: "rooms", "manage-groups": "teams", causes: "donations", screening: "joining", invites: "joining", privacy: "joining", requests: "joining", dashboard: "overview" };
export function guideForCommunityTab(tab: string): HelpGuide | null {
  const id = APP_TABS[tab] ?? tab;
  return HELP_GUIDES.find((g) => g.community === id && g.group !== "start") ?? null;
}

/** The guide for one of your own settings pages (the website's ids; the app's screens are matched too). */
const APP_SETTINGS: Record<string, string> = { "edit-profile": "profile", "gallery-settings": "profile", "socials-settings": "profile", "notification-settings": "notifications", "privacy-settings": "privacy", plans: "plan", "payout-method": "payout", "chat-background": "appearance", "data-settings": "appearance", gallery: "profile", socials: "profile", style: "profile", developers: "connections", perks: "plan" };
export function guideForSettings(tab: string): HelpGuide | null {
  const id = APP_SETTINGS[tab] ?? tab;
  return HELP_GUIDES.find((g) => g.settings === id) ?? null;
}

export const guideBySlug = (slug: string) => HELP_GUIDES.find((g) => g.slug === slug) ?? null;

/** Search: every word typed must appear in the title, summary, steps or keywords. */
export function searchHelp(q: string): HelpGuide[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return HELP_GUIDES.filter((g) => {
    const text = [g.title, g.summary, g.keywords ?? "", ...g.steps, g.tip ?? "", ...(g.good ?? [])].join(" ").toLowerCase();
    return words.every((w) => text.includes(w));
  });
}
