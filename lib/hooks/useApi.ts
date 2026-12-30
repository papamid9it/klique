"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { errorMessage, isApiError } from "@/app/ApiCore";
import type { Envelope } from "@/lib/types";

/* ------------------------------------------------------------------ */
/* Keep-what's-on-screen cache                                         */
/* ------------------------------------------------------------------ */

/**
 * Last good result per `key`, so coming back to a view (another channel, back from an event, a second visit)
 * paints at once from memory and refreshes quietly, instead of blanking to a skeleton. Entries belong to the
 * signed-in person: AuthProvider calls setApiCacheScope with their id, and a change of person drops them all.
 */
const cache = new Map<string, unknown>();
const CACHE_MAX = 400;
let cacheScope: string | null = null;

export function setApiCacheScope(scope: string | null) {
  if (scope === cacheScope) return;
  cacheScope = scope;
  cache.clear();
  if (scope) restorePersisted(scope);
}

/*
 * The desktop app only (Dec 2026): the lists people go back to most (Home, post feeds, chats, notifications, communities,
 * events, a community's shop and tabs) are also kept between launches, so the app opens with them at once after a restart
 * or F5, like the phone app. Never in a normal browser (shared computers). Small (1.5 MB at most), a week at most,
 * for the signed-in person only, and wiped on sign out (clearPersistedApiCache).
 */
const PERSIST_KEY = "klique.desktopCache";
const PERSIST_MAX_CHARS = 1_500_000;
const PERSIST_DAYS = 7;
const inDesktopApp = () => typeof window !== "undefined" && !!(window as unknown as { kliqueDesktop?: unknown }).kliqueDesktop;
// Home (its places, kliques and discover rows) and the post feeds too (Dec 2026): opening the app shows the last ones at
// once and refreshes behind them, never placeholders over something it had
const persistable = (key: string) => key === "dm-inbox" || key === "my-communities" || key === "home-feed" || key.startsWith("home-places") || key.startsWith("inbox:") || /^(events|community|channels|boards|shop|space-events|kliques|crew-events|feed|discover|my-events):/.test(key);
let persistTimer: ReturnType<typeof setTimeout> | null = null;

function schedulePersist() {
  if (!inDesktopApp() || !cacheScope || persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    if (!cacheScope) return;
    const entries: Record<string, unknown> = {};
    let size = 0;
    // newest last in the cache: walk from the newest, so the freshest fit
    for (const [k, v] of [...cache.entries()].reverse()) {
      if (!persistable(k)) continue;
      const s = JSON.stringify(v);
      if (size + s.length > PERSIST_MAX_CHARS) continue;
      entries[k] = v;
      size += s.length;
    }
    try {
      localStorage.setItem(PERSIST_KEY, JSON.stringify({ scope: cacheScope, at: Date.now(), entries }));
    } catch {
      /* full or blocked: it just isn't kept */
    }
  }, 2000);
}

function restorePersisted(scope: string) {
  if (!inDesktopApp()) return;
  try {
    const raw = localStorage.getItem(PERSIST_KEY);
    if (!raw) return;
    const p = JSON.parse(raw) as { scope?: string; at?: number; entries?: Record<string, unknown> };
    if (p.scope !== scope || !p.entries || Date.now() - (p.at ?? 0) > PERSIST_DAYS * 86_400_000) return;
    // oldest first, so the newest end up as the most recently used
    for (const [k, v] of Object.entries(p.entries).reverse()) if (!cache.has(k)) cache.set(k, v);
  } catch {
    /* unreadable: start empty */
  }
}

/** Signed out (or the session ended): nothing of theirs stays on this computer. */
export function clearPersistedApiCache() {
  try {
    localStorage.removeItem(PERSIST_KEY);
    // their last searches and the communities they opened lately (Dec 2026): the next person on this computer mustn't see them
    localStorage.removeItem("klique:recent-searches");
    localStorage.removeItem("klique:recent-communities");
  } catch {
    /* blocked */
  }
}

