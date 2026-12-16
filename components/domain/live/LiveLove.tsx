"use client";

import { useEffect, useRef, useState } from "react";
import { LiveService } from "@/app/services/LiveService";
import { useAuth } from "@/components/providers/AuthProvider";
import { useRealtime, useRealtimeEvent } from "@/components/providers/RealtimeProvider";
import { compactCount } from "@/lib/format";

const LOVE = "#FF3040";

const Heart = ({ size, outline }: { size: number; /** not loved yet: just its outline */ outline?: boolean }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
    <path d="M12 20.5s-8-4.9-8-10.7A4.6 4.6 0 0 1 12 7a4.6 4.6 0 0 1 8 2.8c0 5.8-8 10.7-8 10.7z" fill={outline ? "none" : LOVE} stroke={outline ? "currentColor" : "none"} strokeWidth={2} strokeLinejoin="round" />
  </svg>
);

/**
 * Love a live stream, as in the app (Nov 2026): a pill with a heart and how many loves; each click floats a heart up.
 * Clicks are sent a few at once; the total follows everyone's loves (live updates, and a check every 4 seconds).
 */
export function LiveLove({ slug, liveId, initial, canLove, member }: { slug: string; liveId: string; initial: number; canLove: boolean; /** a member: live updates bring everyone's loves, so asking is only a backstop */ member?: boolean }) {
  const { connected } = useRealtime();
  const { user } = useAuth();
  const [loves, setLoves] = useState(initial);
  const [hearts, setHearts] = useState<{ k: number; x: number }[]>([]);
  const pending = useRef(0);
  const server = useRef(initial);
  const timer = useRef<number | null>(null);
  // the heart is red once you've loved this stream (remembered in this browser while it runs); for whoever can't love
  // (the streamer) it's red once anyone has (Dec 2026)
  const [sent, setSent] = useState(false);
  useEffect(() => {
    try {
      setSent(localStorage.getItem(`klique.loved.${liveId}`) === "1");
    } catch {
      /* private window */
    }
  }, [liveId]);
  const float = (n: number) => setHearts((h) => [...h.slice(-12), ...Array.from({ length: Math.min(8, n) }, () => ({ k: Date.now() + Math.random(), x: Math.round((Math.random() - 0.5) * 26) }))]);

  useRealtimeEvent(
    (e) => {
      if (e.type !== "liveLove" || e.liveId !== liveId) return;
      // someone else's love: a heart for them too
      if (e.by !== user?.id && e.loves > server.current) float(Math.min(8, e.loves - server.current));
      server.current = Math.max(server.current, e.loves);
      setLoves((n) => Math.max(n, e.loves + pending.current));
    },
    { filter: (e) => e.type === "liveLove" },
  );
  // without the live connection, everyone's loves still show: the total is asked for every 4 seconds
  useEffect(() => {
    const t = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      void LiveService.loves(slug, liveId).then(
        (r) => {
          if (r.data.loves > server.current) float(r.data.loves - server.current);
          server.current = Math.max(server.current, r.data.loves);
          setLoves((n) => Math.max(n, r.data.loves + pending.current));
        },
        () => {},
      );
    }, connected && member ? 30_000 : 6_000);
    return () => window.clearInterval(t);
  }, [slug, liveId, connected, member]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => void (timer.current && window.clearTimeout(timer.current)), []);

  const flush = () => {
    timer.current = null;
    const n = pending.current;
    if (!n) return;
    pending.current = 0;
    void LiveService.love(slug, liveId, Math.min(20, n)).then(
      (r) => {
        server.current = Math.max(server.current, r.data.loves);
        setLoves((v) => Math.max(v, r.data.loves));
      },
      // not counted (the stream ended, no connection): back to what the server has
      () => setLoves((v) => Math.max(server.current, v - n)),
    );
  };
  const love = () => {
    if (!canLove) return;
    pending.current += 1;
    setLoves((n) => n + 1);
    float(1);
    if (!sent) {
      setSent(true);
      try {
        localStorage.setItem(`klique.loved.${liveId}`, "1");
      } catch {
        /* private window */
      }
    }
    if (!timer.current) timer.current = window.setTimeout(flush, 700);
  };

  return (
    <span className="relative inline-flex">
      {hearts.map((h) => (
        <span
          key={h.k}
          aria-hidden="true"
          onAnimationEnd={() => setHearts((list) => list.filter((x) => x.k !== h.k))}
          className="pointer-events-none absolute bottom-6 left-1/2 -ml-2.5 animate-[kq-heart_0.9s_ease-out_forwards]"
          style={{ ["--x" as string]: `${h.x}px` }}
        >
          <Heart size={20} />
        </span>
      ))}
      <button
        type="button"
        onClick={love}
        disabled={!canLove}
        aria-label={`Love the stream, ${loves} ${loves === 1 ? "love" : "loves"}`}
        className="inline-flex h-9 items-center gap-1.5 rounded-full bg-raised px-3.5 text-[13px] font-extrabold transition hover:bg-line active:scale-95 disabled:opacity-60"
      >
        <Heart size={17} outline={!(canLove ? sent : loves > 0)} />
        {loves > 0 && compactCount(loves)}
      </button>
    </span>
  );
}
