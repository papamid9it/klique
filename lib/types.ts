/**
 * API contract shared by the backend (server/serializers) and every client
 * (this web app today; mobile / desktop later). Pure types — no runtime code.
 */
import type { MessageCard } from "./cards";
import type { CityId, DmPolicy, InterestId, Presence, ProfileVisibility, ReportReason } from "./constants";
import type { MoodPref } from "./moods";

export type Id = string;
export type ISODate = string;

export interface Envelope<T> {
  success: boolean;
  data: T;
  message?: string;
  /** field-level validation errors, when success=false and status=422 */
  errors?: Record<string, string>;
}

export interface Paginated<T> {
  items: T[];
  page: number;
  hasMore: boolean;
}

/** A new community's first steps (for its owner): each says whether it's done. */
export interface CommunitySetupDTO {
  /** it has a description */
  about: boolean;
  /** the owner wrote in a chat room or Posts */
  welcome: boolean;
  /** at least five people besides the owner */
  invited: boolean;
  /** an event in the community */
  event: boolean;
  /** the "well done" sheets the owner has already seen (any device): "invited" (5 people joined), "ready" (all four) */
  seen?: string[];
}

/** A page of members; the first also says how many there are and how many are online now. */
export interface MembersPage extends Paginated<MemberDTO> {
  total?: number;
  online?: number;
  /** the owner hid who's online: no count, no Online filter */
  onlineHidden?: boolean;
}

/* ------------------------------ people ------------------------------ */

/** A community role's emoji and name, shown on someone's picture inside that community. */
export interface RoleBadge {
  icon: string;
  name: string;
}

export interface UserBrief {
  id: Id;
  handle: string;
  displayName: string;
  /** the badge by their name: Klique Team (site admins), or a Lite or Pro member */
  badge?: "team" | "lite" | "pro" | null;
  avatarUrl: string | null;
  /** animated ring around the picture (lib/cosmetics FrameId), if chosen */
  avatarFrame?: string | null;
  /** animated name style (lib/cosmetics NameEffectId), if chosen */
  nameEffect?: string | null;
  /** ISO country code, e.g. "NG" */
  country: string;
  city: CityId;
  /** a bot's account (BOT tag) */
  bot?: boolean;
}

export interface UserPrivacy {
  profileVisibility: ProfileVisibility;
  attendancePublic: boolean;
    /** others can see the communities you created, on your profile */
    createdCommunitiesPublic: boolean;
    /** others can see how many people are in the communities you created */
    communityReachPublic: boolean;
}

export interface UserProfile extends UserBrief {
  bio: string;
  /** their socials: a username per site (lib/socials), not sent for a profile you can't see */
  socials?: import("./socials").SocialLink[];
  bannerUrl?: string | null;
  bannerColor?: string | null;
  /** state / region slug ("" when the country has none) */
  region: string;
  neighborhood: string;
  interests: InterestId[];
  joinedAt: ISODate;
  /** points: earned reputation shown on the profile (can't be bought) */
  points: number;
  pronouns: string;
  /** the status they set: the dot on their picture ("invisible" shows none) */
  presence: Presence;
  /** two colours tinting their profile card, and an animated layer over it (Hype designs) */
  profileTheme: { primary: string; accent: string } | null;
  profileEffect: string | null;
  /** photos and short videos on their profile, in order (as many as their plan shows) */
  media: TopicMediaDTO[];
}

/** The signed-in user's own account. */
/** Where someone is in /welcome: categories picked, communities joined, what to suggest. */
export interface OnboardingDTO {
  interests: string[];
  minInterests: number;
  /** communities joined (not counting Klique) */
  joined: number;
  /** how many they must join to finish (2, or fewer when there aren't enough to join) */
  needed: number;
  /** nothing (much) matched their categories, so these are from any category */
  widened: boolean;
  /** the ones they've joined first, then suggestions: their city, their country, then anywhere */
  suggestions: CommunityCardDTO[];
  done: boolean;
}

export interface UserMe extends UserProfile {
  email: string;
  emailVerified: boolean;
  /** has been through /welcome (picked categories, joined communities) */
  onboarded: boolean;
  /** a new account that hasn't had the "join your first community" tour on Home yet (it shows once, any device) */
  joinTip?: boolean;
  /** false for Google-only accounts: they can add a password without entering a current one */
  hasPassword: boolean;
  googleLinked: boolean;
  mood: MoodPref;
  privacy: UserPrivacy;
  dmPolicy: DmPolicy;
  unreadMessages: number;
  /** unread entries in the notification inbox (the bell) */
  unreadNotifications: number;
  /** Hype balance, bought (spent on picture frames and name styles) */
  hype: number;
  /** a site admin (opens /admin) */
  isAdmin: boolean;
  /** date of birth ("YYYY-MM-DD"), set once (then only Klique can change it), and what it allows (policies/adult) */
  dob: string | null;
  dobLocked: boolean;
  /** optional; only used for "Women only" kliques */
  gender: "woman" | "man" | "unspecified";
  isAdult: boolean;
  /** said "I'm 18 or older" (before first entering an 18+ community) */
  adultConfirmed: boolean;
  /** Show explicit content: on since this moment (null: off). Phone apps can only switch it off; on is web only */
  explicitOnAt: ISODate | null;
}

/** What a viewer is allowed to know about a profile. */
export interface ProfileView {
  profile: UserProfile;
  isSelf: boolean;
  /** false when privacy hides the profile body; `profile` then only has brief fields */
  visible: boolean;
  hiddenReason?: "private" | "members" | "friends";
  communities: CommunityCardDTO[];
  /** the ones they started and still own (private ones only for their members, 18+ only for themselves) */
  createdCommunities: CommunityCardDTO[];
  /** everyone across the communities they created (null: none, or they hide it). Klique's own follower count */
  communityReach: number | null;
  /** at least one of those communities is verified (shown with the total, even when the list is hidden) */
  communityReachVerified: boolean;
  hostedEvents: EventDTO[];
  /** upcoming RSVPs — empty unless attendance is public or isSelf */
  upcomingEvents: EventDTO[];
  attendanceHidden: boolean;
  stats: { communities: number; hosted: number; going: number };
  messaging: MessagingEligibility;
  blockedByMe: boolean;
  /** the viewer's friend status with this person ("none" for yourself / signed out) */
  friendship: FriendStatusDTO;
  /** people who are friends with both the viewer and this person (empty for yourself / signed out) */
  mutualFriends: UserBrief[];
}

export type FriendState = "none" | "friends" | "incoming" | "outgoing";

/** Where the viewer stands with one person; `requestId` is set unless "none". */
export interface FriendStatusDTO {
  state: FriendState;
  requestId?: Id;
  /** when the friendship began (state "friends" only) */
  since?: string;
}

export interface FriendDTO {
  user: UserBrief;
  since: ISODate;
}

export interface FriendRequestDTO {
  id: Id;
  user: UserBrief;
  direction: "incoming" | "outgoing";
  createdAt: ISODate;
}

export interface FriendSuggestionDTO {
  user: UserBrief;
  mutualCommunities: number;
}

export interface FriendsSummaryDTO {
  friends: number;
  /** requests waiting for the viewer to answer */
  incoming: number;
}

export interface MessagingEligibility {
  allowed: boolean;
  /** allowed, but only as a message request: a wave, waiting for them to accept (Dec 2026) */
  request?: boolean;
  /** request: when you waved at them (one wave per request); null: not yet */
  wavedAt?: ISODate | null;
  /** your chat with them, when there is one */
  conversationId?: Id;
  reason?: "self" | "blocked" | "unavailable" | "policy_nobody" | "policy_shared" | "signed_out";
  message?: string;
}

/* ---------------------------- communities --------------------------- */

export type Role = "owner" | "admin" | "member";
export type CommunityPrivacy = "public" | "private";
export type SubVisibility = "parent" | "private";

export interface ViewerAccess {
  role: Role | null;
  isMember: boolean;
  pendingRequest: boolean;
  /** owner/admin of this space (manage members, requests, invites, settings) */
  canManage: boolean;
  /** may open the member list (owners, admins, moderators; members don't see each other's list) */
  canSeeMembers?: boolean;
  /** may read posts/events/members */
  canView: boolean;
  /** may create posts / events here */
  canPost: boolean;
  /** groups: the community's owner or a site admin (sees and manages every group, may delete it) */
  canModerate?: boolean;
  /** a member who can't post yet: the points this space asks for (they have fewer) */
  pointsToPost?: number;
  /** timed out in this community until then (they can read, not post or react) */
  timedOutUntil?: ISODate | null;
  /** stopped from writing in Posts and on Boards (until: null = until it's lifted); they can still chat */
  postBan?: { until: ISODate | null; reason: string | null } | null;
  /** stopped from the community's kliques (start, join, chat), until then (null: until lifted) */
  kliqueBan?: { until: ISODate | null; reason: string | null } | null;
  /** stopped from suggesting events here (Dec 2026), until then (null: until lifted) */
  eventBan?: { until: ISODate | null; reason: string | null } | null;
  /** they must accept the community's rules before posting (welcome screen) */
  needsRules?: boolean;
  /** show them the welcome screen */
  welcomePending?: boolean;
  /** what their community roles let them do (lib/roles): moderators who aren't admins see the matching tools */
  perms?: import("./roles").Permission[];
}

export interface CommunityCardDTO {
  id: Id;
  slug: string;
  name: string;
  /** made by Klique; the default "Klique" community everyone is in */
  official: boolean;
  /** a "Verified" check by its name (site admins give it) */
  verified: boolean;
  /** joining means answering its entry questions first */
  screening?: boolean;
  /** short preview. For a locked private community this is empty. */
  description: string;
  interest: InterestId;
  country: string;
  region: string;
  /** "" when it reaches further than a city (a state, a country, a continent or the world: lib/places reachOf) */
  city: CityId;
  /** set only for a community that reaches a whole continent */
  continent?: string;
  neighborhood: string;
  privacy: CommunityPrivacy;
  /** null when hidden from this viewer (locked private community) */
  memberCount: number | null;
  coverImage: string | null;
  locked: boolean;
  /** points (lib/points) needed to join and to post; 0 when anyone can */
  minPointsJoin: number;
  minPointsPost: number;
  /** 18+ (private only), and allowing explicit content */
  adult: boolean;
  explicit: boolean;
  /** who it's for: everyone, or women or men only (always private; fixed when it's made) */
  audience: import("./constants").CommunityAudience;
  viewer: ViewerAccess;
}

/** what stands between the viewer and an 18+ community (server/policies/adult) */
export type AdultGate = "sign_in" | "under_18" | "dob_required" | "confirm_adult" | "explicit_optin";

export type GroupPolicy = "admins" | "members" | "off";

export interface CommunityDTO extends CommunityCardDTO {
  /** Klique HQ while nobody may leave it (Admin → System): no "Leave community" */
  noLeave?: boolean;
  /** "Leavers need an invite" is on (sent to the people who run it) */
  leaversNeedInvite?: boolean;
  /** you left it since that went on: Join becomes "Ask to come back" */
  leftBefore?: boolean;
  createdAt: ISODate;
  /** an 18+ community the viewer may not enter yet, and why (the page asks for it instead of showing anything) */
  ageGate: AdultGate | null;
  groupPolicy: GroupPolicy;
  /** the viewer may start a group here: they own the community */
  canCreateGroup: boolean;
  /** the viewer may post events in this community (its owner and admins) */
  canHostEvents: boolean;
  /** members may send events in for approval */
  memberEvents: boolean;
  /** a member with 3 suggestions declined in 30 days is paused from suggesting for 7 days (Dec 2026; off unless the owner turns it on) */
  eventAutoPause?: boolean;
  /** the viewer is stopped from suggesting events here (the Suggest button says so instead of opening the form) */
  eventBan?: { until: ISODate | null; reason: string | null } | null;
  /** members may use @everyone / @here (owners and admins always can) */
  membersMassMention?: boolean;
  /** the member list shows how many are online (the owner can hide it) */
  showOnline?: boolean;
  /** "Show member count" (Dec 2026): off, only the owner and admins see the number (everyone else gets memberCount null) */
  showMemberCount?: boolean;
  /** the owner's "get started" checklist, for the first two weeks (absent for everyone else) */
  setup?: CommunitySetupDTO;
  /** you've muted @everyone and @here in this community */
  suppressEveryone?: boolean;
  /** your "Live streams" notifications here (on unless you turned them off); members only */
  liveNotify?: boolean;
  /** the viewer is a member who can send an event in for the owner or an admin to approve */
  canSubmitEvents: boolean;
  /** the Posts section: "off", or who may post ("admins" or "members") */
  feedPolicy: GroupPolicy;
  /** the community has a board / kliques of its own (owners switch them in settings) */
  boardsOn: boolean;
  /** its tags for posts (lib/postTags), in the order set; empty when it has none */
  postTags?: PostTagDTO[];
  kliquesOn: boolean;
  /** its chat rooms and its events (Dec 2026; owners switch them, at least one of chat/events/posts/kliques stays) */
  chatOn: boolean;
  eventsOn: boolean;
  /** members: something new since they last looked (a dot, no number): a shop item, an event, a klique */
  news?: { shop?: boolean; events?: boolean; kliques?: boolean; posts?: boolean };
  /** its Shop, when it's on (its name, and its look), or null; `decor` is always null (the old decorations were removed, Dec 2026) */
  shop?: { name: string; decor?: null; /** a shop look's Shop button (lib/shop-looks) */ lookBtn?: string | null; /** its whole shop look, part by part: known before the shop opens */ look?: Partial<Record<"front" | "back" | "cards" | "tags" | "btn", string>>; /** the look's version: the newer copy wins (Dec 2026) */ lookRev?: number } | null;
  /** the viewer may post there */
  canPostToFeed: boolean;
  owner: UserBrief | null;
  subcommunityCount: number | null;
  upcomingEventCount: number | null;
  /** only for owner/admin of a private community */
  inviteCode?: string;
  /** "To review" (events waiting for approval, join requests): only for people who approve things here */
  review?: ReviewCountDTO;
  /** how many of its members are online now: the invite card (like Discord's) and a chat room's header (hidden by its owner: none) */
  onlineCount?: number;
  /** set by Klique for breaking the rules: everyone sees a suspension; only its owner and admins see a restriction */
  standing?: { state: "restricted" | "suspended"; until: ISODate | null; reason: string; /** the owner sent an appeal Klique hasn't answered */ appealed?: boolean } | null;
  /** its live stream now (absent: nobody's live), and whether the viewer may go live here */
  live?: LiveDTO | null;
  canGoLive?: boolean;
  /** the cause shown under its name (the main one), and how many it has; absent: none */
  mainCause?: CauseDTO | null;
  causeCount?: number;
}

/** What's waiting in a community's "To review". `canRequests`: this viewer handles join requests too. */
export interface ReviewCountDTO {
  events: number;
  requests: number;
  canRequests: boolean;
}

/** A community's "To review" page: 20 events at a time (`nextCursor`: ask with `after` for the next 20). */
export interface CommunityReviewDTO {
  events: EventDTO[];
  nextCursor: string | null;
  /** events waiting in all */
  total: number;
  requests: number;
  canRequests: boolean;
}

