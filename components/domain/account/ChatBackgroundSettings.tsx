"use client";

import { ChatBackdrop } from "@/components/ui/ChatBgLayer";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/providers/ToastProvider";
import { DEFAULT_DIM, resetChatBackground, setChatBackgroundDim, setChatBackgroundImage, useChatBackground } from "@/lib/chatBackground";

/**
 * Settings → Chat background (Dec 2026, like WhatsApp's wallpaper): a picture from this computer behind your chats, and
 * how dark to make it. It stays in this browser; nothing is uploaded.
 */
export function ChatBackgroundSettings() {
  const bg = useChatBackground();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const dim = bg?.dim ?? DEFAULT_DIM;

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      await setChatBackgroundImage(file);
    } catch {
      toast("Couldn't use that picture. Try another one.", "error");
    }
    setBusy(false);
  };

  return (
    <div className="space-y-4">
      {/* a chat as it'll look */}
      <div className="relative flex h-80 max-w-md flex-col justify-end gap-2 overflow-hidden rounded-card border border-line bg-canvas p-4">
        {/* the same as behind a chat: blurred and softened in light mode, darkened in dark mode (Dec 2026) */}
        {bg ? <ChatBackdrop bg={bg} /> : null}
        <span className={bg ? "relative self-center rounded-full bg-black/55 px-3 py-0.5 text-[12px] font-semibold text-white" : "self-center text-[12px] font-semibold text-ink-muted"}>Today</span>
        <Bubble text="Are you coming to the match on Saturday?" />
        <Bubble text="Yes! I'll bring two more people 🔥" mine />
        <Bubble text="Perfect, see you there" />
      </div>

      <div className="flex flex-wrap gap-2">
        <input ref={input} type="file" accept="image/*" className="hidden" onChange={(e) => void pick(e.target.files?.[0]).finally(() => (e.target.value = ""))} />
        <Button variant="primary" loading={busy} onClick={() => input.current?.click()}>
          {bg ? "Change picture" : "Choose a picture"}
        </Button>
        {bg && <Button onClick={() => void resetChatBackground()}>Remove</Button>}
      </div>

      {bg && (
        <label className="block max-w-md space-y-2">
          <span className="flex items-center justify-between text-[14px] font-semibold">
            Dim <span className="font-normal text-ink-muted">{Math.round(dim * 100)}%</span>
          </span>
          <input type="range" min={0} max={80} step={5} value={Math.round(dim * 100)} onChange={(e) => void setChatBackgroundDim(Number(e.target.value) / 100)} className="w-full accent-[#c8f560]" aria-label="Dim" />
          <span className="block text-[13px] text-ink-muted">Darker makes messages easier to read on a bright picture.</span>
        </label>
      )}

      <p className="max-w-md text-[13px] text-ink-muted">The picture stays in this browser; nothing is uploaded. It shows behind your messages, group chats, klique chats and community chats, not behind board posts.</p>
    </div>
  );
}

function Bubble({ text, mine }: { text: string; mine?: boolean }) {
  return <span className={mine ? "relative max-w-[78%] self-end rounded-[20px] bg-accent px-3.5 py-2 text-[14px] text-accent-ink" : "relative max-w-[78%] self-start rounded-[20px] bg-raised px-3.5 py-2 text-[14px] text-ink"}>{text}</span>;
}
