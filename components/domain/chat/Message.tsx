"use client";

import { SharedPostCard, usePostLink } from "./SharedPost";
import { wordsWithPost } from "@/lib/post-link";
import { chatTokens } from "@/lib/automod";
import { isChatFile, isChatVoice } from "@/lib/media-size";
import { download } from "@/components/ui/MediaViewer";
import { useLinksOff } from "./linksOff";
import { SelectTick } from "./SelectBar";
import { ProfileTrigger } from "@/components/providers/ProfileCardProvider";
import { memo, useState, type ReactNode } from "react";
import { OverflowMenu, type OverflowItem } from "@/components/domain/OverflowMenu";
import { Icon } from "@/components/ui/Icon";
import { Avatar } from "@/components/ui/Avatar";
import { cx } from "@/components/ui/cx";
import { formatClock, compactCount, relativeStamp } from "@/lib/format";
import type { ChannelMessageDTO, MentionDTO } from "@/lib/types";
import { REACTIONS, type ReactionKind } from "@/lib/reactions";
import { useQuickReactions } from "@/lib/hooks/useQuickReactions";
import { ChatImages } from "./ChatImages";
import { Cards } from "./Cards";
import { Embeds } from "./Embeds";
import { ReplyQuote } from "./ReplyQuote";
import { EditedTag, MessageEditor } from "./MessageEditor";
import { ReactButton, ReactionBar, StickerView } from "./Reactions";
import { MessageSheet, useMessageSheet } from "./MessageSheet";
import { PollCard } from "./Polls";
import { UserName } from "@/components/ui/UserName";
import { MASS_WORDS } from "@/lib/mentions";
import { BotTag } from "@/components/domain/space/WebhooksPanel";
import { PlanBadge } from "@/components/domain/account/PlanTab";
import { EmojiText } from "@/components/ui/CustomEmoji";
import { isEmojiOnly } from "@/lib/emoji-tokens";
import { Formatted } from "@/components/ui/Formatted";
import { COMMENT_ACTION, COMMENT_ACTION_HOVER, COMMENT_ACTIONS, COMMENT_AVATAR, COMMENT_META, COMMENT_NAME, COMMENT_TIME, REPLY_AVATAR, commentRowClass } from "@/components/domain/feed/commentLook";

/** a person's colour for the board's reply lines: picked from their name, so it's always the same (and a quote, which
 *  only carries the name, matches); readable on light and dark */
const RAIL = ["#E5484D", "#D97706", "#16A34A", "#0EA5E9", "#9333EA", "#DB2777"];
export function railColor(key: string) {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) | 0;
  return RAIL[Math.abs(h) % RAIL.length];
}


/** Plain text with clickable links and @mention chips. Never injects HTML. */
/** A message's text with its @mentions highlighted (also used by group chats in Messages). */
export function ChatBody({ onAccent, ...props }: { text: string; mentions: MentionDTO[]; meId: string | null; /** on your own coloured bubble */ onAccent?: boolean }) {
  return <span className={onAccent ? "[--tag:var(--tag-on-accent)]" : undefined}><Body {...props} /></span>;
}

function Body({ text, mentions, meId }: { text: string; mentions: MentionDTO[]; meId: string | null; /** whether it pinged (the colour shows either way) */ mass?: "everyone" | "here" | null }) {
  // only emoji (a few): all of them big, custom and normal, like Discord
  if (isEmojiOnly(text))
    return (
      <span className="inline-block py-0.5 text-[3.25rem] leading-[1.15]">
        <EmojiText text={text} jumbo />
      </span>
    );
  return <Formatted text={text} plain={(t) => <PlainBody text={t} mentions={mentions} meId={meId} />} />;
}

