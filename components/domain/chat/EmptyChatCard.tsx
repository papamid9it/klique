"use client";

/**
 * An empty chat (Dec 2026, like Telegram): a small see-through card in the middle, "No messages here yet", one line,
 * and a 👋 to start. Dark and see-through so it reads on a chat background too.
 */
export function EmptyChatCard({ text, onWave }: { text: string; onWave?: () => void }) {
  return (
    <div className="flex min-h-[50vh] items-center justify-center px-6">
      <div className="flex max-w-xs flex-col items-center gap-1.5 rounded-[22px] bg-black/45 px-6 py-5 text-center text-white">
        <p className="text-[15px] font-extrabold">No messages here yet</p>
        <p className="text-[14px] leading-snug text-white/80">{text}</p>
        {onWave && (
          <button type="button" onClick={onWave} aria-label="Say hi with a wave" className="mt-2 grid size-16 place-items-center rounded-full bg-white/10 text-[34px] leading-none transition hover:bg-white/20">
            👋
          </button>
        )}
      </div>
    </div>
  );
}