export interface SubcommunityDTO {
  /** its owner offered it to someone (Dec 2026): `forYou`, you're the one asked; else who (the owner and community owner see it) */
  handover?: { to: UserBrief; forYou: boolean } | null;
  id: Id;
  slug: string;
  name: string;
  description: string;
  visibility: SubVisibility;
  memberCount: number | null;
  /** its own picture (Dec 2026); null: its letter icon */
  imageUrl?: string | null;
  locked: boolean;
  /** points (lib/points) needed to be added, and to post; 0 when anyone can */
  minPointsJoin: number;
  minPointsPost: number;
  createdAt: ISODate;
  parent: Pick<CommunityCardDTO, "id" | "slug" | "name" | "country" | "region" | "city" | "interest" | "privacy">;
  viewer: ViewerAccess;
  /** parent owner/admin moderating a private sub they are not a member of */
  moderationOnly?: boolean;
  /** a paid group (Dec 2026): Hype to join (0: not paid; its admins add people as usual) */
  price: number;
  /** a paid group seen from outside by a community member: what it is, and Join for its price */
  preview?: boolean;
  /** you paid for it before (leaving and coming back is free; a monthly one, while it's paid up) */
  paid?: boolean;
  /** its price is for good ("once") or every month ("monthly", renewed from your Hype) */
  billing?: "once" | "monthly";
  /** a monthly group you're paying for: paid up to `until`, renewing on that day while `autoRenew` is on; `short`:
   *  the last renewal failed for lack of Hype, and access ends on `graceUntil` unless they top up and pay */
  pass?: {
    until: ISODate;
    autoRenew: boolean;
    short: boolean;
    graceUntil: ISODate | null;
    /** what their next renewal costs (the old price for a while after a rise: 7 days' notice) */
    price?: number;
    /** the price changed: shown once as a pop-up in the group (Keep it / Turn off auto-renew) */
    priceNotice?: { from: number; to: number; startsOn: ISODate } | null;
  } | null;
  /** you muted it (its details page): no notifications from its rooms */
  muted?: boolean;
  /** for the community's owner: Hype taken for it so far, and how many paid */
  earnings?: { hype: number; sales: number };
  /** for the community's owner, a monthly group: how many people pay for it each month now (a price change tells them) */
  payers?: number;
  /** you're the community's owner: you can set its price */
  canPrice?: boolean;
}

/* ------------------------- community posts ------------------------- */

/** A community you can post to right now. */
export interface PostTargetDTO {
  slug: string;
  name: string;
  coverImage: string | null;
  /** its tags for posts (lib/postTags), to pick one */
  postTags?: PostTagDTO[];
}

/** A post in a community's Posts section (Instagram style). */
/** One of a community's tags for posts (lib/postTags): its name and a colour id from POST_TAG_COLORS. */
/** Who loved a post, liked a board post or comment, or reacted to a comment (newest first); `kind`: the reaction */
export interface WhoReactedDTO {
  items: { user: UserBrief; kind?: string }[];
  total: number;
}

export interface PostTagDTO {
  id: Id;
  name: string;
  color: string;
}

export interface FeedPostDTO {
  id: Id;
  /** #tags in the caption, and the @people and @communities it names */
  tags?: string[];
  refs?: TextRefsDTO;
  community: { id: Id; slug: string; name: string; interest: InterestId; coverImage: string | null; privacy: CommunityPrivacy; explicit?: boolean; verified?: boolean };
  author: UserBrief;
  /** inside its community: the emoji of the author's highest role there that has one (on their picture) */
  roleBadge?: RoleBadge | null;
  caption: string;
  /** a text-only post's title ("" otherwise; lib/feedText) */
  title: string;
  /** the community's tag on it (lib/postTags: Reddit's flair), shown above the title */
  postTag?: PostTagDTO | null;
  /** a short text-only post's card background (lib/feedText), null otherwise */
  textBg: string | null;
  /** marked explicit (in a community that allows it): blurred until tapped */
  explicit: boolean;
  /** a spoiler: blurred until tapped (the title and caption still show), like Reddit's */
  spoiler?: boolean;
  /** its poster lets others save its pictures and video (like TikTok's "Allow downloads"); on by default */
  allowDownload?: boolean;
  /** this viewer may save it: downloads allowed, or it's theirs (or they're a site admin) */
  canDownload?: boolean;
  /** in reels: plain black behind a wider picture or video, not a blurred copy of it */
  plainBackdrop?: boolean;
  /** how a picture or video shows in the post's frame: cover (cropped to fill), black (whole, black bars), backdrop (whole, blurred copy behind) */
  mediaFit: "cover" | "black" | "backdrop";
  /** pictures, or one video; empty for a text post */
  media: TopicMediaDTO[];
  upCount: number;
  downCount: number;
  /** the viewer's vote: 1 up, -1 down, 0 none */
  myVote: 1 | -1 | 0;
  commentCount: number;
  /** views: each person once a day, not the poster's own (Dec 2026) */
  viewCount: number;
  /** you saved it (only you see this; nobody sees how many saved a post) */
  saved: boolean;
  createdAt: ISODate;
  editedAt: ISODate | null;
  /** the viewer is a member of its community (may vote and comment) */
  isMember: boolean;
  canEdit: boolean;
  canDelete: boolean;
}

export interface FeedCommentDTO {
  id: Id;
  /** the @people and @communities it names */
  refs?: TextRefsDTO;
  postId: Id;
  parentId: Id | null;
  /** empty when deleted */
  body: string;
  /** a built-in sticker id, or a saved picture sticker's link (null when deleted) */
  sticker: string | null;
  stickerUrl: string | null;
  /** one picture or GIF (Dec 2026); null when deleted */
  image?: string | null;
  deleted: boolean;
  createdAt: ISODate;
  editedAt: ISODate | null;
  author: UserBrief;
  /** inside its community: the emoji of the author's highest role there that has one (on their picture) */
  roleBadge?: RoleBadge | null;
  reactions: ReactionDTO[];
  canDelete: boolean;
  /** your own comment: you may change its text */
  canEdit: boolean;
}

/** One entry in the home feed: a post from your communities, or now and then a trending one from elsewhere. */
export interface HomeFeedItem {
  post: FeedPostDTO;
  /** from a public community you're not in (shown with a Join button) */
  trending: boolean;
}

export interface PostDTO {
  id: Id;
  body: string;
  imageUrl: string | null;
  pinned: boolean;
  createdAt: ISODate;
  author: UserBrief;
  canDelete: boolean;
}

/** A custom role in a community (lib/roles). */
export interface RoleDTO {
  id: Id;
  name: string;
  color: string | null;
  icon: string | null;
  /** higher = higher up */
  position: number;
  permissions: import("./roles").Permission[];
  selfAssignable: boolean;
  /** "admin": the built-in Admin role (what "admin" means; its permissions are fixed) */
  builtin: "admin" | null;
  memberCount?: number;
}

export interface MemberDTO {
  user: UserBrief;
  role: Role;
  joinedAt: ISODate;
  canChangeRole: boolean;
  canRemove: boolean;
  /** their custom roles, top first */
  roles?: Pick<RoleDTO, "id" | "name" | "color" | "icon">[];
  /** the emoji on their picture in this community: the owner's emoji, or their highest role's */
  roleBadge?: RoleBadge | null;
  /** you can change their roles */
  canEditRoles?: boolean;
  /** stopped from writing in Posts and on Boards, and whether you can change that */
  postBan?: { until: ISODate | null; reason: string | null } | null;
  /** stopped from the community's kliques (start, join, chat), until then (null: until lifted) */
  kliqueBan?: { until: ISODate | null; reason: string | null } | null;
  /** stopped from suggesting events here (Dec 2026) */
  eventBan?: { until: ISODate | null; reason: string | null } | null;
  canPostBan?: boolean;
  /** may go live here until then (a pass from the owner or admins), and whether you can give or take it */
  livePassUntil?: ISODate | null;
  canLivePass?: boolean;
  /** in a group: the title its owner gave them, what it lets them do, and whether you can change those */
  title?: string | null;
  powers?: import("./roles").GroupPower[];
  canEditMod?: boolean;
  /** owners and admins above them may time them out (or lift it) */
  canTimeout?: boolean;
  /** timed out until then (owners and admins see it) */
  timedOutUntil?: ISODate | null;
  timeoutReason?: string | null;
  /** their answers to the entry questions when they joined (owners and admins only) */
  answers?: EntryAnswer[];
}

/** Entry questions (membership screening): asked before someone joins a community. */
export interface ScreeningQuestion {
  id: string;
  /** a short answer, one of `options`, or an "I agree" box */
  kind: "text" | "choice" | "agree";
  prompt: string;
  options: string[];
  required: boolean;
}
export interface ScreeningDTO {
  enabled: boolean;
  questions: ScreeningQuestion[];
}
/** One answer, with what the question said when it was answered. */
export interface EntryAnswer {
  prompt: string;
  answer: string;
  /** an "I agree" question they agreed to (shown as "✓ Agreed") */
  agreed?: boolean;
}
/** Someone's answers to the entry questions, for the owner and admins' "Answers" page. */
export interface JoinAnswersDTO {
  user: UserBrief;
  joinedAt: ISODate;
  answers: EntryAnswer[];
  /** their community roles' ids (for Roles on their page) */
  roleIds: string[];
}
export interface JoinAnswersPage {
  items: JoinAnswersDTO[];
  page: number;
  hasMore: boolean;
  /** the community's questions now, for the pills over the list */
  questions: { id: string; prompt: string }[];
}

export type RequestStatus = "pending" | "approved" | "rejected";
export interface MembershipRequestDTO {
  id: Id;
  user: UserBrief;
  message: string;
  /** their answers to the entry questions */
  answers?: EntryAnswer[];
  status: RequestStatus;
  createdAt: ISODate;
  /** asking to come back after leaving ("Leavers need an invite"): when they left */
  leftAt?: ISODate;
}

export interface InviteDTO {
  id: Id;
  code: string;
  createdAt: ISODate;
  expiresAt: ISODate | null;
  maxUses: number | null;
  uses: number;
  revoked: boolean;
  active: boolean;
}

/** What an invite link shows before accepting. Deliberately minimal. */
export interface InvitePreviewDTO {
  code: string;
  valid: boolean;
  reason?: "expired" | "revoked" | "used_up" | "not_found";
  target: {
    kind: "community" | "subcommunity";
    name: string;
    country: string;
    region: string;
    city: CityId;
    interest: InterestId;
    parentName?: string;
    slug: string;
    parentSlug?: string;
    /** a valid invite to a community: how many members it has (Dec 2026), unless its owner hides the number */
    memberCount?: number | null;
  } | null;
  alreadyMember: boolean;
}

export interface JoinResult {
  status: "joined" | "requested" | "already_member" | "already_requested";
  message: string;
}

/* ------------------------------- events ----------------------------- */

export type RsvpStatus = "going" | "interested";
export type EventAudience = "public" | "community" | "subcommunity";

export interface EventDTO {
  /** its community's owner pinned it: first on the community's events */
  pinned?: boolean;
  id: Id;
  title: string;
  description: string;
  interest: InterestId;
  country: string;
  region: string;
  city: CityId;
  neighborhood: string;
  /** an online event: `venue` is where to join (a link or platform name) */
  online: boolean;
  /** the host's ticket page ("Get tickets") */
  ticketUrl: string | null;
  /** the name the host gave that button; none is "Get tickets" */
  ticketLabel: string | null;
  /** the link to join an online event ("Join online") */
  onlineUrl: string | null;
  /** streamed live on Klique: watched from the event page; `live` while it's on; `canStream`: you're its host */
  streamed?: boolean;
  /** false: no start time set, only the day (Dec 2026): show the date alone */
  timeSet?: boolean;
  live?: LiveDTO | null;
  canStream?: boolean;
  venue: string;
  startsAt: ISODate;
  endsAt: ISODate | null;
  /** the event's time zone (IANA): show its times in it (Africa/Lagos for older events) */
  timeZone: string;
  /** its community has kliques on: false hides "Find a klique" / its kliques (policies/features) */
  kliquesOn: boolean;
  /** price in major units of `currency` (field name is historical); 0 free, null not known yet */
  priceNaira: number | null;
  currency: string;
  capacity: number | null;
  coverImage: string | null;
  host: UserBrief;
  /** an event found elsewhere and approved by Klique: who really runs it, and where its tickets are */
  organizer: { name: string; url: string | null } | null;
  /** `official`: it's in Klique, the default community everyone's in (so everyone sees it) */
  community: { slug: string; name: string; privacy: CommunityPrivacy; official?: boolean; adult?: boolean; verified?: boolean } | null;
  subcommunity: { slug: string; name: string } | null;
  audience: EventAudience;
  goingCount: number;
  /** your friends going (who show their RSVPs): how many, and the first few (newest first) */
  friendsGoing?: { count: number; people: UserBrief[] };
  interestedCount: number;
  /** crews heading there together */
  crewCount: number;
  isPast: boolean;
  isFull: boolean;
  /** `mustJoin`: a community's event the viewer isn't a member of: going or saving it means joining first */
  viewer: { rsvp: RsvpStatus | null; saved: boolean; isHost: boolean; /** the community's owner (or a site admin): may pin it */
    canPin?: boolean;
    canEdit: boolean; mustJoin?: boolean; canReview?: boolean;
    /** may delete it: its host, the community's owners and admins (and roles with "Manage events"), site admins */
    canDelete?: boolean };
  /** a member's event not approved yet: waiting for the space's owner or an admin, or turned down (with why) */
  review: { status: "pending" | "rejected"; reason: string } | null;
}

/* ------------------------------ kliques ------------------------------ */
/* (called crews before Nov 2026: the code keeps the Crew names; people only ever see "klique") */

export type CrewJoinMode = "open" | "approval";
/** where the viewer stands with a klique */
export type CrewStanding = "host" | "member" | "pending" | null;

/** A klique in a list: enough to decide whether to join. The exact meetup point stays hidden until you're in. */
export interface CrewCardDTO {
  id: Id;
  /** going to this event together; null for a community klique */
  eventId: Id | null;
  /** the hook line: "Who wants to watch Dune at Filmhouse Lekki on Saturday?" */
  title: string;
  interest: InterestId;
  coverImage: string | null;
  womenOnly: boolean;
  /** who can join (mixed: `womenSpots` for women, `menSpots` for men, the rest anyone) */
  audience: "everyone" | "women" | "men" | "mixed";
  womenSpots: number;
  menSpots: number;
  /** spots still open, by who can take them (mixed kliques; otherwise all in `any`) */
  left: { women: number; men: number; any: number };
  /** the event it's for (null for a community klique) */
  event: { id: Id; title: string; startsAt: ISODate } | null;
  /** the community it belongs to (the event's, for an event klique), if any */
  community: { slug: string; name: string; verified?: boolean } | null;
  city: CityId;
  /** where it is, as wide as its host chose (lib/places reach: a city, a state, a country, a continent or everywhere) */
  place: { country: string; region: string; city: string; continent: string };
  area: string;
  note: string;
  meetupAt: ISODate;
  /** the meetup's time zone (IANA): show its times in it (Africa/Lagos for older kliques) */
  timeZone: string;
  joinMode: CrewJoinMode;
  maxMembers: number;
  memberCount: number;
  host: UserBrief;
  /** a few faces of who's in, host first (not in it: only the host and people the viewer knows) */
  faces: UserBrief[];
  isFull: boolean;
  /** the event has started: no more joining */
  closed: boolean;
  /** the community (and group) the event lives in, where the crew is shown; null for events outside any community */
  space: { slug: string; sub: string | null } | null;
  viewer: { standing: CrewStanding };
}

