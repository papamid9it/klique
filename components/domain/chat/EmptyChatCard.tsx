"use client";

/**
 * An empty chat (Dec 2026, like Telegram): a small see-through card in the middle, "No messages here yet", one line,
 * and a 👋 to start. Dark and see-through so it reads on a chat background too.
 */
export function EmptyChatCard({ text, onWave }: { /** none: a room you can't write in */ text?: string | null; onWave?: () => void }) {
  return (
    <div className="flex min-h-[50vh] items-center justify-center px-6">
      <div className="flex max-w-xs flex-col items-center gap-1.5 rounded-[22px] bg-black/45 px-6 py-5 text-center text-white in-data-[scheme=light]:border in-data-[scheme=light]:border-line in-data-[scheme=light]:bg-surface in-data-[scheme=light]:text-ink">
        <p className="text-[15px] font-extrabold">No messages here yet</p>
        {text ? <p className="text-[14px] leading-snug text-white/80 in-data-[scheme=light]:text-ink-muted">{text}</p> : null}
        {onWave && (
          <button type="button" onClick={onWave} aria-label="Say hi with a wave" className="mt-2 grid size-16 place-items-center rounded-full bg-white/10 text-[34px] leading-none transition hover:bg-white/20 in-data-[scheme=light]:bg-raised in-data-[scheme=light]:ring-1 in-data-[scheme=light]:ring-line in-data-[scheme=light]:hover:bg-line">
            👋
          </button>
        )}
      </div>
    </div>
  );
}
