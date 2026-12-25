"use client";

import { useEffect, useMemo, useRef, useState } from "react";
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
import { money, priceNow } from "@/lib/shop";
import { LOOK_CARD_EDGE, LOOK_PART_NAMES, LOOK_PARTS, lookCost, lookLeft, ownedKey, partCost, shopLook, SHOP_LOOKS, type LookPart, type ShopLookParts } from "@/lib/shop-looks";
import { LOOK_FONT_VARS } from "./lookFonts";
import type { ShopDTO, ShopItemDTO } from "@/lib/types";
import { hasLook, LookButton, lookClasses, LookFront, lookStyle, type LookOn, useLookDesigns } from "./ShopLooks";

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
            {look.tags ? <span className="lk-tagbox"><span className="lk-tag">{x ? money(priceNow(x), x.currency) : "₦6,500"}</span></span> : null}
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
  useLookDesigns();
  return (
    <div className={cx("relative", lookClasses(look, !!full), full ? "min-h-full" : "h-full overflow-hidden")} style={hasLook(look) ? lookStyle(look) : { background: "var(--canvas)" }}>
      {look.front ? (
        <LookFront k={look.front} name={shop.signName || shop.name} height={full ? 176 : 146} />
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
 * Decorate (Dec 2026, the approved "Simpler Decorate" design; the phone app's is klique-mobile components/LookPicker).
 * A list: what's on the shop now (Take off), "Mix your own", three tabs (All, Free, Yours) and the looks two by two,
 * each with its price and a Preview button. Preview shows the owner's shop in the look, the community strip with its
 * Shop button, and the action at the top right ("Buy · 1,000 Hype", "Use it", "On your shop"). "Mix parts from other
 * looks": each part from any look, paid at once. Bought looks and parts are the shop's forever; switching between
 * owned ones is free. The server works the price out again and charges once. Closing the preview changes nothing.
 */
type Tab = "all" | "free" | "mine" | "removed";
/** looks shown at a time (more as the bottom comes into view), like the shop's own products */
const STEP = 20;

/** a small still picture of one part of a look (the mix lists) */
function PartPicture({ part, k, name, h }: { part: LookPart; k: string | null; name: string; h: number }) {
  const l = shopLook(k);
  if (!l) return <div className="grid size-full place-items-center bg-raised text-[12px] font-semibold text-ink-muted">Plain</div>;
  if (part === "front") return <LookFront k={l.key} name={name} height={h} still className="!absolute inset-0 !h-full" />;
  if (part === "back") return <div className="flex size-full items-end p-1.5" style={{ background: l.back.bg }}><span className="h-1 w-2/5 rounded-full" style={{ background: l.back.ink }} /></div>;
  if (part === "cards") return <div className="grid size-full place-items-center bg-raised"><span className="h-[78%] w-[42%] rounded-md border-2" style={{ background: l.card.bg, borderColor: LOOK_CARD_EDGE[l.key] ?? l.card.ink }} /></div>;
  if (part === "tags") return <div className={cx("grid size-full place-items-center overflow-hidden bg-raised", `lkt-${l.key}`, LOOK_FONT_VARS)}><span className={cx("lk-tag !static !inline-block !translate-x-0 origin-center", h < 50 ? "scale-[.6]" : "scale-75")}>₦6,500</span></div>;
  return <div className="grid size-full place-items-center overflow-hidden bg-raised"><span className={cx("origin-center", h < 50 ? "scale-[.42]" : "scale-[.6]")}><LookButton k={l.key} still>Shop</LookButton></span></div>;
}

export function LookPicker({ slug, shop, onClose, onChanged, TopUp }: { slug: string; shop: ShopDTO; onClose: () => void; onChanged: () => void; TopUp: (p: { need: number; what?: string; onClose: () => void }) => React.ReactNode }) {
  // looks made in Admin → Shop join the list once they arrive
  useLookDesigns();
  const toast = useToast();
  const ask = useConfirm();
  const { data: d, loading, error, reload, setData } = useApi(() => CommunityService.shopLooks(slug), [slug], { key: `shop-decor:${slug}` });
  const [tab, setTab] = useState<Tab>("all");
  const [q, setQ] = useState("");
  const [more, setMore] = useState(STEP);
  const end = useRef<HTMLDivElement>(null);
  // the shop as previewed, part by part (null: the list); the Mix parts list, and one part's strip
  const [draft, setDraft] = useState<ShopLookParts | null>(null);
  const [mixing, setMixing] = useState(false);
  const [part, setPart] = useState<LookPart | null>(null);
  const [busy, setBusy] = useState(false);
  const [topUp, setTopUp] = useState(0);
  const back = () => (part ? setPart(null) : mixing ? setMixing(false) : draft ? setDraft(null) : onClose());
  // Esc goes back one level: a part's strip, the parts list, the preview, then Decorate
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && back();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });
  const on: ShopLookParts = useMemo(() => ({ ...(d?.lookOn ?? {}) }), [d]);
  const owned = useMemo(() => new Set(d?.owned ?? []), [d]);
  const prices = useMemo(() => ({ look: Object.fromEntries((d?.looks ?? []).map((o) => [o.key, o.price])), part: (d?.partPrices ?? { front: 400, cards: 300, back: 250, btn: 250, tags: 200 }) as Record<LookPart, number> }), [d]);
  const paid = useMemo(() => d?.paid ?? {}, [d]);
  // an older saved copy (from before shop looks) has no list: nothing to show yet, never a crash
  const offer = (k: string) => d?.looks?.find((o) => o.key === k);
  // the admin's name for a look (Admin → Shop), else its own
  const lookName = (k: string) => offer(k)?.name || shopLook(k)?.name || "";
  const ownsAll = (k: string) => LOOK_PARTS.every((p) => owned.has(ownedKey(k, p)));
  const ownsAny = (k: string) => LOOK_PARTS.some((p) => owned.has(ownedKey(k, p)));
  const usesAll = (k: string) => LOOK_PARTS.every((p) => on[p] === k);
  const usesSome = (k: string) => LOOK_PARTS.some((p) => on[p] === k);
  const nameOf = (parts: ShopLookParts) => {
    const keys = [...new Set(LOOK_PARTS.map((p) => parts[p] ?? null))];
    return keys.length === 1 ? (keys[0] ? (lookName(keys[0])) : "Plain") : "Your own mix";
  };
  const shown = SHOP_LOOKS.filter((l) => offer(l.key)?.on || ownsAny(l.key));
  // looks the owner took off their list stay theirs, under Removed (Dec 2026)
  const hidden = new Set(d?.hidden ?? []);
  const kept = shown.filter((l) => (tab === "removed" ? hidden.has(l.key) : !hidden.has(l.key)));
  const term = q.trim().toLowerCase();
  const all = (tab === "free" ? kept.filter((l) => !offer(l.key)?.price) : tab === "mine" ? kept.filter((l) => ownsAny(l.key)) : kept).filter((l) => !term || lookName(l.key).toLowerCase().includes(term));
  const list = all.slice(0, more);
  const status0 = (k: string) => (usesAll(k) ? "On your shop" : usesSome(k) ? "Partly on" : ownsAll(k) && offer(k)?.price ? "Yours" : offer(k)?.price ? (lookLeft(k, prices, paid) ? hype(lookLeft(k, prices, paid)) : "Yours") : "Free");
  // a look the store doesn't sell any more stays the shop's own (Dec 2026, Jonah): said so on it
  const status = (k: string) => (offer(k) && !offer(k)?.on && ownsAny(k) ? `${status0(k)} · No longer sold` : status0(k));
  // the preview and what it costs: per look, the cheaper of its full price and the parts picked that the shop doesn't
  // own, less what it already paid towards that look; every look in a mix in one charge (the server checks again)
  const want: ShopLookParts = draft ?? on;
  const cost = useMemo(() => lookCost(want, owned, prices, paid), [want, owned, prices, paid]);
  const total = d?.free ? 0 : cost.total;
  const already = !!draft && LOOK_PARTS.every((p) => (want[p] ?? null) === (on[p] ?? null));
  const action = already ? "On your shop" : total ? `Buy · ${hype(total)}` : "Use it";
  const title = nameOf(want);
  const partPrice = (k: string | null, p: LookPart) => (!k ? "Plain" : owned.has(ownedKey(k, p)) ? "Yours" : !offer(k)?.price ? "Free" : partCost(k, p, prices, paid) ? hype(partCost(k, p, prices, paid)) : "Yours");
  // the looks a part can come from: on sale, or that part already the shop's
  const forPart = (p: LookPart) => SHOP_LOOKS.filter((l) => offer(l.key)?.on || owned.has(ownedKey(l.key, p)));

  // the next looks as the bottom of the list comes into view; back to the first ones on a new tab or search
  useEffect(() => setMore(STEP), [tab, q]);
  useEffect(() => {
    const el = end.current;
    if (!el || list.length >= all.length) return;
    const io = new IntersectionObserver((e) => e[0]?.isIntersecting && setMore((n) => n + STEP));
    io.observe(el);
    return () => io.disconnect();
  }, [list.length, all.length]);
  // take a look off the list, or put it back: it stays the shop's either way
  const hide = async (k: string, h: boolean) => {
    if (h && !(await ask({ title: `Remove ${lookName(k)} from your list?`, body: "It stays yours. Find it under Removed and put it back any time, free.", confirmLabel: "Remove", danger: false }))) return;
    try {
      setData((await CommunityService.hideShopLook(slug, k, h)).data);
      toast(h ? "Removed from your list" : "Back in your list", "success");
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  };
  const put = async (next: ShopLookParts, charge: number, done: string) => {
    setBusy(true);
    try {
      const res = await CommunityService.setShopLook(slug, Object.fromEntries(LOOK_PARTS.map((p) => [p, next[p] ?? null])), charge);
      setData(res.data);
      onChanged();
      toast(done, "success");
    } catch (e) {
      // "the prices just changed" / "your shop just changed": nothing was charged; it shows what's true now
      toast(errorMessage(e), "error");
      void reload();
    }
    setBusy(false);
  };
  const go = async () => {
    if (!d || !draft || already || busy) return;
    if (total > 0 && d.balance < total) return setTopUp(total - d.balance);
    const done = total ? "Yours forever. Your shop is dressed" : "Your shop is dressed";
    if (total > 0 && !(await ask({ title: `${title} for ${hype(total)}?`, body: "Hype isn't refunded. This stays with your shop forever.", confirmLabel: "Buy", danger: false }))) return;
    await put(want, total, done);
  };

  const outline = "inline-flex h-10 items-center justify-center gap-2 rounded-full border-[1.5px] border-line px-4 text-[14px] font-bold hover:bg-raised";
  const header = (name: string, right?: React.ReactNode) => (
    <div className="flex shrink-0 items-center gap-2 px-3 pt-3 pb-2">
      <button type="button" onClick={back} aria-label="Back" className="grid size-11 place-items-center rounded-full hover:bg-raised"><Icon name="chevron-left" size={22} /></button>
      <b className="min-w-0 flex-1 truncate text-[18px]">{name}</b>
      {right}
    </div>
  );

  return (
    <div role="dialog" aria-modal="true" aria-label="Decorate your shop" className="fixed inset-0 z-[130] flex items-stretch justify-center bg-black/60 md:items-center md:p-6">
      {topUp > 0 ? <>{TopUp({ need: topUp, what: `for ${title}`, onClose: () => setTopUp(0) })}</> : null}
      <div className="relative flex w-full flex-col overflow-hidden bg-canvas md:h-[min(860px,92dvh)] md:max-w-[440px] md:rounded-[28px] md:ring-1 md:ring-line">
        {header("Decorate")}
        {loading && !d ? (
          <div className="p-4"><RowSkeleton rows={4} /></div>
        ) : error || !d ? (
          <div className="p-4"><ErrorState message={error} onRetry={reload} /></div>
        ) : (
          <>
            {/* what's on the shop now */}
            <div className="mx-3 mb-2.5 flex shrink-0 items-center gap-3 rounded-2xl border border-line p-2.5">
              <span className="relative h-[46px] w-[84px] shrink-0 overflow-hidden rounded-[9px] bg-raised">{on.front ? <LookFront k={on.front} name={shop.signName || shop.name} height={46} still className="!absolute inset-0 !h-full" /> : <span className="grid size-full place-items-center text-ink-muted"><Icon name="bag" size={18} /></span>}</span>
              <span className="min-w-0 flex-1 leading-tight"><b className="block truncate text-[15px]">{nameOf(on)}</b><small className="text-[13px] text-ink-muted">On your shop now</small></span>
              {LOOK_PARTS.every((p) => !on[p]) ? null : <button type="button" disabled={busy} onClick={() => void put({}, 0, "Taken off. Your shop is plain")} className={outline}>Take off</button>}
            </div>
            <button type="button" onClick={() => (setDraft({ ...on }), setMixing(true))} className={cx(outline, "mx-3 mb-2.5 h-11 shrink-0")}><Icon name="sliders" size={16} /> Mix your own</button>
            {/* All · Free · Yours (· Removed, once something is) */}
            <div className={cx("mx-3 mb-2 grid shrink-0 rounded-[14px] border border-line p-[3px]", hidden.size || tab === "removed" ? "grid-cols-4" : "grid-cols-3")}>
              {(hidden.size || tab === "removed" ? (["all", "free", "mine", "removed"] as const) : (["all", "free", "mine"] as const)).map((x) => (
                <button key={x} type="button" aria-pressed={tab === x} onClick={() => setTab(x)} className={cx("h-10 rounded-[11px] text-[15px] font-semibold", tab === x ? "bg-ink text-canvas" : "text-ink-muted hover:bg-raised")}>{x === "all" ? "All" : x === "free" ? "Free" : x === "mine" ? "Yours" : "Removed"}</button>
              ))}
            </div>
            <label className="mx-3 mb-3 block shrink-0">
              <span className="sr-only">Search looks</span>
              <input type="search" value={q} maxLength={40} onChange={(e) => setQ(e.target.value)} placeholder="Search looks" className="h-10 w-full rounded-full bg-raised px-4 text-[15px] outline-none" />
            </label>
            <div className="grid min-h-0 flex-1 auto-rows-max grid-cols-2 content-start gap-3 overflow-y-auto px-3 pb-5 [scrollbar-width:none]">
              {list.length ? list.map((l) => {
                const lit = usesSome(l.key);
                const st = status(l.key);
                return (
                  <div key={l.key} className={cx("flex flex-col overflow-hidden rounded-[18px] bg-surface", lit ? "ring-2 ring-accent" : "ring-1 ring-line")}>
                    <button type="button" onClick={() => setDraft(Object.fromEntries(LOOK_PARTS.map((p) => [p, l.key])) as ShopLookParts)} aria-label={`Preview ${lookName(l.key)}`} className="relative block h-[76px] w-full shrink-0 overflow-hidden"><LookFront k={l.key} name={shop.signName || shop.name} height={76} still /></button>
                    <div className="grid gap-2.5 p-2.5">
                      <div className="leading-tight"><b className="block truncate text-[15px]">{lookName(l.key)}</b><small className={cx("text-[14px]", lit || st === "Free" ? "font-bold text-accent-text" : "text-ink-muted")}>{st}</small></div>
                      <button type="button" onClick={() => setDraft(Object.fromEntries(LOOK_PARTS.map((p) => [p, l.key])) as ShopLookParts)} className={cx(outline, "w-full")}>Preview</button>
                      {tab === "removed" ? (
                        <button type="button" onClick={() => void hide(l.key, false)} className="text-[13px] font-semibold text-accent-text hover:underline">Put back in my list</button>
                      ) : ownsAny(l.key) && !usesSome(l.key) ? (
                        <button type="button" onClick={() => void hide(l.key, true)} className="text-[13px] text-ink-muted hover:underline">Remove from my list</button>
                      ) : null}
                    </div>
                  </div>
                );
              }) : <p className="col-span-2 px-5 py-12 text-center text-ink-muted">{term ? "No looks match." : tab === "mine" ? "Looks you buy show here. They are yours forever." : tab === "removed" ? "Looks you remove from your list show here. They stay yours." : "Nothing here yet."}</p>}
              <div ref={end} aria-hidden className="col-span-2 h-px" />
            </div>
          </>
        )}
        {/* the preview: the shop as picked; nothing changes until the action at the top right */}
        {draft && d ? (
          <div className="absolute inset-0 z-10 flex flex-col bg-canvas">
            {header(title, (
              <button type="button" disabled={already || busy} onClick={() => void go()} className={cx("inline-flex h-11 shrink-0 items-center gap-2 rounded-full px-[18px] text-[15px] font-bold whitespace-nowrap", already ? "bg-raised text-ink-muted" : "bg-accent text-accent-ink")}>
                {busy ? <span aria-hidden className="size-4 animate-spin rounded-full border-2 border-black/30 border-t-black" /> : null}
                {action}
              </button>
            ))}
            {/* the community as visitors see it, with its Shop button */}
            <div className="flex shrink-0 items-center gap-2.5 border-b border-line px-3.5 pb-2.5">
              <span className="size-[34px] shrink-0 overflow-hidden rounded-full bg-accent">{shop.community.coverImage ? <img src={img(shop.community.coverImage, 100)} alt="" className="size-full object-cover" /> : null}</span>
              <b className="min-w-0 flex-1 truncate text-[15px]">{shop.community.name}</b>
              {want.btn ? <LookButton k={want.btn} className="max-w-[160px]">{shop.name}</LookButton> : <span className="inline-flex h-10 max-w-[160px] items-center gap-1.5 rounded-full bg-accent px-4 text-[14px] font-extrabold text-accent-ink"><Icon name="bag" size={16} /><span className="truncate">{shop.name}</span></span>}
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              <ShopPreview look={Object.fromEntries(LOOK_PARTS.filter((p) => want[p]).map((p) => [p, want[p]]))} shop={shop} full />
            </div>
            <div className="shrink-0 border-t border-line px-3 pt-2.5 pb-[max(12px,env(safe-area-inset-bottom))]">
              <button type="button" onClick={() => setMixing(true)} className={cx(outline, "h-[46px] w-full")}><Icon name="sliders" size={16} /> Mix parts from other looks</button>
            </div>
            {/* Mix parts: the five parts; one part's looks in a strip; a tap changes the preview at once */}
            {mixing ? (
              <div className="absolute inset-x-0 bottom-0 flex max-h-[62%] flex-col rounded-t-3xl border border-line bg-surface pb-[max(10px,env(safe-area-inset-bottom))] shadow-[0_-8px_30px_rgba(0,0,0,.25)]">
                <div className="flex shrink-0 items-center px-4 pt-3 pb-1.5">
                  <b className="flex-1 text-[17px]">{part ? LOOK_PART_NAMES[part] : "Mix parts"}</b>
                  <button type="button" onClick={() => (part ? setPart(null) : setMixing(false))} className={cx(outline, "h-9")}>Done</button>
                </div>
                {part ? (
                  <div className="flex shrink-0 gap-2.5 overflow-x-auto px-3 py-2.5 [scrollbar-width:none]">
                    {[null, ...forPart(part).map((l) => l.key)].map((k) => {
                      const chosen = (want[part] ?? null) === k;
                      return (
                        <button key={k ?? "plain"} type="button" aria-pressed={chosen} onClick={() => setDraft({ ...want, [part]: k })} className={cx("w-32 shrink-0 overflow-hidden rounded-[14px] bg-canvas text-left", chosen ? "ring-[2.5px] ring-accent" : "ring-1 ring-line")}>
                          <span className="relative block h-[60px] overflow-hidden"><PartPicture part={part} k={k} name={shop.signName || shop.name} h={60} /></span>
                          <span className="block p-2 leading-tight"><b className="block truncate text-[13px]">{k ? lookName(k) : "Plain"}</b><small className="text-[12px] text-ink-muted">{partPrice(k, part)}</small></span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="min-h-0 overflow-y-auto">
                    {LOOK_PARTS.map((p) => {
                      const k = want[p] ?? null;
                      return (
                        <button key={p} type="button" onClick={() => setPart(p)} className="flex min-h-[60px] w-full items-center gap-3 border-t border-line px-4 text-left hover:bg-raised">
                          <span className="relative h-10 w-16 shrink-0 overflow-hidden rounded-lg bg-raised"><PartPicture part={p} k={k} name={shop.signName || shop.name} h={40} /></span>
                          <span className="min-w-0 flex-1 leading-tight"><b className="block text-[15px]">{LOOK_PART_NAMES[p]}</b><small className="block truncate text-[13px] text-ink-muted">{`${k ? lookName(k) : "Plain"} · ${partPrice(k, p)}`}</small></span>
                          <Icon name="chevron-right" size={16} className="text-ink-muted" />
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