/** A klique you're in (or asked to join), for the community's left panel. */
export interface MyCrewDTO {
  id: Id;
  title: string;
  area: string;
  eventId: Id | null;
  eventTitle: string | null;
  meetupAt: ISODate;
  memberCount: number;
  standing: Exclude<CrewStanding, null>;
  /** the group the event lives in, if any */
  sub: string | null;
  /** unread chat messages (members only; capped at 99) */
  unreadCount: number;
}

export interface CrewDTO extends CrewCardDTO {
  /** null unless you're in the crew */
  meetupPoint: string | null;
  event: { id: Id; title: string; startsAt: ISODate; endsAt: ISODate | null; timeZone: string; timeSet?: boolean; venue: string; online: boolean; coverImage: string | null; city: CityId; country: string } | null;
  /**
   * Who's in. Everyone for the people in it, the host, the community's owner and admins and site admins; for
   * anyone else only the host and the people they know (friends), and `membersLimited` is true.
   */
  members: UserBrief[];
  membersLimited: boolean;
  /** join requests waiting (host only) */
  requests: { user: UserBrief; message: string; createdAt: ISODate }[];
  /** when it all disappears */
  expiresAt: ISODate;
  viewer: {
    standing: CrewStanding;
    canEdit: boolean;
    canChat: boolean;
    canJoin: boolean;
    joinBlockedReason: string | null;
    /** join this community (sub = null) or group first; `ask`: it takes a request; `requested`: one is waiting */
    joinSpace: { slug: string; sub: string | null; name: string; ask: boolean; requested: boolean } | null;
  };
}

/** One line of a community's moderation log: who removed whose what, and when. */
export interface ModLogEntryDTO {
  id: Id;
  action: string;
  /** feedPost, topic, channelMessage, event, klique, kliqueMessage */
  targetType: string;
  label: string;
  actor: UserBrief | null;
  author: UserBrief | null;
  createdAt: ISODate;
}

/** Who and what a post's or comment's text names (@people, @communities), resolved when it was written. */
export interface TextRefsDTO {
  users: MentionDTO[];
  communities: { slug: string; name: string; verified: boolean }[];
}

/** Search inside a community: what kind of thing a result is. */
export type SearchKind = "message" | "topic" | "post" | "event" | "klique" | "member";
export interface SearchHitDTO {
  kind: SearchKind;
  id: Id;
  /** the channel ("#general"), the board post's or event's title, the person's name */
  title: string;
  /** the text around the match */
  snippet: string;
  author: UserBrief | null;
  at: ISODate | "";
  /** where "Jump" goes (a chat message opens its channel at that message) */
  href: string;
  image?: string | null;
  pinned?: boolean;
}
export interface CommunitySearchDTO {
  /** the free text searched (filters taken out) */
  query: string;
  /** the filters understood, as chips: "from:@tobi", "has:image"… */
  filters: string[];
  counts: Record<SearchKind, number>;
  /** a few of each kind, or a page of one kind (`type`) */
  hits: SearchHitDTO[];
  hasMore: boolean;
  page: number;
  type: SearchKind | null;
  sort: "relevance" | "newest";
}

/** Your plan (lib/plans): Free, Lite or Pro, and how much of its limits you've used. */
export interface SubscriptionDTO {
  plan: "free" | "lite" | "pro";
  /** a paid plan's last day (null on Free) */
  until: ISODate | null;
  /** "active" renews; "non_renewing" was cancelled (lasts to `until`); "attention": a renewal failed */
  status: "active" | "non_renewing" | "attention" | "ended" | null;
  /** paid on Paystack, or free time (leftover Hype, an admin's gift) */
  source: "paystack" | "hype" | "grant" | "store" | "flutterwave" | "opay" | null;
  /** it renews by itself next month (so it can be cancelled) */
  renews: boolean;
  /** a subscription in the phone app's store (Dec 2026): managed and cancelled there, not here */
  managedBy?: "apple" | "google" | null;
  /** site admins have everything free */
  siteAdmin: boolean;
  /** Paystack is set up, so plans can be bought */
  canBuy: boolean;
  /** buying in the phone app: the store products, and what ties a purchase to this person */
  store: { apple: boolean; google: boolean; products: Record<"lite" | "pro", string>; /** the auto-renewing monthly subscriptions (what the app sells) */ subscriptions?: Record<"lite" | "pro", string>; accountToken: string };
  config: import("./plans").PlanConfig;
  /** kliques started this month, and kliques you're in now (not hosting) */
  usage: { started: number; inNow: number };
}

/** Kliques to join: "Kliques for you" on Home, and /kliques (with filters). */
export interface KliqueListDTO {
  items: CrewCardDTO[];
  hasMore: boolean;
}

/** A klique in your Joined list: its chat's unread count and last message (none while you're only asking to join). */
export interface JoinedKliqueDTO extends CrewCardDTO {
  unreadCount: number;
  lastMessage: { author: string; mine: boolean; text: string; at: ISODate } | null;
}

/** What starting a klique needs to know: where you may start one, and the form's options. */
export interface KliqueStartDTO {
  /** you may offer "Women only" (your profile says woman) */
  canWomenOnly: boolean;
  /** you may offer "Men only" (your profile says man) */
  canMenOnly: boolean;
  /** why you can't start one at all (age, email, plan limit…), in words */
  blockedReason: string | null;
  /** you may start one for All communities (Lite and Pro; Free members see it, and picking it shows the plans) */
  allCommunities?: boolean;
  /** communities you're in, for a community klique */
  communities: { slug: string; name: string; interest: InterestId }[];
}

export interface EventCrewsDTO {
  /** the first `limit` crews (yours first), matching `q` when searching */
  crews: CrewCardDTO[];
  /** how many crews match */
  total: number;
  /** more match than are shown ("Load more") */
  hasMore: boolean;
  /** your crew for this event (hosting, in, or asked), if any */
  mine: Id | null;
  canStart: boolean;
  /** why you can't start one, in words */
  startBlockedReason: string | null;
  /** you could join a crew here (signed in, verified, a member of the event's community or group) */
  canJoin: boolean;
  /** the community to join first, when that's what stands between you and its kliques */
  joinSpace?: { slug: string; sub: string | null; name: string; ask: boolean; requested: boolean } | null;
}

/** Where the signed-in person may host events. */
export interface HostingOptionsDTO {
  /** site admins may post anywhere, including public events outside any community */
  siteAdmin: boolean;
  /** `submit`: a member's community, where an event waits for the owner or an admin to approve it */
  communities: { slug: string; name: string; privacy: CommunityPrivacy; groupsOnly: boolean; submit?: boolean }[];
}

export interface AttendeesDTO {
  goingCount: number;
  interestedCount: number;
  /** empty when the viewer may not see names; only people they know unless they run the event (`limited`) */
  people: UserBrief[];
  namesHidden: boolean;
  /** true: only people the viewer knows are in `people` (the full list is for the host, the community's admins and site admins) */
  limited?: boolean;
  /** pass as `after` for the next people; null when there are no more */
  nextCursor: string | null;
  /** up to 3 of the viewer's friends who are going and show it, on the first page only */
  friends?: UserBrief[];
  /** how many friends in all */
  friendCount?: number;
}

/* ---------------------------- discovery ----------------------------- */

export interface DiscoverDTO {
  /** every event on this page in one mixed order, different per person and over time: Home shows them in this order */
  eventsForYou: EventDTO[];
  /** the phone's Home as the server arranges it: the slider's events, and the events further down (in that order) */
  homeSlider?: EventDTO[];
  homeBelow?: EventDTO[];
  /** the scope that was used, e.g. "city:NG:lagos" */
  where: string;
  featured: EventDTO | null;
  eventsNearYou: EventDTO[];
  newCommunities: CommunityCardDTO[];
  suggestedCommunities: CommunityCardDTO[];
  yourScenes: { interest: InterestId; count: number }[];
  /** signed in: your next events you're going to (any place) */
  yourPlans: EventDTO[];
  /** events per day for the next 7 days here, starting today (YYYY-MM-DD, Lagos time) */
  week: { day: string; count: number }[];
  thisWeekend: EventDTO[];
  /** upcoming events in communities you've joined */
  fromCommunities: EventDTO[];
  free: EventDTO[];
  online: EventDTO[];
}

/** What can narrow a search; leave anything out for "any". */
export interface SearchFilters {
  where?: string;
  type?: "all" | "communities" | "events" | "people" | "posts" | "tags";
  interest?: string;
  when?: string;
  price?: "any" | "free" | "paid";
  format?: "any" | "in-person" | "online" | "stream";
  past?: boolean;
  verified?: boolean;
  sort?: "best" | "new" | "popular";
}

export interface SearchResultsDTO {
  query: string;
  communities: CommunityCardDTO[];
  events: EventDTO[];
  people: UserBrief[];
  /** public posts whose caption has the words (or the #tag) */
  posts?: FeedPostDTO[];
  /** #tags starting with what's typed, with how many public posts use each */
  tags?: { tag: string; count: number }[];
}

/* ----------------------------- messaging ---------------------------- */

export interface ReactionDTO {
  kind: import("./reactions").ReactionKind;
  count: number;
  /** the viewer used this reaction */
  mine: boolean;
}

/** The message being answered, shown as a small quote above a reply. */
export interface ReplyRefDTO {
  id: Id;
  authorName: string;
  snippet: string;
  deleted: boolean;
}

export interface MessageDTO {
  /** asked about a shop product (Dec 2026): the chat shows a one-line warning about paying */
  fromShop?: boolean;
  /** a shop chat: sent by the shop on its own (shown as "Auto-reply") */
  auto?: "reply" | "away" | "thanks";
  /** a shop chat: an order this line is about, as it is now (its card) */
  order?: ShopOrderInfoDTO;
  /** a shop chat, the shop's side: which of you sent it ("Amara replied"); buyers only ever see the shop */
  shopBy?: string;
  /** a shop chat, the shop's side: on your side but not yours (another of you, or the auto-reply): no edit or delete */
  byOther?: boolean;
  id: Id;
  conversationId: Id;
  senderId: Id;
  /** in a group: who sent it */
  sender?: UserBrief;
  body: string;
  sticker: string | null;
  /** a picture sticker (see SavedStickerDTO); the message has no text then */
  stickerUrl: string | null;
  /** up to 4 pictures */
  images: string[];
  replyTo: ReplyRefDTO | null;
  reactions: ReactionDTO[];
  createdAt: ISODate;
  /** deleted by the group chat's owner, not its sender ("Deleted by an admin") */
  deletedByAdmin?: boolean;
  /** link previews, fetched by the server when it was sent (drawn at their size, no fetching or jumping) */
  embeds?: LinkPreviewDTO[];
  /** its link previews are still being fetched: they arrive in a moment */
  embedsPending?: boolean;
  /** the first Klique post link in it, as this viewer may see it (drawn as the post's card) */
  sharedPost?: SharedPostDTO;
  mine: boolean;
  /** when the sender last changed the text (null if never) */
  editedAt: ISODate | null;
  /** unsent: body is empty */
  deleted: boolean;
  /** a wave (👋), sent while a message request waits */
  wave?: boolean;
  /** a poll posted with this message */
  pollId?: Id | null;
  /** group chats: the members it tags (@handle), so their names show highlighted */
  mentions?: MentionDTO[];
}

/** A picture someone saved as a sticker. `url` is the file itself; thumbnails use its small copy (lib/cdn). */
export interface SavedStickerDTO {
  id: Id;
  url: string;
  /** times you sent it, and when last (for "Most used") */
  uses: number;
  lastUsedAt: ISODate | null;
}

export interface ConversationDTO {
  /** you pinned it to the top */
  pinned?: boolean;
  /** you muted it: no push (unread still counts); `mutedUntil` null while muted means until you unmute */
  muted?: boolean;
  mutedUntil?: ISODate | null;
  /** a DM: whether they're around (never shown for someone who's Invisible); `lastSeenAt` only within the last day */
  presence?: { online: boolean; lastSeenAt: ISODate | null } | null;
  id: Id;
  /** who it's with. In a group, `other` stands for the group: its name, with no profile behind it */
  other: UserBrief;
  /** a group of friends */
  group?: {
    memberCount: number;
    mine: boolean;
    /** its photo (none: show the members) */
    image?: string | null;
    /** you may change its photo, name and description, and pin messages (the owner, or everyone when allowed) */
    canEdit?: boolean;
  } | null;
  lastMessage: { body: string; sticker?: string | null; senderId: Id; createdAt: ISODate; mine: boolean } | null;
  unreadCount: number;
  updatedAt: ISODate;
  /** true when the viewer blocked the other person (never reveals the reverse) */
  blockedByMe: boolean;
  /** a message request waiting to be accepted: sent by you (`fromMe`) or to you */
  request?: { fromMe: boolean } | null;
  /**
   * a chat with a community's shop (Dec 2026). The buyer sees the shop (`other` is the shop: its name and the
   * community's picture); the shop's people see the buyer (`other`), and answer as the shop.
   */
  shop?: ShopChatInfo | null;
}

export interface ShopChatInfo {
  slug: string;
  /** the shop's name ("<community> Shop") and the community's picture */
  name: string;
  avatarUrl: string | null;
  side: "buyer" | "shop";
  /** closed (by its owner or by Klique): readable, but nobody sends */
  closed: boolean;
  /** the shop's side: marked as done, and whether this buyer is blocked from the shop */
  done?: boolean;
  blocked?: boolean;
  /** the shop's side: the buyer's handle (their profile) */
  buyerHandle?: string;
}

/** A shop you run, for the Shop button in Messages (Dec 2026). */
export interface MyShopInboxDTO {
  slug: string;
  name: string;
  avatarUrl: string | null;
  unread: number;
  closed: boolean;
  /** its look's backdrop (lib/shop-looks), for the button's colours */
  look: string | null;
}

/** A shop's inbox (Dec 2026): its chats, newest first. Orders come later. */
export interface ShopInboxDTO {
  shop: MyShopInboxDTO & { communityName: string };
  chats: ConversationDTO[];
  hasMore: boolean;
}

/** A shop's inbox settings (Dec 2026). */
export interface ShopInboxSettingsDTO {
  autoReply: { on: boolean; text: string };
  away: { on: boolean; text: string; until: ISODate | null };
  thanks: { on: boolean; text: string };
  quick: string[];
  /** who runs the shop: products and messages, never money (only the owner changes it). "roles": the owner and the
   *  roles chosen in `runRoles` (role ids, and "admin" for the admins), so a role can run it without the admins */
  runBy: "owner" | "admins" | "roles";
  runRoles: string[];
  /** the community's own roles to choose from (the admins are offered as "admin") */
  roles: { id: Id; name: string }[];
  canSetRunBy: boolean;
  blocked: UserBrief[];
}

/** Who's in a group of friends. */
export interface ChatGroupDTO {
  id: Id;
  name: string;
  /** you started it: you add and remove people */
  mine: boolean;
  image: string | null;
  description: string;
  /** members may change the photo, name and description, and pin messages (the owner decides) */
  membersCanEdit: boolean;
  /** you may: the owner, or anyone when membersCanEdit */
  canEdit: boolean;
  members: { user: UserBrief; owner: boolean; me: boolean }[];
}