function cacheGet<T>(key: string | undefined): T | undefined {
  if (!key || !cache.has(key)) return undefined;
  const v = cache.get(key) as T;
  cache.delete(key); // move to the back: least recently used goes first
  cache.set(key, v);
  return v;
}

function cachePut(key: string | undefined, value: unknown) {
  if (!key) return;
  if (value === null || value === undefined) {
    cache.delete(key);
    return;
  }
  cache.delete(key);
  cache.set(key, value);
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!);
  if (persistable(key)) schedulePersist();
}

/** Read and write the same cache from hooks that don't go through useApi/usePaged (e.g. chat). */
export const recallApi = cacheGet;
export const rememberApi = cachePut;

/**
 * Every mounted useApi with the same key shows the same thing: when one of them gets new data (a fetch, or a
 * local edit), the others take it too. So the community rail, the realtime listener and the preloader, which
 * all read "my-communities", never disagree.
 */
const listeners = new Map<string, Set<(v: unknown, from: object) => void>>();
function broadcast(key: string | undefined, value: unknown, from: object) {
  if (!key) return;
  listeners.get(key)?.forEach((fn) => fn(value, from));
}

/** Change cached data by key from anywhere, and update every component showing it. */
export function mutateApi<T>(key: string, update: (prev: T) => T) {
  const prev = cache.get(key) as T | undefined;
  if (prev === undefined) return;
  const next = update(prev);
  cachePut(key, next);
  broadcast(key, next, {});
}

/**
 * Fetch something into the cache in the background, before anyone opens it (Dec 2026: new notifications), so the
 * page opens with it already there. Every mounted component showing that key takes it at once too. Quiet on failure.
 */
export function warmApi<T>(key: string, fetcher: () => Promise<Envelope<T>>) {
  void fetcher().then(
    (res) => {
      cachePut(key, res.data);
      broadcast(key, res.data, {});
    },
    () => {},
  );
}

/** The same for a paged list (usePaged's first page), so the list opens with it. Quiet on failure. */
export function warmPagedApi<T>(key: string, fetchFirst: () => Promise<Envelope<{ items: T[]; hasMore: boolean }>>) {
  void fetchFirst().then(
    (res) => {
      const snap = { items: res.data.items, page: 1, hasMore: res.data.hasMore };
      cachePut(key, snap);
      broadcast(key, snap, {});
    },
    () => {},
  );
}

export interface CacheOptions {
  /**
   * Identity of this request (include every input that changes the result). With a key, the last result is
   * shown at once on the next mount or when the deps come back to it, and refetched in the background.
   */
  key?: string;
  /** Not yet: stay in the loading state and ask nothing, until what the request depends on is known (e.g. the place). */
  wait?: boolean;
}

export interface ApiOptions extends CacheOptions {
  /**
   * When the deps change to something not loaded yet, leave what's on screen (marked `refreshing`) until the new
   * result arrives, instead of blanking to a skeleton. For filters and tabs over the same list.
   */
  keepPrevious?: boolean;
}

export interface ApiState<T> {
  data: T | null;
  /** true only for the first load (no data yet) */
  loading: boolean;
  /** true while refetching with data already on screen */
  refreshing: boolean;
  error: string | null;
  status: number | null;
  reload: () => Promise<void>;
  setData: (next: T | null | ((prev: T | null) => T | null)) => void;
}

/**
 * Fetch-on-mount helper for the service layer. Ignores stale responses, keeps the
 * previous data on screen while refetching, and exposes a friendly error string.
 *   const { data, loading, error, reload } = useApi(() => EventService.get(id), [id]);
 * Pass `null` as the fetcher to skip (e.g. while waiting for a dependency).
 */
