"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { HeaderIcons } from "@/components/layout/HeaderIcons";
import { useAuth } from "@/components/providers/AuthProvider";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";

/** Shown beside the list when no conversation is open (big screens go to Home, which has the list; on phones the list itself is the page). */
export default function MessagesHome() {
  const { status } = useAuth();
  const router = useRouter();
  // big screens: Home has this same list beside the rail now, so no empty "pick a conversation" page (Dec 2026)
  useEffect(() => {
    if (window.matchMedia("(min-width: 1024px)").matches) router.replace("/");
  }, [router]);
  return (
    <div className="relative flex flex-1 items-center justify-center p-8">
      {/* the same top-right icons as every other page */}
      <HeaderIcons className="absolute top-2 right-5" />
      <div className="max-w-sm text-center">
        <span className="mx-auto mb-5 inline-flex size-16 items-center justify-center rounded-full bg-raised text-accent-text">
          <Icon name="message" size={28} />
        </span>
        <h1 className="display text-3xl">Messages</h1>
        <p className="mt-3 text-sm text-ink-muted">{status === "authed" ? "Pick a conversation on the left, or see who's already in your friends list." : "Chat one-to-one with people from your communities."}</p>
        {status === "authed" && (
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <Button href="/messages/friends" variant="primary">
              <Icon name="users" size={15} /> Friends
            </Button>
            <Button href="/messages/friends?tab=add">
              <Icon name="userplus" size={15} /> Add friend
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
