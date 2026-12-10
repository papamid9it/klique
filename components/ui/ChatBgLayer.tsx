"use client";

import { chatBackgroundStyle, useChatBackground } from "@/lib/chatBackground";

/** Your chat background behind a chat that's still loading (it's in this browser, so it's there at once): no dark flash. */
export function ChatBgLayer() {
  const bg = useChatBackground();
  if (!bg) return null;
  return <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10" style={chatBackgroundStyle(bg)} />;
}