export function useApi<T>(fetcher: (() => Promise<Envelope<T>>) | null, deps: unknown[], { key, keepPrevious = false, wait = false }: ApiOptions = {}): ApiState<T> {
  const cacheKey = fetcher ? key : undefined;
  const [data, setDataRaw] = useState<T | null>(() => cacheGet<T>(cacheKey) ?? null);
  const [loading, setLoading] = useState(fetcher !== null && data === null);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<number | null>(null);
  const ticket = useRef(0);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;
  const keyRef = useRef(cacheKey);
  keyRef.current = cacheKey;
  const shown = useRef<T | null>(data);
  shown.current = data;

  // local edits (optimistic updates) go into the cache too, so they survive leaving and coming back,
  // and reach any other component showing the same key
  const self = useRef({});
  const setData = useCallback((next: T | null | ((prev: T | null) => T | null)) => {
    setDataRaw((prev) => {
      const v = typeof next === "function" ? (next as (p: T | null) => T | null)(prev) : next;
      cachePut(keyRef.current, v);
      if (v !== null) queueMicrotask(() => broadcast(keyRef.current, v, self.current));
      return v;
    });
  }, []);
  useEffect(() => {
    if (!cacheKey) return;
    const fn = (v: unknown, from: object) => {
      if (from !== self.current) setDataRaw(v as T);
    };
    let set = listeners.get(cacheKey);
    if (!set) listeners.set(cacheKey, (set = new Set()));
    set.add(fn);
    return () => void set.delete(fn);
  }, [cacheKey]);

  const run = useCallback(async (initial: boolean) => {
    const fn = fetcherRef.current;
    if (!fn) {
      setLoading(false);
      return;
    }
    const mine = ++ticket.current;
    if (initial) setLoading(true);
    else setRefreshing(true);
    try {
      const res = await fn();
      if (mine !== ticket.current) return;
      setData(res.data);
      setError(null);
      setStatus(null);
    } catch (e) {
      if (mine !== ticket.current) return;
      setError(errorMessage(e));
      setStatus(isApiError(e) ? e.status : 0);
    } finally {
      if (mine === ticket.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [setData]);

  useEffect(() => {
    if (wait) return;
    const cached = cacheGet<T>(keyRef.current);
    // nothing cached for the new deps: keep the old result up while fetching, if asked to
    const hold = cached === undefined && keepPrevious && shown.current !== null && fetcherRef.current !== null;
    if (!hold) setDataRaw(cached ?? null);
    if (cached !== undefined) setLoading(false);
    setError(null);
    void run(cached === undefined && !hold);
    return () => {
      ticket.current++;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, wait]);

  const reload = useCallback(() => run(false), [run]);
  return { data, loading, refreshing, error, status, reload, setData };
}

export interface PagedState<T> {
  items: T[];
  /** true only while there is nothing to show yet */
  loading: boolean;
  /** true while refetching with items already on screen */
  refreshing: boolean;
  loadingMore: boolean;
  error: string | null;
  hasMore: boolean;
  loadMore: () => Promise<void>;
  /** refetch page 1 in place; what's on screen stays until the new page arrives */
  reload: () => Promise<void>;
  setItems: (next: T[] | ((prev: T[]) => T[])) => void;
}

type PagedSnapshot<T> = { items: T[]; page: number; hasMore: boolean };

/**
 * Paginated variant: `fetchPage(page)` returns the standard Paginated envelope.
 * `keepPrevious` leaves the old items on screen while new deps load, instead of blanking to a skeleton.
 * `key` remembers the list (see useApi), so coming back to it is instant.
 */
const MAX_REFRESH_PAGES = 5;

export function usePaged<T>(
  fetchPage: (page: number) => Promise<Envelope<{ items: T[]; page: number; hasMore: boolean }>>,
  deps: unknown[],
  { keepPrevious = false, key, wait = false }: { keepPrevious?: boolean } & CacheOptions = {},
): PagedState<T> {
  const [initial] = useState(() => cacheGet<PagedSnapshot<T>>(key));
  const [items, setItemsRaw] = useState<T[]>(initial?.items ?? []);
  const [page, setPage] = useState(initial?.page ?? 1);
  const [hasMore, setHasMore] = useState(initial?.hasMore ?? false);
  const [loading, setLoading] = useState(!initial);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // a new list (another board, another filter): its saved copy or the skeleton from the very first frame (Dec 2026:
  // the old list, or an empty one, showed for a moment before the skeleton came, so a board flickered in)
  const [shownKey, setShownKey] = useState(key);
  if (key !== shownKey && !wait) {
    setShownKey(key);
    const cached = cacheGet<PagedSnapshot<T>>(key);
    if (cached) {
      setItemsRaw(cached.items);
      setPage(cached.page);
      setHasMore(cached.hasMore);
      setLoading(false);
    } else {
      if (!keepPrevious) setItemsRaw([]);
      setLoading(true);
    }
  }
  const ticket = useRef(0);
  const fetchRef = useRef(fetchPage);
  fetchRef.current = fetchPage;
  const keyRef = useRef(key);
  keyRef.current = key;
  const snap = useRef<PagedSnapshot<T>>({ items: initial?.items ?? [], page: initial?.page ?? 1, hasMore: initial?.hasMore ?? false });
  const remember = useCallback((patch: Partial<PagedSnapshot<T>>) => {
    snap.current = { ...snap.current, ...patch };
    cachePut(keyRef.current, snap.current);
  }, []);

  const setItems = useCallback(
    (next: T[] | ((prev: T[]) => T[])) => {
      setItemsRaw((prev) => {
        const v = typeof next === "function" ? next(prev) : next;
        remember({ items: v });
        return v;
      });
    },
    [remember],
  );

  /** `blank`: nothing worth showing meanwhile, so show the skeleton */
  const first = useCallback(
    async (blank: boolean) => {
      const mine = ++ticket.current;
      if (blank) setLoading(true);
      else setRefreshing(true);
      try {
        // scrolled down a way: refresh everything on screen, so the list doesn't shrink under them; too deep, leave it be
        const pages = blank ? 1 : snap.current.page;
        if (pages > MAX_REFRESH_PAGES) return;
        const all = await Promise.all(Array.from({ length: pages }, (_, i) => fetchRef.current(i + 1)));
        if (mine !== ticket.current) return;
        const items = all.flatMap((r) => r.data.items);
        const more = all[all.length - 1].data.hasMore;
        setItemsRaw(items);
        setPage(pages);
        setHasMore(more);
        remember({ items, page: pages, hasMore: more });
        setError(null);
      } catch (e) {
        if (mine !== ticket.current) return;
        setError(errorMessage(e));
      } finally {
        if (mine === ticket.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [remember],
  );

  useEffect(() => {
    if (wait) return;
    const cached = cacheGet<PagedSnapshot<T>>(keyRef.current);
    if (cached) {
      snap.current = cached;
      setItemsRaw(cached.items);
      setPage(cached.page);
      setHasMore(cached.hasMore);
      setLoading(false);
      setError(null);
      void first(false);
    } else {
      snap.current = { items: [], page: 1, hasMore: false };
      if (!keepPrevious) setItemsRaw([]);
      void first(true);
    }
    return () => {
      ticket.current++;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, wait]);

  const loadMore = useCallback(async () => {
    const mine = ticket.current;
    setLoadingMore(true);
    try {
      const res = await fetchRef.current(page + 1);
      if (mine !== ticket.current) return;
      setItemsRaw((prev) => {
        const v = [...prev, ...res.data.items];
        remember({ items: v, page: page + 1, hasMore: res.data.hasMore });
        return v;
      });
      setPage(page + 1);
      setHasMore(res.data.hasMore);
    } catch {
      /* what's on screen stays; the end of the list offers to try again */
    } finally {
      setLoadingMore(false);
    }
  }, [page, remember]);

  const reload = useCallback(() => first(false), [first]);
  return { items, loading, refreshing, loadingMore, error, hasMore, loadMore, reload, setItems };
}

/** Debounced copy of a value (for search-as-you-type). */
export function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/**
 * Current time that is only available after mount. Keeps render output identical on
 * server and client (and safe under Cache Components) for anything that depends on "now".
 */
export function useNow(refreshMs = 60_000): Date | null {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), refreshMs);
    return () => clearInterval(t);
  }, [refreshMs]);
  return now;
}