/** A message pinned at the top of a group chat: enough to show in the bar and jump to it. */
export interface ChatPinDTO {
  id: Id;
  /** a line of it: its text, or "Photo", "Poll: …", "Sticker" */
  text: string;
  sender: string;
  at: ISODate;
}

export interface ConversationDetailDTO {
  conversation: ConversationDTO;
  messages: MessageDTO[];
  hasMore: boolean;
  canSend: boolean;
  cannotSendReason?: string;
  /** your message request waits: you can only wave (once a day) until they accept */
  waiting?: { wavedAt: ISODate | null };
  /** a group's pinned messages, newest first (at most 3) */
  pins?: ChatPinDTO[];
  /** a shop chat, the buyer's side: the shop hasn't answered in 48 hours (its phone, if it gave one) */
  shopNoReply?: { phone: string | null };
  /** a shop chat, the shop's side: its saved quick replies */
  quickReplies?: string[];
  /** a shop chat, either side: its orders, newest first (Dec 2026), behind the Orders button at the top (never cards in the chat): the first page */
  orders?: ShopOrderInfoDTO[];
  /** more of them past this page ("See more" in the pop-up) */
  ordersMore?: boolean;
  /** how many are still going (new, packed or sent), whatever page is loaded: the Orders button's number */
  ordersOpen?: number;
  /** the buyer's side: the newest one on its way, which they're asked about */
  orderArriving?: ShopOrderInfoDTO | null;
}

/* ------------------------------ safety ------------------------------ */

export type ReportTargetType = "shopOrder" | "user" | "post" | "event" | "community" | "subcommunity" | "message" | "channelMessage" | "ad" | "feedPost" | "klique" | "live" | "shopItem" | "shopReview" | "shopPurchase" | "causeGift" | "topic" | "feedComment" | "crewMessage";

export interface ReportInput {
  targetType: ReportTargetType;
  targetId: Id;
  reason: ReportReason;
  details?: string;
}

export interface BlockedUserDTO {
  user: UserBrief;
  blockedAt: ISODate;
}


/* ------------------------------ channels ---------------------------- */

export type ChannelType = "text" | "announcement" | "voice";
/** who sees a room: everyone · owners and admins · owners, admins and moderators · owners, admins and picked roles · a guest list */
export type ChannelVisibility = "all" | "managers" | "staff" | "roles" | "invite";
/** who writes in a room (Dec 2026); the same choices without the guest list */
export type ChannelPostPolicy = "all" | "managers" | "staff" | "roles";

/** a role's allow / deny on a channel or category (custom roles; null = as usual) */
export interface RoleOverrideDTO {
  roleId: Id;
  view: "allow" | "deny" | null;
  post: "allow" | "deny" | null;
  /** may ping everyone here (a room's "Roles I choose" for pinging) */
  ping?: "allow" | null;
}

/** A thread in a channel's thread list. */
export interface ThreadDTO {
  slug: string;
  name: string;
  count: number;
  lastAt: ISODate | null;
  createdAt: ISODate;
  /** no replies for 7 days (a new reply opens it again) */
  archived: boolean;
  startedBy: UserBrief | null;
  /** the message it hangs off, and who replied last */
  startMessageId: Id;
  lastBy: string | null;
}

export interface ChannelCategoryDTO {
  id: Id;
  name: string;
  position: number;
  /** role overrides for its channels (people who manage channels see them) */
  overrides?: RoleOverrideDTO[];
}

export interface ChannelDTO {
  id: Id;
  slug: string;
  name: string;
  topic: string;
  type: ChannelType;
  visibility: ChannelVisibility;
  /** people who manage rooms: who may write and who may ping everyone (unset: the room's usual rule); the roles picked for
   *  any "roles" choice are the "allow"s in `overrides` */
  postPolicy?: ChannelPostPolicy;
  pingPolicy?: ChannelPostPolicy;
  /** you can see it but not write: who can ("Only owners and admins can post in this channel.") */
  postNote?: string;
  /** you can't ping everyone here: who can, and that yours sends as plain words */
  pingNote?: string;
  categoryId: Id | null;
  position: number;
  lastMessageAt: ISODate | null;
  /** new messages since you last read (members only) */
  unread: boolean;
  /** how many (other people's messages, capped at 99; 0 when read) */
  unreadCount: number;
  /** the signed-in viewer may post here (server-computed; never trust the UI alone) */
  /** you muted it */
  muted?: boolean;
  canPost: boolean;
  /** you're timed out in this community until then (you can read, not post) */
  timedOutUntil?: ISODate | null;
  /** role overrides on this channel (people who manage channels see them) */
  overrides?: RoleOverrideDTO[];
  /** they must accept the community's rules before they can post */
  needsRules?: boolean;
  /** this is a thread off a message in another channel */
  thread?: { parentSlug: string; parentName: string; startMessageId: Id; archived: boolean };
  /** unread messages that tag the viewer (capped at 99) */
  mentions: number;
  /** guest-list size, for private channels (owners/admins only) */
  memberCount?: number;
  /** slow mode: seconds each person waits between messages (0 = off) */
  slowModeSec: number;
  /** voice notes may be sent here (Dec 2026): off until the owner switches them on */
  voiceNotes?: boolean;
  /** the viewer doesn't wait (owners, admins, site admins) */
  slowModeExempt: boolean;
  /** may use @everyone / @here here (Discord's "Mention @everyone, @here and all roles") */
  canMassMention?: boolean;
  /** about how many people can see it (for "This will notify N people") */
  audience?: number;
}

/** A group the viewer belongs to, with the channels they can see in it. */
export interface ChannelGroupDTO {
  id: Id;
  slug: string;
  name: string;
  /** what the group is for (Dec 2026, shown at the top of its rooms list in the app) */
  description?: string;
  /** its own picture (Dec 2026); null: its icon */
  imageUrl?: string | null;
  visibility: SubVisibility;
  role: Role | null;
  channels: ChannelDTO[];
  /** a paid group (Dec 2026): its price in Hype */
  price?: number;
  /** a paid group you're not in: shown with its price, nothing inside; tapping it offers Join */
  preview?: boolean;
}

/** A payment company the website can take payments with (Admin → System). */
export type PayProvider = "paystack" | "opay" | "flutterwave";
export interface PaymentsSettingDTO {
  /** `missing`: names of settings not set in Vercel yet (FLUTTERWAVE_WEBHOOK_HASH is optional); `test`: test keys, no real money */
  providers: { id: PayProvider; label: string; on: boolean; connected: boolean; missing: string[]; test: boolean }[];
  donations: boolean;
  /** the ones people can pay with right now (on and connected) */
  live: PayProvider[];
}
/** Public: can people pay on the website right now, and give to communities? */
export interface PaymentsPublicDTO {
  web: boolean;
  donations: boolean;
  /** the companies people can pay with right now (switched on in Admin and set up), in that order; the first is the default */
  providers: { id: PayProvider; label: string }[];
}

/** where a channel, category or board moves to among its neighbours */
export type Move = "top" | "up" | "down" | "bottom";

export interface ChannelsDTO {
  categories: ChannelCategoryDTO[];
  channels: ChannelDTO[];
  /**
   * Community lists only: where the Boards section goes, as the number of sections above it (the loose channels
   * first, then each category in order). 0: at the top. Clamp it to the sections there are.
   */
  boardsAt?: number;
  /** the main chat room's slug, set by the community (null: none set; use #general, else the first text channel) */
  mainChannel?: string | null;
  /** only in a community's own list: the groups you're in (a group's own list has none) */
  groups: ChannelGroupDTO[];
}

export interface MentionDTO {
  id: Id;
  handle: string;
  displayName: string;
}

/** One community in the switcher rail. */
/** One community's left side, for preloading (GET /api/me/sidebars). Locked communities have no channels/boards. */
export interface SidebarDTO {
  community: CommunityDTO;
  channels: ChannelsDTO | null;
  boards: BoardDTO[] | null;
}

export interface MyCommunityDTO {
  /** Klique HQ while nobody may leave it (Admin → System): no "Leave community" */
  noLeave?: boolean;
  /** you pinned it to the top */
  pinned?: boolean;
  id: Id;
  slug: string;
  name: string;
  interest: InterestId;
  coverImage: string | null;
  privacy: CommunityPrivacy;
  /** a "Verified" check by its name */
  verified?: boolean;
  role: Role;
  unread: boolean;
  /** unread messages across its channels you can see, and your crews' chats there (capped at 99) */
  unreadCount: number;
  mentions: number;
  /** you muted it */
  muted?: boolean;
  /** someone's live in it right now */
  live?: boolean;
  lastActivityAt: ISODate | null;
  /**
   * the list's one line (Dec 2026): an unread mention, someone live, else the newest of the last chat message (rooms
   * you can read), a new event or a new board post. `at`: when (null for mention and live: use lastActivityAt)
   */
  preview?: { kind: "message" | "mention" | "event" | "board" | "live" | "online"; channelName?: string; authorName?: string; text: string; at: ISODate | null } | null;
}

export interface LinkPreviewDTO {
  url: string;
  siteName: string;
  title: string;
  description: string;
  image: string | null;
  /** the picture's size when the page gives it: the card keeps that much room before it loads */
  imageWidth?: number | null;
  imageHeight?: number | null;
  videoUrl: string | null;
}

export interface ChannelMessageDTO {
  id: Id;
  channelId: Id;
  /** empty when `deleted` */
  body: string;
  /** a sticker id (see lib/reactions.ts); the message has no text then */
  sticker: string | null;
  /** a picture sticker (see SavedStickerDTO); the message has no text then */
  stickerUrl: string | null;
  /** up to 4 pictures */
  images: string[];
  replyTo: ReplyRefDTO | null;
  /** pinned in the channel by an owner or admin */
  pinned: boolean;
  canPin: boolean;
  reactions: ReactionDTO[];
  deleted: boolean;
  createdAt: ISODate;
  /** when the author last changed the text (null if never) */
  editedAt: ISODate | null;
  author: UserBrief;
  canDelete: boolean;
  /** the viewer wrote it and may still change it */
  canEdit: boolean;
  /** people tagged with @handle */
  mentions: MentionDTO[];
  mentionsMe: boolean;
  /** pinged @everyone or @here (it highlights for everyone who could see it) */
  massMention?: "everyone" | "here" | null;
  /** a poll posted with this message (load it with PollService) */
  pollId?: Id | null;
  /** posted by a channel webhook (a bot): `author` is its name and picture, with no profile behind it */
  bot?: boolean;
  /** a line from Klique itself ("Tobi was removed from the live"): drawn small and grey, no name or picture, nothing to tap */
  notice?: boolean;
  /** cards a bot or webhook posted (the message may have no text then) */
  /** link previews, fetched by the server when it was sent (drawn at their size, no fetching or jumping) */
  embeds?: LinkPreviewDTO[];
  /** its link previews are still being fetched: they arrive in a moment (draw nothing for them yet) */
  embedsPending?: boolean;
  /** the first Klique post link in it, as this viewer may see it (drawn as the post's card) */
  sharedPost?: SharedPostDTO;
  cards?: MessageCard[];
  /** the author's name colour here (their highest coloured role) */
  color?: string | null;
  /** the emoji of the author's highest role here that has one (on their picture) */
  roleBadge?: RoleBadge | null;
  /** a thread started from this message */
  thread?: { slug: string; name: string; count: number; lastAt: ISODate | null; lastBy?: string | null };
  /** only on optimistic client-side rows */
  pending?: boolean;
}

/** A poll posted in a chat (see ChannelMessageDTO.pollId / MessageDTO.pollId). */
export interface PollDTO {
  id: Id;
  question: string;
  answers: { id: string; text: string; emoji: string | null; votes: number }[];
  /** people who voted (with several answers each, the answer counts can add up to more) */
  totalVoters: number;
  multiple: boolean;
  anonymous: boolean;
  /** when it ends, or ended (early, if someone ended it) */
  endsAt: ISODate;
  ended: boolean;
  /** the viewer's answer ids */
  myVotes: string[];
  canVote: boolean;
  canEnd: boolean;
  /** tapping an answer shows who picked it (not for anonymous polls or big communities) */
  votersVisible: boolean;
  creator: UserBrief | null;
}

/** `hasMore` means "older messages exist" for the initial/`before` pages, "more new ones" for `after`. */
/** A chat's shared pictures, videos and files ("media") or links, newest first (chat info: "Media and links"). */
export type ChatMediaKind = "media" | "links";
export interface ChatMediaItemDTO {
  /** the message it's in, and (communities) its chat room */
  messageId: string;
  channelId: string | null;
  channelName: string | null;
  kind: "image" | "link";
  url: string;
  author: UserBrief | null;
  at: string;
}
export interface ChatMediaPageDTO {
  items: ChatMediaItemDTO[];
  /** pass as `before` for the next page; null at the end */
  next: string | null;
  /** how many messages with pictures, and with links (first page only) */
  counts?: { media: number; links: number };
  /** the rooms it can be narrowed to (communities, first page only) */
  channels?: { id: string; name: string }[];
}

export interface ChatPage {
  items: ChannelMessageDTO[];
  hasMore: boolean;
  /**
   * A live stream's chat, asked for what's new (`after`): messages deleted in the last few minutes (someone removed from
   * the live, a moderator's delete), to take off the screen. Live chats only add new lines otherwise.
   */
  removed?: Id[];
}

export interface StaffDTO {
  user: UserBrief;
  role: Role;
}

/* ------------------------------ topics ------------------------------ */

/** A community's Reddit-style board: a titled post with threaded comments. */
export interface TopicMediaDTO {
  kind: "image" | "video";
  url: string;
  /** still frame shown before a video plays */
  poster: string | null;
  /** its width ÷ height, saved with a post so it always shows at the same height (none on older posts) */
  aspect?: number | null;
  /** the frame the poster picked for their post (on its first picture); none follows `aspect` */
  frame?: number | null;
}

/** A named section of a community's topics, set up by its admins. */
export interface BoardDTO {
  id: Id;
  slug: string;
  name: string;
  description: string;
  /** house rules, one per line ("" when none) */
  rules: string;
  /** who may start topics here */
  postPolicy: "members" | "admins";
  topicCount: number;
  /** the viewer may start a topic in it right now */
  canPost: boolean;
  /** posts here you wrote, follow or replied in, newest activity first (at most 5); shown under the board in the sidebar */
  mine?: BoardPostDTO[];
}

/** One of your posts under its board in the sidebar. */
export interface BoardPostDTO {
  id: Id;
  title: string;
  /** replies by others you haven't read (capped at 99) */
  unread: number;
}

/** What the desktop sidebar beside a board shows (refreshed live as people post and comment). */
/** One profile effect people can unlock with Hype (uploaded by a site admin). */
export interface ProfileEffectDTO {
  /** its slug: what a profile stores */
  id: string;
  name: string;
  /** "lottie": a Lottie JSON ("image", an animated WebP or APNG, only on effects added before they became Lottie only) */
  kind: "image" | "lottie";
  fileUrl: string;
  /** where a Lottie pauses when it isn't playing, 0 (start) to 1 (end) */
  posterFrame: number;
  active: boolean;
  /** Hype */
  price: number;
}

/* ------------------------------ money ------------------------------ */

