"use client";

import type { Realtime, RealtimeChannel } from "ably";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { CommunityService } from "@/app/services/CommunityService";
import { RealtimeService } from "@/app/services/RealtimeService";
import { useApi, warmApi } from "@/lib/hooks/useApi";
import { InboxService } from "@/app/services/InboxService";
import type { RealtimeEvent, RealtimeTokenDTO } from "@/lib/types";
import { useAuth } from "./AuthProvider";

type Handler = (e: RealtimeEvent) => void;
interface Ctx {
  /** the live connection is up: screens can poll far less often */
  connected: boolean;
  /** listen for events; returns the unsubscribe function */
  on: (h: Handler) => () => void;
  /** a room open on screen (Dec 2026): its own channel is listened to while it's open; returns the "closed" function */
  watchRoom: (id: string) => () => void;
}
const RealtimeCtx = createContext<Ctx>({ connected: false, on: () => () => undefined, watchRoom: () => () => undefined });

/**
 * One Ably connection for the whole app (signed-in people only). The server sends small pings
 * ("something changed in channel X"); screens listen with `useRealtimeEvent` and refetch through the normal API.
 * If Ably isn't configured, or the connection drops, nothing breaks: screens simply keep polling.
 */
export function RealtimeProvider({ children }: { children: ReactNode }) {
  const { status, user, refresh } = useAuth();
  const authed = status === "authed" && !!user;
  const handlers = useRef(new Set<Handler>());
  const [connected, setConnected] = useState(false);
  const resync = useRef<(() => Promise<void>) | null>(null);
  // the rooms open on screen, each with how many screens have it open (a room and its thread list, say)
  const rooms = useRef(new Map<string, number>());
  const roomsKeyRef = useRef("");
  const [roomsKey, setRoomsKey] = useState("");
  // most recently opened last (the server keeps the newest few if there are ever more)
  const roomList = () => [...rooms.current.keys()];
  const watchRoom = useCallback((id: string) => {
    const had = rooms.current.get(id) ?? 0;
    rooms.current.delete(id);
    rooms.current.set(id, had + 1);
    const key = [...rooms.current.keys()].sort().join(",");
    if (key !== roomsKeyRef.current) setRoomsKey((roomsKeyRef.current = key));
    return () => {
      const n = (rooms.current.get(id) ?? 1) - 1;
      if (n > 0) rooms.current.set(id, n);
      else rooms.current.delete(id);
      // let go a moment later: moving between a room's screens doesn't drop it and take it again
      setTimeout(() => {
        const k = [...rooms.current.keys()].sort().join(",");
        if (k !== roomsKeyRef.current) setRoomsKey((roomsKeyRef.current = k));
      }, 1500);
    };
  }, []);

  const on = useCallback((h: Handler) => {
    handlers.current.add(h);
    return () => {
      handlers.current.delete(h);
    };
  }, []);
  const emit = useCallback((e: RealtimeEvent) => {
    handlers.current.forEach((h) => {
      try {
        h(e);
      } catch {
        /* one listener's bug must not stop the others */
      }
    });
  }, []);

  // communities you belong to decide which channels you may listen on
  const mine = useApi(authed ? () => CommunityService.mine() : null, [authed, user?.id], { key: "my-communities" });
  const membershipKey = (mine.data ?? []).map((c) => c.id).sort().join(",");

  useEffect(() => {
    if (!authed) return;
    let dead = false;
    let client: Realtime | undefined;
    (async () => {
      let first: RealtimeTokenDTO;
      try {
        first = (await RealtimeService.token(roomList())).data;
      } catch {
        return; // not configured (503) or offline: stay on polling
      }
      if (!first?.tokenRequest || !Array.isArray(first.channels)) return;
      const { Realtime: RealtimeClient } = await import("ably");
      if (dead) return;
      let wanted = first.channels;
      let pending: RealtimeTokenDTO | null = first;
      const rt = new RealtimeClient({
        authCallback: (_params, cb) => {
          const use = pending;
          pending = null;
          (use ? Promise.resolve(use) : RealtimeService.token(roomList()).then((r) => r.data)).then(
            (t) => {
              wanted = t.channels;
              cb(null, t.tokenRequest as never);
            },
            (e: Error) => cb(e.message as never, null as never),
          );
        },
      });
      client = rt;
      const subscribed = new Map<string, RealtimeChannel>();
      const sync = () => {
        for (const name of wanted) {
          if (subscribed.has(name)) continue;
          const ch = rt.channels.get(name);
          void ch.subscribe("e", (m) => emit(m.data as RealtimeEvent));
          subscribed.set(name, ch);
        }
        for (const [name, ch] of subscribed) {
          if (wanted.includes(name)) continue;
          ch.unsubscribe();
          rt.channels.release(name);
          subscribed.delete(name);
        }
      };
      sync();
      resync.current = async () => {
        try {
          await rt.auth.authorize(); // asks the server again, so newly joined communities are included
          sync();
        } catch {
          /* keep what we have */
        }
      };
      let wasUp = false;
      rt.connection.on((change) => {
        const up = change.current === "connected";
        setConnected(up);
        if (up && wasUp) emit({ type: "resync" }); // reconnected: catch up on anything missed
        if (up) wasUp = true;
      });
    })();
    return () => {
      dead = true;
      resync.current = null;
      setConnected(false);
      client?.close();
    };
  }, [authed, user?.id, emit]);

  // joined or left a community: refresh what we may listen to
  useEffect(() => {
    void resync.current?.();
  }, [membershipKey]);
  // a room opened (or closed): a new token with it, then whatever may have come in meanwhile is fetched (each open chat
  // treats this like "something changed here")
  useEffect(() => {
    if (!roomsKey) return;
    const t = setTimeout(() => {
      void resync.current?.().then(() => {
        for (const id of roomList()) emit({ type: "channel", communityId: "", channelId: id });
      });
    }, 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomsKey]);

  // a new DM or notification: refresh the unread counts in the sidebar
  const lastMe = useRef(0);
  const notes = useRef(false);
  useEffect(
    () =>
      on((e) => {
        // a new DM, or anything for the bell: refresh the unread counts in the sidebar
        // (several at once become one refresh, a moment after the last)
        if (e.type !== "dm" && !(e.type === "notify" && e.inbox)) return;
        if (e.type === "notify") notes.current = true;
        if (lastMe.current) window.clearTimeout(lastMe.current);
        lastMe.current = window.setTimeout(() => {
          lastMe.current = 0;
          void refresh();
          // the notifications list too, in the background (Dec 2026, like Instagram): opening it shows the new ones
          // already at the top, with nothing to wait for
          if (notes.current) warmApi("inbox:all", () => InboxService.list({}));
          notes.current = false;
        }, 400);
      }),
    [on, refresh],
  );

  // no live connection (not set up, or offline for a while): check the unread counts now and then instead
  useEffect(() => {
    if (!authed || connected) return;
    // the desktop app checks even when it's hidden in the tray: that's when its red dot matters most
    const t = window.setInterval(() => (document.visibilityState === "visible" || "kliqueDesktop" in window) && void refresh(), 45_000);
    return () => window.clearInterval(t);
  }, [authed, connected, refresh]);

  const value = useMemo(() => ({ connected, on, watchRoom }), [connected, on, watchRoom]);
  return <RealtimeCtx.Provider value={value}>{children}</RealtimeCtx.Provider>;
}

export const useRealtime = () => useContext(RealtimeCtx);

/** Listen to a room's own channel while this is on screen (Dec 2026: only people looking at a room hear it). */
export function useRoomLive(channelId: string | null | undefined) {
  const { watchRoom } = useRealtime();
  useEffect(() => (channelId ? watchRoom(channelId) : undefined), [channelId, watchRoom]);
}

/**
 * Run `fn` when a matching event arrives. `filter` picks the events you care about; `debounceMs` merges a burst
 * into one call (good for "reload the list"). Also fires on `resync` (the connection came back after a gap).
 */
export function useRealtimeEvent(fn: Handler, opts: { filter?: (e: RealtimeEvent) => boolean; debounceMs?: number; /** at most once in this long, however busy it gets: the first at once, one more at the end of the wait */ throttleMs?: number } = {}) {
  const { on } = useRealtime();
  const latest = useRef({ fn, filter: opts.filter });
  useEffect(() => {
    latest.current = { fn, filter: opts.filter };
  });
  const debounceMs = opts.debounceMs ?? 0;
  const throttleMs = opts.throttleMs ?? 0;
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let last = 0;
    let waiting: RealtimeEvent | null = null;
    const off = on((e) => {
      const { fn: run, filter } = latest.current;
      if (e.type !== "resync" && filter && !filter(e)) return;
      if (throttleMs) {
        const now = Date.now();
        if (now - last >= throttleMs && !timer) {
          last = now;
          return run(e);
        }
        waiting = e;
        if (!timer)
          timer = setTimeout(() => {
            timer = undefined;
            last = Date.now();
            if (waiting) latest.current.fn(waiting);
            waiting = null;
          }, Math.max(0, throttleMs - (now - last)));
        return;
      }
      if (!debounceMs) return run(e);
      clearTimeout(timer);
      timer = setTimeout(() => run(e), debounceMs);
    });
    return () => {
      off();
      clearTimeout(timer);
    };
  }, [on, debounceMs, throttleMs]);
}
