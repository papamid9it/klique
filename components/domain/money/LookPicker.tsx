"use client";

import { useEffect, useMemo, useState } from "react";
import { errorMessage } from "@/app/ApiCore";
import { CommunityService } from "@/app/services/CommunityService";
import { useConfirm } from "@/components/providers/ConfirmProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { Icon } from "@/components/ui/Icon";
import { RowSkeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/States";
import { cx } from "@/components/ui/cx";
import { cdn } from "@/lib/cdn";
import { useApi } from "@/lib/hooks/useApi";
import { shopDecor, money, priceNow } from "@/lib/shop";
import { LOOK_PARTS, lookCost, lookLeft, ownedKey, partCost, shopLook, SHOP_LOOKS, type LookPart, type ShopLookParts } from "@/lib/shop-looks";
import type { ShopDTO, ShopItemDTO } from "@/lib/types";
import { hasLook, LookBackdrop, LookButton, lookClasses, LookFront, lookStyle, type LookOn } from "./ShopLooks";

type Tab = "all" | "free" | LookPart;
const TABS: { id: Tab; label: string }[] = [
  { id: "all", label: "Full looks" },
  { id: "free", label: "Free" },
  { id: "front", label: "Front" },
  { id: "cards", label: "Cards" },
  { id: "tags", label: "Price tags" },
  { id: "back", label: "Backdrop" },
  { id: "btn", label: "Shop button" },
];
const img = (u: string | null | undefined, w = 300) => (u ? cdn(u.split("#")[0], { w }) : "");
const hype = (n: number) => `${n.toLocaleString("en-NG")} Hype`;

/** two of the shop's own products, wearing the look (the preview, and the picker's card and tag thumbnails) */
function Cards({ look, items, n = 2, real }: { look: LookOn; items: ShopItemDTO[]; n?: number; real?: boolean }) {
  const shown = items.filter((x) => !x.hidden).slice(0, n);
  const list = shown.length ? shown : [null, null].slice(0, n);
  return (
    <ul className={cx("grid gap-3", n === 1 ? "grid-cols-1" : "grid-cols-2")}>
      {list.map((x, i) => (
        <li key={x?.id ?? i}>
          <div className="lk-card block w-full text-left">
            <div className={cx("lk-ph relative overflow-hidden bg-raised", real ? "aspect-[4/5]" : "h-[96px]")}>{x?.imageUrl ? <img src={img(x.imageUrl)} alt="" className="size-full object-cover" /> : null}</div>
            {look.tags ? <span className="lk-tag">{x ? money(priceNow(x), x.currency) : "₦6,500"}</span> : null}
            <div className="lk-ti">
              <span className="block truncate">{x?.name ?? "Your product"}</span>
              {!look.tags ? <small>{x ? money(priceNow(x), x.currency) : "₦6,500"}</small> : null}
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** the shop as it would look: the front, then products (`full`: the whole page, scrolling) */
function ShopPreview({ look, shop, full }: { look: LookOn; shop: ShopDTO; full?: boolean }) {
  return (
    <div className={cx("relative", lookClasses(look, !!full), full ? "min-h-full" : "h-full overflow-hidden")} style={hasLook(look) ? lookStyle(look) : { background: "var(--canvas)" }}>
      {look.front ? (
        <LookFront k={look.front} name={shop.name} height={full ? 176 : 146} />
      ) : (
        <div className="flex h-[96px] items-center gap-3 px-4">
          <span className="size-11 shrink-0 overflow-hidden rounded-full bg-accent">{shop.community.coverImage ? <img src={img(shop.community.coverImage, 100)} alt="" className="size-full object-cover" /> : null}</span>
          <b className="truncate text-[18px]">{shop.community.name}</b>
        </div>
      )}
      <div className="p-3">
        {full ? <div className="mb-3 h-10 rounded-full px-4 text-[14px] leading-10 text-ink-muted" style={{ background: "var(--raised)" }}>Search {shop.community.name}</div> : null}
        <Cards look={look} items={shop.items} n={full ? 40 : 2} real={full} />
      </div>
    </div>
  );
}

/**
 * Decorate (Dec 2026, the approved "Shop looks" design): Buy at the top right, always there, with the live total; a
 * preview of the owner's real shop and products; Full preview; tabs (Full looks, Free, Front, Cards, Price tags,
 * Backdrop, Shop button) over a two-column grid with None first. Bought looks and parts are the shop's forever:
 * switching between owned ones is free ("Use"). The server works the price out again and charges once.
 */
export function LookPicker({ slug, shop, onClose, onChanged, TopUp }: { slug: string; shop: ShopDTO; onClose: () => void; onChanged: () => void; TopUp: (p: { need: number; what?: string; onClose: () => void }) => React.ReactNode }) {
  const toast = useToast();
  const ask = useConfirm();
  const { data: d, loading, error, reload, setData } = useApi(() => CommunityService.shopDecor(slug), [slug], { key: `shop-decor:${slug}` });
  const [tab, setTab] = useState<Tab>("all");
  const [pick, setPick] = useState<ShopLookParts | null>(null);
  const [busy, setBusy] = useState(false);
  const [topUp, setTopUp] = useState(0);
  const [fullPreview, setFullPreview] = useState(false);
  // Esc closes the full preview first, then the picker
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && (fullPreview ? setFullPreview(false) : onClose());
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [fullPreview, onClose]);
  const on: ShopLookParts = useMemo(() => ({ ...(d?.lookOn ?? {}) }), [d]);
  const want: ShopLookParts = pick ?? on;
  const owned = useMemo(() => new Set(d?.owned ?? []), [d]);
  const prices = useMemo(() => ({ look: Object.fromEntries((d?.looks ?? []).map((o) => [o.key, o.price])), part: (d?.partPrices ?? { front: 400, cards: 300, back: 250, btn: 250, tags: 200 }) as Record<LookPart, number> }), [d]);
  // what the shop already paid towards each look counts (the server works it out the same way)
  const paid = useMemo(() => d?.paid ?? {}, [d]);
  const cost = useMemo(() => lookCost(want, owned, prices, paid), [want, owned, prices, paid]);
  const total = d?.free ? 0 : cost.total;
  const same = LOOK_PARTS.every((p) => (want[p] ?? null) === (on[p] ?? null));
  const one = new Set(LOOK_PARTS.map((p) => want[p] ?? null));
  const whole = one.size === 1 ? [...one][0] : null;
  const name = whole ? (shopLook(whole)?.name ?? "") : LOOK_PARTS.every((p) => !want[p]) ? "Plain" : "Your mix";
  // an older saved copy (before shop looks) has no list: nothing to show yet, never a crash
  const offer = (k: string) => d?.looks?.find((o) => o.key === k);
  const priceOf = (k: string, part: Tab) => {
    const o = offer(k);
    if (!o) return "";
    if (part === "all" || part === "free") return LOOK_PARTS.every((p) => owned.has(ownedKey(k, p))) ? "Owned" : o.price ? (lookLeft(k, prices, paid) ? hype(lookLeft(k, prices, paid)) : "Free") : "Free";
    return owned.has(ownedKey(k, part as LookPart)) ? "Owned" : !o.price ? "Free" : (partCost(k, part as LookPart, prices, paid) ? hype(partCost(k, part as LookPart, prices, paid)) : "Free");
  };
  // shown: on sale, or already owned (Admin can stop selling one; shops that own it keep it)
  const shownLooks = SHOP_LOOKS.filter((l) => offer(l.key)?.on || LOOK_PARTS.some((p) => owned.has(ownedKey(l.key, p))));
  const list = tab === "free" ? shownLooks.filter((l) => !offer(l.key)?.price) : shownLooks;
  const choose = (k: string | null) => setPick(tab === "all" || tab === "free" ? Object.fromEntries(LOOK_PARTS.map((p) => [p, k])) : { ...want, [tab]: k });
  const selected = (k: string | null) => (tab === "all" || tab === "free" ? (k === null ? LOOK_PARTS.every((p) => !want[p]) : whole === k) : (want[tab] ?? null) === k);
  const replacesOld = (!!d?.currentPage && !!want.front && want.front !== on.front) || (!!d?.current && !!want.btn && want.btn !== on.btn);
  const label = same ? "In use" : total ? `Buy · ${hype(total)}` : "Use";

  const buy = async () => {
    if (!d || same || busy) return;
    if (total > 0 && d.balance < total) return setTopUp(total - d.balance);
    if (total > 0 && !(await ask({ title: `${name} for ${hype(total)}?`, body: `Hype isn't refunded. This stays with your shop forever.${replacesOld ? " It takes the place of the decoration on now." : ""}`, confirmLabel: "Buy", danger: false }))) return;
    if (!total && replacesOld && !(await ask({ title: "Put it on?", body: "It takes the place of the decoration on now (that one isn't sold any more).", confirmLabel: "Put on", danger: false }))) return;
    setBusy(true);
    try {
      const res = await CommunityService.setShopLook(slug, Object.fromEntries(LOOK_PARTS.map((p) => [p, want[p] ?? null])), total);
      setData(res.data);
      setPick(null);
      onChanged();
      toast(total ? "Yours forever. Your shop is dressed" : "Your shop is dressed", "success");
    } catch (e) {
      toast(errorMessage(e), "error");
      void reload();
    }
    setBusy(false);
  };
  const takeOffOld = async (place: "button" | "page") => {
    setBusy(true);
    try {
      setData((await CommunityService.setShopDecor(slug, null, place)).data);
      onChanged();
    } catch (e) {
      toast(errorMessage(e), "error");
    }
    setBusy(false);
  };

  const thumb = (k: string | null) => {
    if (k === null) return <span className="text-[13px] font-semibold text-ink-muted">Plain</span>;
    if (tab === "all" || tab === "free" || tab === "front") return <LookFront k={k} name={shop.name} height={92} still className="absolute inset-0 !h-full" />;
    if (tab === "btn") return <LookButton k={k} still>Shop</LookButton>;
    if (tab === "back") return <LookBackdrop k={k} />;
    const l: LookOn = tab === "cards" ? { cards: k } : { tags: k };
    return (
      <div className={cx("absolute inset-0 grid place-items-center", lookClasses(l, false), "lk-still")} style={lookStyle(l)}>
        <div className="w-[96px] [&_.lk-ph]:!h-[46px]">
          <Cards look={l} items={shop.items} n={1} />
        </div>
      </div>
    );
  };
  const buyButton = (
    <button type="button" disabled={!d || same || busy} onClick={() => void buy()} className={cx("inline-flex h-11 shrink-0 items-center gap-2 rounded-full px-[18px] text-[15px] font-bold whitespace-nowrap", same ? "bg-raised text-ink-muted" : "bg-accent text-black")}>
      {busy ? <span aria-hidden className="size-4 animate-spin rounded-full border-2 border-black/30 border-t-black" /> : null}
      {label}
    </button>
  );

  return (
    <div role="dialog" aria-modal="true" aria-label="Decorate your shop" className="fixed inset-0 z-[130] flex items-stretch justify-center bg-black/60 md:items-center md:p-6">
      {topUp > 0 ? <>{TopUp({ need: topUp, what: `for ${name}`, onClose: () => setTopUp(0) })}</> : null}
      <div className="relative flex w-full flex-col overflow-hidden bg-canvas md:h-[min(860px,92dvh)] md:max-w-[440px] md:rounded-[28px] md:ring-1 md:ring-line">
        {/* the top: Back, the title and Buy, always in view */}
        <div className="flex shrink-0 items-center gap-2 px-3 pt-3 pb-2">
          <button type="button" onClick={onClose} aria-label="Close" className="grid size-11 place-items-center rounded-full hover:bg-raised"><Icon name="chevron-left" size={22} /></button>
          <b className="flex-1 text-[18px]">Decorate</b>
          {buyButton}
        </div>
        {loading && !d ? (
          <div className="p-4"><RowSkeleton rows={4} /></div>
        ) : error || !d ? (
          <div className="p-4"><ErrorState message={error} onRetry={reload} /></div>
        ) : (
          <>
            <div className="relative mx-3 h-[306px] shrink-0 overflow-hidden rounded-[22px] ring-1 ring-line">
              {tab === "btn" ? (
                <div className="grid h-full place-content-center justify-items-center gap-4 bg-surface">
                  {want.btn ? <span className="scale-[1.35]"><LookButton k={want.btn}>Shop</LookButton></span> : <span className="inline-flex h-11 items-center rounded-full bg-accent px-[18px] font-extrabold text-black">Shop</span>}
                  <span className="mt-2 text-[14px] text-ink-muted">On your community page</span>
                </div>
              ) : (
                <ShopPreview look={want} shop={shop} />
              )}
              <button type="button" onClick={() => setFullPreview(true)} className="absolute right-3 bottom-3 inline-flex h-11 items-center gap-1.5 rounded-full bg-black px-4 text-[14px] font-bold text-white">
                <Icon name="eye" size={15} /> Full preview
              </button>
            </div>
            <div className="flex shrink-0 items-baseline justify-between gap-3 px-4 pt-3 pb-1">
              <b className="truncate text-[15px]">{name}</b>
              <span className="shrink-0 text-[14px] text-ink-muted">{same ? "In use" : total ? `${hype(total)}, yours forever` : cost.grants.length ? "Free" : "Owned"}</span>
            </div>
            {d.current || d.currentPage ? (
              <div className="mx-4 mt-1 flex flex-wrap gap-2 text-[12.5px] text-ink-muted">
                {([["button", d.current], ["page", d.currentPage]] as const).map(([place, x]) =>
                  x ? (
                    <span key={place} className="inline-flex items-center gap-1.5 rounded-full bg-raised py-1 pr-1 pl-3">
                      {shopDecor(x.key)?.name ?? "Decoration"} on until {new Date(x.until).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}
                      <button type="button" disabled={busy} onClick={() => void takeOffOld(place)} className="rounded-full bg-canvas px-2.5 py-0.5 font-bold">Take off</button>
                    </span>
                  ) : null,
                )}
              </div>
            ) : null}
            <div className="flex shrink-0 gap-1.5 overflow-x-auto px-3 pt-2 pb-2.5 [scrollbar-width:none]">
              {TABS.filter((t) => t.id !== "free" || shownLooks.some((l) => !offer(l.key)?.price)).map((t) => (
                <button key={t.id} type="button" aria-pressed={tab === t.id} onClick={() => setTab(t.id)} className={cx("h-10 shrink-0 rounded-full px-3.5 text-[14px] font-semibold", tab === t.id ? "bg-ink text-canvas" : "bg-raised text-ink-muted")}>
                  {t.label}
                </button>
              ))}
            </div>
            <div className="grid min-h-0 flex-1 auto-rows-[134px] grid-cols-2 content-start gap-2.5 overflow-y-auto px-3 pb-5 [scrollbar-width:none]">
              {[null, ...list.map((l) => l.key)].map((k) => (
                <button key={k ?? "none"} type="button" aria-pressed={selected(k)} onClick={() => choose(k)} className={cx("overflow-hidden rounded-[18px] bg-surface text-left ring-2", selected(k) ? "ring-accent" : "ring-transparent")}>
                  <div className="relative grid h-[92px] place-items-center overflow-hidden">{thumb(k)}</div>
                  <div className="flex justify-between gap-1.5 px-3 pt-2 text-[14px] font-semibold">
                    <span className="truncate">{k ? shopLook(k)?.name : "None"}</span>
                    <span className={cx("shrink-0 font-medium", k && !offer(k)?.price ? "font-bold text-accent-text" : "text-ink-muted")}>{k ? priceOf(k, tab) : ""}</span>
                  </div>
                </button>
              ))}
            </div>
          </>
        )}
        {/* the owner's real shop with the picked look, whole and scrolling; nobody else sees it, nothing is saved */}
        {fullPreview && d ? (
          <div className="absolute inset-0 z-10 flex flex-col bg-canvas">
            <div className="flex shrink-0 items-center gap-2 px-3 pt-3 pb-2">
              <button type="button" onClick={() => setFullPreview(false)} aria-label="Back" className="grid size-11 place-items-center rounded-full hover:bg-raised"><Icon name="chevron-left" size={22} /></button>
              <b className="flex-1 text-[18px]">Preview</b>
              {buyButton}
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              <ShopPreview look={want} shop={shop} full />
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