function PlainBody({ text, mentions, meId }: { text: string; mentions: MentionDTO[]; meId: string | null }) {
  const linksOff = useLinksOff();
  const byHandle = new Map(mentions.map((m) => [m.handle.toLowerCase(), m]));
  const out: ReactNode[] = [];
  let last = 0;
  // links (also bare ones like example.com, Dec 2026) and @tags
  for (const tk of chatTokens(text)) {
    const at = tk.start;
    if (at > last) out.push(text.slice(last, at));
    const raw = text.slice(tk.start, tk.end);
    if (tk.link && linksOff) {
      out.push(raw); // a live stream's chat: a link is just text
    } else if (tk.link) {
      out.push(
        <a key={at} href={tk.link.url} target="_blank" rel="noopener noreferrer nofollow ugc" className="text-accent-text underline underline-offset-2 hover:opacity-80">
          {raw}
        </a>,
      );
    } else if (tk.tag) {
      const who = byHandle.get(tk.tag.toLowerCase());
      const word = tk.tag.toLowerCase();
      // @everyone/@all and @here/@channel: always coloured, like Discord's (whether or not it notified anyone)
      if (MASS_WORDS[word]) {
        out.push(
          <span key={at} className="rounded-md bg-accent/15 px-1 py-px font-semibold text-accent-text">
            @{tk.tag}
          </span>,
        );
      } else if (who) {
        out.push(
          <ProfileTrigger key={at} handle={who.handle} className={cx("rounded-md px-1 py-px font-semibold no-underline transition", who.id === meId ? "bg-tag text-canvas" : "bg-tag/15 text-tag hover:bg-tag/25")}>
            @{who.handle}
          </ProfileTrigger>,
        );
      } else out.push(raw);
    }
    last = tk.end;
  }
  if (last < text.length) out.push(text.slice(last));
  return <>{out.map((n, i) => (typeof n === "string" ? <EmojiText key={`t${i}`} text={n} /> : n))}</>;
}

/** Your three most-used reactions, one tap each (in the message's hover bar). */
function QuickReactions({ onPick }: { onPick: (k: ReactionKind) => void }) {
  const quick = useQuickReactions();
  return (
    <>
      {quick.map((k) => {
        const r = REACTIONS.find((x) => x.id === k)!;
        return (
          <button key={k} type="button" onClick={() => onPick(k)} aria-label={`React ${r.label}`} title={r.label} className="inline-flex size-8 items-center justify-center rounded-full text-[17px] leading-none transition hover:bg-raised">
            {r.emoji}
          </button>
        );
      })}
    </>
  );
}

