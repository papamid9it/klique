import { Icon } from "@/components/ui/Icon";

/**
 * Scrolled up in a chat (Dec 2026, Jonah): one solid rounded pill, centred above the message box, "↓ Jump to present",
 * never a number. White with a soft shadow in light, dark grey in dark, a hairline edge, never see-through over a chat
 * background. Every chat uses it: rooms, groups, threads, kliques, board replies, DMs and shop chats.
 */
export function JumpToPresent({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="absolute bottom-3 left-1/2 inline-flex h-10 -translate-x-1/2 animate-rise items-center gap-2 rounded-full border-[0.5px] border-line bg-white px-4 text-[14px] font-semibold text-ink shadow-[0_2px_10px_rgba(0,0,0,0.14)] transition hover:bg-raised motion-reduce:animate-none in-data-[scheme=dark]:bg-raised in-data-[scheme=dark]:shadow-none"
    >
      <Icon name="arrowdown" size={15} /> Jump to present
    </button>
  );
}