/** A community's cause (people give Hype to it). `goalHype` null: no goal. */
export interface CauseDTO {
  id: Id;
  /** the button's own words: "Support the venue fund" */
  label: string;
  /** the one word on its Give button ("Give", "Donate", "Support"…) */
  verb: string;
  title: string;
  description: string;
  imageUrl: string | null;
  goalHype: number | null;
  raisedHype: number;
  /** how many people gave: only for the community's owner and admins (null for everyone else) */
  supporters: number | null;
  main: boolean;
}

/** A community's causes, and what giving and making them takes. */
export interface CausesDTO {
  items: CauseDTO[];
  /** the viewer runs the community: may make, change and remove causes */
  canManage: boolean;
  /** causes are open for this community (enough members, old enough) */
  unlocked: boolean;
  /** what it takes to open them */
  unlock: { members: number; days: number };
  /** Klique's share of what's given, percent */
  feePercent: number;
  max: number;
  /** the viewer's Hype (signed in) */
  balance: number | null;
  /** Klique HQ: what's given supports Klique itself (all of it; nothing to pay out) */
  toKlique?: boolean;
}

export interface DonationButtonDTO {
  id: Id;
  title: string;
  description: string;
  goal: number | null;
  raised: number;
  donors: number;
  active: boolean;
}

export interface PaymentDTO {
  id: Id;
  kind: "donation" | "shop" | "group";
  user: UserBrief;
  amount: number;
  fee: number;
  net: number;
  quantity: number;
  message: string;
  status: "pending" | "paid" | "refunded";
  createdAt: ISODate;
  /** what it was for */
  forTitle: string;
  eventId: Id | null;
  /** the owner's Refund on it (shop and paid group payments, Dec 2026) */
  refund?: OwnerRefundDTO;
}

export interface PayoutDTO {
  id: Id;
  amount: number;
  status: "requested" | "paid" | "rejected";
  bank: { bankName: string; accountName: string; accountNumber: string; bankCode: string; nameChecked?: boolean };
  /** outside Nigeria: the US dollars (USDT) to send to the wallet in `bank`, and the rate it was locked at */
  usd?: number | null;
  rate?: number | null;
  reference: string;
  note: string;
  createdAt: ISODate;
  decidedAt: ISODate | null;
  kind: "community";
  /** the day it's due (lib/hype payoutDayFor) */
  dueOn: ISODate | null;
  community?: { slug: string; name: string };
  requestedBy?: UserBrief;
}

/** A community's money, for its owner and admins. */
/** An order a shop made from a buyer's chat (Dec 2026): what was agreed, and its stage. Paid outside Klique. */
export type ShopOrderStageDTO = "new" | "packed" | "sent" | "done" | "cancelled";
export interface ShopOrderInfoDTO {
  id: Id;
  number: number;
  shop: { slug: string; name: string; avatarUrl: string | null } | null;
  buyerName: string;
  conversationId: Id;
  /** `choice`: the buyer's pick of the product's options (Dec 2026), "M", "Black" (lib/shop withChoice) */
  lines: { itemId: Id | null; name: string; qty: number; price: number; choice?: string[] }[];
  total: number;
  note: string;
  stage: ShopOrderStageDTO;
  history: { stage: ShopOrderStageDTO; at: ISODate }[];
  cancelledBy: "shop" | "buyer" | null;
  createdAt: ISODate;
  updatedAt: ISODate;
  /** who's looking: the shop (moves it on) or its buyer */
  side: "shop" | "buyer";
  canCancel: boolean;
  /** the stages the shop can move it to now */
  next: ShopOrderStageDTO[];
  /** the buyer can tap Got it (it was sent) */
  canConfirm: boolean;
  /** how it became Done: the buyer confirmed, it closed by itself 3 days after Sent, or the shop marked it */
  doneBy: "buyer" | "auto" | "shop" | null;
  /** sent and waiting for Got it: when it closes by itself */
  closesAt: ISODate | null;
}
export interface ShopOrderListDTO {
  items: ShopOrderInfoDTO[];
  hasMore: boolean;
  counts: Record<ShopOrderStageDTO, number>;
}

/** Where a community's money came from (Dec 2026, its owner only): read from its payments, nothing new recorded. */
export type EarningsPeriod = "month" | "last" | "3m" | "all";
export interface EarningsSourceDTO {
  kind: "shop" | "group" | "cause" | "other";
  /** the product, group or cause (null: one that was removed or renamed, or gifts not to a cause) */
  id: Id | null;
  name: string;
  /** payments in the period */
  count: number;
  /** what people paid, Klique's cut, and the community's share */
  gross: number;
  fee: number;
  net: number;
  /** the community's share this month and last month, for a quick trend */
  thisMonth: number;
  lastMonth: number;
}
export interface CommunityEarningsDTO {
  period: EarningsPeriod;
  /** the period's totals */
  totals: { gross: number; fee: number; net: number; refunded: number; count: number };
  /** each source's share in the period */
  bySource: { shop: number; group: number; cause: number; other: number };
  /** the last 6 months, oldest first: the community's share each month, and by source */
  months: { month: string; net: number; shop: number; group: number; cause: number; other: number }[];
  /** every product, group and cause that earned in the period, best first */
  sources: EarningsSourceDTO[];
  /** all time: paid out to the owner, asked for and waiting, and still to come (what's available now) */
  money: { paidOut: number; requested: number; available: number };
  /** older payments a source can't be told for (a product or group removed before it was linked) */
  unlinked: number;
  /** the shop's orders in the period (paid outside Klique, so apart from the money above): done, still open, cancelled */
  orders: { done: { count: number; value: number }; open: { count: number; value: number }; cancelled: { count: number; value: number } };
}

export interface CommunityMoneyDTO {
  /** Klique is holding the money while a complaint is settled: no payout meanwhile (Dec 2026) */
  held?: { reason: string };
  /** refunds Klique made after an earlier payout, taken from the next one (naira) */
  owedBack?: number;
  fees: { donationPercent: number };
  minPayout: number;
  /** paid in and not paid out (after Klique's fee) */
  available: number;
  /** waiting in a payout request */
  requested: number;
  paidOut: number;
  /** what makes up `available`, by where it came from (causes and donations, shop, paid groups) */
  availableBy?: { donation: number; shop: number; group: number };
  /** shop: digital items sold for Hype; groups: paid groups joined (both after Klique's share) */
  totals: { donations: number; last30: number; shop?: number; groups?: number };
  buttons: DonationButtonDTO[];
  recent: PaymentDTO[];
  payouts: PayoutDTO[];
  bank: PayoutDTO["bank"] | null;
  /** card payments are set up */
  canTakePayments: boolean;
  /** the owner asks for payouts */
  canRequestPayout: boolean;
  /** Admin → System has payouts to communities switched off: what was raised is kept, but none can be asked for */
  payoutsPaused: boolean;
  /** where payouts go: a Nigerian bank (an owner in Nigeria) or a USDT wallet (anyone else) */
  payoutTo?: "bank" | "crypto";
  /** what each paid group has made (its owner sees this) */
  paidGroups?: { slug: string; name: string; price: number; hype: number; sales: number }[];
}

/** A community's owner dashboard (owners and admins). */
export interface CommunityDashboardDTO {
  members: { total: number; new7: number; new30: number; perDay: { day: string; joined: number }[] };
  /** members' events waiting for approval, oldest first */
  pendingEvents: EventDTO[];
  /** people asking to join (private communities) */
  pendingRequests: number;
  activity: { posts7: number; upcomingEvents: number };
}

/**
 * How a community is doing, by its owner's plan: Lite sees who's active and how the week went; Pro also sees the best
 * times to post, the last 30 days of chat and its most active members. `tier: "none"`: the owner is on Free.
 */
export interface GrowthStatsDTO {
  tier: "none" | "lite" | "pro";
  /** people who wrote in chat in the last 30 days */
  activeMembers: number;
  /** of everyone in it, in percent */
  activeShare: number;
  messages7: number;
  messagesLast7: number;
  /** most messages in the last 30 days */
  topChannels: { name: string; messages: number }[];
  /** Pro */
  messagesPerDay?: { day: string; count: number }[];
  /** the busiest hours of the day, Lagos time (0-23), busiest first */
  bestHours?: { hour: number; messages: number }[];
  /** the busiest days of the week (0 = Sunday), busiest first */
  bestDays?: { day: number; messages: number }[];
  topMembers?: { user: UserBrief; messages: number }[];
}

/** Beside a community's Posts: who posted the most in the last 7 days (and the upvotes they got). */
export interface FeedSidebarDTO {
  topPosters: { user: UserBrief; posts: number; upvotes: number }[];
}

export interface BoardSidebarDTO {
  /** the most liked and discussed topics active in the last 7 days */
  trending: { id: Id; title: string; likeCount: number; commentCount: number }[];
  /** who posted and commented the most here in the last 7 days */
  contributors: { user: UserBrief; topics: number; comments: number }[];
  /** owners and admins may edit the rules */
  canEdit: boolean;
}

export interface TopicDTO {
  id: Id;
  board: { id: Id; slug: string; name: string };
  title: string;
  body: string;
  /** link previews, as in chat (Dec 2026); pending: still being fetched */
  embeds?: LinkPreviewDTO[];
  embedsPending?: boolean;
  /** its picture (new posts have at most one; older ones may have several, or a video) */
  media: TopicMediaDTO[];
  pinned: boolean;
  locked: boolean;
  /** upvotes */
  likeCount: number;
  /** replies in its chat */
  commentCount: number;
  /** older posts' own typed tags (grey); new ones use the community's tags (postTag) */
  tags: string[];
  /** the community's tag on it (lib/postTags), coloured, like on posts */
  postTag?: PostTagDTO | null;
  /** the viewer upvoted it */
  liked: boolean;
  /** the viewer hears about new replies */
  following: boolean;
  createdAt: ISODate;
  editedAt: ISODate | null;
  lastActivityAt: ISODate;
  author: UserBrief;
  /** which community it lives in (always set; the home feed shows it) */
  community: { id: Id; slug: string; name: string; interest: InterestId; coverImage: string | null };
  /** the viewer wrote it */
  canEdit: boolean;
  /** the viewer wrote it, or is an owner/admin who outranks the author */
  canDelete: boolean;
  /** the viewer is an owner/admin of the community: may pin and lock */
  canModerate: boolean;
  /** the viewer is a member: may like */
  canLike: boolean;
  /** the viewer may add a comment right now (member, topic not locked) */
  canComment: boolean;
}

export interface TopicCommentDTO {
  id: Id;
  topicId: Id;
  parentId: Id | null;
  /** empty when `deleted` */
  body: string;
  /** link previews, as in chat (Dec 2026); pending: still being fetched */
  embeds?: LinkPreviewDTO[];
  embedsPending?: boolean;
  likeCount: number;
  liked: boolean;
  deleted: boolean;
  createdAt: ISODate;
  editedAt: ISODate | null;
  author: UserBrief;
  canEdit: boolean;
  canDelete: boolean;
}

export interface TopicDetailDTO {
  topic: TopicDTO;
  /** the post's chat (its replies): a channel that never shows in the channel list */
  thread: ChannelDTO;
  /** the chat's newest page, so the post and its replies show together */
  messages: ChatPage;
}

/** active: the post with the newest comment first (a new comment bumps it up) */
export type TopicSort = "active" | "hot" | "new" | "top";

/* ------------------------------- voice ------------------------------- */

/** Everything a client needs to join one voice channel on LiveKit. The token is short-lived and only good for this room. */
export interface VoiceJoinDTO {
  url: string;
  token: string;
  room: string;
  identity: Id;
  /** minutes the token stays valid */
  validMinutes: number;
}

/* ------------------------------ uploads ------------------------------ */

/** Which kinds of upload this server can accept right now. */
export interface UploadStatusDTO {
  avatar: boolean;
  photo: boolean;
  video: boolean;
  effect: boolean;
}

/** Short-lived permission to put one upload (and its small copy or still frame) straight into storage. */
export interface UploadSignatureDTO {
  kind: "avatar" | "photo" | "video" | "effect" | "emoji" | "file" | "voice";
  resource: "image" | "video" | "file";
  items: { variant: "main" | "sm" | "poster"; uploadUrl: string; headers: Record<string, string>; url: string }[];
}

/** A finished upload. */
export interface UploadedFileDTO {
  url: string;
  width: number | null;
  height: number | null;
  /** seconds, videos only */
  duration: number | null;
  /** a still frame for videos */
  poster: string | null;
}

/* ------------------------------ realtime ------------------------------ */

/**
 * A tiny "something changed here" ping pushed over Ably. It carries no message text: the client refetches
 * through the normal API, so every permission check still applies.
 */
export type RealtimeEvent =
  | { type: "channel"; communityId: Id; channelId: Id; /** only a new message (fetch what's after; nothing else changed) */ messageId?: Id }
  /** something's new in a community's rooms (Dec 2026, at most about every 8 seconds): its lists, unread dots and rail */
  | { type: "activity"; communityId: Id; channelId?: Id }
  | { type: "dm"; conversationId: Id; /** a new message, carried along so open chats show it at once (`mine`: work it out from senderId) */ message?: MessageDTO }
  | { type: "topic"; communityId: Id; topicId: Id }
  /** something was sent to you (see lib/notifications); `ref` says what changed ("crew:<id>"…) so open pages refresh */
  | { type: "notify"; category: string; ref: string | null; inbox: boolean; /** what to show, for people who get pushes for this: the desktop app shows it itself, having no browser push */ alert?: { title: string; body: string; href: string } }
  /** something changed in a crew you're in (someone joined or left, a new chat message…) */
  | { type: "crew"; crewId: Id; chat?: boolean }
  /** your saved stickers changed (on another device, or this one) */
  | { type: "stickers" }
  /** the connection came back after a gap: refetch whatever is on screen */
  | { type: "resync" }
  /** your own account changed elsewhere (a plan given or ended): load yourself again (Dec 2026) */
  | { type: "account" }
  /** you were removed from a live stream: its screen closes for you, with why (Dec 2026) */
  | { type: "liveRemoved"; liveId: Id }
  /** someone started (`on`) or stopped typing in a chat (`where`: see TypingDTO) */
  | { type: "typing"; where: string; user: { id: Id; name: string }; on: boolean }
  /** something was deleted (a post, board post, event or klique): open lists drop it at once */
  | { type: "removed"; what: "post" | "topic" | "event" | "klique"; id: Id }
  /** someone went live in a community (`on`), or its stream ended: open pages show or drop LIVE at once */
  | { type: "live"; communityId: Id; on: boolean }
  /** a community's settings changed (name, picture, tabs…): its open page and your communities list reload */
  | { type: "community"; communityId: Id; slug: string }
  /** a post's love, comments or comment reactions changed: open copies of it fetch it again */
  | { type: "post"; postId: Id }
  /** someone started watching a live stream (once per stream): "Amara joined" over the video; not kept in the chat */
  | { type: "liveJoin"; liveId: Id; name: string; avatarUrl?: string | null }
  /** someone loved a live stream: the new total (`by`: who, so their own tap isn't counted twice) */
  | { type: "liveLove"; liveId: Id; loves: number; by: Id };

/** A chat to type in: a community or group channel, a DM conversation, or a crew's chat. */
export type TypingTarget = { kind: "channel"; slug: string; sub?: string | null; channel: string } | { kind: "dm"; id: Id } | { kind: "crew"; id: Id };

/** Who's typing in a chat right now (never you). `where` names the chat in "typing" live events. */
export interface TypingDTO {
  where: string;
  typing: { id: Id; name: string }[];
}