export const Message = memo(function Message({
  m,
  showHead,
  mine,
  meId,
  onDelete,
  onEdit,
  onReport,
  onReact,
  onReply,
  onPin,
  onJump,
  canReact,
  onSaveSticker,
  onThread,
  onOpenThread,
  onCardPress,
  selecting,
  picked,
  onPick,
  onSelectStart,
  canStartThread = true,
  look = "rows",
  tail = true,
  faces = true,
  nextVoice = null,
  quote = true,
  ago = false,
  small = false,
}: {
  /** the time as "2h" / "3d" rather than the clock (a board post's comments) */
  ago?: boolean;
  /** show the quote of the message it answers (a board post's comments leave it out under the comment it answers) */
  quote?: boolean;
  /** the message after this one, when it's a voice note: it plays when this one's voice note ends (WhatsApp's) */
  nextVoice?: string | null;
  /** how it's drawn (Dec 2026): Discord-style rows, Bubbles (rooms, threads; others grey on the left, yours lime on the
   *  right), or a coloured line down each person's run (board post replies) */
  look?: "rows" | "bubbles" | "rail" | "comment";
  /** look "comment": a reply (its smaller face) */
  small?: boolean;
  /** the last of a run from one person: their face and the time go there (bubbles) */
  tail?: boolean;
  /** bubbles: others' names and faces */
  faces?: boolean;
  /** may start a thread here (can post in the channel); opening an existing one is for everyone */
  canStartThread?: boolean;
  /** Select mode (like WhatsApp): a tap ticks or unticks a message you may delete */
  selecting?: boolean;
  picked?: boolean;
  onPick?: (m: ChannelMessageDTO) => void;
  /** start Select mode with this message ticked */
  onSelectStart?: (m: ChannelMessageDTO) => void;
  /** press a button on a bot's card; left out when you can't (not a member) */
  onCardPress?: (m: ChannelMessageDTO, buttonId: string) => Promise<void>;
  m: ChannelMessageDTO;
  /** first message of a run by the same person: show avatar, name and time */
  showHead: boolean;
  mine: boolean;
  meId: string | null;
  onDelete: (m: ChannelMessageDTO) => void;
  /** save new text; returns an error message on failure */
  onEdit?: (m: ChannelMessageDTO, body: string) => Promise<string | null>;
  onReport?: (m: ChannelMessageDTO) => void;
  onReact?: (m: ChannelMessageDTO, kind: ReactionKind) => void;
  onReply?: (m: ChannelMessageDTO) => void;
  /** owners and admins: pin or unpin */
  onPin?: (m: ChannelMessageDTO, pinned: boolean) => void;
  /** scroll to the message a reply answers */
  onJump?: (id: string) => void;
  canReact?: boolean;
  /** save a picture from this message to your stickers */
  onSaveSticker?: (url: string) => void;
  /** start a thread off this message (or open its thread) */
  onThread?: (m: ChannelMessageDTO) => void;
  /** open a thread by its slug */
  onOpenThread?: (slug: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  // a shared Klique post: its card in place of its link, any words typed with it under (Dec 2026)
  const postLink = usePostLink(m.deleted ? null : m.body);
  const text = postLink ? wordsWithPost(m.body, postLink) : m.body;
  const postCard = postLink && !editing ? <SharedPostCard link={postLink} given={m.sharedPost} className={text ? "mb-1.5" : "my-0.5"} /> : null;
  const sheet = useMessageSheet();
  // a sticker someone sent can be saved (stickers are for sharing); a picture only becomes a sticker if it's yours
  // stickers come from GIPHY: a sticker someone sent can be saved, a picture can't be turned into one
  const saveable = !m.deleted && !m.pending ? (m.stickerUrl ?? null) : null;
  const items: OverflowItem[] = [
    ...(saveable && onSaveSticker ? [{ label: "Save sticker", icon: "sticker" as const, onSelect: () => onSaveSticker(saveable) }] : []),
    ...(onReply && !m.deleted && !m.pending ? [{ label: "Reply", icon: "reply" as const, onSelect: () => onReply(m) }] : []),
    // a thread anyone can open; starting one is for people who may post in the channel
    ...(onThread && !m.deleted && !m.pending && (m.thread || canStartThread) ? [{ label: m.thread ? "Open thread" : "Start thread", icon: "message" as const, onSelect: () => onThread(m) }] : []),
    ...(m.canPin && onPin ? [{ label: m.pinned ? "Unpin message" : "Pin message", icon: "pushpin" as const, onSelect: () => onPin(m, !m.pinned) }] : []),
    ...(m.canEdit && onEdit ? [{ label: "Edit message", icon: "edit" as const, onSelect: () => setEditing(true) }] : []),
    // its photos and videos to this computer (Dec 2026, anyone's, like WhatsApp), one after another
    ...(!m.deleted && m.images?.length && !isChatVoice(m.images[0]) && !isChatFile(m.images[0])
      ? [{ label: m.images.length > 1 ? `Download ${m.images.length}` : "Download", icon: "download" as const, onSelect: () => void (async () => { for (const u of m.images) await download(u); })() }]
      : []),
    ...(m.canDelete && onSelectStart ? [{ label: "Select", icon: "check" as const, onSelect: () => onSelectStart(m) }] : []),
    ...(m.canDelete ? [{ label: "Delete message", icon: "trash" as const, danger: true, onSelect: () => onDelete(m) }] : []),
    ...(!mine && onReport && !m.deleted ? [{ label: "Report message", icon: "flag" as const, onSelect: () => onReport(m) }] : []),
  ];
  // Reply has its own button in the hover bar; its ⋯ menu only shows when something else is left
  const rest = items.filter((it) => it.label !== "Reply");

  // the hover toolbar: your quick reactions, any reaction, Reply, Thread, then ⋯ for the rest
  const threadable = !!onThread && !m.deleted && !m.pending && (!!m.thread || canStartThread);
  const hoverBar = (items.length > 0 || (canReact && onReact)) && !m.pending && !m.deleted && !editing ? (
    <div data-hover-bar data-pill="" className={cx("absolute -top-3 z-10 flex items-center rounded-full border border-line bg-surface pointer-events-none opacity-0 shadow-sm transition group-hover:pointer-events-auto group-hover:opacity-100 group-has-[:focus-visible]:pointer-events-auto group-has-[:focus-visible]:opacity-100 has-[[aria-expanded=true]]:pointer-events-auto has-[[aria-expanded=true]]:opacity-100 [@media(pointer:coarse)]:hidden", look === "bubbles" ? cx("-top-7", mine ? "right-0" : "left-0") : "right-4 sm:right-6")}>
      {canReact && onReact && <QuickReactions onPick={(k) => onReact(m, k)} />}
      {canReact && onReact && <ReactButton onPick={(k) => onReact(m, k)} />}
      {onReply && (
        <button type="button" onClick={() => onReply(m)} aria-label="Reply" title="Reply" className="inline-flex size-8 items-center justify-center rounded-full text-ink-muted transition hover:bg-raised hover:text-ink">
          <Icon name="reply" size={16} />
        </button>
      )}
      {look !== "rows" && threadable && (
        <button type="button" onClick={() => onThread?.(m)} aria-label={m.thread ? "Open thread" : "Start thread"} title={m.thread ? "Open thread" : "Start thread"} className="inline-flex size-8 items-center justify-center rounded-full text-ink-muted transition hover:bg-raised hover:text-ink">
          <Icon name="message" size={15} />
        </button>
      )}
      {(look === "rows" ? rest : rest.filter((it) => it.label !== "Open thread" && it.label !== "Start thread")).length > 0 && <OverflowMenu items={look === "rows" ? rest : rest.filter((it) => it.label !== "Open thread" && it.label !== "Start thread")} label="Message actions" compact />}
    </div>
  ) : null;
  const liProps = {
    id: `msg-${m.id}`,
    tabIndex: -1,
    ...(!selecting && !m.pending && !m.deleted && !editing ? sheet.press : {}),
    onClickCapture: selecting ? (e: React.MouseEvent) => { e.preventDefault(); e.stopPropagation(); if (m.canDelete && !m.deleted && !m.pending) onPick?.(m); } : undefined,
  };
  const pickClass = cx(selecting && "cursor-pointer", picked && "!bg-accent/10", selecting && !(m.canDelete && !m.deleted && !m.pending) && "opacity-50", m.pending && "opacity-60");
  // what it says: a sticker, the editor or its words, a poll and pictures (the same in every look)
  const words = m.deleted ? null : editing && onEdit ? (
    <MessageEditor
      initial={m.body}
      onCancel={() => setEditing(false)}
      onSave={async (body) => {
        const err = await onEdit(m, body);
        if (!err) setEditing(false);
        return err;
      }}
    />
  ) : (
    <>
      {m.pollId && <div className="w-[min(24rem,70vw)]"><PollCard id={m.pollId} /></div>}
      {!m.body && !m.images.length && !m.sticker && !m.stickerUrl && !m.pollId && !m.cards?.length ? (
        <p className="text-sm text-ink-muted italic">Sticker unavailable</p>
      ) : (
        <>
        {look === "bubbles" ? null : postCard}
        {text && <p className="text-[15px] leading-relaxed break-words whitespace-pre-wrap">
          {look === "bubbles" ? <ChatBody text={text} mentions={m.mentions} meId={meId} onAccent={mine} /> : <Body text={text} mentions={m.mentions} meId={meId} mass={m.massMention} />}
          <EditedTag at={m.editedAt} />
        </p>}
        </>
      )}
      <ChatImages images={m.images} mine={mine} onAccent={look === "bubbles" && mine} nextVoice={nextVoice} className={m.body ? "mt-1.5" : ""} />
    </>
  );
  const sticker = !m.deleted && (m.sticker || m.stickerUrl) ? (
    <div className={cx("py-1 transition-opacity", m.pending && "opacity-45")}>
      <StickerView id={m.sticker} url={m.stickerUrl} />
    </div>
  ) : null;
  const reactions = !m.pending && !m.deleted ? <ReactionBar reactions={m.reactions} canReact={!!canReact && !!onReact} onToggle={(k) => onReact?.(m, k)} mine={look === "bubbles" && mine} /> : null;
  const extras = !m.deleted && !editing ? (
    <>
      {!!m.cards?.length && <Cards cards={m.cards} onPress={onCardPress ? (id) => onCardPress(m, id) : undefined} />}
      {!m.pending && <Embeds body={m.body} embeds={m.embeds} pending={m.embedsPending} />}
    </>
  ) : null;
  const pinnedTag = m.pinned ? (
    <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-accent-text" title="Pinned">
      <Icon name="pushpin" size={11} /> Pinned
    </span>
  ) : null;
  const sending = m.pending ? (
    <span className="text-ink-muted" title="Sending">
      <Icon name="clock" size={12} />
      <span className="sr-only">Sending</span>
    </span>
  ) : null;
  const sheetNode = sheet.open && <MessageSheet open onClose={sheet.close} onReact={canReact && onReact ? (k) => onReact(m, k) : undefined} items={items} copyText={m.body || undefined} />;

  if (look === "comment") {
    // a board post's comment (Dec 2026, Jonah): drawn exactly like a post's comments (feed/commentLook), with all a chat
    // message can carry (pictures, stickers, custom emoji, links); Reply · react · Edit · Delete under it, the rest in ⋯
    const more = items.filter((it) => !["Reply", "Edit message", "Delete message", "Report message"].includes(it.label));
    return (
      <li {...liProps} className={cx("group", commentRowClass(false), pickClass)}>
        {selecting && <SelectTick on={!!picked} className={cx("mt-1", !(m.canDelete && !m.deleted && !m.pending) && "invisible")} />}
        {m.bot ? (
          <span className="shrink-0 self-start"><Avatar name={m.author.displayName} src={m.author.avatarUrl} size={small ? REPLY_AVATAR : COMMENT_AVATAR} /></span>
        ) : (
          <ProfileTrigger handle={m.author.handle} className="shrink-0 self-start rounded-full">
            <Avatar name={m.author.displayName} src={m.author.avatarUrl} frame={m.author.avatarFrame} size={small ? REPLY_AVATAR : COMMENT_AVATAR} badge={m.roleBadge ? { icon: m.roleBadge.icon, label: m.roleBadge.name } : null} />
          </ProfileTrigger>
        )}
        <div className="min-w-0 flex-1">
          <p className={COMMENT_META}>
            {m.bot ? (
              <span className="flex min-w-0 items-center gap-1.5 text-[14px] font-semibold text-ink"><span className="truncate">{m.author.displayName}</span><BotTag /></span>
            ) : (
              <ProfileTrigger handle={m.author.handle} className={COMMENT_NAME}>
                <span className="min-w-0 truncate"><UserName name={m.author.displayName} effect={m.author.nameEffect} /></span>
                {m.author.badge && <PlanBadge plan={m.author.badge} size={13} className="ml-[2px] shrink-0" />}
              </ProfileTrigger>
            )}
            <time dateTime={m.createdAt} className={COMMENT_TIME}>{relativeStamp(m.createdAt)}</time>
            {sending}
          </p>
          {m.replyTo && quote && !m.deleted && <ReplyQuote reply={m.replyTo} onJump={onJump} />}
          {m.deleted ? (
            <p className="mt-0.5 text-[14px] text-ink-muted italic">Comment deleted</p>
          ) : (
            <div className="mt-0.5">
              {postCard}
              {words}
              {sticker}
              {extras}
            </div>
          )}
          {reactions ? <div className="mt-1">{reactions}</div> : null}
          {!m.pending && !m.deleted && !editing && (
            <div className={COMMENT_ACTIONS}>
              {onReply && (
                <button type="button" onClick={() => onReply(m)} className={COMMENT_ACTION}>
                  Reply
                </button>
              )}
              {canReact && onReact && <ReactButton onPick={(k) => onReact(m, k)} align="left" className="[&>button]:size-7" />}
              {m.canEdit && onEdit && (
                <button type="button" onClick={() => setEditing(true)} className={cx(COMMENT_ACTION_HOVER, "hover:text-ink")}>
                  <Icon name="edit" size={13} /> Edit
                </button>
              )}
              {m.canDelete && (
                <button type="button" onClick={() => onDelete(m)} className={cx(COMMENT_ACTION_HOVER, "hover:text-danger")}>
                  <Icon name="trash" size={13} /> Delete
                </button>
              )}
              {!mine && onReport && (
                <button type="button" onClick={() => onReport(m)} className={cx(COMMENT_ACTION_HOVER, "hover:text-ink")}>
                  <Icon name="flag" size={13} /> Report
                </button>
              )}
              {more.length > 0 && <span className={cx(COMMENT_ACTION_HOVER, "px-0")}><OverflowMenu items={more} label="More" compact /></span>}
            </div>
          )}
        </div>
        {sheetNode}
      </li>
    );
  }

  if (look === "bubbles") {
    // design C "Bubbles" (Dec 2026, the same as the app): others grey on the left, their face at the bottom of a run
    // and their name over its first; yours lime on the right; a run from one person stacks under one name
    // (a voice note sits in a bubble, like words)
    // only emoji (Dec 2026): big, no bubble, like WhatsApp and Discord
    const emojiOnly = !!m.body && isEmojiOnly(m.body) && !m.images.length && !m.pollId;
    const bare = !m.deleted && !editing && !m.pollId && (emojiOnly || (!m.body && ((!!m.sticker || !!m.stickerUrl) || (m.images.length > 0 && !isChatVoice(m.images[0])))));
    const name = !m.bot ? (
      <ProfileTrigger handle={m.author.handle} className="truncate text-[13px] font-semibold text-ink-muted hover:underline" style={m.color ? { color: m.color } : undefined}>
        <UserName name={m.author.displayName} effect={m.author.nameEffect} />
      </ProfileTrigger>
    ) : <span className="truncate text-[13px] font-semibold text-ink-muted">{m.author.displayName}</span>;
    return (
      // the website puts the face at the top, beside the name, on the first of a run (Jonah, Dec 2026; the app keeps it
      // at the bottom of the run)
      <li {...liProps} className={cx("group relative flex items-start gap-2 px-4 outline-none sm:px-6", mine ? "justify-end" : "justify-start", showHead ? "mt-3" : "mt-0.5", pickClass)}>
        {selecting && <SelectTick on={!!picked} className={cx("mb-2", !(m.canDelete && !m.deleted && !m.pending) && "invisible")} />}
        {!mine && faces ? (
          <div className="w-[30px] shrink-0">
            {showHead ? (m.bot ? <Avatar name={m.author.displayName} src={m.author.avatarUrl} size={30} /> : (
              <ProfileTrigger handle={m.author.handle} aria-label={`${m.author.displayName}'s profile`}>
                <Avatar name={m.author.displayName} src={m.author.avatarUrl} frame={m.author.avatarFrame} size={30} badge={m.roleBadge ? { icon: m.roleBadge.icon, label: m.roleBadge.name } : null} />
              </ProfileTrigger>
            )) : null}
          </div>
        ) : null}
        {/* the hover bar sits just over this bubble's corner (Dec 2026: not at the chat's far edge) */}
        <div className={cx("relative flex min-w-0 max-w-[min(460px,78%)] flex-col", mine ? "items-end" : "items-start")}>
          {showHead && !mine && faces ? (
            <p className="mb-1 flex max-w-full items-baseline gap-[2px] px-1">
              {name}
              {(m.bot || m.author.bot) && <BotTag />}
              {!m.bot && <PlanBadge plan={m.author.badge} size={12} className="self-center" />}
              <time dateTime={m.createdAt} className="ml-1 shrink-0 font-mono text-[11px] text-ink-muted">{formatClock(m.createdAt)}</time>
            </p>
          ) : null}
          {m.pinned ? <p className="mb-1 px-1">{pinnedTag}</p> : null}
          {/* a shared post: its card on its own, no bubble; words typed with it in a bubble under it */}
          {!m.deleted ? postCard : null}
          {m.deleted ? (
            <div className="rounded-[20px] border border-dashed border-line px-3.5 py-2 text-sm text-ink-muted italic">Message deleted</div>
          ) : postCard && !text && !m.replyTo && !m.images.length && !m.sticker && !m.stickerUrl && !m.pollId ? null : (
            <div className={cx("max-w-full break-words", bare ? "" : cx("rounded-[20px] px-3.5 py-2", mine ? "bg-accent text-accent-ink" : m.mentionsMe ? "bg-[color-mix(in_srgb,var(--color-accent)_16%,var(--color-surface))] text-ink ring-2 ring-accent/70" : "bg-raised text-ink", tail && (mine ? "rounded-br-md" : "rounded-bl-md")))}>
              {m.replyTo && quote && <ReplyQuote boxed onAccent={mine && !bare} reply={m.replyTo} onJump={onJump} />}
              {sticker}
              {words}
            </div>
          )}
          {extras ? <div className="w-full max-w-md">{extras}</div> : null}
          {reactions}
          {m.thread && !m.deleted && (
            <button type="button" onClick={() => onOpenThread?.(m.thread!.slug)} className="mt-1 inline-flex max-w-full items-center gap-1.5 px-1 text-[13px] hover:underline">
              <Icon name="message" size={13} className="text-accent-text" />
              <span className="font-bold text-accent-text">{compactCount(m.thread.count)} {m.thread.count === 1 ? "reply" : "replies"}</span>
              {m.thread.lastBy ? <span className="truncate text-ink-muted">· {m.thread.lastBy.split(" ")[0]}</span> : null}
            </button>
          )}
          {tail || m.pending ? (
            <span className="mt-0.5 flex items-center gap-1 px-1 font-mono text-[11px] text-ink-muted">
              {mine || !faces || !showHead ? formatClock(m.createdAt) : null}
              {sending}
            </span>
          ) : null}
          {hoverBar}
        </div>
        {sheetNode}
      </li>
    );
  }

  if (look === "rail") {
    // board post replies (Dec 2026, the same as the app): no faces, the full width for the words; a coloured line down
    // each person's run, their name in their colour and the time over the first
    const color = mine ? "var(--color-accent-text)" : railColor(m.author.displayName);
    return (
      <li {...liProps} className={cx("group relative px-4 outline-none hover:bg-raised/40 sm:px-6", showHead ? "mt-3" : "", pickClass, m.mentionsMe && "bg-[color-mix(in_srgb,var(--color-accent)_12%,var(--color-canvas))]")}>
        {selecting && <SelectTick on={!!picked} className={cx("absolute left-1 top-2", !(m.canDelete && !m.deleted && !m.pending) && "invisible")} />}
        <div className="border-l-[3px] py-1 pl-3" style={{ borderLeftColor: mine ? "var(--color-accent)" : color }}>
          {showHead && (
            <p className="flex items-baseline gap-2">
              {m.bot ? <span className="truncate text-[14px] font-extrabold" style={{ color }}>{m.author.displayName}</span> : (
                <ProfileTrigger handle={m.author.handle} className="truncate text-[14px] font-extrabold hover:underline" style={{ color }}>
                  {mine ? "You" : <UserName name={m.author.displayName} effect={m.author.nameEffect} />}
                </ProfileTrigger>
              )}
              {(m.bot || m.author.bot) && <BotTag />}
              <time dateTime={m.createdAt} className="font-mono text-[12px] text-ink-muted">{formatClock(m.createdAt)}</time>
              {sending}
              {pinnedTag}
            </p>
          )}
          {m.replyTo && quote && !m.deleted && <ReplyQuote reply={m.replyTo} onJump={onJump} color={railColor(m.replyTo.authorName)} />}
          {m.deleted ? <p className="text-sm text-ink-muted italic">Message deleted</p> : (
            <div className="text-ink">
              {sticker}
              {words}
              {extras}
            </div>
          )}
          {reactions}
        </div>
        {hoverBar}
        {sheetNode}
      </li>
    );
  }

  return (
    // on a touch screen, press and hold for the actions sheet (the hover toolbar is for mice)
    <li id={`msg-${m.id}`} tabIndex={-1} {...(!selecting && !m.pending && !m.deleted && !editing ? sheet.press : {})}
      onClickCapture={selecting ? (e) => { e.preventDefault(); e.stopPropagation(); if (m.canDelete && !m.deleted && !m.pending) onPick?.(m); } : undefined} className={cx(selecting && "cursor-pointer", picked && "!bg-accent/10", selecting && !(m.canDelete && !m.deleted && !m.pending) && "opacity-50", "group relative flex gap-3 px-4 outline-none hover:bg-raised/40 has-[:focus-visible]:bg-raised/40 has-[[data-hover-bar]_[aria-expanded=true]]:bg-raised/40 sm:px-6", showHead ? "mt-4 pt-0.5" : "", m.mentionsMe && "border-l-2 border-accent bg-[color-mix(in_srgb,var(--color-accent)_12%,var(--color-canvas))] hover:bg-[color-mix(in_srgb,var(--color-accent)_18%,var(--color-canvas))]", m.pending && "opacity-60")}>
      {selecting && <SelectTick on={!!picked} className={cx("mt-2.5", !(m.canDelete && !m.deleted && !m.pending) && "invisible")} />}
      <div className="w-10 shrink-0 pt-0.5">
        {showHead ? (
          m.bot ? (
            <Avatar name={m.author.displayName} src={m.author.avatarUrl} size={40} />
          ) : (
            <ProfileTrigger handle={m.author.handle} aria-label={`${m.author.displayName}'s profile`}>
              <Avatar name={m.author.displayName} src={m.author.avatarUrl} frame={m.author.avatarFrame} size={40} badge={m.roleBadge ? { icon: m.roleBadge.icon, label: m.roleBadge.name } : null} />
            </ProfileTrigger>
          )
        ) : (
          m.pending ? (
            // still on its way: a small clock (like WhatsApp), always showing
            <span className="flex justify-center pt-1.5 text-ink-muted" title="Sending">
              <Icon name="clock" size={12} />
              <span className="sr-only">Sending</span>
            </span>
          ) : (
            <span className="invisible block pt-1 text-center font-mono text-[12px] text-ink-muted group-hover:visible" aria-hidden="true">
              {formatClock(m.createdAt).replace(/ (AM|PM)/, "")}
            </span>
          )
        )}
      </div>
      <div className="min-w-0 flex-1 pb-0.5">
        {showHead && (
          <p className="flex items-baseline gap-[2px]">
            {m.bot ? (
              // a webhook (bot): its name and a BOT tag, no profile behind it
              <span className="inline-flex min-w-0 items-center gap-1.5 self-center">
                <span className="truncate text-[15px] font-semibold text-ink">{m.author.displayName}</span>
                <BotTag />
              </span>
            ) : (
              <ProfileTrigger handle={m.author.handle} className="truncate text-[15px] font-semibold text-ink hover:underline" style={m.color ? { color: m.color } : undefined}>
                <UserName name={m.author.displayName} effect={m.author.nameEffect} />
              </ProfileTrigger>
            )}
            {!m.bot && m.author.bot && <BotTag />}
            {!m.bot && <PlanBadge plan={m.author.badge} size={13} className="self-center" />}
            <time dateTime={m.createdAt} className={cx("ml-1.5 text-[12px] text-ink-muted", !ago && "font-mono")}>
              {ago ? relativeStamp(m.createdAt) : formatClock(m.createdAt)}
            </time>
            {m.pending && (
              <span className="self-center text-ink-muted" title="Sending">
                <Icon name="clock" size={12} />
                <span className="sr-only">Sending</span>
              </span>
            )}
            {m.pinned && (
              <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-accent-text" title="Pinned">
                <Icon name="pushpin" size={11} /> Pinned
              </span>
            )}
          </p>
        )}
        {m.replyTo && quote && !m.deleted && <ReplyQuote reply={m.replyTo} onJump={onJump} />}
        {m.deleted ? (
          <p className="text-sm text-ink-muted italic">Message deleted</p>
        ) : (
          <>
            {(m.sticker || m.stickerUrl) && (
              // sending: the sticker shows at once, dimmed, then solid once it's sent
              <div className={cx("py-1 transition-opacity", m.pending && "opacity-45")}>
                <StickerView id={m.sticker} url={m.stickerUrl} />
              </div>
            )}
            {editing && onEdit ? (
              <MessageEditor
                initial={m.body}
                onCancel={() => setEditing(false)}
                onSave={async (body) => {
                  const err = await onEdit(m, body);
                  if (!err) setEditing(false);
                  return err;
                }}
              />
            ) : (
              <>
                {m.pollId && <PollCard id={m.pollId} />}
                {!m.body && !m.images.length && !m.sticker && !m.stickerUrl && !m.pollId && !m.cards?.length ? (
                  // nothing to show: a sticker whose picture didn't save (sent while the app was updating)
                  <p className="text-sm text-ink-muted italic">Sticker unavailable</p>
                ) : (
                  <>
                  {postCard}
                  {text && <p className="text-[15px] leading-relaxed break-words whitespace-pre-wrap text-ink">
                    <Body text={text} mentions={m.mentions} meId={meId} mass={m.massMention} />
                    <EditedTag at={m.editedAt} />
                  </p>}
                  </>
                )}
                <ChatImages images={m.images} mine={mine} nextVoice={nextVoice} />
                {!!m.cards?.length && <Cards cards={m.cards} onPress={onCardPress ? (id) => onCardPress(m, id) : undefined} />}
                {!m.pending && <Embeds body={m.body} embeds={m.embeds} pending={m.embedsPending} />}
              </>
            )}
            {!m.pending && (
              <ReactionBar reactions={m.reactions} canReact={!!canReact && !!onReact} onToggle={(k) => onReact?.(m, k)} />
            )}
            {m.thread && !m.deleted && (
              <button type="button" onClick={() => onOpenThread?.(m.thread!.slug)} className="mt-1 inline-flex max-w-full items-center gap-1.5 rounded-control border border-line bg-raised/60 px-2.5 py-1 text-[13px] text-ink-muted hover:border-ink-muted/50 hover:text-ink">
                <Icon name="message" size={13} />
                <span className="font-semibold text-accent-text">
                  {compactCount(m.thread.count)} {m.thread.count === 1 ? "reply" : "replies"}
                </span>
                <span className="truncate">{m.thread.name}</span>
                {m.thread.lastBy && <span className="hidden shrink-0 text-[12px] sm:inline">· last from {m.thread.lastBy.split(" ")[0]}</span>}
              </button>
            )}
          </>
        )}
      </div>
      {(items.length > 0 || (canReact && onReact)) && !m.pending && !m.deleted && !editing && (
        <div data-hover-bar data-pill="" className="absolute -top-3 right-4 flex items-center rounded-full border border-line bg-surface pointer-events-none opacity-0 shadow-sm transition group-hover:pointer-events-auto group-hover:opacity-100 group-has-[:focus-visible]:pointer-events-auto group-has-[:focus-visible]:opacity-100 has-[[aria-expanded=true]]:pointer-events-auto has-[[aria-expanded=true]]:opacity-100 sm:right-6 [@media(pointer:coarse)]:hidden">
          {/* Discord's idea, our look: your three most-used reactions, any reaction, Reply, then ⋯ for the rest */}
          {canReact && onReact && <QuickReactions onPick={(k) => onReact(m, k)} />}
          {canReact && onReact && <ReactButton onPick={(k) => onReact(m, k)} />}
          {onReply && (
            <button type="button" onClick={() => onReply(m)} aria-label="Reply" title="Reply" className="inline-flex size-8 items-center justify-center rounded-full text-ink-muted transition hover:bg-raised hover:text-ink">
              <Icon name="reply" size={16} />
            </button>
          )}
          {rest.length > 0 && <OverflowMenu items={rest} label="Message actions" compact />}
        </div>
      )}
      {sheet.open && <MessageSheet open onClose={sheet.close} onReact={canReact && onReact ? (k) => onReact(m, k) : undefined} items={items} copyText={m.body || undefined} />}
    </li>
  );
});
