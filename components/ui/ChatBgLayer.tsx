"use client";

import { useChatBackground, type ChatBackground } from "@/lib/chatBackground";
import { cx } from "./cx";

/**
 * Your chat background behind a chat (Dec 2026, as in the app): its own layer under the messages, so in light mode it can
 * be softly blurred and lose a little colour under a faint grey veil (no white wash), and in dark mode darkened as
 * always. The amounts follow the Dim slider (app/globals.css --chat-*). The parent is `relative`; the messages sit
 * above it (`relative` too).
 */
export function ChatBackdrop({ bg, className }: { bg: NonNullable<ChatBackground>; className?: string }) {
  const d = String(bg.dim);
  return (
    <div aria-hidden="true" className={cx("pointer-events-none absolute inset-0 overflow-hidden", className)} style={{ ["--d" as string]: d }}>
      <div className="absolute -inset-6 bg-cover bg-center [filter:blur(calc(var(--d)*var(--chat-blur-k)))_saturate(calc(1-var(--d)*var(--chat-sat-k)))]" style={{ backgroundImage: `url(${bg.url})` }} />
      <div className="absolute inset-0" style={{ background: "rgba(var(--chat-veil), calc(var(--d) * var(--chat-veil-k)))" }} />
    </div>
  );
}

/** Your chat background behind a chat that's still loading (it's in this browser, so it's there at once): no dark flash. */
export function ChatBgLayer() {
  const bg = useChatBackground();
  if (!bg) return null;
  return <ChatBackdrop bg={bg} className="-z-10" />;
}