export interface RealtimeTokenDTO {
  /** pass to Ably's auth callback as-is */
  tokenRequest: Record<string, unknown>;
  /** the channels this person may listen on */
  channels: string[];
}

/** What the sign-in pages need to know about this server. */
export interface AuthConfigDTO {
  /** the phone app's Google sign-in asks for tokens for this; a public id, not a secret */
  googleClientId: string | null;
  google: boolean;
  /** true when emails are really sent (SMTP configured) and unverified accounts are limited */
  emailVerification: boolean;
}

/* ------------------------------- admin ------------------------------ */

export type ReportStatus = "open" | "reviewing" | "actioned" | "dismissed";
export type ReportAction = "dismiss" | "reviewing" | "remove" | "suspend" | "remove-and-suspend" | "refund" | "takedown";

/** A report about something inside a community, for its owner and admins (Dec 2026): never who reported. */
export interface CommunityReportDTO {
  id: Id;
  targetType: ReportTargetType;
  reason: string;
  details: string;
  /** how many people reported this same thing (still open) */
  count: number;
  createdAt: ISODate;
  target: ReportTargetDTO;
}

export interface ReportTargetDTO {
  /** what was reported, in a line */
  title: string;
  /** the reported words, when there are any */
  body: string;
  images: string[];
  /** who wrote / runs it (the person a suspension would hit) */
  author: UserBrief | null;
  /** where to look at it in the app */
  href: string | null;
  /** already deleted or gone */
  gone: boolean;
  /** "Remove" is offered for these; communities are too big a hammer for one click */
  removable: boolean;
  /** a purchase complaint whose Hype can be given back (Dec 2026) */
  refundable?: boolean;
}

export interface ReportDTO {
  id: Id;
  status: ReportStatus;
  targetType: ReportTargetType;
  targetId: Id;
  reason: string;
  details: string;
  /** 2: involves a minor or isn't consensual (hidden at once); 1: from an 18+ community; 0: the rest */
  priority: number;
  createdAt: ISODate;
  reporter: UserBrief | null;
  /** open reports about the same thing, this one included */
  openCount: number;
  target: ReportTargetDTO;
}

export interface AdminUserDTO extends UserBrief {
  /** extra on top of their plan from the Klique Team, still running (each lasts a month from when it's given) */
  extras?: { kind: "kliqueStart" | "kliqueIn" | "communityCreate" | "communityJoin"; n: number; until: ISODate }[];
  email: string;
  emailVerified: boolean;
  isAdmin: boolean;
  suspended: boolean;
  suspendedReason: string;
  gender: "woman" | "man" | "unspecified";
  createdAt: ISODate;
}

export type DraftStatus = "pending" | "approved" | "rejected";

/** An event the finder picked up, waiting for an admin in the inbox. */
export interface DraftDTO {
  id: Id;
  status: DraftStatus;
  sourceUrl: string;
  sourceName: string;
  title: string;
  description: string;
  interest: InterestId;
  organizerName: string;
  country: string;
  region: string;
  city: string;
  venue: string;
  online: boolean;
  startsAt: ISODate | null;
  endsAt: ISODate | null;
  /** null: the source didn't say (not the same as free) */
  price: number | null;
  currency: string;
  coverImage: string | null;
  /** where it was found: an event page, a calendar, a feed, or an official API */
  provider: "page" | "ical" | "rss" | "ticketmaster" | "eventbrite" | "link" | "ai";
  /** the source's own picture (a reference: only official APIs' pictures may be used as the cover) */
  sourceImage: string | null;
  imageReusable: boolean;
  /** the time zone the source gave its times in */
  timezone: string;
  eventId: Id | null;
  createdAt: ISODate;
}

export type DraftPatch = Partial<Pick<DraftDTO, "title" | "description" | "interest" | "organizerName" | "country" | "region" | "city" | "venue" | "online" | "startsAt" | "endsAt" | "price" | "currency" | "coverImage">>;

/** What to look for in Admin → Event finder. `country` "" = anywhere. */
export interface FinderQueryDTO {
  country: string;
  region: string;
  city: string;
  interests: string[];
  from: ISODate;
  to: ISODate;
  includeSources: boolean;
  urls: string[];
}

export interface FinderTaskDTO {
  kind: "ticketmaster" | "eventbrite" | "source" | "url" | "follow" | "ai_search";
  label: string;
  status: "pending" | "running" | "done" | "failed";
  found: number;
  added: number;
  note: string;
}

/** One "Find events" job, worked through a source at a time. */
export interface FinderRunDTO {
  id: Id;
  status: "running" | "done" | "failed";
  trigger: "admin" | "saved" | "nightly";
  query: FinderQueryDTO;
  tasks: FinderTaskDTO[];
  /** tasks finished (done or failed) */
  done: number;
  found: number;
  added: number;
  duplicates: number;
  filtered: number;
  createdAt: ISODate;
  finishedAt: ISODate | null;
}

/** A search re-run every night; its finds only go to the review queue. */
export interface SavedSearchDTO {
  id: Id;
  name: string;
  country: string;
  region: string;
  city: string;
  interests: string[];
  days: number;
  includeSources: boolean;
  daily: boolean;
  lastRunAt: ISODate | null;
  lastAdded: number;
}

/** Posting or rejecting many drafts at once: what went through, and what didn't (with why). */
export interface DraftBulkResult {
  done: { id: Id; title: string; eventId?: Id }[];
  failed: { id: Id; title: string; message: string }[];
}

export interface ImportResult {
  found: number;
  added: number;
  /** already in the inbox (or already approved / rejected) */
  skipped: number;
  /** in the past, so not worth reviewing */
  past: number;
}

/** A page the nightly finder checks for events. */
export interface SourceDTO {
  id: Id;
  url: string;
  name: string;
  lastRunAt: ISODate | null;
  lastFound: number;
  lastError: string;
}

export interface AdminSummaryDTO {
  reports: Record<ReportStatus, number>;
  pendingDrafts: number;
  /** ad requests waiting for review */
  pendingAds: number;
  /** communities waiting to be checked for the Verified badge */
  pendingVerification: number;
  /** community payouts waiting to be sent */
  pendingPayouts: number;
  /** Help & feedback not dealt with yet; `safety`: child safety ones, kept apart (always first, Dec 2026) */
  feedback: number;
  safety: number;
  /** owners' appeals waiting for an answer */
  appeals: number;
  /** open reports marked urgent (already hidden) */
  urgentReports: number;
  /** what the payouts waiting to be sent add up to, naira */
  payoutsWaiting: number;
  /** when the oldest one in each list started waiting (null: none waiting) */
  oldest: { reports: ISODate | null; feedback: ISODate | null; appeals: ISODate | null; verification: ISODate | null; ads: ISODate | null; payouts: ISODate | null };
  /** all of the above that waits on an admin (open reports, events to check, ads, payouts, verification, feedback, appeals) */
  total: number;
}

export type AdminUserFilter = "all" | "new" | "admins" | "suspended" | "unverified";

/** One line of the audit log. */
export interface AuditEntryDTO {
  id: Id;
  admin: UserBrief | null;
  action: string;
  targetType: string;
  targetId: Id | null;
  targetLabel: string;
  note: string;
  createdAt: ISODate;
  /** where the target lives in the app, while it still exists */
  href: string | null;
}

export interface AdminOverviewDTO {
  /** active: posted, commented or sent a message in the 7 days (and the 7 before) */
  people: { total: number; new7d: number; newPrev7d: number; suspended: number; unverified: number; active7d: number; activePrev7d: number };
  events: { upcoming: number; thisWeek: number; created7d: number; imported: number };
  communities: { total: number; new7d: number; large: number };
  /** what's waiting on an admin (urgent: reports about a minor or other priority-2 reasons) */
  queue: { openReports: number; urgentReports: number; pendingDrafts: number; pendingAds: number; pendingPayouts: number };
  /** this month so far, in naira, and last month up to the same point */
  revenue: { hype: number; ads: number; fees: number; total: number; prevTotal: number };
  /** how many days the series covers (7, 30 or 90) */
  days: number;
  /** per day, oldest first (YYYY-MM-DD, UTC): sign-ups, feed posts, and messages (community chat and DMs) */
  series: { day: string; signups: number; posts: number; messages: number }[];
  /** Home style, from devices seen in the last 30 days: people on each (someone on both counts in both), and per device kind */
  homeStyles: { casual: number; communities: number; byPlatform: { platform: "phone" | "site" | "desktop"; casual: number; communities: number }[] };
  recent: AuditEntryDTO[];
  /** the size from which a community counts as large */
  hostMinMembers: number;
}

export interface AdminUserDetailDTO {
  user: AdminUserDTO;
  googleLinked: boolean;
  hasPassword: boolean;
  stats: { communitiesOwned: number; memberships: number; eventsHosted: number; reportsAgainst: number; reportsFiled: number };
  communities: { slug: string; name: string; memberCount: number }[];
  events: { id: Id; title: string; startsAt: ISODate; cancelled: boolean }[];
  history: AuditEntryDTO[];
  /** their plan now (Lite or Pro) and how they got it, for "Remove plan" (Dec 2026); null on Free */
  /** their Hype balance now (Admin → People, "Remove Hype") */
  hype: number;
  /** points earned (reputation) */
  points: number;
  plan: { id: "lite" | "pro"; until: ISODate | null; source: "paystack" | "hype" | "grant" | "store" | "flutterwave" | "opay" | null; store: "apple" | "google" | null; renews: boolean } | null;
  /**
   * A suspended person (Dec 2026): everything they run, so Klique can hand it over or act. Read from the records:
   * each community with its open shop, money waiting and a payout they'd asked for, their upcoming events, their
   * kliques still on. Null when they aren't suspended.
   */
  runs?: {
    communities: { slug: string; name: string; memberCount: number; shopOpen: boolean; available: number; requested: number; admins: { handle: string; displayName: string }[] }[];
    upcomingEvents: { id: Id; title: string; startsAt: ISODate }[];
    kliques: { id: Id; title: string; meetupAt: ISODate; memberCount: number }[];
  } | null;
}

export type AdminEventFilter = "upcoming" | "past" | "cancelled" | "imported";

export interface AdminEventRow {
  id: Id;
  title: string;
  startsAt: ISODate;
  cancelled: boolean;
  audience: "public" | "community" | "subcommunity";
  coverImage: string | null;
  goingCount: number;
  country: string;
  city: string;
  online: boolean;
  host: UserBrief | null;
  community: { slug: string; name: string } | null;
  /** came in through the event finder */
  imported: boolean;
  createdAt: ISODate;
}

/** Where a community stands on the Verified check (its owner sees this). */
export interface VerificationDTO {
  state: "none" | "pending" | "rejected" | "verified";
  requestedAt: ISODate | null;
  /** why it was turned down, when a site admin said */
  note: string | null;
  /** what it asks for, and whether each is met */
  checks: { id: "plan" | "members" | "content"; label: string; met: boolean }[];
  canApply: boolean;
}

export interface AdminCommunityRow {
  id: Id;
  slug: string;
  name: string;
  interest: InterestId;
  privacy: CommunityPrivacy;
  memberCount: number;
  coverImage: string | null;
  country: string;
  city: string;
  owner: UserBrief | null;
  createdAt: ISODate;
  /** 18+, and allowing explicit content */
  adult: boolean;
  explicit: boolean;
  /** has the "Verified" check (Klique HQ always) */
  verified: boolean;
  official: boolean;
  /** its owner applied to be verified, and is waiting */
  verificationPending: boolean;
  /** restricted or suspended by Klique (and until when; null: until lifted) */
  standing: { state: "restricted" | "suspended"; until: ISODate | null; reason: string } | null;
}

export interface SystemStatusDTO {
  checks: { id: string; label: string; ok: boolean; detail: string; optional?: boolean }[];
  admins: string[];
  appUrl: string;
  environment: string;
}

/* -------------------------------- ads ------------------------------- */

/** "communities": "Sponsored communities" on the Communities page (sponsored-community ads only) */
export type AdSlot = "home-feed" | "home-rail" | "events-list" | "event-page" | "search" | "communities" | "for-you" | "community-page";

/** An ad as the app shows it. Always rendered with a "Sponsored" label. */
export interface AdDTO {
  id: Id;
  kind: "event" | "brand" | "community";
  advertiser: string;
  title: string;
  body: string;
  imageUrl: string | null;
  /** a video ad (imageUrl is its first frame): full screen between reels in the app; elsewhere its picture */
  videoUrl?: string | null;
  ctaLabel: string;
  /** brand ads: where the button goes (opens in a new tab) */
  url: string | null;
  /** promoted events: the event itself */
  event: EventDTO | null;
  /** sponsored communities: the community */
  community?: { id: Id; slug: string; name: string; interest: InterestId; coverImage: string | null; /** null: its owner hides it */ memberCount: number | null } | null;
}

export interface AdInput {
  name: string;
  kind: "event" | "brand" | "community";
  eventId?: string | null;
  communityId?: string | null;
  advertiser?: string;
  title?: string;
  body?: string;
  imageUrl?: string | null;
  ctaLabel?: string;
  url?: string;
  slots: AdSlot[];
  places: string[];
  interests: InterestId[];
  keywords: string[];
  startsAt?: ISODate | null;
  endsAt?: ISODate | null;
  weight: number;
  status?: "active" | "paused";
}

/** An ad in the admin console, with its numbers. */
export interface AdminAdDTO extends Required<Omit<AdInput, "eventId" | "communityId" | "status">> {
  id: Id;
  status: "active" | "paused";
  /** shown now: active and inside its dates */
  live: boolean;
  event: { id: Id; title: string; startsAt: ISODate; cancelled: boolean } | null;
  eventId: Id | null;
  community: { id: Id; slug: string; name: string } | null;
  communityId: Id | null;
  impressions: number;
  clicks: number;
  reports: number;
  /** bought by a host through Paystack */
  paid: { by: UserBrief | null; amount: number; currency: string; days: number } | null;
  /** a paid promotion waiting for your approval; resuming it approves it and starts its run */
  pendingReview: boolean;
  createdAt: ISODate;
}

/* ---------------------------- promotions ---------------------------- */

export interface PromotionDTO {
  id: Id;
  days: number;
  reach: string;
  reachLabel: string;
  /** major units (naira) */
  amount: number;
  currency: string;
  status: "pending" | "paid" | "failed";
  paidAt: ISODate | null;
  /** the ad it became, once paid */
  ad: { live: boolean; pendingReview: boolean; startsAt: ISODate | null; endsAt: ISODate | null; impressions: number; clicks: number } | null;
  createdAt: ISODate;
}

/** What a host can buy for one event. */
export interface PromoteOptionsDTO {
  /** false when payments aren't set up, or the event can't be promoted */
  available: boolean;
  reason: string | null;
  event: { id: Id; title: string; startsAt: ISODate };
  currency: string;
  days: number[];
  reaches: { scope: string; label: string; hint: string }[];
  /** prices[scope][days] in major units */
  prices: Record<string, Record<string, number>>;
  review: boolean;
  promotions: PromotionDTO[];
}

/* --------------------------- notifications --------------------------- */

