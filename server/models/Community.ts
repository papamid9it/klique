import { Schema, type Model, type Types } from "mongoose";
import { type InterestId } from "@/lib/constants";
import { defineModel } from "./define";

/** A shop's inbox settings (Dec 2026): the auto-reply, away mode, the thank-you after a digital purchase, saved replies. */
export interface ShopInboxConfig {
  autoReply?: { on: boolean; text: string };
  away?: { on: boolean; text: string; until: Date | null };
  thanks?: { on: boolean; text: string };
  quick?: string[];
}

export interface ICommunity {
  _id: Types.ObjectId;
  slug: string;
  name: string;
  description: string;
  interest: InterestId;
  country: string;
  region: string;
  /** "" when it reaches further than a city (lib/places reachOf) */
  city: string;
  /** set only when it reaches a whole continent (country, region and city are then "") */
  continent?: string;
  neighborhood: string;
  privacy: "public" | "private";
  /** people who leave need an invite (or an admin's OK) to come back; `leaversSince`: when it was turned on */
  leaversNeedInvite?: boolean;
  leaversSince?: Date | null;
  coverImage: string | null;
  ownerId: Types.ObjectId;
  /** denormalised; always recomputed from memberships (see recountMembers) */
  memberCount: number;
  /** default channels have been created (set once, so deleting channels never re-creates them) */
  channelsReady?: boolean;
  /** who may create groups inside this community */
  groupPolicy: "admins" | "members" | "off";
  /** the Posts section (pictures and videos with a caption): off, or who may post there */
  feedPolicy?: "admins" | "members" | "off";
  /** no board (policies/features); unset = on */
  boardsOff?: boolean;
  /** the community's own tags for posts (Reddit's flair, lib/postTags): up to 10, set by owners and admins */
  postTags?: { _id: Types.ObjectId; name: string; color: string }[];
  /**
   * Where the Boards section sits in the channel list: how many sections come above it, counting the loose
   * channels ("Channels") as the first section and then each category. Unset or 0: at the top.
   */
  boardsAt?: number;
  /** the chat room "Chat" opens on (null: #general, else the first text channel) */
  mainChannelId?: Types.ObjectId | null;
  /** no kliques in the community itself (policies/features); unset = on, except Klique HQ (official) */
  kliquesOff?: boolean;
  /** no chat rooms (policies/features, Dec 2026); unset = on */
  chatOff?: boolean;
  /** no events of its own (policies/features, Dec 2026); unset = on */
  eventsOff?: boolean;
  /** made by Klique, can't be deleted. The default "Klique" community (slug "klique") is the official one */
  official?: boolean;
  /** points (lib/points) someone needs to join, and to post in the Posts section (nothing else). 0: anyone. Never on Klique. */
  minPointsJoin?: number;
  minPointsPost?: number;
  /** members may send events in for the owner or an admin to approve (default on) */
  memberEvents?: boolean;
  /** 3 suggestions declined in 30 days pauses a member from suggesting for 7 days (Dec 2026; the owner turns it on) */
  eventAutoPause?: boolean;
  /** 18+ (private only), and of those, allowing explicit content: who may see them, policies/adult */
  adult?: boolean;
  /** who it's for (fixed when it's made); women or men only are always private */
  audience?: "everyone" | "women" | "men";
  /**
   * "Mention @everyone, @here and all roles" (Discord's permission): owners and admins always may; members only when
   * this is on (off by default). Without it the words still send, they just don't ping anyone.
   */
  membersMassMention?: boolean;
  /** the owner hid how many are online (the count and the Online filter on the member list) */
  onlineHidden?: boolean;
  /** the owner or admins hid how many members it has (Dec 2026): only they see the number; missing = shown */
  memberCountHidden?: boolean;
  /** Event reminders (Settings → Bots and connections): every Monday morning, the week's events posted in this room */
  eventDigest?: { channelId: Types.ObjectId | null; lastAt: Date | null } | null;
  /** AutoMod settings (lib/automod AutoModConfig; read through automodOf, which fills in defaults) */
  automod?: unknown;
  /** raid protection tripped: until then joining is paused, or goes through approval (`raidMode`) */
  raidUntil?: Date | null;
  raidMode?: "pause" | "approval" | null;
  /** bots added to it (BotApp ids), for sending them events */
  bots?: Types.ObjectId[];
  /** per bot command: who may use it, in which channels, and how often (none saved: everyone, everywhere, no wait) */
  botRules?: { botId: Types.ObjectId; command: string; who: "everyone" | "mods" | "roles"; roleIds: Types.ObjectId[]; channelIds: Types.ObjectId[]; /** whole groups (every room in them, new ones too) */ groupIds?: Types.ObjectId[]; /** every room but the groups' */ noGroups?: boolean; cooldownSec: number }[];
  /**
   * The welcome screen, shown once to each new member: a message, rules (which they may have to accept before
   * posting), roles they can pick themselves, up to 5 channels to start in, and an optional greeting posted in a
   * channel when someone joins ("Welcome {user}!").
   */
  welcome?: {
    enabled: boolean;
    message: string;
    rules: string[];
    requireAccept: boolean;
    channels: { channelId: Types.ObjectId; note: string }[];
    greetChannelId: Types.ObjectId | null;
    greetText: string;
  } | null;
  /** a "Verified" check by its name: given (and taken away) only by site admins; Klique HQ always has it */
  verified?: boolean;
  /** its owner asked to be verified (server/services/verification.service): a site admin checks it by hand */
  verificationRequest?: { status: "pending" | "rejected"; requestedAt: Date; note?: string } | null;
  /**
   * Set by a site admin for breaking the rules (Admin → Communities): "restricted" is left out of Discover and search
   * and can't take causes; "suspended" is also read only and nobody joins. `until` null: until lifted.
   */
  standing?: { state: "restricted" | "suspended"; until: Date | null; reason: string; at: Date } | null;
  /** Klique is holding its money while a complaint is open (Dec 2026): no payout can be asked for or paid */
  moneyHold?: { reason: string; at: Date; by: Types.ObjectId } | null;
  /** refunds Klique made after this community was already paid out (naira): taken from its next payout */
  moneyOwedBack?: number;
  /** Klique closed its shop (Dec 2026): until a date, or until lifted */
  shopClosed?: { reason: string; until: Date | null; at: Date; by: Types.ObjectId } | null;
  /** the emoji on the owner's picture inside this community; the owner chooses it, and it stays if ownership moves */
  ownerIcon?: string | null;
  /**
   * Entry questions (like a membership screening): when on, anyone joining answers them first (public: joins right
   * after; private: the answers go with the request). Up to 5. Owners and admins set them in settings.
   */
  screening?: { enabled: boolean; questions: { id: string; kind: "text" | "choice" | "agree"; prompt: string; options: string[]; required: boolean }[] };
  explicit?: boolean;
  /** where payouts go, saved from the owner's last request (only the owner and admins see it) */
  payoutBank?: { bankCode: string; bankName: string; accountNumber: string; accountName: string } | null;
  /**
   * The community's Shop (Dec 2026; server/services/shop.service): on or off (the owner), its name ("Shop" unless
   * renamed), a phone number for buyers to call or message (optional), and when it was first opened (the first month
   * is free when Admin → Plans says the Shop needs Pro).
   */
  /** who agreed to the community rules and terms when making it, and when (Dec 2026: the setup's ticked box) */
  termsAt?: Date | null;
  termsBy?: Types.ObjectId | null;
  /** a private community's QR code key (Dec 2026): in its QR link; "New code" changes it and old codes stop working */
  qrCode?: string | null;
  /**
   * The new owner's start card (Dec 2026): the "well done" sheets the owner has seen ("invited": 5 people joined,
   * "ready": all four steps), so each shows once on any device.
   */
  goalsSeen?: string[];
  shop?: {
    on: boolean;
    name: string;
    /** a line under the name in the shop */
    tagline?: string;
    /** where it delivers, for how much, and where to pick up (Dec 2026); null: not said */
    delivery?: { areas: string; fee: number | null; pickup: string } | null;
    /** a sale on everything (Dec 2026): % off every product without its own sale, until a date */
    sale?: { percent: number; startsAt?: Date | null; endsAt: Date; name?: string; scope?: "all" | "category" | "items"; category?: string; itemIds?: Types.ObjectId[]; told?: boolean } | null;
    /** the name on the shop's own sign (its look's front, the top of its page); none: "Shop". The Shop button always says Shop */
    signName?: string | null;
    /** products pinned to the top (Dec 2026), in order, at most lib/shop SHOP_MAX_PINS */
    pins?: Types.ObjectId[];
    phone: string | null;
    openedAt: Date | null;
    /** shop looks (lib/shop-looks, Dec 2026): what's on, part by part (a look's key), and every part the shop owns
     * ("<look>:<part>"), bought once and kept forever (it stays with the community) */
    look?: { on?: Partial<Record<"front" | "back" | "cards" | "tags" | "btn", string | null>>; owned?: string[]; /** Hype paid so far towards each look (parts bought one by one never total more than the look) */ paid?: Record<string, number>; /** looks the owner took off their Decorate list (still theirs) */ hidden?: string[]; /** when the shop first got each look (Admin → Shop) */ since?: Record<string, Date> } | null;
    /** when members were last told about new items or a sale (at most one a day) */
    notifiedAt?: Date | null;
    /** the Seller Terms (lib/shop SHOP_SELLER_TERMS): when, and by whom, they were agreed to (needed to open it) */
    termsAt?: Date | null;
    termsBy?: Types.ObjectId | null;
    /** over its file storage (shop-storage.service): since when, and the last notice sent */
    storageOverSince?: Date | null;
    storageNoticeAt?: Date | null;
    /** the owner's categories, in their order (Dec 2026; lib/shop SHOP_MAX_CATEGORIES). Unset: made from what items say */
    categories?: string[];
    /** who runs the shop (Dec 2026): products and shop messages, never money. Unset: the owner and admins. "role" is
     *  the older admins-plus-one-role (read as "roles": shop-inbox.service runConfigOf) */
    runBy?: "owner" | "admins" | "roles" | "role";
    /** older "role": that role, besides the owner and admins */
    runRoleId?: Types.ObjectId | null;
    /** "roles": the chosen roles' ids, and "admin" for the admins */
    runRoles?: string[];
    /** who may change the shop's products and look (Dec 2026, Jonah): unset or empty, everyone who runs it; else only
     *  these (role ids, and "admin" for the admins), with the owner always */
    editRoles?: string[] | null;
    /** the shop's inbox (shop-inbox.service, Dec 2026) */
    inbox?: ShopInboxConfig | null;
    /** buyers blocked from messaging the shop (not from the community) */
    blocked?: Types.ObjectId[];
    /** when its look last changed (ms): the version every copy of the look carries, so a newer one always wins */
    lookRev?: number;
    /** its orders' last number (#1, #2…) */
    orderSeq?: number;
  } | null;
  createdAt: Date;
  updatedAt: Date;
}

