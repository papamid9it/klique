/**
 * How a comment looks (Dec 2026): one place for the feed post comments and a board post's comments (drawn by the chat's
 * Message in its "comment" look), so the two never drift apart. Instagram style: the face on the left, the name in bold
 * with the date beside it, the words, the reactions, then Reply · react · Edit · Delete.
 */
import { cx } from "@/components/ui/cx";
import { Skeleton } from "@/components/ui/Skeleton";

/** the list: a clear gap between one comment and the next */
export const COMMENT_LIST = "space-y-4";
/** one comment (it lights up for a moment when pointed at) */
export const COMMENT_ROW = "-mx-2 flex gap-2.5 rounded-control px-2 py-1 transition-colors duration-700";
export const COMMENT_FLASH = "bg-accent/10";
/** the face: a comment's, and a smaller one on a reply */
export const COMMENT_AVATAR = 32;
export const REPLY_AVATAR = 26;
/** the line with the name, the date and "edited" (a long name gives way, the rest always stays beside it) */
export const COMMENT_META = "flex min-w-0 items-baseline gap-x-2 text-[12.5px] text-ink-muted";
export const COMMENT_NAME = "flex min-w-0 items-center text-[14px] font-semibold text-ink hover:underline";
export const COMMENT_TIME = "shrink-0 text-[13px]";
/** the line under it: Reply · react · Edit · Delete · Report */
export const COMMENT_ACTIONS = "mt-1 -ml-2 flex items-center gap-1 text-[12.5px] font-semibold text-ink-muted";
export const COMMENT_ACTION = "inline-flex h-7 items-center gap-1 rounded-full px-2 hover:bg-raised hover:text-ink";
/** Edit, Delete and Report: shown on hover (always on a touch screen) */
export const COMMENT_ACTION_HOVER = "inline-flex h-7 items-center gap-1 rounded-full px-2 opacity-0 transition group-hover:opacity-100 hover:bg-raised focus:opacity-100 [@media(pointer:coarse)]:opacity-100";
/** the replies under a comment, lined up under its words */
export const REPLIES_INDENT = "pl-[42px]";
export const REPLIES_LIST = "mt-2 space-y-2";

/** Instagram's "—— View replies (N)": more of them, or "Hide replies" once they're all showing */
export function RepliesToggle({ left, open, onClick }: { left: number; open: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-expanded={open} className="mt-1.5 inline-flex h-7 items-center gap-3 text-[12.5px] font-semibold text-ink-muted hover:text-ink">
      <span aria-hidden="true" className="h-px w-6 bg-ink-muted/50" />
      {left ? (open ? `View more replies (${left})` : `View replies (${left})`) : "Hide replies"}
    </button>
  );
}

export const commentRowClass = (flash: boolean) => cx(COMMENT_ROW, flash && COMMENT_FLASH);

/**
 * Comments while they load (Dec 2026): shaped like the real ones (the face, the name and date, a line or two of words,
 * the action line), with the usual soft pulse, so nothing jumps when they come. Post comments and board comments.
 */
export function CommentsSkeleton({ rows = 3 }: { rows?: number }) {
  const words = ["w-3/4", "w-1/2", "w-2/3", "w-5/6"];
  return (
    <ul className={COMMENT_LIST} role="status" aria-label="Loading comments">
      {Array.from({ length: rows }).map((_, i) => (
        <li key={i} className="flex gap-2.5 py-1">
          <Skeleton className="size-8 shrink-0 rounded-full" />
          <div className="min-w-0 flex-1 space-y-2 pt-0.5">
            <div className="flex items-center gap-2">
              <Skeleton className="h-3.5 w-24" />
              <Skeleton className="h-3 w-8" />
            </div>
            <Skeleton className={cx("h-3.5", words[i % words.length])} />
            {i % 2 === 0 && <Skeleton className="h-3.5 w-2/5" />}
            <Skeleton className="h-3 w-16" />
          </div>
        </li>
      ))}
    </ul>
  );
}

export type CommentSort = "top" | "oldest";
/** Top (most reactions first, a tie oldest first) and Oldest (oldest at the top, newest at the bottom): post and board comments */
export function SortChips({ sort, onSort, className }: { sort: CommentSort; onSort: (s: CommentSort) => void; className?: string }) {
  return (
    <div role="group" aria-label="Sort comments" className={cx("flex gap-1.5", className)}>
      {(["top", "oldest"] as const).map((s) => (
        <button key={s} type="button" aria-pressed={sort === s} onClick={() => onSort(s)} title={s === "top" ? "Most reactions first" : "Oldest first, newest at the bottom"} className={cx("h-8 rounded-full px-3.5 text-[13px] font-semibold transition", sort === s ? "bg-ink text-canvas" : "bg-raised text-ink-muted hover:text-ink")}>
          {s === "top" ? "Top" : "Oldest"}
        </button>
      ))}
    </div>
  );
}