export interface NotificationDTO {
  id: Id;
  category: string;
  title: string;
  body: string;
  href: string;
  /** how many bundled into this one */
  count: number;
  read: boolean;
  updatedAt: ISODate;
  /** who did it (the newest few of a bundle) */
  actors: UserBrief[];
  /** a picture for the line (an event's cover) */
  image: string | null;
  /** answered right from the line */
  action: { kind: "crewRequest"; crewId: Id; userId: Id } | { kind: "communityRequest"; slug: string; requestId: Id } | { kind: "event"; eventId: Id } | { kind: "eventReview"; eventId: Id } | null;
  /** event news about an event that's over by now ("ended") or called off ("cancelled"): no Going any more */
  eventOver?: "ended" | "cancelled";
}

/** What's waiting on you (the right column of Notifications): join requests you can answer right there. */
export interface PendingDTO {
  crewRequests: { crewId: Id; area: string; eventTitle: string; user: UserBrief; message: string }[];
  communityRequests: { slug: string; communityName: string; requestId: Id; user: UserBrief; message: string }[];
  /** members' events waiting for this owner or admin to approve them */
  eventReviews: { eventId: Id; title: string; communityName: string; user: UserBrief }[];
}

/* ------------------------------- ad requests ------------------------------- */

export type AdCampaignStatus = "pending" | "changes" | "rejected" | "approved" | "paid" | "cancelled";
/** where an ad request is, in words people use: waiting, needs changes, … running, ended */
export type AdCampaignPhase = "pending" | "changes" | "rejected" | "approved" | "scheduled" | "live" | "ended" | "cancelled";

export interface AdCampaignDTO {
  id: Id;
  /** its checkout is in US dollars (outside Nigeria, Dec 2026): the dollars asked, locked when it opened */
  paidUsd?: number;
  kind: "event" | "community" | "brand";
  status: AdCampaignStatus;
  phase: AdCampaignPhase;
  advertiser: string;
  title: string;
  body: string;
  imageUrl: string | null;
  videoUrl?: string | null;
  ctaLabel: string;
  url: string;
  event: { id: Id; title: string; startsAt: ISODate; coverImage: string | null } | null;
  community: { slug: string; name: string; coverImage: string | null } | null;
  placements: string[];
  /** an event's ad: the interests it targets */
  interests: string[];
  reach: "city" | "region" | "country" | "world";
  place: string | null;
  placeLabel: string;
  days: number;
  startOn: ISODate | null;
  amount: number;
  currency: string;
  /** admins: money that came in but couldn't start this ad (cancelled or changed meanwhile): refund it */
  /** `currency` "USD": the amount is in dollars (older ones: naira) */
  latePayment?: { reference: string; amount: number; at: ISODate; currency?: "NGN" | "USD" } | null;
  /** stopped before its days ran out: why, and what Klique owes back (only when Klique caused it) */
  stoppedEarly?: { at: ISODate; cause: "klique" | "owner"; reason: string; unusedDays: number; refund: { amount: number; currency: "NGN" | "USD" } | null } | null;
  reviewNote: string;
  /** a change to the running ad, waiting for an admin (no new payment); the ad shows as it was until then */
  revision?: { advertiser: string; title: string; body: string; imageUrl: string | null; videoUrl: string | null; ctaLabel: string; url: string; interests: string[]; anyone: boolean; at: ISODate } | null;
  paymentMethod: "paystack" | "flutterwave" | "opay" | "manual" | "apple" | "google" | null;
  paidAt: ISODate | null;
  startsAt: ISODate | null;
  endsAt: ISODate | null;
  impressions: number;
  clicks: number;
  createdAt: ISODate;
  updatedAt: ISODate;
  /** who asked (admin view) */
  user?: UserBrief;
  /** card payment through Paystack is set up */
  canPayOnline: boolean;
  /** paying in the phone app: the store product to buy (null when the price is above every tier), what it costs, and what ties the purchase to this ad */
  store: { productId: string | null; amount: number | null; accountToken: string; apple: boolean; google: boolean };
}

export interface AdCampaignInput {
  kind: "event" | "community" | "brand";
  eventId?: string;
  communitySlug?: string;
  advertiser?: string;
  title?: string;
  body?: string;
  imageUrl?: string | null;
  videoUrl?: string | null;
  ctaLabel?: string;
  url?: string;
  placements: string[];
  interests?: string[];
  /** "Anyone": everyone in the place, whatever they're into (interests left empty) */
  anyone?: boolean;
  reach: "city" | "region" | "country" | "world";
  place?: string | null;
  days: number;
  startOn?: string | null;
}

/* ------------------------------ Hype (bought) ------------------------------ */

export interface StyleUnlockDTO {
  /** "frame:fire", "name:gold-shimmer" */
  key: string;
  name: string;
  expiresAt: string;
  autoRenew: boolean;
  /** "gift": free (worn before unlocks existed, or given by an admin) */
  source: "hype" | "gift";
  /** what renewing costs now */
  price: number;
}

export interface HypeTxnDTO {
  id: string;
  amount: number;
  balanceAfter: number;
  /** "earn": from the old ranks, before Hype could only be bought */
  kind: "purchase" | "unlock" | "renew" | "grant" | "revoke" | "earn";
  note: string;
  createdAt: string;
}

/** Your Hype: balance, what you've unlocked, prices, packs to buy and your history. */
export interface HypeWalletDTO {
  balance: number;
  /** site admins: every design is free, nothing to unlock */
  allFree: boolean;
  config: import("./wallet").WalletConfig;
  unlocks: StyleUnlockDTO[];
  history: HypeTxnDTO[];
  hasMoreHistory: boolean;
  /** card payments are set up (Paystack keys present) */
  canBuy: boolean;
}

export interface HypeSaleDTO {
  id: string;
  user: UserBrief | null;
  hype: number;
  amount: number;
  status: "pending" | "paid";
  createdAt: string;
  paidAt: string | null;
}

export interface AdminHypeOverviewDTO {
  /** naira and Hype sold, last 30 days and all time */
  sales: { last30: { amount: number; hype: number; count: number }; all: { amount: number; hype: number; count: number } };
  /** Hype people hold right now */
  outstanding: number;
  /** designs being worn on Hype right now */
  activeUnlocks: number;
  recent: HypeSaleDTO[];
}

/** One person, for Admin → Points: their Hype (with unlocks and history) and their points. */
export interface AdminWalletUserDTO {
  user: UserBrief;
  hype: number;
  points: number;
  unlocks: StyleUnlockDTO[];
  history: HypeTxnDTO[];
}

/* ------------------------------ points (earned) ------------------------------ */

/** Your points, what earns them, and how much of each you can still earn today. */
export interface PointsProgressDTO {
  points: number;
  actions: { id: import("./points").PointAction; label: string; hint: string; worth: number; todayLeft: number }[];
  recent: { action: import("./points").PointAction; amount: number; createdAt: ISODate }[];
}

/** The host's "Who came?" list. */
export interface AttendanceDTO {
  /** ticking is allowed now (from the start until a week after the end) */
  open: boolean;
  opensAt: ISODate;
  closesAt: ISODate;
  people: { user: UserBrief; attended: boolean }[];
}

/* ------------------------------- Hype ------------------------------- */

/** One line in someone's Hype history. "gift": spent on an award, before awards were removed (Dec 2026). */
export interface HypeEntryDTO {
  id: Id;
  amount: number;
  balanceAfter: number;
  kind: "topup" | "gift" | "grant" | "revoke" | "refund" | "cause" | "shop" | "group";
  note: string;
  createdAt: ISODate;
  /** a gift to a cause: its id, for "Problem with this gift?" (Dec 2026) */
  giftId?: Id;
}

/** Your Hype: the balance, ways to top up (website checkout, or Apple or Google in the app), and history. */
export interface HypeBalanceDTO {
  balance: number;
  hypeNaira: number;
  webPacks: { naira: number; hype: number }[];
  customMin: number;
  customMax: number;
  canBuyWeb: boolean;
  store: { apple: boolean; google: boolean; accountToken: string; packs: { productId: string; hype: number; price: number; /** Google Play's US price, when set */ usd?: number }[] };
  history: HypeEntryDTO[];
  hasMore: boolean;
}

/** A Hype top-up that may be paid without its Hype yet (Admin → Hype). */
export interface AdminStuckTopupDTO {
  id: string;
  reference: string;
  platform: "web" | "apple" | "google";
  hype: number;
  amount: number;
  /** uncredited: paid, but its Hype never landed; unconfirmed: a store purchase, confirmed by the store, not yet credited */
  kind: "unconfirmed" | "uncredited";
  createdAt: string;
  user: { handle: string; displayName: string } | null;
}

/** Admin → Hype: Hype bought, naira throughout. */
export interface AdminHypeReportDTO {
  bought: {
    total: { amount: number; count: number; hype: number; storeFees: number };
    byPlatform: { platform: "web" | "apple" | "google"; amount: number; fees: number; count: number; hype: number }[];
    series: { period: string; amount: number; count: number }[];
  };
  purchases: { id: Id; user: UserBrief; platform: "web" | "apple" | "google"; pack: string; hype: number; amount: number; storeFee: number; reference: string; test: boolean; paidAt: ISODate }[];
}

/** Who may use one of a bot's commands in a community, where, and how often (lib: community settings → Bots). */
export interface BotCommandRuleDTO {
  command: string;
  /** everyone who can post there; the owner, admins and moderators; or people with these roles */
  who: "everyone" | "mods" | "roles";
  roleIds: string[];
  /** only in these channels (empty, with no groups either: every channel) */
  channelIds: string[];
  /** and every room in these groups, new ones too (Dec 2026) */
  groupIds?: string[];
  /** every room except the groups' (Dec 2026) */
  noGroups?: boolean;
  /** each person can use it once in this many seconds (0: no wait; owners, admins and moderators never wait) */
  cooldownSec: number;
}

/** What someone may still do on their plan (plus any extra a site admin gave them), for the limit pills and sheets. */
export interface LimitsDTO {
  plan: "free" | "lite" | "pro";
  /** the next plan up for more (null: on Pro, ask the Klique Team) */
  nextPlan: "lite" | "pro" | null;
  /** site admins: no limits */
  unlimited: boolean;
  kliques: { started: number; startMax: number; inNow: number; inMax: number | null; resetsAt: ISODate };
  communities: { owned: number; ownMax: number; joined: number; joinMax: number };
  /** what's on top of the plan, and until when */
  extras: { kind: "kliqueStart" | "kliqueIn" | "communityCreate" | "communityJoin"; n: number; until: ISODate }[];
}

/** One gift to a cause, for the community's owner and admins: who (or "Someone", given anonymously), how much, when. */
export interface CauseSupporterDTO {
  id: Id;
  user: UserBrief | null;
  anonymous: boolean;
  hype: number;
  at: ISODate;
  /** a site admin is looking: this gift can be refunded (Admin; once) */
  canRefund?: boolean;
  /** the community's owner is looking: whether they can refund it now (the owner refund, as for shop and group payments) */
  refund?: OwnerRefundDTO;
}

/** A community's live stream (one at a time): on Twitch (its channel) or YouTube (its video). */
export interface LiveDTO {
  id: Id;
  provider: "twitch" | "youtube";
  /** Twitch: the channel's login; YouTube: the video's id */
  channel: string;
  title: string;
  /** "waiting": the host pressed Go live and Klique is waiting for Twitch to say the stream started (only the host and the people who run it see this) */
  status: "waiting" | "live";
  host: UserBrief;
  startedAt: ISODate | null;
  eventId: Id | null;
  /** the viewer may end it (its host, or the people who run the community) */
  canEnd: boolean;
  /** people watching right now (in Klique) */
  viewers?: number;
  /** streamed from the Klique app's camera (upright): full screen fills the card with it; anything else shows full width */
  phone?: boolean;
  /** the person streaming, on a live pass: when it runs out (the stream ends then); only they and staff see it */
  passUntil?: ISODate | null;
  /** loves sent while it's on */
  loves?: number;
}

/** "How it went", for the person streaming once it ends. */
export interface LiveSummaryDTO {
  title: string;
  communityName: string;
  /** seconds live */
  duration: number;
  peakViewers: number;
  watched: number;
  messages: number;
  /** loves while it was on */
  loves?: number;
}

/** Your Twitch connection (Settings, Go live). */
export interface TwitchStatusDTO {
  /** Twitch is set up on Klique */
  ready: boolean;
  connected: boolean;
  login: string | null;
  displayName: string | null;
  avatarUrl: string | null;
}

/** "Live now" on Home: a stream in one of your communities. */
export interface LiveNowDTO {
  community: { id: Id; slug: string; name: string; coverImage: string | null };
  live: LiveDTO;
}

/* ------------------------------------------------------------------ */
/* Shop (Dec 2026)                                                     */
/* ------------------------------------------------------------------ */

/** One thing in a community's Shop. Bought from the seller directly (Message, WhatsApp or Call): nothing is paid on Klique. */
/** A shared product link opened by someone who hasn't joined a public community: that one product, "Join to buy". */
export interface ShopProductPreviewDTO {
  community: { slug: string; name: string; coverImage: string | null; privacy: CommunityPrivacy };
  signName: string | null;
  look: Partial<Record<"front" | "back" | "cards" | "tags" | "btn", string>>;
  item: Pick<ShopItemDTO, "id" | "kind" | "name" | "description" | "imageUrl" | "images" | "price" | "salePrice" | "saleEndsAt" | "soldOut" | "currency" | "createdAt">;
}

/** The shop before joining (Dec 2026): a public community's shop for someone who hasn't joined: its look and name, how many products, and the first four (name, first photo, price only). */
export interface ShopPreviewDTO {
  community: { slug: string; name: string; coverImage: string | null; privacy: CommunityPrivacy };
  signName: string | null;
  look: Partial<Record<"front" | "back" | "cards" | "tags" | "btn", string>>;
  /** every product the members see */
  total: number;
  /** at most 4 */
  items: ShopPreviewItemDTO[];
}
export type ShopPreviewItemDTO = Pick<ShopItemDTO, "id" | "kind" | "name" | "imageUrl" | "price" | "salePrice" | "saleEndsAt" | "soldOut" | "currency">;

export interface ShopItemDTO {
  id: Id;
  kind: "physical" | "digital";
  name: string;
  description: string;
  /** a word or two to group items ("Jerseys"), or "" */
  category: string;
  /** naira, before any discount */
  price: number;
  /** the discounted price (naira) while a sale is set, or null; it has ended when `saleEndsAt` has passed (lib/shop onSale) */
  salePrice: number | null;
  saleEndsAt: ISODate | null;
  /** the cover: images[0] (kept for older apps) */
  imageUrl: string | null;
  /** up to 8 photos, the first is the cover */
  images: string[];
  /** Klique asked for it to come down (its people only): hidden from buyers until it's removed, changed or appealed */
  takedown?: { reason: string };
  soldOut: boolean;
  /** how many are left, when the shop counts them (physical; with options, every combination together) */
  stock?: number;
  /** a physical product's choices (Dec 2026): Size, Colour…, extra prices, a photo per choice, stock per combination */
  options?: import("./shop").ShopOptions | null;
  /** hidden from buyers (only the seller's dashboard shows it) */
  hidden: boolean;
  createdAt: ISODate;
  /** for the seller's dashboard only (null for buyers) */
  views: number | null;
  /** leads: Message / WhatsApp / Call tapped */
  taps: number | null;
  /** buyers' reports waiting (seller's dashboard only; null for buyers) */
  reports: number | null;
  /** digital: how many files it has (everyone), and the files themselves (the seller, and buyers who unlocked it) */
  fileCount: number;
  files: ShopFileDTO[] | null;
  /** digital, with files: what unlocking it costs in Hype now (lib/shop hypeFor), else null */
  hype: number | null;
  /** the viewer has unlocked it */
  bought: boolean;
  /** digital sales (seller's dashboard only; null for buyers) */
  sales: number | null;
  /** Hype paid for it in all (seller's dashboard only) */
  hypeEarned: number | null;
  /** buttons to the seller's links (where to get it, more about it): their own label on each, up to 3 */
  links: { label: string; url: string }[];
  /** digital: there's a link buyers get once they unlock it (everyone), and the link itself (the seller, and buyers) */
  hasUnlockLink?: boolean;
  unlockUrl?: string | null;
  /** its reviews: the average stars (one decimal) and how many (Dec 2026) */
  rating?: { avg: number; count: number } | null;
  /** the currency it's priced in (Dec 2026): a physical item's price and sale price are in it; a digital item's price is
   *  naira (sold in Hype) and `localPrice` / `localSale` are what the seller typed in this currency */
  currency?: string;
  localPrice?: number | null;
  localSale?: number | null;
  /** hidden from buyers because the shop is over its file storage (seller only; never deleted) */
  storageHidden?: boolean;
}