const CommunitySchema = new Schema<ICommunity>(
  {
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    name: { type: String, required: true, trim: true, maxlength: 60 },
    description: { type: String, default: "", maxlength: 1200 },
    interest: { type: String, required: true },
    country: { type: String, default: "NG", index: true },
    region: { type: String, default: "" },
    city: { type: String, default: "" },
    continent: { type: String, default: "" },
    neighborhood: { type: String, default: "", maxlength: 60 },
    privacy: { type: String, enum: ["public", "private"], default: "public" },
    leaversNeedInvite: { type: Boolean, default: false },
    leaversSince: { type: Date, default: null },
    coverImage: { type: String, default: null },
    ownerId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    termsAt: { type: Date, default: null },
    termsBy: { type: Schema.Types.ObjectId, default: null },
    qrCode: { type: String, default: null },
    goalsSeen: { type: [String], default: undefined },
    shop: { type: { on: { type: Boolean, default: false }, name: { type: String, default: "Shop", maxlength: 30 }, phone: { type: String, default: null }, openedAt: { type: Date, default: null }, tagline: { type: String, default: "", maxlength: 80 }, delivery: { type: { areas: { type: String, default: "", maxlength: 160 }, fee: { type: Number, default: null }, pickup: { type: String, default: "", maxlength: 160 } }, default: null, _id: false }, sale: { type: { percent: Number, startsAt: Date, endsAt: Date, name: { type: String, default: "" }, scope: { type: String, default: "all" }, category: { type: String, default: "" }, itemIds: { type: [Schema.Types.ObjectId], default: undefined }, told: { type: Boolean, default: false } }, default: null, _id: false }, signName: { type: String, default: null, maxlength: 30 }, pins: { type: [Schema.Types.ObjectId], default: undefined }, look: { type: Schema.Types.Mixed, default: null }, notifiedAt: { type: Date, default: null }, termsAt: { type: Date, default: null }, termsBy: { type: Schema.Types.ObjectId, default: null }, storageOverSince: { type: Date, default: null }, storageNoticeAt: { type: Date, default: null }, categories: { type: [String], default: undefined }, runBy: { type: String, enum: ["owner", "admins", "roles", "role"], default: undefined }, runRoleId: { type: Schema.Types.ObjectId, default: undefined }, runRoles: { type: [String], default: undefined }, editRoles: { type: [String], default: undefined }, inbox: { type: Schema.Types.Mixed, default: undefined }, blocked: { type: [Schema.Types.ObjectId], default: undefined }, lookRev: { type: Number, default: undefined }, orderSeq: { type: Number, default: undefined }, _id: false }, default: undefined },
    memberCount: { type: Number, default: 0 },
    channelsReady: { type: Boolean, default: false },
    groupPolicy: { type: String, enum: ["admins", "members", "off"], default: "admins" },
    feedPolicy: { type: String, enum: ["admins", "members", "off"], default: "off" },
    boardsOff: { type: Boolean, default: undefined },
    postTags: { type: [new Schema({ name: { type: String, required: true, trim: true, maxlength: 24 }, color: { type: String, required: true } })], default: undefined },
    boardsAt: { type: Number, default: undefined, min: 0, max: 1000 },
    mainChannelId: { type: Schema.Types.ObjectId, ref: "Channel", default: null },
    kliquesOff: { type: Boolean, default: undefined },
    chatOff: { type: Boolean, default: undefined },
    eventsOff: { type: Boolean, default: undefined },
    minPointsJoin: { type: Number, default: 0, min: 0, max: 1_000_000 },
    minPointsPost: { type: Number, default: 0, min: 0, max: 1_000_000 },
    memberEvents: { type: Boolean, default: true },
    eventAutoPause: { type: Boolean, default: undefined },
    adult: { type: Boolean, default: false },
    audience: { type: String, enum: ["everyone", "women", "men"], default: "everyone" },
    verified: { type: Boolean, default: false },
    verificationRequest: { type: { status: String, requestedAt: Date, note: String, _id: false }, default: null },
    standing: { type: { state: { type: String, enum: ["restricted", "suspended"] }, until: Date, reason: String, at: Date, _id: false }, default: null },
    moneyHold: { type: { reason: String, at: Date, by: Schema.Types.ObjectId, _id: false }, default: null },
    moneyOwedBack: { type: Number, default: 0 },
    shopClosed: { type: { reason: String, until: Date, at: Date, by: Schema.Types.ObjectId, _id: false }, default: null },
    ownerIcon: { type: String, default: null, maxlength: 16 },
    membersMassMention: { type: Boolean, default: false },
    onlineHidden: { type: Boolean, default: undefined },
    memberCountHidden: { type: Boolean, default: undefined },
    eventDigest: { type: new Schema({ channelId: { type: Schema.Types.ObjectId, default: null }, lastAt: { type: Date, default: null } }, { _id: false }), default: null },
    automod: { type: Schema.Types.Mixed, default: null },
    raidUntil: { type: Date, default: null },
    raidMode: { type: String, enum: ["pause", "approval", null], default: null },
    bots: { type: [Schema.Types.ObjectId], default: [] },
    botRules: {
      type: [new Schema({ botId: { type: Schema.Types.ObjectId, required: true }, command: { type: String, required: true, maxlength: 32 }, who: { type: String, enum: ["everyone", "mods", "roles"], default: "everyone" }, roleIds: { type: [Schema.Types.ObjectId], default: [] }, channelIds: { type: [Schema.Types.ObjectId], default: [] }, groupIds: { type: [Schema.Types.ObjectId], default: [] }, noGroups: { type: Boolean, default: false }, cooldownSec: { type: Number, default: 0, min: 0, max: 86_400 } }, { _id: false })],
      default: [],
    },
    welcome: {
      type: new Schema(
        {
          enabled: { type: Boolean, default: false },
          message: { type: String, default: "", maxlength: 1000 },
          rules: { type: [String], default: [] },
          requireAccept: { type: Boolean, default: true },
          channels: { type: [new Schema({ channelId: { type: Schema.Types.ObjectId, required: true }, note: { type: String, default: "", maxlength: 120 } }, { _id: false })], default: [] },
          greetChannelId: { type: Schema.Types.ObjectId, default: null },
          greetText: { type: String, default: "", maxlength: 300 },
        },
        { _id: false },
      ),
      default: null,
    },
    screening: {
      enabled: { type: Boolean, default: false },
      questions: {
        type: [{ _id: false, id: { type: String, required: true }, kind: { type: String, enum: ["text", "choice", "agree"], required: true }, prompt: { type: String, required: true, maxlength: 200 }, options: { type: [String], default: [] }, required: { type: Boolean, default: true } }],
        default: [],
      },
    },
    explicit: { type: Boolean, default: false },
    payoutBank: { type: Schema.Types.Mixed, default: null },
    official: { type: Boolean, default: false },
  },
  { timestamps: true },
);

CommunitySchema.index({ privacy: 1, country: 1, city: 1, interest: 1, memberCount: -1 });
CommunitySchema.index({ name: "text", description: "text" });

export const Community: Model<ICommunity> = defineModel<ICommunity>("Community", CommunitySchema);