/** One review of a shop item (Dec 2026): stars, words, and the seller's one reply. */
export interface ShopReviewDTO {
  id: Id;
  stars: number;
  body: string;
  by: UserBrief | null;
  /** how they got it: "unlocked" (a digital item), "ordered" (the shop sent them a physical one, Dec 2026), or "asked"
   *  (older reviews of a physical one, from when messaging the seller was enough) */
  via: "unlocked" | "asked" | "ordered";
  reply: string | null;
  repliedAt: ISODate | null;
  createdAt: ISODate;
  editedAt: ISODate | null;
  /** the viewer wrote it */
  mine: boolean;
}

/** An item's reviews: the summary, a page of them, and what the viewer may do (lib/shop review rules). */
export interface ShopReviewsDTO {
  avg: number;
  count: number;
  /** how many of each: [1★, 2★, 3★, 4★, 5★] */
  bars: [number, number, number, number, number];
  items: ShopReviewDTO[];
  /** the next page's cursor, or null at the end */
  next: string | null;
  /** the viewer's own review of it, if any */
  mine: ShopReviewDTO | null;
  /** may write (or change) one: bought or asked about it, and not the seller; else why not */
  canReview: boolean;
  whyNot: string | null;
  /** the owner and admins: reply once (and change it), and report */
  canReply: boolean;
  /** who a reply is from: the community behind the shop */
  seller?: { name: string; image: string | null };
  /** digital reviews are from people who really bought it here ("✓ Bought"); physical ones can't be confirmed */
  kind?: "physical" | "digital";
}

export interface ShopFileDTO {
  key: string;
  name: string;
  size: number;
  type: string;
}

/** Something you unlocked in a shop, for My purchases. */
export interface ShopPurchaseDTO {
  id: Id;
  item: { id: Id; name: string; imageUrl: string | null; kind: "physical" | "digital" };
  community: { slug: string; name: string };
  shopName: string;
  files: ShopFileDTO[];
  /** the link it came with (a course, a folder…), if any */
  unlockUrl?: string | null;
  hype: number;
  /** the seller took it out of their shop: still yours, shown as "No longer sold" */
  removed?: boolean;
  createdAt: ISODate;
}

/** A buyer's report on a shop item, for its owner and admins (lib/shop SHOP_REPORT_REASONS). */
export interface ShopReportDTO {
  id: Id;
  item: { id: Id; name: string; imageUrl: string | null };
  reason: string;
  details: string;
  by: UserBrief | null;
  createdAt: ISODate;
}

/** A community's Shop: what buyers see, plus what the owner and admins may do with it. */
export interface ShopDTO {
  community: { slug: string; name: string; coverImage: string | null };
  on: boolean;
  /** "Shop" unless the owner renamed it */
  name: string;
  /** a line under the name, or "" */
  tagline: string;
  /** where it delivers, the fee (naira) and where to pick up; null: not said (Dec 2026) */
  delivery?: { areas: string; fee: number | null; pickup: string } | null;
  /** a sale on everything, while it runs (Dec 2026): its prices are already in the products */
  sale?: { percent: number; startsAt: string | null; endsAt: string; name: string; scope: "all" | "category" | "items"; category: string; itemIds: string[] } | null;
  /** Klique's decisions, for the shop's people (Dec 2026) */
  klique?: { closed: { reason: string; until: string | null } | null; held: { reason: string } | null; appealed: string[] };
  /** the name on the shop's own sign (its look's front, the top of its page), set in Shop settings; null: "Shop". The
   *  Shop button always says Shop */
  signName?: string | null;
  /** products pinned to the top (Dec 2026), in order, at most 4 (lib/shop SHOP_MAX_PINS); buyers get only ones they can see */
  pins?: string[];
  /** the seller's number, for Call and WhatsApp (null: message them on Klique) */
  phone: string | null;
  /** who to message on Klique: the community's owner */
  seller: UserBrief | null;
  /** its categories, in the owner's order (Dec 2026): buyers see a chip for each that has something in it */
  categories: string[];
  items: ShopItemDTO[];
  /** always null: the old Shop decorations were removed (Dec 2026); still sent for older apps */
  decor?: null;
  pageDecor?: null;
  /** its shop look, part by part (lib/shop-looks keys), while each lasts */
  look?: Partial<Record<"front" | "back" | "cards" | "tags" | "btn", string>>;
  /** the look's version (when it last changed): the newer copy wins on every device (Dec 2026) */
  lookRev?: number;
  /** owner and admins: add, edit and hide items, rename it */
  canManage: boolean;
  /** the owner: turn it on or off, change its look */
  canToggle: boolean;
  /** may message the shop: a member of its community who doesn't run it (Dec 2026) */
  canMessage?: boolean;
  /** may it be on: free for everyone, or Pro (with the first month free) when Admin → Plans says so */
  allowed: boolean;
  /** when Pro is needed: the free month's end (null: no trial running or not needed) */
  trialEndsAt: ISODate | null;
  /** Admin → Plans: "Shop needs Pro" */
  needsPro: boolean;
  /** each community's free days before the Shop needs Pro (Admin → Shop) */
  trialDays: number;
  /** Pro's monthly price in naira, for the upgrade sheet */
  proPrice: number;
  /** digital files: how much of the shop's room is used (owner and admins only; null for buyers) */
  storage: {
    used: number;
    cap: number;
    /** the community owner's plan the room comes from */
    plan?: "free" | "lite" | "pro";
    /** over the room (a plan that ended): since when, and when the newest digital items over it get hidden (null: not over) */
    overSince?: string | null;
    hideOn?: string | null;
  } | null;
  /** Hype is on (lib/hype HYPE_ENABLED): digital items can be unlocked */
  hypeOn: boolean;
  /** the Seller Terms have been agreed to (needed to open it; owner and admins see the setup slides until then) */
  termsAgreed: boolean;
  /** the whole shop's reviews: the average stars and how many */
  rating: { avg: number; count: number } | null;
  /** owner and admins: the currency they price in (from their country) and naira per unit (NGN 1, USD the day's rate), to show
   *  "= N Hype" as they type a digital item's price */
  sellerCurrency?: string;
  rates?: Record<string, number>;
}

/** The owner's Decorate: the shop looks on sale, the owner's Hype and what the shop owns and wears. */
export interface ShopDecorShopDTO {
  /** always empty / null: the old Shop decorations were removed (Dec 2026); still sent for older apps */
  offers: never[];
  current: null;
  currentPage: null;
  /** Hype is switched on (lib/hype HYPE_ENABLED): off, paid looks show as "Coming soon" */
  hypeOn: boolean;
  balance: number;
  /** site admins put looks on free */
  free: boolean;
  /** shop looks on sale (Dec 2026), with prices */
  looks: ShopLookOfferDTO[];
  /** each single part's price */
  partPrices: Record<"front" | "back" | "cards" | "tags" | "btn", number>;
  /** what the shop wears now, part by part (a look's key) */
  lookOn: Partial<Record<"front" | "back" | "cards" | "tags" | "btn", string>>;
  /** every part it owns, "<look>:<part>" (bought once, the shop's forever) */
  owned: string[];
  /** Hype the shop has paid so far towards each look (its parts never total more than the whole look) */
  paid?: Record<string, number>;
  /** looks the owner took off their Decorate list (still theirs; put back any time, free) */
  hidden?: string[];
}

/** A shop look (lib/shop-looks): its full price in Hype, paid once (0: free); `on` false: not sold now (Admin) */
export interface ShopLookOfferDTO {
  key: string;
  name: string;
  desc: string;
  price: number;
  on: boolean;
}

/** The seller's dashboard numbers: the last 7 and 30 days, day by day, and the best items. */
export interface ShopStatsDTO {
  /** the last 30 days; `orders`: digital items unlocked (and free ones taken) that day */
  days: { day: string; views: number; leads: number; orders?: number }[];
  last7: { views: number; leads: number };
  last30: { views: number; leads: number };
  /** the period before each, for "+12% vs the 7 days before" */
  prev7?: { views: number; leads: number };
  prev30?: { views: number; leads: number };
  top: { id: Id; name: string; imageUrl: string | null; views: number; leads: number; sold?: number }[];
  /**
   * The money (the community's owner only, Dec 2026): orders (digital items, paid or free) and what they made in naira
   * after Klique's share, for each period and the one before.
   */
  sales?: { last7: ShopSalesSum; prev7: ShopSalesSum; last30: ShopSalesSum; prev30: ShopSalesSum };
  /** the latest orders, newest first (the owner only) */
  orders?: ShopOrderDTO[];
}
export interface ShopSalesSum {
  orders: number;
  /** naira after Klique's share */
  earned: number;
}
/** One order: a digital item someone unlocked (paid with Hype, or free). */
export interface ShopOrderDTO {
  id: Id;
  at: ISODate;
  buyer: UserBrief;
  item: { id: Id; name: string; imageUrl: string | null };
  /** Hype paid (0: free) */
  hype: number;
  /** naira to the community after Klique's share */
  earned: number;
  /** the owner's Refund on it (Dec 2026), and the payment it refunds */
  refund?: OwnerRefundDTO;
  paymentId?: Id;
}

/** One digital sale in the shop's Sales list (Dec 2026, the owner only): refunded ones stay, marked. */
export interface ShopSaleDTO {
  id: Id;
  at: ISODate;
  buyer: UserBrief;
  /** `id` null once a refunded sale's product is gone */
  item: { id: Id | null; name: string; imageUrl: string | null };
  hype: number;
  /** naira to the community after Klique's share (0 once refunded) */
  earned: number;
  refunded: boolean;
  refund: OwnerRefundDTO;
}

/**
 * The community owner's Refund on one Hype payment (Dec 2026): "can" (within 30 days, not paid out, under the day's
 * limit), "done" (refunded already), or "no" with why (paid out: Klique can still look at it if it's reported).
 */
export type OwnerRefundDTO = { state: "can" } | { state: "done" } | { state: "no"; why: string };

/** Admin → People: one of a person's Hype spends, refundable once (shop, paid group, shop look) */
export interface AdminSpendDTO {
  id: Id;
  kind: "shop" | "group" | "look" | "cause";
  note: string;
  hype: number;
  at: ISODate;
  refunded: boolean;
  /** a group payment: they're still in that group (the refund asks whether to take them out) */
  inGroup?: boolean;
}

/** Admin → Shop looks: per look, shops wearing it now and shops that own some of it without wearing it */
export type AdminLookUsageDTO = Record<string, { using: number; owns: number }>;
/** Admin → Shop looks → a look: one community that has it */
export interface AdminLookShopDTO {
  id: string;
  slug: string;
  name: string;
  picture: string | null;
  /** owns all five parts */
  whole: boolean;
  /** the parts it owns */
  parts: ("front" | "back" | "cards" | "tags" | "btn")[];
  /** the parts it wears now */
  wearing: ("front" | "back" | "cards" | "tags" | "btn")[];
  /** Hype paid towards it (0: taken while free, or given) */
  paid: number;
  /** when it first got it, when known (a look taken while free before Dec 2026 has no date) */
  since: string | null;
}

/** Admin → Shop */
export interface AdminShopDTO {
  needsPro: boolean;
  trialDays: number;
  /** shop looks (lib/shop-looks): prices and on/off */
  looks?: ShopLookOfferDTO[];
  partPrices?: Record<"front" | "back" | "cards" | "tags" | "btn", number>;
  /** each plan's room for a shop's digital files, in bytes */
  storage?: { free: number; lite: number; pro: number };
  /** the looks made or changed in Admin → Shop, drafts too (lib/look-design) */
  designs?: Record<string, import("./look-design").LookDesign>;
}

export interface ShopItemInput {
  kind?: "physical" | "digital";
  /** the currency `price` and `salePrice` are typed in: "NGN" or "USD" only (lib/shop SHOP_CURRENCIES; the seller's
   *  own, from their country). Physical items keep it; digital ones are turned into naira (and so Hype) when saved */
  currency?: string;
  /** digital: the private link buyers get once they unlock it ("" or null clears it) */
  unlockUrl?: string | null;
  name: string;
  description?: string;
  category?: string;
  price: number;
  salePrice?: number | null;
  saleEndsAt?: ISODate | null;
  imageUrl?: string | null;
  images?: string[];
  soldOut?: boolean;
  /** how many are left (physical); null: not counted. With per-combination stock in `options`, it's their sum */
  stock?: number | null;
  /** physical: Size, Colour… (lib/shop cleanShopOptions); null takes them off */
  options?: import("./shop").ShopOptions | null;
  hidden?: boolean;
  /** up to 3 links, each a button with its own label (lib/shop cleanShopLinks) */
  links?: { label: string; url: string }[];
}

/**
 * A Klique post shared in a chat, as THIS viewer may see it (lib/post-link; server/services/shared-post.service).
 * `ok` false: deleted, hidden, in a private community they're not in, blocked either way, 18+ or explicit: nothing
 * else is sent. Only the community shows on it, never who posted it.
 */
export interface SharedPostDTO {
  id: Id;
  ok: boolean;
  kind?: "video" | "photo" | "text";
  /** the video's cover or the first photo (never the video itself) */
  cover?: string | null;
  /** the first picture's width ÷ height, when known */
  aspect?: number | null;
  /** how many photos or videos */
  count?: number;
  community?: { name: string; picture: string | null };
  /** its title or caption (one line is drawn) */
  caption?: string;
  views?: number;
  /** a text post's background */
  textBg?: string | null;
  /** a spoiler: no cover drawn until it's opened */
  spoiler?: boolean;
}

/** an owner's appeal against Klique's decision (Dec 2026, Admin → Appeals) */
export interface AdminAppealDTO {
  id: Id;
  community: { id: Id; slug: string; name: string };
  kind: "shop_closed" | "takedown" | "money_hold" | "standing";
  item: { id: Id; name: string } | null;
  by: UserBrief | null;
  message: string;
  status: "open" | "lifted" | "kept";
  reply: string;
  createdAt: ISODate;
  decidedAt: ISODate | null;
  /** the reason Klique gave for the decision being appealed */
  why: string;
}
