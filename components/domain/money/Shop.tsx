"use client";

import { OwnerRefund } from "./OwnerRefund";
import { MyOrders, OrdersApi } from "./ShopOrders";
import { ComboStock, filledOptions, OptionPicker, OptionsEditor, PhotoViewer } from "./ShopOptions";
import { Linkified } from "@/components/ui/Linkified";
import { useMoney } from "@/lib/hooks/useMoney";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { errorMessage } from "@/app/ApiCore";
import { AdminService } from "@/app/services/AdminService";
import { CommunityService } from "@/app/services/CommunityService";
import { HypeService } from "@/app/services/HypeService";
import { MoneyService } from "@/app/services/MoneyService";
import { HypeCoin } from "@/components/domain/hype/HypeCoin";
import { UploadService } from "@/app/services/UploadService";
import { Panel } from "@/components/domain/admin/AdminParts";
import { useAuth } from "@/components/providers/AuthProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { useConfirm } from "@/components/providers/ConfirmProvider";
import { Avatar } from "@/components/ui/Avatar";
import { ReportDialog } from "@/components/domain/ReportDialog";
import { OverflowMenu, type OverflowItem } from "@/components/domain/OverflowMenu";
import { ProductReviews, RatingLine } from "@/components/domain/money/ShopReviews";
import { ShopSetup } from "@/components/domain/money/ShopSetup";
import { Button } from "@/components/ui/Button";
import { SelectField, Switch, TextArea, TextField } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Modal, ModalActions } from "@/components/ui/Modal";
import { MoreOnScroll } from "@/components/ui/MoreOnScroll";
import { RowSkeleton, ShopManageSkeleton, ShopSkeleton } from "@/components/ui/Skeleton";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { cx } from "@/components/ui/cx";
import { ShopDeliveryPage, ShopSalePage } from "./ShopPromo";
import { ShopInboxService } from "@/app/services/ShopInboxService";
import { useRealtimeEvent } from "@/components/providers/RealtimeProvider";
import { cdn } from "@/lib/cdn";
import { LookPicker } from "./LookPicker";
import { LOOK_BUTTON_FONT, LOOK_PART_NAMES, LOOK_PARTS, buttonOutline, shopLook } from "@/lib/shop-looks";
import { lookFontStack } from "./lookFonts";
import { tagSitsLow } from "@/lib/look-design";
import { hasLook, lookClasses, lookStyle, LookFront, LookButton, LookShopSkeleton, SoldOutMark, type LookOn, useLookDesigns } from "./ShopLooks";
import { FilterButton, ShopBar, roundTop, topVars, type ShopBarApi } from "./ShopTop";
import { Dropdown } from "@/components/ui/Dropdown";
import { useApi, useNow } from "@/lib/hooks/useApi";
import { deliveryLines, lowStock, SHOP_MAX_PINS, SHOP_SIGN_MAX, isNewItem, pinLive, withPins, SHOP_CURRENCIES, isShopCurrency, SHOP_STORAGE_GRACE_DAYS, money, hypeFromLocal, SHOP_FILE_BYTES, SHOP_FILES_PER_ITEM, fileSize, SHOP_MAX_PHOTOS, SHOP_REPORT_REASONS, SHOP_SORTS, SHOP_STATUSES, shopReportLabel, discountPct, onSale, priceNow, searchShop, statusMatch, type ShopSort, type ShopStatus, SHOP_LINK_URL_MAX, SHOP_MAX_CATEGORIES, SHOP_CATEGORY_MAX, choiceExtra, choiceImage, comboLeft, toPick, type ShopOptions } from "@/lib/shop";
import { checkFile } from "@/lib/uploads";
import { AddButton, ListTop, Row, RowMenu, Rows } from "@/components/domain/space/SettingsList";
import type { MenuEntry } from "@/components/ui/Dropdown";
import type { CommunityCardDTO, CommunityDTO, ShopDTO, ShopFileDTO, ShopItemDTO, ShopItemInput, ShopPreviewDTO, ShopPurchaseDTO, ShopReportDTO } from "@/lib/types";
import { JoinButton } from "@/components/domain/JoinButton";
import { goBack } from "@/lib/nav";
import { compactCount } from "@/lib/format";
import { usePayNames } from "@/components/domain/payments/PayWith";

/*
 * A community's Shop on the website (Dec 2026; server/services/shop.service, rules in lib/shop): the seller's
 * dashboard in community settings (Overview with views and leads, Products, Shop settings, its look), the buyers'
 * page (search, price range, sort, items with photos and discounts), and Admin → Shop. Buyers message or call
 * the seller; nothing is paid on Klique.
 */

const img = (u: string | null | undefined, w = 400) => (u ? cdn(u.split("#")[0], { w }) : "");
/** Put one file on a signed link, with progress (0 → 1). */
function putFile(url: string, headers: Record<string, string>, file: File, onProgress: (f: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onerror = () => reject(new Error("Couldn't reach the upload service. Check your connection."));
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error("The upload failed. Please try again.")));
    xhr.send(file);
  });
}

/** Download a digital item's file: a 5-minute link from the server, opened at once. */
async function downloadFile(slug: string, itemId: string, key: string, toast: (m: string, t?: "success" | "error") => void) {
  try {
    const res = await CommunityService.downloadShopFile(slug, itemId, key);
    window.location.assign(res.data.url);
  } catch (e) {
    toast(errorMessage(e), "error");
  }
}

/** the grace is over (a date in the past), worked out outside render's purity rules */
const storagePastGrace = (hideOn: string) => +new Date(hideOn) <= Date.now();
const shortDate = (d: string) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

/* ------------------------------ shared bits ------------------------------ */

/** A community's shop: a view inside its workspace (its panel stays beside it); `item` opens one product. */
// the shop's own full-screen page (Dec 2026); old /communities/<slug>?view=shop links land there too
export const shopHref = (slug: string, item?: string) => `/communities/${slug}/shop${item ? `?item=${item}` : ""}`;

/** the shop before joining, drawn by the shop page itself (so joining opens the whole shop in place): the four as items */
function previewShop(p: ShopPreviewDTO): ShopDTO {
  return {
    community: { slug: p.community.slug, name: p.community.name, coverImage: p.community.coverImage },
    on: true,
    name: "Shop",
    tagline: "",
    signName: p.signName,
    pins: [],
    phone: null,
    seller: null,
    categories: [],
    items: p.items.map((x) => ({ ...x, description: "", category: "", images: x.imageUrl ? [x.imageUrl] : [], hidden: false, links: [], files: [], rating: null, createdAt: "" }) as unknown as ShopItemDTO),
    look: p.look,
    canManage: false,
    canToggle: false,
    allowed: true,
    trialEndsAt: null,
    needsPro: false,
    trialDays: 0,
    proPrice: 0,
    storage: null,
    hypeOn: true,
    termsAgreed: true,
    rating: null,
  } as unknown as ShopDTO;
}

/**
 * A shop photo (Dec 2026): a soft shimmer in its place while it loads, then it fades in, so a slow picture never shows
 * as a blank box. Already loaded (from the cache, or before the page woke up): shown straight away.
 */
function ShopImg({ src, className, alt = "" }: { src: string; className?: string; /** what the photo shows (the product page's own photos; cards have their name as words) */ alt?: string }) {
  const [loaded, setLoaded] = useState(false);
  const ref = useRef<HTMLImageElement | null>(null);
  useEffect(() => {
    if (ref.current?.complete && ref.current.naturalWidth) setLoaded(true);
  }, [src]);
  return (
    <>
      {loaded ? null : <span aria-hidden className="skeleton absolute inset-0" />}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img ref={ref} src={src} alt={alt} onLoad={() => setLoaded(true)} onError={() => setLoaded(true)} className={cx("transition-opacity duration-300", loaded ? "opacity-100" : "opacity-0", className)} />
    </>
  );
}

/** a shop look's card paper for a panel (Dec 2026): its colours, and the site's tokens pointed at them for what's inside */
const CARD_VARS = { background: "var(--cb)", color: "var(--ci)", "--canvas": "var(--cb)", "--surface": "var(--cb)", "--ink": "var(--ci)", "--raised": "color-mix(in srgb, var(--ci) 12%, var(--cb))", "--line": "color-mix(in srgb, var(--ci) 22%, var(--cb))", "--ink-muted": "color-mix(in srgb, var(--ci) 80%, var(--cb))", "--accent-text": "color-mix(in srgb, #c98a00 70%, var(--ci))", "--accent": "#E23B3B", "--accent-ink": "#ffffff" } as React.CSSProperties;

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className={cx("h-9 shrink-0 rounded-full px-4 text-[13px] font-bold", on ? "bg-ink text-canvas" : "bg-raised text-ink hover:bg-line")}>
      {children}
    </button>
  );
}

/** "₦8,000 ₦10,000 −20%": the price now, the old price struck through, and a lime badge while on sale. */
/** a card's sale badge (Dec 2026): the photo's bottom-left corner, or its top-left where the look's tag sits low */
function SaleBadge({ x, tags }: { x: ShopItemDTO; tags: string | null | undefined }) {
  if (!onSale(x) || x.soldOut) return null;
  const digital = x.kind === "digital";
  const was = digital ? `${Math.ceil(x.price / 10).toLocaleString("en-NG")} Hype` : money(x.price, x.currency);
  const pct = discountPct(x.price, x.salePrice!);
  return (
    <>
      <span aria-hidden className={cx("absolute left-2 z-[3] rounded-[6px] bg-[#E23B3B] px-1.5 py-0.5 text-[11px] font-extrabold text-white", tagSitsLow(tags) ? "top-2" : "bottom-2")}>−{pct}%</span>
      <span className="sr-only">{`, was ${was}, ${pct}% off`}</span>
    </>
  );
}

function Price({ x, big, card }: { x: Pick<ShopItemDTO, "price" | "salePrice" | "saleEndsAt"> & Partial<Pick<ShopItemDTO, "kind" | "currency">>; big?: boolean; /** on a card: the price now only (the old price is on the product page) */ card?: boolean }) {
  const sale = onSale(x);
  // a digital item is sold in Hype (with a small lime coin); a physical one in the seller's currency
  const digital = x.kind === "digital";
  const show = (n: number) => (digital ? (n ? `${Math.ceil(n / 10).toLocaleString("en-NG")} Hype` : "Free") : money(n, x.currency));
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
      <span className={cx("inline-flex items-center gap-1 font-extrabold", big ? "text-[22px]" : "text-[14px]")}>{digital && priceNow(x) ? <span aria-hidden className={cx("inline-block rounded-full bg-accent", big ? "size-4" : "size-2.5")} /> : null}{show(priceNow(x))}</span>
      {sale && !card ? (
        // the old price and the % on their own line, under the price
        <span className={cx("flex basis-full items-center gap-2", big && "mt-1")}>
          <span className={cx("text-ink-muted line-through", big ? "text-[15px]" : "text-[12px]")}>{show(x.price)}</span>
          <span className="rounded-full bg-accent px-2 py-0.5 text-[11px] font-extrabold text-accent-ink">−{discountPct(x.price, x.salePrice!)}%</span>
        </span>
      ) : null}
    </span>
  );
}

/* --------------------------- the seller's side --------------------------- */

type DashTab = "overview" | "products" | "categories" | "sales" | "reports" | "settings" | "sale" | "delivery";
const ngn = (n: number) => `₦${n.toLocaleString("en-NG")}`;
/** "+12%", "−5%", "New" (nothing the period before), or "—" (nothing either time) */
const change = (now: number, before: number) => (before ? `${now >= before ? "+" : "−"}${Math.abs(Math.round(((now - before) / before) * 100))}%` : now ? "New" : "—");
const dayLabel = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

/** Community settings → Shop: the seller's dashboard (owner and admins; only the owner opens, closes or decorates it). */
/** Klique's decisions on a shop, for its people, each with Appeal (the owner): closed, money held, take-downs. */
export function KliqueNotices({ slug, shop, owner, onChanged }: { slug: string; shop: ShopDTO; owner: boolean; onChanged: () => void }) {
  const toast = useToast();
  const k = shop.klique;
  const downs = shop.items.filter((x) => x.takedown);
  if (!k?.closed && !k?.held && !downs.length) return null;
  const appealFor = async (kind: "shop_closed" | "takedown" | "money_hold", itemId?: string) => {
    const message = window.prompt("Tell Klique why it should think again:")?.trim();
    if (!message) return;
    try {
      await CommunityService.appeal(slug, { kind, itemId: itemId ?? null, message });
      toast("Appeal sent. You'll hear back.", "success");
      onChanged();
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  };
  const sent = (key: string) => k?.appealed.includes(key);
  const row = (title: string, body: string, key: string, onAppeal: () => void) => (
    <div key={key} className="rounded-[18px] border border-danger/30 bg-danger/5 p-3.5">
      <p className="text-[14px] font-bold">{title}</p>
      <p className="mt-0.5 text-[13px] text-ink-muted">{body}</p>
      {owner ? (sent(key) ? <p className="mt-2 text-[13px] font-semibold">Appeal sent: Klique will reply.</p> : <Button size="sm" className="mt-2" onClick={onAppeal}>Appeal</Button>) : null}
    </div>
  );
  return (
    <div className="space-y-2">
      {k?.closed ? row(`Klique closed your shop${k.closed.until ? ` until ${new Date(k.closed.until).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}` : ""}`, `${k.closed.reason} Buyers can't see it; what they bought stays theirs.`, "shop_closed", () => void appealFor("shop_closed")) : null}
      {k?.held ? row("Klique is holding your money for now", `${k.held.reason} No payout until it's lifted.`, "money_hold", () => void appealFor("money_hold")) : null}
      {downs.map((x) => row(`Klique asked you to take down “${x.name}”`, `${x.takedown!.reason} It's hidden from buyers until Klique lifts it. Remove it, or fix it and appeal so Klique can look again.`, `takedown:${x.id}`, () => void appealFor("takedown", x.id)))}
    </div>
  );
}

export function ShopSettings({ c }: { c: CommunityDTO }) {
  const toast = useToast();
  const { data, loading, error, reload, setData } = useApi(() => CommunityService.shop(c.slug), [c.slug], { key: `shop:${c.slug}` });
  // the dashboard first, as stores do (Shopify, Etsy); the sections as tabs, always in sight
  const [tab, setTab] = useState<DashTab>("overview");
  const [menuOpen, setMenuOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [decorating, setDecorating] = useState(false);
  const [upgrade, setUpgrade] = useState(false);
  const [setupClosed, setSetupClosed] = useState(false);
  const [allProducts, setAllProducts] = useState(false);
  if (loading && !data) return <ShopManageSkeleton />;
  if (error || !data) return <ErrorState message={error} onRetry={reload} />;
  // first time (the owner hasn't agreed to the Seller Terms yet): the setup slides, then this dashboard
  const setup = data.canToggle && !data.termsAgreed && !setupClosed ? <ShopSetup slug={c.slug} shop={data} communityName={c.name} onClose={() => setSetupClosed(true)} onDone={(d) => (setData(d), setSetupClosed(true))} /> : null;
  const save = async (patch: { on?: boolean; name?: string; signName?: string | null; tagline?: string; phone?: string | null; delivery?: ShopDTO["delivery"]; sale?: { percent: number; startsAt?: string | null; endsAt: string; name?: string; scope?: "all" | "category" | "items"; category?: string; itemIds?: string[] } | null }) => {
    setBusy(true);
    let ok = false;
    try {
      const res = await CommunityService.updateShop(c.slug, patch);
      setData(res.data);
      toast("Saved", "success");
      ok = true;
    } catch (e) {
      // the trial ran out in the meantime: the upgrade sheet instead of an error
      if ((e as { code?: string })?.code === "needs_pro") setUpgrade(true);
      // opening it before agreeing to the Seller Terms: the setup slides, with the box to tick
      else if ((e as { code?: string })?.code === "terms_needed") setSetupClosed(false);
      else toast(errorMessage(e), "error");
    }
    setBusy(false);
    // whether it saved (the Sale page stays open on a failure, so nothing typed is lost)
    return ok;
  };
  const status = !data.canToggle ? "Only the owner can open or close it." : !data.allowed ? "The Shop comes with Pro." : data.trialEndsAt ? `Free until ${shortDate(data.trialEndsAt)}, then Pro.` : data.on ? "Members see the Shop button on the community." : "Closed: only you and the admins see it.";
  return (
    <div className="space-y-5">
      {setup}
      {/* Klique's decisions (Dec 2026): the shop closed, its money held, products to take down, each with Appeal */}
      <KliqueNotices slug={c.slug} shop={data} owner={c.viewer.role === "owner"} onChanged={() => void reload()} />
      {/* the sections as tabs (Shopify's and Etsy's way): Overview, Products, Sales (the owner), Reports, Settings */}
      {(() => {
        const reports = data.items.reduce((n, x) => n + (x.reports ?? 0), 0);
        const entries: { id: DashTab; label: string; count?: number; hidden?: boolean }[] = [
          { id: "overview", label: "Overview" },
          { id: "products", label: "Products", count: data.items.length },
          { id: "categories", label: "Categories", count: data.categories.length },
          { id: "sales", label: "Sales", hidden: !data.canToggle },
          { id: "reports", label: "Reports", count: reports },
          { id: "settings", label: "Settings" },
        ];
        // the shop's ⋯ (view it, decorate) sits at the top right, opposite the tabs, not in their scrolling row
        const extras: OverflowItem[] = [
          // the sale and delivery each have their own page (Dec 2026)
          { label: data.sale ? "Sale & promos · on" : "Sale & promos", icon: "megaphone" as const, onSelect: () => setTab("sale") },
          { label: "Delivery & pickup", icon: "send" as const, onSelect: () => setTab("delivery") },
          ...(data.on ? [{ label: "View the shop", icon: "arrow-up-right" as const, onSelect: () => window.location.assign(shopHref(c.slug)) }] : []),
          ...(data.canToggle ? [{ label: "Decorate your shop", icon: "gift" as const, onSelect: () => setDecorating(true) }] : []),
        ];
        return (
          <div className="flex items-center gap-2 border-b border-line">
            <div role="tablist" aria-label="Shop" className="flex min-w-0 flex-1 gap-1 overflow-x-auto">
              {entries.filter((e) => !e.hidden).map((e) => (
                <button key={e.id} type="button" role="tab" aria-selected={tab === e.id} onClick={() => setTab(e.id)} className={cx("-mb-px inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2.5 text-[14px] font-semibold transition", tab === e.id ? "border-ink text-ink" : "border-transparent text-ink-muted hover:text-ink")}>
                  {e.label}
                  {e.count ? <span className={cx("rounded-full px-1.5 text-[11px] font-bold", e.id === "reports" ? "bg-danger/10 text-danger" : "bg-raised text-ink-muted")}>{e.count}</span> : null}
                </button>
              ))}
            </div>
            {extras.length ? <OverflowMenu items={extras} label="Shop menu" /> : null}
          </div>
        );
      })()}
      {/* the shop card (open or closed, decorate) only on Overview and Shop settings; Products and Reports fill the page */}
      {tab === "overview" || tab === "settings" ? (
        <>
      {/* the shop at a glance: its button as members see it, open or closed, decorate */}
          <div className="flex flex-wrap items-center gap-4 rounded-[24px] bg-surface p-5">
            <div className="pt-3">
              <span className="relative inline-flex h-10 items-center gap-2 rounded-full bg-accent px-4 text-[14px] font-extrabold text-accent-ink">
                <Icon name="bag" size={16} /> {data.name}
              </span>
            </div>
            <div className="min-w-0 flex-1">
              <Switch checked={data.on} disabled={!data.canToggle || busy} onChange={(v) => (v && !data.allowed ? setUpgrade(true) : void save({ on: v }))} label={data.on ? "Your shop is open" : "Open your shop"} hint={status} />
            </div>
            <div className="flex flex-wrap gap-2">
              {data.canToggle ? <Button size="sm" onClick={() => setDecorating(true)}>✨ Decorate</Button> : null}
              {data.on ? <Link href={shopHref(c.slug)} className="inline-flex h-9 items-center rounded-full bg-raised px-4 text-[13px] font-bold hover:bg-line">View shop</Link> : null}
            </div>
          </div>
        </>
      ) : null}
      {tab === "overview" ? <Overview slug={c.slug} shop={data} owner={data.canToggle} go={setTab} /> : null}
      {tab === "sales" && data.canToggle ? <Sales slug={c.slug} /> : null}
      {/* the first 6; "See all" opens them on their own page, with search, filters and sort */}
      {/* the first 5; "See more" opens them all in a pop-up, with search, filters and sort */}
      {tab === "products" ? <Products slug={c.slug} shop={data} reload={reload} limit={5} onSeeAll={() => setAllProducts(true)} /> : null}
      {allProducts ? (
        <Modal open onClose={() => setAllProducts(false)} title={`Products · ${data.items.length}`} size="lg">
          <Products full slug={c.slug} shop={data} reload={reload} />
        </Modal>
      ) : null}
      {tab === "reports" ? <Reports slug={c.slug} onChanged={() => void reload()} /> : null}
      {tab === "categories" ? <ShopCategories slug={c.slug} shop={data} onSaved={setData} /> : null}
      {tab === "settings" ? <ShopInfo shop={data} busy={busy} save={save} /> : null}
      {tab === "sale" || tab === "delivery" ? (
        <div className="space-y-4">
          <button type="button" onClick={() => setTab("settings")} className="inline-flex items-center gap-1 text-[14px] font-semibold text-ink-muted hover:text-ink"><Icon name="chevron-left" size={16} /> Shop settings</button>
          <h2 className="text-[22px] font-extrabold">{tab === "sale" ? "Sale & promos" : "Delivery & pickup"}</h2>
          {tab === "sale" ? <ShopSalePage shop={data} busy={busy} save={save} /> : <ShopDeliveryPage shop={data} busy={busy} save={save} />}
        </div>
      ) : null}
      {upgrade ? (
        <Modal open onClose={() => setUpgrade(false)} title="The Shop comes with Pro" size="sm">
          <div className="space-y-4 text-center">
            <span className="relative mx-auto mt-3 inline-flex h-10 items-center gap-2 rounded-full bg-accent px-4 text-[14px] font-extrabold text-accent-ink"><Icon name="bag" size={16} /> {data.name}</span>
            <p className="text-[14px] text-ink-muted">{data.trialEndsAt ? "Your free trial has ended. " : ""}Sell to your members with a shop on Pro: products with photos and discounts, digital downloads, shop looks and your shop&apos;s numbers.</p>
            <p className="text-[22px] font-extrabold">₦{data.proPrice.toLocaleString("en-NG")}<span className="text-[14px] font-semibold text-ink-muted"> / month</span></p>
            <Link href="/settings?tab=plan" className="flex h-12 items-center justify-center rounded-full bg-accent text-[15px] font-extrabold text-accent-ink">Upgrade to Pro</Link>
            <button type="button" onClick={() => setUpgrade(false)} className="text-[13px] font-bold text-ink-muted">Not now</button>
          </div>
        </Modal>
      ) : null}
      {/* shop looks (Dec 2026): the new Decorate screen; the old picker is kept for its drawings only */}
      {decorating ? <LookPicker slug={c.slug} shop={data} onClose={() => setDecorating(false)} onChanged={() => void reload()} TopUp={(p) => <HypeTopUp {...p} />} /> : null}
    </div>
  );
}

/**
 * Shop → Categories (Dec 2026, like Groups): the shop's categories in order, "+ New category", and each one's ⋯ (Rename,
 * Move up, Move down, Delete; right-click too). Renaming moves its products along; deleting keeps them, with none.
 */
function ShopCategories({ slug, shop, onSaved }: { slug: string; shop: ShopDTO; onSaved: (d: ShopDTO) => void }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [naming, setNaming] = useState<{ was: string | null; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const list = shop.categories;
  const countOf = (name: string) => shop.items.filter((x) => (x.category ?? "").trim().toLowerCase() === name.toLowerCase()).length;
  const save = async (next: { name: string; was?: string | null }[], done?: string) => {
    setBusy(true);
    try {
      const res = await CommunityService.setShopCategories(slug, next);
      onSaved(res.data);
      if (done) toast(done, "success");
      setNaming(null);
    } catch (e) {
      toast(errorMessage(e), "error");
    }
    setBusy(false);
  };
  const same = () => list.map((n) => ({ name: n, was: n }));
  const move = (i: number, d: -1 | 1) => {
    const next = same();
    [next[i], next[i + d]] = [next[i + d], next[i]];
    void save(next);
  };
  const remove = async (name: string) => {
    const n = countOf(name);
    if (!(await confirm({ title: `Delete ${name}?`, body: n ? `Its ${n} ${n === 1 ? "product stays" : "products stay"} in the shop, with no category.` : "Nothing is in it.", confirmLabel: "Delete" }))) return;
    void save(same().filter((x) => x.name !== name), "Category deleted");
  };
  const submit = () => {
    if (!naming) return;
    const name = naming.name.trim();
    if (!name) return;
    if (naming.was === null) void save([...same(), { name, was: null }], "Category added");
    else void save(same().map((x) => (x.name === naming.was ? { name, was: naming.was } : x)), "Category renamed");
  };
  return (
    <div className="space-y-3">
      <ListTop line={`${list.length} of ${SHOP_MAX_CATEGORIES} categories`}>
        <AddButton label="New category" disabled={list.length >= SHOP_MAX_CATEGORIES} onClick={() => setNaming({ was: null, name: "" })} />
      </ListTop>
      {list.length ? (
        <Rows>
          {list.map((name, i) => (
            <Row
              key={name}
              icon="folder"
              title={name}
              sub={`${countOf(name)} ${countOf(name) === 1 ? "product" : "products"}`}
              onClick={() => setNaming({ was: name, name })}
              right={
                <RowMenu
                  label={`${name} options`}
                  items={[
                    { label: "Rename", icon: "edit", onSelect: () => setNaming({ was: name, name }) },
                    ...(i > 0 ? ([{ label: "Move up", icon: "chevron-up", onSelect: () => move(i, -1) }] as MenuEntry[]) : []),
                    ...(i < list.length - 1 ? ([{ label: "Move down", icon: "chevron-down", onSelect: () => move(i, 1) }] as MenuEntry[]) : []),
                    { type: "sep" },
                    { label: "Delete", icon: "trash", danger: true, onSelect: () => void remove(name) },
                  ]}
                />
              }
            />
          ))}
        </Rows>
      ) : (
        <p className="rounded-card border border-dashed border-line px-4 py-6 text-center text-[14px] text-ink-muted">No categories yet. Make some, like Jerseys or Caps, then put products in them.</p>
      )}
      {naming ? (
        <Modal open onClose={() => setNaming(null)} title={naming.was === null ? "New category" : `Rename ${naming.was}`} size="sm">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
            className="space-y-4"
          >
            <TextField label="Name" value={naming.name} onChange={(e) => setNaming({ ...naming, name: e.target.value })} maxLength={SHOP_CATEGORY_MAX} placeholder="Jerseys" autoFocus />
            <div className="flex justify-end gap-2">
              <Button onClick={() => setNaming(null)}>Cancel</Button>
              <Button type="submit" variant="primary" loading={busy} disabled={!naming.name.trim()}>
                {naming.was === null ? "Add" : "Save"}
              </Button>
            </div>
          </form>
        </Modal>
      ) : null}
    </div>
  );
}

/**
 * The dashboard (Dec 2026, the standard store layout): the period, the key numbers against the period before (sales and
 * orders for the owner, then visitors, leads and conversion), the day-by-day chart, what needs attention, the best
 * products and the latest orders.
 */
function Overview({ slug, shop, owner, go }: { slug: string; shop: ShopDTO; owner: boolean; go: (t: DashTab) => void }) {
  const stats = useApi(() => CommunityService.shopStats(slug), [slug], { key: `shop-stats:${slug}` });
  const [range, setRange] = useState<7 | 30>(7);
  // the time once, when it opens (sales "ending within 3 days")
  const [openedAt] = useState(() => Date.now());
  const s = stats.data;
  if (!s) return stats.error ? <ErrorState message={stats.error} onRetry={stats.reload} /> : <RowSkeleton rows={4} />;
  const now = range === 7 ? s.last7 : s.last30;
  const before = (range === 7 ? s.prev7 : s.prev30) ?? { views: 0, leads: 0 };
  const money = s.sales ? (range === 7 ? [s.sales.last7, s.sales.prev7] : [s.sales.last30, s.sales.prev30]) : null;
  const orders = money ? money[0].orders : 0;
  const ordersBefore = money ? money[1].orders : 0;
  const rate = (v: number, n: number) => (v ? Math.round((n / v) * 1000) / 10 : 0);
  const cards = [
    ...(money
      ? [
          { label: "Sales", value: ngn(money[0].earned), delta: change(money[0].earned, money[1].earned), hint: "After Klique's share" },
          { label: "Orders", value: orders.toLocaleString("en-NG"), delta: change(orders, ordersBefore), hint: "Digital items" },
        ]
      : []),
    { label: "Visitors", value: now.views.toLocaleString("en-NG"), delta: change(now.views, before.views), hint: "Product views" },
    { label: "Leads", value: now.leads.toLocaleString("en-NG"), delta: change(now.leads, before.leads), hint: "Message, WhatsApp, Call" },
    { label: "Conversion", value: `${rate(now.views, now.leads + orders)}%`, delta: change(rate(now.views, now.leads + orders), rate(before.views, before.leads + ordersBefore)), hint: "Leads and orders per view" },
  ];
  const days = s.days.slice(-range);
  const peak = Math.max(1, ...days.map((d) => d.views));
  const reports = shop.items.reduce((n, x) => n + (x.reports ?? 0), 0);
  const soonEnding = shop.items.filter((x) => onSale(x) && x.saleEndsAt && +new Date(x.saleEndsAt) - openedAt < 3 * 86_400_000).length;
  const count = (f: (x: ShopItemDTO) => boolean) => shop.items.filter(f).length;
  const attention = [
    reports ? { label: `${reports} ${reports === 1 ? "report" : "reports"} to look at`, danger: true, go: "reports" as DashTab } : null,
    count((x) => x.soldOut) ? { label: `${count((x) => x.soldOut)} sold out`, go: "products" as DashTab } : null,
    soonEnding ? { label: `${soonEnding} ${soonEnding === 1 ? "sale ends" : "sales end"} within 3 days`, go: "products" as DashTab } : null,
    count((x) => !x.images.length && !x.imageUrl) ? { label: `${count((x) => !x.images.length && !x.imageUrl)} without a photo`, go: "products" as DashTab } : null,
    count((x) => x.hidden) ? { label: `${count((x) => x.hidden)} hidden from buyers`, go: "products" as DashTab } : null,
  ].filter((x): x is NonNullable<typeof x> => !!x);
  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        <Chip on={range === 7} onClick={() => setRange(7)}>Last 7 days</Chip>
        <Chip on={range === 30} onClick={() => setRange(30)}>Last 30 days</Chip>
      </div>
      {/* the key numbers, each against the period before */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {cards.map((x) => {
          const up = x.delta.startsWith("+") || x.delta === "New";
          const down = x.delta.startsWith("−");
          return (
            <div key={x.label} className="rounded-[20px] bg-surface p-4" title={x.hint}>
              <p className="text-[13px] font-medium text-ink-muted">{x.label}</p>
              <p className="mt-1 text-[22px] font-bold">{x.value}</p>
              <p className={cx("text-[12px] font-semibold", up ? "text-[#2FB36B]" : down ? "text-danger" : "text-ink-muted")}>{x.delta} vs previous {range} days</p>
            </div>
          );
        })}
      </div>
      <Panel title="Visitors">
        <div className="p-4">
          <div className="mb-2 flex items-center justify-end gap-3 text-[12px] text-ink-muted">
            <span className="inline-flex items-center gap-1"><span className="size-2.5 rounded-full bg-line" /> Views</span>
            <span className="inline-flex items-center gap-1"><span className="size-2.5 rounded-full bg-[#C8F560]" /> Leads and orders</span>
          </div>
          <div className="flex gap-2">
            <div className="flex h-32 flex-col justify-between text-[10px] text-ink-muted"><span>{peak}</span><span>0</span></div>
            <div className={cx("flex h-32 flex-1 items-end", range === 7 ? "gap-2" : "gap-0.5")}>
              {days.map((d) => {
                const acts = d.leads + (d.orders ?? 0);
                return (
                  <div key={d.day} title={`${dayLabel(d.day)}: ${compactCount(d.views)} views, ${d.leads} leads${d.orders ? `, ${d.orders} orders` : ""}`} className="relative flex h-full flex-1 items-end justify-center">
                    <div className="w-full rounded-t-full bg-line" style={{ height: `${Math.max(d.views ? 3 : 1.5, (d.views / peak) * 100)}%` }} />
                    {acts ? <div className="absolute bottom-0 w-1/2 rounded-t-full bg-[#C8F560]" style={{ height: `${Math.max(3, (Math.min(acts, peak) / peak) * 100)}%` }} /> : null}
                  </div>
                );
              })}
            </div>
          </div>
          <div className="mt-1 flex justify-between pl-6 text-[10px] text-ink-muted"><span>{days[0] ? dayLabel(days[0].day) : ""}</span><span>Today</span></div>
        </div>
      </Panel>
      <div className="grid gap-4 lg:grid-cols-2">
        {attention.length ? (
          <Panel title="Needs attention">
            <ul className="divide-y divide-line">
              {attention.map((a) => (
                <li key={a.label}>
                  <button type="button" onClick={() => go(a.go)} className={cx("flex w-full items-center justify-between px-4 py-3 text-left text-[14px] font-semibold hover:bg-raised/50", a.danger ? "text-danger" : "")}>
                    {a.label} <Icon name="chevron-right" size={15} className="text-ink-muted" />
                  </button>
                </li>
              ))}
            </ul>
          </Panel>
        ) : null}
        <Panel title="Top products" action={<button type="button" onClick={() => go("products")} className="text-[13px] font-semibold text-ink-muted hover:text-ink">All products</button>}>
          {s.top.length ? (
            <ol className="divide-y divide-line">
              {s.top.map((x, i) => (
                <li key={x.id} className="flex items-center gap-3 px-4 py-2.5">
                  <span className="w-4 text-[13px] font-bold text-ink-muted">{i + 1}</span>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <span className="size-10 shrink-0 overflow-hidden rounded-[10px] bg-raised">{x.imageUrl ? <img src={cdn(x.imageUrl, { w: 80 })} alt="" className="size-full object-cover" /> : null}</span>
                  <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">{x.name}</span>
                  <span className="text-[12px] text-ink-muted">{[`${compactCount(x.views)} views`, `${x.leads} leads`, ...(x.sold ? [`${x.sold} sold`] : [])].join(" · ")}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="p-4 text-sm text-ink-muted">Once people look at your products, the best ones show here.</p>
          )}
        </Panel>
        {owner && s.orders ? (
          <Panel title="Recent orders" action={s.orders.length ? <button type="button" onClick={() => go("sales")} className="text-[13px] font-semibold text-ink-muted hover:text-ink">See all</button> : undefined}>
            {s.orders.length ? <OrderList orders={s.orders.slice(0, 5)} slug={slug} onChanged={() => void stats.reload()} /> : <p className="p-4 text-sm text-ink-muted">Digital items people unlock show here. Physical ones are sold to you directly.</p>}
          </Panel>
        ) : null}
      </div>
    </div>
  );
}

/**
 * The shop's digital sales (Dec 2026, the owner): newest first, See more for older ones, refunded ones marked, each
 * with the owner's Refund (within 30 days and not paid out; it says why when it can't).
 */
function SalesList({ slug, onChanged }: { slug: string; onChanged: () => void }) {
  const [items, setItems] = useState<import("@/lib/types").ShopSaleDTO[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const load = async (before?: string | null) => {
    setBusy(true);
    try {
      const r = await CommunityService.shopSales(slug, before);
      setItems((x) => (before ? [...(x ?? []), ...r.data.items] : r.data.items));
      setNext(r.data.next);
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    }
    setBusy(false);
  };
  useEffect(() => void load(), [slug]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!items) return error ? <ErrorState message={error} onRetry={() => void load()} /> : <RowSkeleton rows={3} />;
  if (!items.length) return <p className="p-4 text-sm text-ink-muted">No sales yet. When someone unlocks one of your digital products, it shows here. Physical items are in Orders.</p>;
  return (
    <>
      <ul className="divide-y divide-line">
        {items.map((o) => (
          <li key={o.id} className="flex items-center gap-3 px-4 py-2.5">
            <Avatar name={o.buyer.displayName} src={o.buyer.avatarUrl} size={36} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[14px] font-semibold">{o.item.name}</span>
              <span className="block truncate text-[12px] text-ink-muted">{o.buyer.displayName} · {new Date(o.at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })} · {o.hype.toLocaleString("en-NG")} Hype</span>
            </span>
            <span className="text-[14px] font-bold">{o.refunded ? <s className="text-ink-muted">Refunded</s> : ngn(o.earned)}</span>
            {o.refunded ? null : <OwnerRefund slug={slug} paymentId={o.id} refund={o.refund} buyer={o.buyer.displayName} what={`${o.item.name}, ${o.hype.toLocaleString("en-NG")} Hype`} onDone={() => (void load(), onChanged())} />}
          </li>
        ))}
      </ul>
      {next ? <div className="p-3"><Button size="sm" loading={busy} onClick={() => void load(next)}>See more</Button></div> : null}
    </>
  );
}

function OrderList({ orders, slug, onChanged }: { orders: NonNullable<import("@/lib/types").ShopStatsDTO["orders"]>; slug: string; onChanged: () => void }) {
  return (
    <ul className="divide-y divide-line">
      {orders.map((o) => (
        <li key={o.id} className="flex items-center gap-3 px-4 py-2.5">
          <Avatar name={o.buyer.displayName} src={o.buyer.avatarUrl} size={36} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[14px] font-semibold">{o.item.name}</span>
            <span className="block truncate text-[12px] text-ink-muted">{o.buyer.displayName} · {new Date(o.at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</span>
          </span>
          <span className="text-[14px] font-bold">{o.hype ? ngn(o.earned) : "Free"}</span>
          {o.refund && o.paymentId ? <OwnerRefund slug={slug} paymentId={o.paymentId} refund={o.refund} buyer={o.buyer.displayName} what={`${o.item.name}, ${o.hype.toLocaleString("en-NG")} Hype`} onDone={onChanged} /> : null}
        </li>
      ))}
    </ul>
  );
}

/**
 * At the top of Sales (Dec 2026): what the community has to cash out (shop sales with its other money) and "Get paid",
 * which opens the community's own Payouts (the same balance, minimum and checks). Under the minimum it says how much
 * more is needed. Hidden where there's no payout (Klique HQ) or the money can't be read.
 */
function ShopEarnings({ slug }: { slug: string }) {
  const { data } = useApi(() => MoneyService.money(slug), [slug], { key: `money:${slug}` });
  if (!data) return null;
  const short = Math.max(0, data.minPayout - data.available);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-[20px] bg-surface p-4">
      <div>
        <p className="text-[13px] text-ink-muted">Ready to cash out</p>
        <p className="mt-1 text-[22px] font-bold">{ngn(data.available)}</p>
        <p className="text-[12px] text-ink-muted">{short > 0 ? `${ngn(short)} more to cash out` : data.requested > 0 ? `${ngn(data.requested)} on its way` : "Shop, causes and groups together"}</p>
      </div>
      {short > 0 ? (
        <Button size="sm" variant="primary" disabled>Get paid</Button>
      ) : (
        <Button size="sm" variant="primary" href={`/communities/${slug}?settings=payouts`}>Get paid</Button>
      )}
    </div>
  );
}

/** Sales: every order lately (the owner), newest first, with the totals for the last 30 days. */
function Sales({ slug }: { slug: string }) {
  const stats = useApi(() => CommunityService.shopStats(slug), [slug], { key: `shop-stats:${slug}` });
  const s = stats.data;
  if (!s) return stats.error ? <ErrorState message={stats.error} onRetry={stats.reload} /> : <RowSkeleton rows={4} />;
  return (
    <div className="space-y-4">
      <ShopEarnings slug={slug} />
      {s.sales ? (
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-[20px] bg-surface p-4"><p className="text-[13px] text-ink-muted">Sales, 30 days</p><p className="mt-1 text-[22px] font-bold">{ngn(s.sales.last30.earned)}</p></div>
          <div className="rounded-[20px] bg-surface p-4"><p className="text-[13px] text-ink-muted">Orders, 30 days</p><p className="mt-1 text-[22px] font-bold">{s.sales.last30.orders.toLocaleString("en-NG")}</p></div>
        </div>
      ) : null}
      {/* every digital sale, a page at a time (Dec 2026: this stopped at the latest 20); physical orders are in Orders */}
      <Panel title="Digital sales">
        <SalesList slug={slug} onChanged={() => void stats.reload()} />
      </Panel>
      <p className="text-xs text-ink-muted">Sales are after Klique&apos;s 10%.</p>
    </div>
  );
}

/**
 * The seller's products. In the dashboard: the first few and "See all"; on their own page (`full`): search, a status
 * filter and a sort, with more showing as you scroll down.
 */
export function Products({ slug, shop, reload, limit, onSeeAll, full }: { slug: string; shop: ShopDTO; reload: () => Promise<unknown> | void; limit?: number; onSeeAll?: () => void; full?: boolean }) {
  const toast = useToast();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<ShopStatus>("all");
  const [sort, setSort] = useState<ShopSort>("new");
  const [editing, setEditing] = useState<ShopItemDTO | "new" | null>(null);
  const [more, setMore] = useState(20);
  const end = useRef<HTMLDivElement>(null);
  const all = useMemo(() => searchShop(shop.items, { text: q, ...(full ? { sort } : {}) }).filter((x) => statusMatch(x, status)), [shop.items, q, status, sort, full]);
  const cap = full ? more : limit;
  const shown = cap ? all.slice(0, cap) : all;
  // the full page: the next ones as the bottom comes into view
  useEffect(() => {
    const el = end.current;
    if (!full || !el || shown.length >= all.length) return;
    const io = new IntersectionObserver((e) => e[0]?.isIntersecting && setMore((n) => n + 20));
    io.observe(el);
    return () => io.disconnect();
  }, [full, shown.length, all.length]);
  const patch = async (x: ShopItemDTO, p: Partial<ShopItemInput>) => {
    try {
      await CommunityService.updateShopItem(slug, x.id, p);
      void reload();
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  };
  const remove = async (x: ShopItemDTO) => {
    if (!window.confirm(removeAsk(x))) return;
    try {
      await CommunityService.removeShopItem(slug, x.id);
      void reload();
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {full ? (
          <div className="relative min-w-[200px] flex-1">
            <Icon name="search" size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-ink-muted" />
            <input maxLength={60} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search your products" className="h-10 w-full rounded-full bg-raised pl-10 pr-4 text-[14px] outline-none" />
          </div>
        ) : <div className="flex-1" />}
        <Button variant="primary" onClick={() => setEditing("new")}><Icon name="plus" size={15} /> Add product</Button>
      </div>
      {!full && shop.storage ? (
        <div className="rounded-[16px] bg-surface p-3">
          <div className="mb-1.5 flex justify-between gap-2 text-[12px]"><span className="font-bold">Room for digital files</span><span className="text-ink-muted">{fileSize(shop.storage.used)} of {fileSize(shop.storage.cap)}{shop.storage.plan ? ` · ${shop.storage.plan === "free" ? "Free" : shop.storage.plan === "lite" ? "Lite" : "Pro"} plan` : ""}</span></div>
          <div className="h-2 overflow-hidden rounded-full bg-raised"><div className={cx("h-full rounded-full", shop.storage.used > shop.storage.cap ? "bg-danger" : "bg-accent")} style={{ width: `${Math.min(100, (shop.storage.used / Math.max(1, shop.storage.cap)) * 100)}%` }} /></div>
          {/* over the room (a plan that ended): what happens, and when */}
          {shop.storage.used > shop.storage.cap ? (
            <p className="mt-2 text-[12px] text-danger">Over the room, so new uploads are paused. {shop.storage.hideOn && shop.storage.overSince && shop.storage.used > shop.storage.cap && new Date(shop.storage.hideOn).toISOString() > new Date(shop.storage.overSince).toISOString() && !storagePastGrace(shop.storage.hideOn) ? `Remove files or renew by ${shortDate(shop.storage.hideOn)}, or the newest digital products get hidden.` : "The newest digital products past it are hidden until you remove files or renew."}</p>
          ) : null}
        </div>
      ) : null}
      {full ? (
        <>
          <div className="flex gap-2 overflow-x-auto">
            {SHOP_STATUSES.map((s) => (
              <Chip key={s.id} on={status === s.id} onClick={() => setStatus(s.id)}>{s.label}</Chip>
            ))}
          </div>
          <div className="flex gap-2 overflow-x-auto">
            {SHOP_SORTS.map((s) => (
              <Chip key={s.id} on={sort === s.id} onClick={() => setSort(s.id)}>{s.label}</Chip>
            ))}
          </div>
        </>
      ) : null}
      {shown.length === 0 ? (
        <EmptyState icon="bag" title={shop.items.length ? "Nothing matches" : "No products yet"}>{shop.items.length ? "Try another search or filter." : "Add what you sell. Buyers message, WhatsApp or call you to buy."}</EmptyState>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-[20px] bg-surface">
          {shown.map((x) => (
            <li key={x.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <button type="button" onClick={() => setEditing(x)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                <div className="relative size-14 shrink-0 overflow-hidden rounded-[16px] bg-raised">
                  {x.imageUrl ? <img src={img(x.imageUrl, 120)} alt="" className="size-full object-cover" /> : <Icon name="bag" size={18} className="m-auto mt-4 text-ink-muted" />}
                  {x.images.length > 1 ? <span className="absolute bottom-1 right-1 rounded-full bg-black/60 px-1.5 text-[10px] font-bold text-white">{x.images.length}</span> : null}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1.5 truncate text-[15px] font-semibold">
                    <span className="truncate">{x.name}</span>
                    {x.kind === "digital" ? <span className="rounded-full bg-raised px-2 text-[11px] font-bold text-ink-muted">Digital</span> : null}
                    {x.hidden ? <span className="rounded-full bg-raised px-2 text-[11px] font-bold text-ink-muted">Hidden</span> : null}
                    {x.storageHidden ? <span className="rounded-full bg-danger/10 px-2 text-[11px] font-bold text-danger">Hidden: over file room</span> : null}
                    {x.soldOut ? <span className="rounded-full bg-raised px-2 text-[11px] font-bold text-ink-muted">Sold out</span> : null}
                  </p>
                  <Price x={x} />
                  <p className="truncate text-[12px] text-ink-muted">{x.category ? `${x.category} · ` : ""}{x.views ?? 0} views · {x.taps ?? 0} {x.taps === 1 ? "lead" : "leads"}{x.kind === "digital" ? ` · ${x.sales ?? 0} sold · ${x.fileCount} ${x.fileCount === 1 ? "file" : "files"}` : ""}{x.reports ? <b className="text-danger"> · {x.reports} {x.reports === 1 ? "report" : "reports"}</b> : null}</p>
                </div>
              </button>
              <div className="flex gap-1.5">
                <Button size="sm" variant="ghost" onClick={() => void patch(x, { soldOut: !x.soldOut })}>{x.soldOut ? "In stock" : "Sold out"}</Button>
                <Button size="sm" variant="ghost" onClick={() => void patch(x, { hidden: !x.hidden })}>{x.hidden ? "Show" : "Hide"}</Button>
                <Button size="sm" variant="ghost" onClick={() => void remove(x)}>Remove</Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {full ? <div ref={end} className="h-4" /> : null}
      {onSeeAll && limit && all.length > limit ? <button type="button" onClick={onSeeAll} className="flex h-11 w-full items-center justify-center rounded-full border-[1.5px] border-ink text-[14px] font-extrabold hover:bg-raised">See more ({all.length - limit})</button> : null}
      {editing ? <ProductForm slug={slug} item={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={() => (setEditing(null), void reload())} /> : null}
    </div>
  );
}

/** Buyers' reports on items (to the owner and admins, not Klique): what, why, who; open the item or dismiss. */
function Reports({ slug, onChanged }: { slug: string; onChanged: () => void }) {
  const toast = useToast();
  const { data: first, loading, error, reload } = useApi(() => CommunityService.shopReports(slug, null, PURCHASES_PAGE), [slug], { key: `shop-reports:${slug}` });
  // older reports as the bottom comes into view (MoreOnScroll)
  const [older, setOlder] = useState<ShopReportDTO[]>([]);
  const [end, setEnd] = useState(false);
  const [more, setMore] = useState(false);
  useEffect(() => (setOlder([]), setEnd(false)), [first]);
  const data = first ? [...first, ...older] : null;
  const loadMore = async () => {
    const last = data?.[data.length - 1];
    if (!last || more) return;
    setMore(true);
    try {
      const r = (await CommunityService.shopReports(slug, last.createdAt, PURCHASES_PAGE)).data;
      setOlder((x) => [...x, ...r.filter((p) => !x.some((y) => y.id === p.id))]);
      if (r.length < PURCHASES_PAGE) setEnd(true);
    } catch (e) {
      toast(errorMessage(e), "error");
    }
    setMore(false);
  };
  const dismiss = async (id: string) => {
    try {
      await CommunityService.dismissShopReport(slug, id);
      void reload();
      onChanged();
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  };
  if (loading && !data) return <RowSkeleton rows={3} />;
  if (error || !data) return <ErrorState message={error} onRetry={reload} />;
  if (!data.length) return <EmptyState icon="shield" title="No reports">When a buyer reports an item, it shows here for you and your admins.</EmptyState>;
  return (
    <ul className="divide-y divide-line overflow-hidden rounded-[20px] bg-surface">
      {data.map((r) => (
        <li key={r.id} className="flex items-center gap-3 px-4 py-3">
          <div className="size-12 shrink-0 overflow-hidden rounded-[14px] bg-raised">{r.item.imageUrl ? <img src={img(r.item.imageUrl, 100)} alt="" className="size-full object-cover" /> : null}</div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[15px] font-semibold">{r.item.name}</p>
            <p className="text-[13px] font-bold text-danger">{shopReportLabel(r.reason)}</p>
            {r.details ? <p className="text-[13px] text-ink-muted">“{r.details}”</p> : null}
            <p className="text-[12px] text-ink-muted">{r.by ? `${r.by.displayName} · ` : ""}{shortDate(r.createdAt)}</p>
          </div>
          <Button size="sm" variant="ghost" onClick={() => void dismiss(r.id)}>Dismiss</Button>
        </li>
      ))}
      <li><MoreOnScroll hasMore={!!first && first.length >= PURCHASES_PAGE && !end} loading={more} count={data.length} onLoad={loadMore} /></li>
    </ul>
  );
}

function ShopInfo({ shop, busy, save }: { shop: ShopDTO; busy: boolean; save: (p: { signName?: string | null; tagline?: string; phone?: string | null; delivery?: ShopDTO["delivery"] }) => Promise<unknown> }) {
  const [sign, setSign] = useState(shop.signName ?? "");
  const [tagline, setTagline] = useState(shop.tagline);
  const [phone, setPhone] = useState(shop.phone ?? "");
  // delivery and pickup have their own page now (⋯ → Delivery & pickup)
  const changed = sign.trim() !== (shop.signName ?? "") || tagline.trim() !== shop.tagline || phone !== (shop.phone ?? "");
  return (
    <div className="space-y-4 rounded-[20px] bg-surface p-5">
      {/* the name on the shop's own sign and page (Dec 2026); the Shop button always says Shop */}
      <TextField label="Name on your shop (optional)" hint="Shown on your shop's sign and page, like “Thrift Lagos”. Empty: “Shop”. The Shop button always says Shop." value={sign} maxLength={30} placeholder="Shop" onChange={(e) => setSign(e.target.value)} />
      <TextField label="Tagline (optional)" hint="A line under the name, like “Jerseys, caps and match-day gear”." value={tagline} maxLength={80} onChange={(e) => setTagline(e.target.value)} />
      <TextField label="Phone for calls (optional)" hint="Without one, buyers message you on Klique." value={phone} maxLength={24} inputMode="tel" onChange={(e) => setPhone(e.target.value)} />
      <Button variant="primary" disabled={!changed || busy} onClick={() => void save({ signName: sign.trim() || null, tagline: tagline.trim(), phone: phone || null })}>Save</Button>
    </div>
  );
}

/** Photos: up to 4 (Dec 2026; 8 before), the first is the cover. Add several at once, remove, or move one to the front. */
function PhotosField({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const latest = useRef(value);
  latest.current = value;
  const add = async (files: FileList | null) => {
    if (!files?.length) return;
    setErr(null);
    const room = SHOP_MAX_PHOTOS - latest.current.length;
    const list = Array.from(files).slice(0, room);
    setBusy(list.length);
    for (const f of list) {
      const problem = checkFile("photo", f);
      if (problem) {
        setErr(problem);
        setBusy((n) => n - 1);
        continue;
      }
      try {
        const up = await UploadService.upload("photo", f);
        onChange([...latest.current, up.url].slice(0, SHOP_MAX_PHOTOS));
      } catch (e) {
        setErr(errorMessage(e));
      }
      setBusy((n) => n - 1);
    }
    if (input.current) input.current.value = "";
  };
  const move = (i: number, to: number) => {
    const next = [...value];
    const [x] = next.splice(i, 1);
    next.splice(to, 0, x);
    onChange(next);
  };
  return (
    <div>
      <p className="mb-1.5 text-sm font-medium">Photos <span className="text-ink-muted">({Math.min(value.length, SHOP_MAX_PHOTOS)}/{SHOP_MAX_PHOTOS}, the first is the cover)</span></p>
      {/* an older product with more: only the first 4 stay */}
      {value.length > SHOP_MAX_PHOTOS ? <p className="mb-2 text-[13px] text-danger">Products have up to {SHOP_MAX_PHOTOS} photos now. Only the first {SHOP_MAX_PHOTOS} are kept when you save: remove the ones you don&apos;t need.</p> : null}
      <div className="grid grid-cols-4 gap-2">
        {value.map((u, i) => (
          <div key={u} className="group relative aspect-square overflow-hidden rounded-[16px] bg-raised">
            <img src={img(u, 200)} alt="" className="size-full object-cover" />
            {i === 0 ? <span className="absolute left-1.5 top-1.5 rounded-full bg-accent px-2 text-[10px] font-extrabold text-accent-ink">Cover</span> : null}
            <div className="absolute inset-x-1 bottom-1 flex justify-between">
              {i > 0 ? <button type="button" aria-label="Move earlier" onClick={() => move(i, i - 1)} className="grid size-7 place-items-center rounded-full bg-black/60 text-white"><Icon name="chevron-left" size={14} /></button> : <span />}
              <button type="button" aria-label="Remove photo" onClick={() => onChange(value.filter((_, n) => n !== i))} className="grid size-7 place-items-center rounded-full bg-black/60 text-white"><Icon name="x" size={14} /></button>
            </div>
          </div>
        ))}
        {Array.from({ length: busy }, (_, i) => <div key={`b${i}`} className="aspect-square animate-pulse rounded-[16px] bg-raised" />)}
        {value.length + busy < SHOP_MAX_PHOTOS ? (
          <button type="button" onClick={() => input.current?.click()} className="grid aspect-square place-items-center rounded-[16px] border-2 border-dashed border-line text-ink-muted hover:bg-raised">
            <span className="flex flex-col items-center gap-1 text-[12px] font-bold"><Icon name="plus" size={18} /> Add</span>
          </button>
        ) : null}
      </div>
      <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => void add(e.target.files)} />
      {err ? <p className="mt-1.5 text-[13px] text-danger">{err}</p> : null}
    </div>
  );
}

/**
 * A digital item's files: what buyers download once they unlock it with Hype (kept private). Up to 5 files of 500 MB,
 * 2 GB for the whole shop. New ones upload when the item is saved; removing one deletes it at once.
 */
function DigitalFiles({ slug, itemId, files, setFiles, pending, setPending, link, setLink }: { slug: string; itemId: string | null; files: ShopFileDTO[]; setFiles: (f: ShopFileDTO[]) => void; pending: File[]; setPending: (f: File[]) => void; /** the private link buyers get (a course, a folder…) */ link: string; setLink: (v: string) => void }) {
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const room = SHOP_FILES_PER_ITEM - files.length - pending.length;
  const pick = (list: FileList | null) => {
    const picked = Array.from(list ?? []);
    const big = picked.find((f) => f.size > SHOP_FILE_BYTES);
    if (big) toast(`${big.name} is over 500 MB.`, "error");
    setPending([...pending, ...picked.filter((f) => f.size <= SHOP_FILE_BYTES && f.size > 0)].slice(0, SHOP_FILES_PER_ITEM - files.length));
    if (input.current) input.current.value = "";
  };
  const remove = async (f: ShopFileDTO) => {
    if (!itemId || !window.confirm(`Delete ${f.name}? People who unlocked the item can't download it any more.`)) return;
    try {
      const res = await CommunityService.removeShopFile(slug, itemId, f.key);
      setFiles(res.data.files ?? []);
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  };
  return (
    <div className="space-y-2 rounded-[16px] bg-raised p-4">
      <p className="text-[14px] font-bold">What buyers get</p>
      {/* a link (a course, a Drive folder, a private page…), or files, or both: private until they unlock it */}
      <input value={link} onChange={(e) => setLink(e.target.value)} maxLength={SHOP_LINK_URL_MAX} inputMode="url" placeholder="Paste a link (https://…)" aria-label="Link buyers get" className="h-11 w-full rounded-full border-[1.5px] border-transparent bg-surface px-4 text-[14px] focus:border-accent-text focus:outline-none" />
      <div className="flex items-center gap-3 text-[12px] font-bold text-ink-muted"><span className="h-px flex-1 bg-line" />or<span className="h-px flex-1 bg-line" /></div>
      <p className="text-[12px] text-ink-muted">A link, files, or both. Buyers only see them after they unlock it with Hype ({files.length + pending.length}/{SHOP_FILES_PER_ITEM} files, up to 500 MB each). Your community gets 90%, paid out through Payouts.</p>
      <ul className="space-y-1.5">
        {files.map((f) => (
          <li key={f.key} className="flex items-center gap-2 rounded-full bg-surface px-3 py-2 text-[13px]">
            <Icon name="download" size={14} /> <span className="min-w-0 flex-1 truncate">{f.name}</span> <span className="text-ink-muted">{fileSize(f.size)}</span>
            {itemId ? <button type="button" onClick={() => void downloadFile(slug, itemId, f.key, toast)} className="font-bold underline">Get</button> : null}
            <button type="button" aria-label={`Delete ${f.name}`} onClick={() => void remove(f)} className="grid size-6 place-items-center rounded-full bg-raised"><Icon name="x" size={12} /></button>
          </li>
        ))}
        {pending.map((f, i) => (
          <li key={`${f.name}${i}`} className="flex items-center gap-2 rounded-full bg-surface px-3 py-2 text-[13px]">
            <Icon name="plus" size={14} /> <span className="min-w-0 flex-1 truncate">{f.name}</span> <span className="text-ink-muted">{fileSize(f.size)} · uploads on save</span>
            <button type="button" aria-label={`Don't add ${f.name}`} onClick={() => setPending(pending.filter((_, n) => n !== i))} className="grid size-6 place-items-center rounded-full bg-raised"><Icon name="x" size={12} /></button>
          </li>
        ))}
      </ul>
      {room > 0 ? <Button size="sm" onClick={() => input.current?.click()}><Icon name="plus" size={14} /> Add files</Button> : null}
      <input ref={input} type="file" multiple hidden onChange={(e) => pick(e.target.files)} />
    </div>
  );
}

const STEPS = ["Photos", "Details", "Price"] as const;
const LAST = STEPS.length - 1;

/** Add or edit a product in 3 steps (Dec 2026): photos → details (and, for a digital one, what buyers get) → price and publish. */
export function ProductForm({ slug, item, onClose, onSaved }: { slug: string; item: ShopItemDTO | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  // the seller's currency (their country) and the naira rates, for the price and its "= N Hype"
  const { data: shop } = useApi(() => CommunityService.shop(slug), [slug], { key: `shop:${slug}` });
  // naira or dollars (an item in one of the removed older currencies is priced again in the seller's own)
  const currency = (item?.currency && isShopCurrency(item.currency) ? item.currency : null) ?? shop?.sellerCurrency ?? "NGN";
  const rate = shop?.rates?.[currency] ?? SHOP_CURRENCIES.find((c) => c.id === currency)?.naira ?? 1;
  const cur = SHOP_CURRENCIES.find((c) => c.id === currency) ?? SHOP_CURRENCIES[0];
  const [step, setStep] = useState(0);
  const [images, setImages] = useState<string[]>(item?.images ?? []);
  const [name, setName] = useState(item?.name ?? "");
  const [kind, setKind] = useState<"physical" | "digital">(item?.kind ?? "physical");
  const [category, setCategory] = useState(item?.category ?? "");
  // typing a new category instead of picking one
  const [newCategory, setNewCategory] = useState(false);
  const [description, setDescription] = useState(item?.description ?? "");
  // what the seller typed: a digital item in another currency keeps it apart (its price is naira)
  const [price, setPrice] = useState(item ? String(item.localPrice ?? item.price) : "");
  const [discount, setDiscount] = useState(item?.salePrice != null);
  const [mode, setMode] = useState<"price" | "pct">("price");
  const [sale, setSale] = useState(item?.salePrice != null ? String(item.localSale ?? item.salePrice) : "");
  const [pct, setPct] = useState(item?.salePrice != null && item.price ? String(discountPct(item.price, item.salePrice)) : "");
  const [ends, setEnds] = useState(item?.saleEndsAt ? item.saleEndsAt.slice(0, 10) : "");
  const [hidden, setHidden] = useState(item?.hidden ?? false);
  const [soldOut, setSoldOut] = useState(item?.soldOut ?? false);
  // how many are left (physical, Dec 2026): empty means not counted
  const [stock, setStock] = useState(item?.stock != null ? String(item.stock) : "");
  // Size, Colour… (physical, Dec 2026): optional, with extra prices, a photo per choice and stock per combination
  const [options, setOptions] = useState<ShopOptions | null>(item?.options ?? null);
  const filled = kind === "physical" ? filledOptions(options) : null;
  // where to get it, more about it: up to 3 buttons, each with the seller's own words on it
  // the private link buyers get once they unlock it
  const [unlockLink, setUnlockLink] = useState(item?.unlockUrl ?? "");
  const [busy, setBusy] = useState(false);
  // digital: files already on it, and new ones picked (uploaded after the item is saved)
  const [files, setFiles] = useState<ShopFileDTO[]>(item?.files ?? []);
  const [pending, setPending] = useState<File[]>([]);
  const [progress, setProgress] = useState<string | null>(null);
  // whole naira; dollars with cents
  const cents = cur.naira >= 100;
  const amount = (v: string) => (cents ? Math.round((Number(v) || 0) * 100) / 100 : Math.floor(Number(v) || 0));
  const p = amount(price);
  const salePrice = !discount ? null : mode === "price" ? amount(sale) : cents ? Math.round(p * (1 - Math.min(99, Math.max(1, Number(pct) || 0)) / 100) * 100) / 100 : Math.round(p * (1 - Math.min(99, Math.max(1, Number(pct) || 0)) / 100));
  // how buyers see it: a digital one in Hype (worked out from naira), a physical one in the seller's currency
  const preview = kind === "digital" ? { price: Math.ceil(p * rate), salePrice: salePrice == null ? null : Math.ceil(salePrice * rate), saleEndsAt: null, kind } : { price: p, salePrice, saleEndsAt: null, kind, currency };
  const priceTyping = (v: string) => (cents ? v.replace(/[^\d.]/g, "").replace(/(\..*)\./g, "$1").slice(0, 12) : v.replace(/[^\d]/g, "").slice(0, 9));
  // a digital product is unlocked in Klique only: it needs something to unlock (a file or a link)
  const nothingToUnlock = kind === "digital" && !pending.length && !files.length && !unlockLink.trim();
  // at least one photo (Dec 2026): an older item without one is asked for it here when it's edited
  const problem = step === 0 && !images.length ? "Add at least one photo." : step === 1 && name.trim().length < 2 ? "Give it a name." : step === 1 && nothingToUnlock ? "Add a file or a link buyers get when they unlock it." : step === 2 && discount && (salePrice == null || salePrice >= p) ? "The sale price has to be lower than the price." : null;
  const save = async () => {
    const input: ShopItemInput = {
      name: name.trim(),
      kind,
      category: category.trim(),
      description: description.trim(),
      price: p,
      salePrice,
      currency,
      saleEndsAt: discount && ends ? new Date(`${ends}T23:59:00`).toISOString() : null,
      images,
      hidden,
      soldOut,
      ...(kind === "physical" && !filled?.stock ? { stock: stock.trim() === "" ? null : Math.max(0, Math.min(100_000, Math.round(Number(stock) || 0))) } : {}),
      // counted per combination: the server adds them up into the product's count
      ...(kind === "physical" ? { options: filled } : {}),
      ...(kind === "digital" ? { unlockUrl: unlockLink.trim() || null } : {}),
    };
    setBusy(true);
    try {
      const saved = (item ? await CommunityService.updateShopItem(slug, item.id, input) : await CommunityService.addShopItem(slug, input)).data;
      // then its new files, one by one, straight to the private store
      if (kind === "digital") {
        for (const [n, f] of pending.entries()) {
          const sign = (await CommunityService.signShopFile(slug, saved.id, { name: f.name, type: f.type || "application/octet-stream", size: f.size })).data;
          await putFile(sign.uploadUrl, sign.headers, f, (x) => setProgress(`Uploading ${f.name} (${n + 1} of ${pending.length}) · ${Math.round(x * 100)}%`));
          await CommunityService.addShopFile(slug, saved.id, { key: sign.key, name: f.name, type: f.type || "application/octet-stream", size: f.size });
        }
        setProgress(null);
      }
      toast(item ? "Product saved" : hidden ? "Product saved (hidden)" : "Product published", "success");
      onSaved();
    } catch (err) {
      toast(errorMessage(err), "error");
      setBusy(false);
    }
  };
  // leaving with something filled in asks first
  const dirty = item
    ? name !== item.name || description !== (item.description ?? "") || images.join() !== item.images.join() || price !== String(item.localPrice ?? item.price) || kind !== item.kind || JSON.stringify(filled) !== JSON.stringify(item.options ?? null)
    : !!(name.trim() || description.trim() || images.length || price || pending.length || unlockLink.trim());
  const leave = () => {
    if (dirty && !busy && !window.confirm(item ? "Discard your changes?" : "Discard this product? What you've filled in will be lost.")) return;
    onClose();
  };
  // full screen (Dec 2026, the approved design): ✕, the step and a lime bar on top, Back / Next / Publish at the bottom
  return (
    <div role="dialog" aria-modal="true" aria-label={item ? "Edit product" : "Add a product"} className="fixed inset-0 z-[70] flex flex-col bg-canvas">
      <header className="shrink-0 border-b border-line">
        <div className="mx-auto flex h-14 w-full max-w-xl items-center gap-3 px-4">
          <button type="button" onClick={leave} aria-label="Close" className="grid size-10 place-items-center rounded-full bg-raised hover:bg-line"><Icon name="x" size={18} /></button>
          <h2 className="flex-1 text-[17px] font-extrabold">{item ? "Edit product" : "Add a product"}</h2>
          <span className="font-mono text-[12px] font-semibold text-ink-muted">{step + 1} of {STEPS.length}</span>
        </div>
        <div className="h-1 bg-raised"><div className="h-full bg-accent transition-all" style={{ width: `${((step + 1) / STEPS.length) * 100}%` }} /></div>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-xl space-y-5 px-4 py-5">
        <p className="text-[22px] font-extrabold">{STEPS[step]}</p>
        {step === 0 ? (
          <>
            {/* physical or digital, first: it changes what comes next */}
            <div role="radiogroup" aria-label="What are you selling" className="grid grid-cols-2 gap-2 rounded-full bg-raised p-1">
              {(["physical", "digital"] as const).map((k) => (
                <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k)} className={cx("h-10 rounded-full text-[14px] font-extrabold", kind === k ? "bg-ink text-canvas" : "text-ink-muted")}>{k === "physical" ? "Physical" : "Digital"}</button>
              ))}
            </div>
            <p className="text-[13px] text-ink-muted">{kind === "physical" ? "Something you hand over or deliver. Buyers message you to buy it." : "Files or a link: an ebook, presets, a course. Buyers unlock it with Hype and get it at once; there's no messaging or calling for these."}</p>
            <PhotosField value={images} onChange={setImages} />
          </>
        ) : null}
        {step === 1 ? (
          <div className="space-y-4">
            <TextField label="Name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Club jersey 2026" />
            {/* the shop's categories (Dec 2026): pick one, or make a new one here (it joins the list) */}
            {newCategory ? (
              <TextField label="New category" value={category} onChange={(e) => setCategory(e.target.value)} maxLength={SHOP_CATEGORY_MAX} placeholder="Jerseys" autoFocus hint="It's added to your shop's categories." />
            ) : (
              <SelectField
                label="Category"
                value={category}
                onChange={(e) => {
                  if (e.target.value === "\u0000new") {
                    setNewCategory(true);
                    setCategory("");
                  } else setCategory(e.target.value);
                }}
              >
                <option value="">None</option>
                {[...(shop?.categories ?? []), ...(category && !(shop?.categories ?? []).some((x) => x.toLowerCase() === category.trim().toLowerCase()) ? [category] : [])].map((x) => (
                  <option key={x} value={x}>
                    {x}
                  </option>
                ))}
                {(shop?.categories.length ?? 0) < SHOP_MAX_CATEGORIES && <option value={"\u0000new"}>+ New category…</option>}
              </SelectField>
            )}
            <TextArea label="Description (optional)" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={600} counter={600} placeholder={kind === "digital" ? "What's inside, who it's for…" : "Sizes, colours, how you deliver…"} />
            {kind === "digital" ? <DigitalFiles slug={slug} itemId={item?.id ?? null} files={files} setFiles={setFiles} pending={pending} setPending={setPending} link={unlockLink} setLink={setUnlockLink} /> : null}
          </div>
        ) : null}
        {step === 2 ? (
          <div className="space-y-4">
            <TextField label={`Price in ${cur.name.toLowerCase()} (${cur.symbol}, 0 for free)`} value={price} inputMode={cents ? "decimal" : "numeric"} onChange={(e) => setPrice(priceTyping(e.target.value))} placeholder={cents ? "15" : "15000"} />
            {/* a digital item is sold in Hype: what this comes to, as they type */}
            {kind === "digital" ? (
              <p className="-mt-2 inline-flex items-center gap-1.5 text-[14px] font-bold"><span aria-hidden className="inline-block size-3 rounded-full bg-accent" /> = {p ? hypeFromLocal(p, rate).toLocaleString("en-NG") : 0} Hype{currency !== "NGN" ? <span className="font-normal text-ink-muted"> · at ₦{rate.toLocaleString("en-NG")} per {cur.symbol}1</span> : null}</p>
            ) : null}
            <Switch checked={discount} onChange={setDiscount} label="Discount" hint="Shows the old price struck through and a −% badge. Members hear about it (at most once a day)." />
            {discount ? (
              <div className="space-y-3 rounded-[16px] bg-raised p-4">
                <div className="flex gap-2">
                  <Chip on={mode === "price"} onClick={() => setMode("price")}>Sale price</Chip>
                  <Chip on={mode === "pct"} onClick={() => setMode("pct")}>Percent off</Chip>
                </div>
                {mode === "price" ? (
                  <TextField label={`Sale price (${cur.symbol})`} value={sale} inputMode={cents ? "decimal" : "numeric"} onChange={(e) => setSale(priceTyping(e.target.value))} placeholder={cents ? "12" : "12000"} />
                ) : (
                  <TextField label="Percent off" value={pct} inputMode="numeric" onChange={(e) => setPct(e.target.value.replace(/[^\d]/g, "").slice(0, 2))} placeholder="20" />
                )}
                <TextField label="Ends on (optional)" type="date" value={ends} min={new Date().toISOString().slice(0, 10)} onChange={(e) => setEnds(e.target.value)} />
                {salePrice != null && p > 0 && salePrice < p ? <p className="text-[13px]">Buyers see <Price x={preview} /></p> : null}
              </div>
            ) : null}
            {kind === "physical" ? <div className="border-t border-line pt-4"><OptionsEditor value={options} onChange={setOptions} images={images} symbol={cur.symbol} cents={cents} /></div> : null}
          </div>
        ) : null}
        {step === LAST ? (
          <div className="space-y-4">
            <div className="flex gap-3 rounded-[16px] bg-raised p-3">
              <div className="size-20 shrink-0 overflow-hidden rounded-[14px] bg-surface">{images[0] ? <img src={img(images[0], 160)} alt="" className="size-full object-cover" /> : null}</div>
              <div className="min-w-0">
                <p className="truncate text-[15px] font-bold">{name || "No name yet"}</p>
                <Price x={preview} />
                <p className="text-[12px] text-ink-muted">{kind === "digital" ? "Digital" : "Physical"}{category ? ` · ${category}` : ""} · {images.length} {images.length === 1 ? "photo" : "photos"}{filled ? ` · ${filled.groups.map((g) => `${g.values.length} ${g.name.toLowerCase()}`).join(", ")}` : ""}</p>
              </div>
            </div>
            {progress ? <p className="text-[13px] text-ink-muted">{progress}</p> : null}
            <Switch checked={!hidden} onChange={(v) => setHidden(!v)} label="Show in the shop" hint={item ? "Off hides it from buyers." : "Members hear about new products (at most once a day)."} />
            {filled && options ? <ComboStock value={options} onChange={setOptions} /> : null}
            {kind === "physical" && !filled?.stock ? (
              <TextField label="How many you have (optional)" hint="Shows “3 left” when it's running low, and Sold out by itself at 0. Leave empty not to count." value={stock} inputMode="numeric" maxLength={6} onChange={(e) => setStock(e.target.value.replace(/[^\d]/g, ""))} placeholder="Not counted" />
            ) : null}
            <Switch checked={soldOut} onChange={setSoldOut} label="Sold out" hint="Buyers still see it, marked Sold out." />
          </div>
        ) : null}
        {problem ? <p className="text-[13px] text-danger">{problem}</p> : null}
      </div>
      </div>
      <footer className="shrink-0 border-t border-line">
        <div className="mx-auto flex w-full max-w-xl gap-2 px-4 py-3">
          {step > 0 ? <Button onClick={() => setStep(step - 1)}>Back</Button> : null}
          <div className="flex-1" />
          {item && step < LAST ? <Button variant="ghost" disabled={busy || name.trim().length < 2 || !images.length} onClick={() => void save()}>Save now</Button> : null}
          {step < LAST ? (
            <Button variant="primary" disabled={!!problem} onClick={() => setStep(step + 1)}>Next</Button>
          ) : (
            <Button variant="primary" disabled={busy || name.trim().length < 2 || !images.length || (discount && (salePrice == null || salePrice >= p))} onClick={() => void save()}>{item ? "Save product" : hidden ? "Save" : "Publish"}</Button>
          )}
        </div>
      </footer>
    </div>
  );
}

/**
 * Not enough Hype (Dec 2026): the website's top-up packs (Paystack), the smallest one that covers what's missing picked
 * already, plus "just what I need". Paying goes to Paystack and comes back here; nothing is spent by itself after.
 */
export function HypeTopUp({ need, what, onClose }: { need: number; what?: string; onClose: () => void }) {
  const money = useMoney();
  const toast = useToast();
  const { data: w } = useApi(() => HypeService.wallet(), [], { key: "hype-wallet" });
  const [busy, setBusy] = useState<number | null>(null);
  // the payment companies switched on now (Dec 2026: it always said Paystack, which may not be the one used)
  const payNames = usePayNames();
  const exact = w ? Math.max(w.customMin, Math.ceil(need) * w.hypeNaira) : 0;
  const packs = w ? [...w.webPacks.filter((p) => p.hype >= need).slice(0, 4), ...(w.webPacks.some((p) => p.hype === need) ? [] : [{ naira: exact, hype: Math.floor(exact / w.hypeNaira) }])].sort((a, b) => a.naira - b.naira) : [];
  const best = packs.find((p) => p.hype >= need) ?? null;
  const pay = async (naira: number) => {
    setBusy(naira);
    try {
      const r = await HypeService.topup(naira, undefined, window.location.pathname + window.location.search);
      window.location.assign(r.data.authorizationUrl);
    } catch (e) {
      toast(errorMessage(e), "error");
      setBusy(null);
    }
  };
  return (
    <Modal open onClose={onClose} title="Not enough Hype" size="sm">
      <div className="space-y-4">
        <div className="flex flex-col items-center gap-1 text-center">
          <HypeCoin size={40} />
          <p className="text-[15px] font-bold">You need {need.toLocaleString("en-NG")} more Hype{what ? ` ${what}` : ""}.</p>
          {w ? <p className="text-[13px] text-ink-muted">You have {w.balance.toLocaleString("en-NG")} Hype</p> : null}
        </div>
        {!w ? <RowSkeleton rows={2} /> : !w.canBuyWeb ? <p className="text-center text-[14px] text-ink-muted">Buying Hype on the website isn&apos;t on right now.</p> : (
          <ul className="space-y-2">
            {packs.map((p) => (
              <li key={p.naira}>
                <button type="button" disabled={busy !== null} onClick={() => void pay(p.naira)} className={cx("flex h-12 w-full items-center gap-3 rounded-full px-4 text-left", p === best ? "bg-accent text-accent-ink" : "bg-raised hover:bg-line")}>
                  <span className="flex-1 text-[15px] font-extrabold">{p.hype.toLocaleString("en-NG")} Hype</span>
                  <span className="text-[13px] font-bold">{busy === p.naira ? "Opening…" : money.hype(p.hype, p.naira)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="text-center text-[12px] text-ink-muted">Paid with {payNames}. Hype can&apos;t be refunded or swapped for cash.</p>
      </div>
    </Modal>
  );
}

/* --------------------------- the buyers' side --------------------------- */

/** The buyers' page: search, price range, sort; items two or three across; an item opens with its photos. */
/**
 * Before a product's name (Dec 2026): a small pin when it's pinned to the top (no word; the shop's staff also see a
 * faded one while it's paused, sold out or hidden), and "New" for a week after it's added, in the card's own ink.
 */
function NameMarks({ x, pins, staff }: { x: ShopItemDTO; pins: string[]; staff: boolean }) {
  const pinned = pins.includes(x.id);
  const live = pinned && pinLive(x);
  return (
    <>
      {pinned && (live || staff) ? (
        <span role="img" aria-label={live ? "Pinned" : "Pin paused"} className={cx("mr-1 inline-flex align-[-2px]", !live && "opacity-45")}>
          <Icon name="pushpin" size={14} />
        </span>
      ) : null}
      {isNewItem(x) ? <span className="mr-1.5 inline-block rounded-[6px] bg-[var(--ci,var(--ink))] px-1.5 py-1 align-[1px] text-[12px] leading-none font-extrabold text-[var(--cb,var(--canvas))]">New</span> : null}
    </>
  );
}

export function ShopPage({ slug, embedded, full, knownLook, knownRev, knownName, outsider, onJoined }: { slug: string; /** the community's copy of the look's version: a newer one than the saved shop's wins (Dec 2026) */ knownRev?: number; /** its own full-screen page (Dec 2026): the look across the whole window, the back button in the stuck bar (the page's top bar has its own) */ full?: boolean; /** inside the community's workspace: its panel (and the ☰ on phones) does the going back, so no back button */ embedded?: boolean; /** the shop's look and name, known from the community page (its loading skeleton) */ knownLook?: LookOn | null; knownName?: string; /** the shop before joining: someone who isn't a member of this public community sees the first four, then Join */ outsider?: CommunityDTO | null; onJoined?: (next: CommunityDTO) => void }) {
  useLookDesigns();
  const { user } = useAuth();
  const toast = useToast();
  const router = useRouter();
  const sp = useSearchParams();
  // the clock, for the sale banner (starts later)
  const now = useNow();
  // the shop before joining (Dec 2026): the count and the first four; once they join, the whole shop opens in place
  // (the preview stays up until it arrives, so nothing flashes and the page keeps its scroll)
  const pv = useApi(outsider ? () => CommunityService.shopPreview(slug) : null, [slug, !!outsider], { key: `shop-preview:${slug}` });
  const fullShop = useApi(outsider ? null : () => CommunityService.shop(slug), [slug, !!outsider], { key: `shop:${slug}` });
  const lastPreview = useRef<ShopPreviewDTO | null>(null);
  if (pv.data) lastPreview.current = pv.data;
  const preview = outsider ? pv.data : !fullShop.data && !fullShop.error ? lastPreview.current : null;
  const data = preview ? previewShop(preview) : fullShop.data;
  // a shop look changed (Dec 2026): members' open shops load it again at once
  useRealtimeEvent(() => void fullShop.reload(), { filter: (e) => e.type === "community" && e.slug === slug, debounceMs: 300 });
  const { loading, error, reload } = outsider ? pv : fullShop;
  const [adding, setAdding] = useState(false);
  const [editingItem, setEditingItem] = useState<ShopItemDTO | null>(null);
  const [reportingItem, setReportingItem] = useState<ShopItemDTO | null>(null);
  const [openId, setOpenId] = useState<string | null>(sp.get("item"));
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<ShopSort>("new");
  const [kind, setKind] = useState<"all" | "physical" | "digital">("all");
  const [min, setMin] = useState("");
  const [max, setMax] = useState("");
  const [filters, setFilters] = useState(false);
  // Esc closes Filter (a panel over the products now, on every screen size)
  useEffect(() => {
    if (!filters) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setFilters(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [filters]);
  // one category's products (Dec 2026: picked in Filter)
  const [cat, setCat] = useState<string | null>(null);
  // pinned products first, only in the default order (Newest, no search or filter)
  const plainOrder = sort === "new" && !q && !min && !max && !cat && kind === "all";
  const found = useMemo(() => (data ? withPins(searchShop(data.items, { text: q, sort, kind, category: cat, min: min ? Number(min) : null, max: max ? Number(max) : null, rates: data.rates }), data.pins, plainOrder) : []), [data, q, sort, kind, cat, min, max, plainOrder]);
  const rootRef = useRef<HTMLDivElement>(null);
  const heroRef = useRef<HTMLDivElement>(null);
  const chipsRef = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const roomRef = useRef<HTMLDivElement>(null);
  const barApi = useRef<ShopBarApi | null>(null);
  // the owner's ⋯ → Shop name (the sign's live preview while typing), and a fifth pin asking which to replace
  const [naming, setNaming] = useState<string | null>(null);
  const [savingName, setSavingName] = useState(false);
  const [replacing, setReplacing] = useState<ShopItemDTO | null>(null);
  // 20 at a time (photos are heavy): "See more" under the grid adds the next 20 (Jonah: a button, nothing loading by
  // itself); from the top again when the search changes
  const [n, setN] = useState(20);
  useEffect(() => setN(20), [q, sort, kind, cat, min, max]);
  // a new sort, search or filter with the bar showing: back to where it appears, not the top (before the next paint)
  useLayoutEffect(() => barApi.current?.hold(), [q, sort, kind, cat, min, max]);
  const shown = found.slice(0, n);
  const moreLeft = found.length > n;
  // loading: the shop's own shape (header, search, chips, cards), not list rows
  // a shop with a look (known from the community page): its own skeleton, never the plain shop first
  // Buy: one chat opening at a time (above the early returns: a hook)
  const opening = useRef(false);
  if (loading && !data) return knownLook && hasLook(knownLook) ? <LookShopSkeleton look={knownLook} name={knownName ?? ""} /> : <ShopSkeleton />;
  if (error || !data) return <div className="p-4"><ErrorState message={error} onRetry={reload} /></div>;
  // never a moment of an older look: while the saved shop is behind the community's copy, it wears the newer look
  const shop: ShopDTO = knownRev && knownRev > (data.lookRev ?? 0) && knownLook ? { ...data, look: knownLook as ShopDTO["look"], lookRev: knownRev } : data;
  const open = shop.items.find((x) => x.id === openId) ?? null;
  const hasDigital = shop.items.some((x) => x.kind === "digital");
  // the categories with something buyers can see in them
  const cats = shop.categories.filter((name) => shop.items.some((x) => !x.hidden && (x.category ?? "").trim().toLowerCase() === name.toLowerCase()));
  const messageSeller = async (id: string, choice?: string[] | null) => {
    // a second click while the chat is still opening: once
    if (opening.current) return;
    opening.current = true;
    void CommunityService.countShopItem(slug, id, "tap").catch(() => {});
    try {
      // Buy (Dec 2026, Jonah): the shop's chat opens with "I'm interested in …" written in the box and the product
      // attached, sent only when they send it (nothing goes by a click alone)
      const res = await ShopInboxService.message(slug);
      const item = shop.items.find((y) => y.id === id);
      const words = `Hi, I'm interested in “${item?.name ?? "this"}”${choice?.length ? ` (${choice.join(", ")})` : ""}`;
      router.push(`/messages/${res.data.conversationId}?${new URLSearchParams({ buyItem: id, buyName: item?.name ?? "This product", buyText: words })}`);
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setTimeout(() => (opening.current = false), 600);
    }
  };
  // its shop look (Dec 2026): the page's colours, the cards and tags, and the front
  const look = shop.look ?? null;
  const dressed = hasLook(look);
  const dressedCards = !!(look?.cards || look?.tags);
  const show = (x: ShopItemDTO) => {
    setOpenId(x.id);
    void CommunityService.countShopItem(slug, x.id, "view").catch(() => {});
  };
  const filtered = !!(q || min || max || cat || kind !== "all" || sort !== "new");
  // what the Filter pop-up has on (its button shows a dot)
  const filterOn = !!(min || max || cat || kind !== "all");
  // a card's ⋯: Share and Report for buyers; Edit, Sold out, Hide and Delete for the shop's owner and staff
  const patchItem = async (x: ShopItemDTO, patch: Partial<ShopItemInput>, done: string) => {
    try {
      await CommunityService.updateShopItem(slug, x.id, patch);
      toast(done, "success");
      void reload();
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  };
  const removeItem = async (x: ShopItemDTO) => {
    if (!window.confirm(removeAsk(x))) return;
    try {
      await CommunityService.removeShopItem(slug, x.id);
      toast("Removed", "success");
      void reload();
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  };
  const share = async (x: ShopItemDTO) => {
    const url = `${window.location.origin}${shopHref(slug, x.id)}`;
    try {
      if (navigator.share) await navigator.share({ title: x.name, url });
      else {
        await navigator.clipboard.writeText(url);
        toast("Link copied", "success");
      }
    } catch {
      // closed the share sheet: nothing to do
    }
  };
  const pins = shop.pins ?? [];
  const pin = async (x: ShopItemDTO, action: "pin" | "unpin" | "earlier" | "later", replace?: string) => {
    try {
      await CommunityService.pinShopItem(slug, x.id, action, replace);
      toast(action === "pin" ? "Pinned to top" : action === "unpin" ? "Unpinned" : "Moved", "success");
      setReplacing(null);
      void reload();
    } catch (e) {
      // a fifth: pick the one it takes the place of
      if ((e as { code?: string })?.code === "pins_full") setReplacing(x);
      else toast(errorMessage(e), "error");
      if ((e as { code?: string })?.code === "pins_changed") void reload();
    }
  };
  const pinMenu = (x: ShopItemDTO): OverflowItem[] => {
    const i = pins.indexOf(x.id);
    if (i < 0) return [{ label: `Pin to top (${pins.length} of ${SHOP_MAX_PINS})`, icon: "pushpin", onSelect: () => (pins.length >= SHOP_MAX_PINS ? setReplacing(x) : void pin(x, "pin")) }];
    return [
      { label: "Unpin", icon: "pushpin", onSelect: () => void pin(x, "unpin") },
      ...(i > 0 ? [{ label: "Move earlier", icon: "chevron-up" as const, onSelect: () => void pin(x, "earlier") }] : []),
      ...(i < pins.length - 1 ? [{ label: "Move later", icon: "chevron-down" as const, onSelect: () => void pin(x, "later") }] : []),
    ];
  };
  const cardMenu = (x: ShopItemDTO): OverflowItem[] => [
    { label: "Share", icon: "share", onSelect: () => void share(x) },
    ...(shop.canManage
      ? [
          ...pinMenu(x),
          { label: "Edit product", icon: "edit" as const, onSelect: () => setEditingItem(x) },
          // counted stock: one sold takes one off (at 0 it's sold out by itself)
          ...(typeof x.stock === "number" && x.stock > 0 ? [{ label: `Sold one (${x.stock} left)`, icon: "check" as const, onSelect: () => void patchItem(x, { stock: x.stock! - 1 }, x.stock === 1 ? "That was the last one: sold out" : `${x.stock! - 1} left`) }] : []),
          { label: x.soldOut ? "Back in stock" : "Mark sold out", icon: "bag" as const, onSelect: () => void patchItem(x, { soldOut: !x.soldOut }, x.soldOut ? "Back in stock" : "Marked sold out") },
          { label: x.hidden ? "Show in the shop" : "Hide from the shop", icon: "eye" as const, onSelect: () => void patchItem(x, { hidden: !x.hidden }, x.hidden ? "Showing in the shop" : "Hidden from buyers") },
          { label: "Delete", icon: "trash" as const, danger: true, onSelect: () => void removeItem(x) },
        ]
      : user
        ? [{ label: "Report", icon: "flag" as const, danger: true, onSelect: () => setReportingItem(x) }]
        : []),
  ];
  const filterCount = (min || max ? 1 : 0) + (cat ? 1 : 0) + (kind !== "all" ? 1 : 0);
  const shareShop = async () => {
    const url = `${window.location.origin}${shopHref(slug)}`;
    try {
      if (navigator.share) await navigator.share({ title: shop.signName || shop.community.name, url });
      else {
        await navigator.clipboard.writeText(url);
        toast("Link copied", "success");
      }
    } catch {
      // closed the share sheet
    }
  };
  const menu: MenuEntry[] = [
    // using the shop: its staff's one way in to running it (products, sales, reports and settings are tabs there)
    ...(shop.canManage ? [{ label: "Manage shop", icon: "cog" as const, onSelect: () => router.push(`/communities/${slug}?settings=shop&from=shop`) }, { label: "Shop messages", icon: "message" as const, onSelect: () => router.push(`/messages/shop/${slug}`) }] : []),
    // buyers message the shop itself (Dec 2026), not its owner
    ...(shop.canMessage ? [{ label: "Message the shop", icon: "message" as const, onSelect: () => void ShopInboxService.message(slug).then((r) => router.push(`/messages/${r.data.conversationId}`), (e) => toast(errorMessage(e), "error")) }] : []),
    { label: "Share the shop", icon: "share" as const, onSelect: () => void shareShop() },
  ];
  const saveName = async () => {
    if (naming === null) return;
    setSavingName(true);
    try {
      await CommunityService.updateShop(slug, { signName: naming.trim() || null });
      setNaming(null);
      toast("Saved", "success");
      void reload();
    } catch (e) {
      toast(errorMessage(e), "error");
    }
    setSavingName(false);
  };
  const productCount = preview ? preview.total : shop.items.filter((i) => !i.hidden).length;
  // a community that needs points to join (Lite and Pro, and the Klique Team, don't): the panel says so, not "free"
  const needPoints = outsider && !user?.isAdmin && !user?.badge && (outsider.minPointsJoin ?? 0) > (user?.points ?? 0) ? outsider.minPointsJoin : 0;
  // the plain shop's facts under its name: only the ones there are
  const facts = [shop.rating?.count ? `★ ${shop.rating.avg.toFixed(1)} (${compactCount(shop.rating.count)})` : null, productCount ? `${productCount} ${productCount === 1 ? "product" : "products"}` : null].filter(Boolean).join(" · ");
  // back (on its own page) and ⋯ (not before joining): on the sign's corners, and the same in the bar
  const backNode = embedded ? null : preview || full ? <button type="button" onClick={() => goBack(router, `/communities/${slug}`)} className={roundTop} aria-label="Back"><Icon name="chevron-left" size={20} /></button> : <Link href={`/communities/${slug}`} className={roundTop} aria-label="Back"><Icon name="chevron-left" size={20} /></Link>;
  const menuNode = preview ? null : <Dropdown items={menu} align="right" width={208} label="Shop menu" trigger={({ props }) => <button {...props} type="button" aria-label="Shop menu" className={roundTop}><Icon name="more" size={18} /></button>} />;
  const corners = (
    <>
      {backNode && !full ? <div className="absolute top-[14px] left-3 z-10 lg:left-6">{backNode}</div> : null}
      {menuNode ? <div className="absolute top-[14px] right-3 z-10 lg:right-6">{menuNode}</div> : null}
    </>
  );
  const chipButtons = SHOP_SORTS.map((s) => (
    <button key={s.id} type="button" aria-pressed={sort === s.id} onClick={() => setSort(s.id)} className={cx("h-10 shrink-0 rounded-full border-[1.5px] px-[15px] text-[14px] font-semibold", sort === s.id ? "border-[var(--ti)] bg-[var(--ti)] text-[var(--tb)]" : "border-[var(--ln)] bg-[var(--fill)] text-[var(--ti)]")}>{s.label}</button>
  ));
  const metaLine = [shop.rating?.count ? `★ ${shop.rating.avg.toFixed(1)} (${compactCount(shop.rating.count)})` : null, `${productCount} ${productCount === 1 ? "product" : "products"}`, shop.tagline || null].filter(Boolean).join(" · ");
  const page = (
    <div ref={rootRef} className={cx("relative mx-auto flex w-full flex-col min-h-full [overflow-anchor:none]", full ? "max-w-[1280px]" : "max-w-6xl", dressed && lookClasses(look))} style={{ ...(dressed ? lookStyle(look) : {}), ...(full && dressed ? { background: "transparent", backgroundImage: "none" } : {}), ...topVars(look?.back) }}>
      {/* the ready-made bar (ShopTop): it appears only once the page's own search row and chips reach its places */}
      {preview ? null : (
        <ShopBar
          rootRef={rootRef}
          rowRef={rowRef}
          chipsRef={chipsRef}
          roomRef={roomRef}
          api={barApi}
          owner={shop.canManage}
          blocked={!!open || adding || !!editingItem || naming !== null || !!replacing || filters}
          left={backNode}
          right={menuNode}
          q={q}
          setQ={setQ}
          placeholder={`Search ${shop.signName || "the shop"}`}
          filter={{ onClick: () => setFilters((f) => !f), count: filterCount, open: filters }}
          chips={chipButtons}
          layoutKey={`${shop.items.length}:${n}:${look?.front ?? ""}:${productCount}`}
          bleed={full}
        />
      )}
      {/* the sign: a look's front (its scene with the shop's name), or the plain shop's picture, name and facts; back
          and ⋯ on its corners, scrolling away with it */}
      {look?.front ? (
        <div ref={heroRef} className="relative overflow-hidden">
          <LookFront k={look.front} name={shop.signName || shop.name} height={176} />
          {corners}
        </div>
      ) : (
        <div ref={heroRef} className="relative grid h-[176px] content-center justify-items-center gap-1 px-16 text-center" style={{ background: "color-mix(in srgb, var(--ink) 6%, var(--canvas))" }}>
          <span className="grid size-[52px] shrink-0 place-items-center overflow-hidden rounded-full bg-accent text-accent-ink">
            {shop.community.coverImage ? <img src={img(shop.community.coverImage, 120)} alt="" className="size-full object-cover" /> : <Icon name="bag" size={22} />}
          </span>
          <h1 className={cx("mt-1 max-w-full truncate font-bold leading-tight", (shop.signName || shop.name).length > 22 ? "text-[17px]" : "text-[20px]")}>{shop.signName || shop.name}</h1>
          {facts ? <p className="max-w-full truncate text-[13px] text-ink-muted">{facts}</p> : null}
          {corners}
        </div>
      )}
      {look?.front && metaLine ? <p className="truncate px-4 pt-2 text-[13px] text-ink-muted lg:px-6">{metaLine}</p> : null}
      {/* a sale on everything (Dec 2026) */}
      {shop.sale && (!shop.sale.startsAt || +new Date(shop.sale.startsAt) <= +(now ?? 0)) ? <p className="mx-4 mt-2 rounded-full bg-accent px-3.5 py-1.5 text-[13px] font-bold text-accent-ink lg:mx-6">{shop.sale.name ? `${shop.sale.name}: ` : ""}{shop.sale.percent}% off {shop.sale.scope === "category" ? shop.sale.category : shop.sale.scope === "items" ? "picked products" : "everything"} until {new Date(shop.sale.endsAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</p> : null}
      {/* delivery and pickup, so buyers don't have to ask */}
      {deliveryLines(shop.delivery).length ? <p className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-4 pt-1.5 text-[13px] text-ink-muted lg:px-6"><Icon name="bag" size={13} />{deliveryLines(shop.delivery).map((l) => <span key={l}>{l}</span>)}</p> : null}
      {preview ? (
        <div aria-hidden className="h-3" />
      ) : (
        <>
          {/* the page's search row: a lookalike (tapping it opens the bar's real box) and Filter with its word */}
          <div ref={rowRef} className="flex gap-2 px-3 pt-3 lg:px-6">
            <button type="button" onClick={() => barApi.current?.open()} className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-full border-[1.5px] border-[var(--ln)] bg-[var(--fill)] px-3.5 text-left text-[15px] text-[var(--ti)]">
              <Icon name="search" size={18} className="shrink-0 opacity-80" />
              <span className={cx("truncate", !q && "opacity-70")}>{q || `Search ${shop.signName || "the shop"}`}</span>
            </button>
            <FilterButton word filter={{ onClick: () => setFilters((f) => !f), count: filterCount, open: filters }} />
          </div>
          {/* the sort chips (the bar has the same ones, in the same places) */}
          <div ref={chipsRef} className="flex gap-2 overflow-x-auto px-3 py-[10px] text-[var(--ti)] [scrollbar-width:none] lg:px-6">{chipButtons}</div>
        </>
      )}
      {/* searching or filtering: room to keep the chips stuck, however few products are left */}
      <div className={cx("flex flex-1 flex-col gap-4 px-4 pb-24 lg:px-6", (q || min || max || cat || kind !== "all") && "min-h-[100dvh]")}>
      {!shop.on ? <p className="rounded-[20px] bg-surface p-3 text-[14px] text-ink-muted">The shop is closed. Only you and the admins can see it.</p> : null}
      {/* a category picked in Filter: its name, ✕ to clear it */}
      {cat ? (
        <button type="button" onClick={() => setCat(null)} aria-label={`Showing ${cat}. Clear`} className="inline-flex h-8 items-center gap-1.5 self-start rounded-full bg-ink px-3 text-[13px] font-bold text-canvas">
          {cat} <Icon name="x" size={13} />
        </button>
      ) : null}
      {filters && dressed ? (
        // Filter in the look (Dec 2026, the approved sheet): its top and bottom on the backdrop, the choices on the
        // cards' paper (chosen chips turn over), Show on the look's own button with the live count. A sheet from the
        // bottom at phone width; on wider screens a panel from the right, over the products (the full-screen design)
        <>
          <button type="button" aria-label="Close" onClick={() => setFilters(false)} className="fixed inset-0 z-[120] bg-black/40 sm:bg-black/25" />
          <div role="dialog" aria-label="Filter" className="fixed inset-x-0 bottom-0 z-[121] flex max-h-[85dvh] flex-col overflow-hidden rounded-t-[24px] shadow-[0_-8px_30px_rgba(0,0,0,.25)] sm:inset-y-0 sm:left-auto sm:max-h-none sm:w-[380px] sm:rounded-tr-none sm:rounded-l-[24px] sm:shadow-[-10px_0_40px_rgba(0,0,0,.22)]" style={{ ...lookStyle(look), backgroundImage: "none" }}>
            <div className="flex shrink-0 items-center px-4 pt-3 pb-2">
              <b className="flex-1 text-[16px]">Filter</b>
              <button type="button" onClick={() => setFilters(false)} aria-label="Close" className="grid size-9 place-items-center rounded-full bg-raised"><Icon name="x" size={16} /></button>
            </div>
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4" style={CARD_VARS}>
              <div className="space-y-2">
                <p className="text-[13px] font-bold">Sort</p>
                <div className="flex flex-wrap gap-2">{SHOP_SORTS.map((s) => <Chip key={s.id} on={sort === s.id} onClick={() => setSort(s.id)}>{s.label}</Chip>)}</div>
              </div>
              <div className="space-y-2">
                <p className="text-[13px] font-bold">Price (₦)</p>
                <div className="flex items-center gap-2">
                  <input value={min} inputMode="numeric" maxLength={12} onChange={(e) => setMin(e.target.value.replace(/[^\d]/g, ""))} placeholder="Min" className="h-10 w-full rounded-full bg-raised px-4 text-[14px] text-ink outline-none placeholder:text-ink-muted" />
                  <span className="text-ink-muted">–</span>
                  <input value={max} inputMode="numeric" maxLength={12} onChange={(e) => setMax(e.target.value.replace(/[^\d]/g, ""))} placeholder="Max" className="h-10 w-full rounded-full bg-raised px-4 text-[14px] text-ink outline-none placeholder:text-ink-muted" />
                </div>
              </div>
              {cats.length ? (
                <div className="space-y-2">
                  <p className="text-[13px] font-bold">Category</p>
                  <div className="flex flex-wrap gap-2">
                    <Chip on={!cat} onClick={() => setCat(null)}>All</Chip>
                    {cats.map((name) => <Chip key={name} on={!!cat && cat.toLowerCase() === name.toLowerCase()} onClick={() => setCat(name)}>{name}</Chip>)}
                  </div>
                </div>
              ) : null}
              {hasDigital ? (
                <div className="space-y-2">
                  <p className="text-[13px] font-bold">Kind</p>
                  <div className="flex gap-2">
                    <Chip on={kind === "all"} onClick={() => setKind("all")}>All</Chip>
                    <Chip on={kind === "physical"} onClick={() => setKind("physical")}>Physical</Chip>
                    <Chip on={kind === "digital"} onClick={() => setKind("digital")}>Digital</Chip>
                  </div>
                </div>
              ) : null}
            </div>
            <div className="flex shrink-0 items-center gap-3 px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom))]">
              <button type="button" disabled={!filterOn && sort === "new"} onClick={() => (setMin(""), setMax(""), setKind("all"), setCat(null), setSort("new"))} className="h-11 rounded-full bg-raised px-5 text-[15px] font-bold disabled:opacity-45">Clear</button>
              <button type="button" onClick={() => setFilters(false)} className="flex flex-1 justify-center">
                {look?.btn ? <LookButton k={look.btn} className="w-full">{`Show ${found.length} ${found.length === 1 ? "item" : "items"}`}</LookButton> : <span className="inline-flex h-11 w-full items-center justify-center rounded-full bg-accent text-[15px] font-bold text-accent-ink">{`Show ${found.length} ${found.length === 1 ? "item" : "items"}`}</span>}
              </button>
            </div>
          </div>
        </>
      ) : filters ? (
        // the plain shop's Filter: the same sheet (phones) or panel from the right (wider screens), in the site's colours
        <>
        <button type="button" aria-label="Close" onClick={() => setFilters(false)} className="fixed inset-0 z-[120] bg-black/40 sm:bg-black/25" />
        <div role="dialog" aria-label="Filter" className="fixed inset-x-0 bottom-0 z-[121] flex max-h-[85dvh] flex-col overflow-hidden rounded-t-[24px] shadow-[0_-8px_30px_rgba(0,0,0,.25)] sm:inset-y-0 sm:left-auto sm:max-h-none sm:w-[380px] sm:rounded-tr-none sm:rounded-l-[24px] sm:shadow-[-10px_0_40px_rgba(0,0,0,.22)] bg-canvas text-ink">
          <div className="flex shrink-0 items-center px-4 pt-3 pb-2">
            <b className="flex-1 text-[16px]">Filter</b>
            <button type="button" onClick={() => setFilters(false)} aria-label="Close" className="grid size-9 place-items-center rounded-full bg-raised"><Icon name="x" size={16} /></button>
          </div>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
          <p className="text-[13px] font-bold">Price (₦)</p>
          <div className="flex items-center gap-2">
            <input value={min} inputMode="numeric" onChange={(e) => setMin(e.target.value.replace(/[^\d]/g, ""))} placeholder="Min" className="h-10 w-full rounded-full bg-raised px-4 text-[14px] outline-none" />
            <span className="text-ink-muted">–</span>
            <input value={max} inputMode="numeric" onChange={(e) => setMax(e.target.value.replace(/[^\d]/g, ""))} placeholder="Max" className="h-10 w-full rounded-full bg-raised px-4 text-[14px] outline-none" />
          </div>
          {cats.length ? (
            <>
              <p className="text-[13px] font-bold">Category</p>
              <div className="flex flex-wrap gap-2">
                <Chip on={!cat} onClick={() => setCat(null)}>All</Chip>
                {cats.map((name) => (
                  <Chip key={name} on={!!cat && cat.toLowerCase() === name.toLowerCase()} onClick={() => setCat(name)}>{name}</Chip>
                ))}
              </div>
            </>
          ) : null}
          {hasDigital ? (
            <div className="flex gap-2">
              <Chip on={kind === "all"} onClick={() => setKind("all")}>All</Chip>
              <Chip on={kind === "physical"} onClick={() => setKind("physical")}>Physical</Chip>
              <Chip on={kind === "digital"} onClick={() => setKind("digital")}>Digital</Chip>
            </div>
          ) : null}
          {filtered ? <button type="button" onClick={() => (setQ(""), setMin(""), setMax(""), setKind("all"), setCat(null), setSort("new"))} className="text-[13px] font-bold underline">Clear all</button> : null}
        </div>
          <div className="flex shrink-0 px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom))]">
            <button type="button" onClick={() => setFilters(false)} className="inline-flex h-11 w-full items-center justify-center rounded-full bg-accent text-[15px] font-bold text-accent-ink">{`Show ${found.length} ${found.length === 1 ? "item" : "items"}`}</button>
          </div>
        </div>
        </>
      ) : null}
      {shown.length === 0 ? (
        <EmptyState icon="bag" title={shop.items.length ? "Nothing matches" : "Nothing here yet"}>{shop.items.length ? "Try another search or price." : preview ? "Join to hear when the first products arrive." : "Check back soon."}</EmptyState>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {shown.map((x) => (
            <li key={x.id} className="relative">
              {/* its ⋯ (bottom right of the panel): the product's options, without opening it (members) */}
              {preview ? null : (
                <div className="absolute right-1.5 bottom-1.5 z-10">
                  <OverflowMenu label={`${x.name} options`} compact items={cardMenu(x)} />
                </div>
              )}
              {/* Etsy's card (the approved design): a tall rounded photo, then the name, stars and price under it */}
              {/* the photo, then a soft panel under it with the name, stars · category and the price (Dec 2026 design) */}
              {dressedCards ? (
                // a look's card and price tag (shop-looks.css): the photo keeps its shape; the sale, sold-out and Digital
                // marks move off the photo's corners, so the tag never covers them
                <button type="button" onClick={() => (preview ? router.push(shopHref(slug, x.id)) : show(x))} className="lk-card block w-full text-left">
                  <div className="lk-ph relative aspect-[4/5] overflow-hidden bg-raised">
                    {x.imageUrl ? <ShopImg src={img(x.imageUrl, 500)} className={cx("size-full object-cover", x.soldOut && "lk-out-ph")} /> : null}
                    {x.soldOut ? <SoldOutMark k={look?.tags} /> : null}
                    {x.images.length > 1 ? <span className="absolute bottom-2 right-2 rounded-full bg-black/60 px-2 text-[11px] font-bold text-white">1/{x.images.length}</span> : null}
                    <SaleBadge x={x} tags={look?.tags} />
                  </div>
                  {look?.tags ? <span className="lk-tagbox"><span className={cx("lk-tag", x.soldOut && "lk-out-tag")}>{x.kind === "digital" ? (priceNow(x) ? `${Math.ceil(priceNow(x) / 10).toLocaleString("en-NG")} Hype` : "Free") : money(priceNow(x), x.currency)}</span></span> : null}
                  <div className={cx("lk-ti pr-9", x.soldOut && "lk-out-ti")}>
                    <span className="block truncate"><NameMarks x={x} pins={pins} staff={shop.canManage} />{x.name}</span>
                    {/* always one detail line (even empty), so every card in a row is the same height */}
                    <small className="truncate">
                      {[lowStock(x), x.rating?.count ? `★ ${x.rating.avg.toFixed(1)}` : null, x.kind === "digital" ? "Digital" : null, x.category || null].filter(Boolean).join(" · ") || "\u00a0"}
                    </small>
                    {/* the price here too when the tag isn't drawn (the price now; the old one is on the product page) */}
                    {!look?.tags ? <Price x={x} card /> : null}
                  </div>
                </button>
              ) : (
              <button type="button" onClick={() => (preview ? router.push(shopHref(slug, x.id)) : show(x))} className="block w-full overflow-hidden rounded-[20px] bg-surface text-left">
                <div className="relative aspect-[4/5] overflow-hidden bg-raised">
                  {x.imageUrl ? <ShopImg src={img(x.imageUrl, 500)} className={cx("size-full object-cover", x.soldOut && "lk-out-ph")} /> : null}
                  {onSale(x) && !x.soldOut ? <span aria-hidden className="absolute left-2 top-2 rounded-full bg-accent px-2 py-0.5 text-[11px] font-extrabold text-accent-ink">−{discountPct(x.price, x.salePrice!)}%</span> : null}
                  {onSale(x) && !x.soldOut ? <span className="sr-only">{`, was ${x.kind === "digital" ? `${Math.ceil(x.price / 10).toLocaleString("en-NG")} Hype` : money(x.price, x.currency)}, ${discountPct(x.price, x.salePrice!)}% off`}</span> : null}
                  {x.soldOut ? <SoldOutMark k={null} /> : null}
                  {x.images.length > 1 ? <span className="absolute bottom-2 right-2 rounded-full bg-black/60 px-2 text-[11px] font-bold text-white">1/{x.images.length}</span> : null}
                  {x.kind === "digital" ? <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-full bg-black px-2.5 py-0.5 text-[11px] font-extrabold text-white"><Icon name="lock" size={11} className="text-accent" /> Digital</span> : null}
                </div>
                <div className={cx("space-y-1 p-3", x.soldOut && "lk-out-ti")}>
                  <p className="truncate text-[14px] font-semibold leading-snug"><NameMarks x={x} pins={pins} staff={shop.canManage} />{x.name}</p>
                  {/* always one detail line (even empty), so every card in a row is the same height */}
                  <p className="flex items-center gap-1 truncate text-[12px] text-ink-muted">
                    {lowStock(x) ? <b className="text-ink">{lowStock(x)}</b> : null}
                    {lowStock(x) && (x.rating?.count || x.category) ? <span>·</span> : null}
                    {x.rating?.count ? <><span className="text-ink">★</span><b className="text-ink">{x.rating.avg.toFixed(1)}</b></> : null}
                    {x.rating?.count && x.category ? <span>·</span> : null}
                    {x.category ? <span className="truncate">{x.category}</span> : null}
                    {!x.rating?.count && !x.category ? "\u00a0" : null}
                  </p>
                  <span className="block pr-8"><Price x={x} card /></span>
                </div>
              </button>
              )}
            </li>
          ))}
          {/* before joining: a faded row where the rest would be (there's more than these four) */}
          {preview && preview.total > shown.length
            ? Array.from({ length: Math.min(preview.total - shown.length, 4) }, (_, i) => (
                <li key={`more-${i}`} aria-hidden className="opacity-35">
                  <div className={dressedCards ? "lk-card block w-full" : "block w-full overflow-hidden rounded-[20px] bg-surface"}>
                    <div className={cx("aspect-[4/5] bg-raised", dressedCards && "lk-ph")} />
                    <div className={dressedCards ? "lk-ti" : "p-3"}>&nbsp;</div>
                  </div>
                </li>
              ))
            : null}
        </ul>
      )}
      {/* the next 20, in place */}
      {shown.length > 0 && moreLeft && !preview ? (
        <button type="button" onClick={() => setN((x) => x + 20)} className="mx-auto flex h-11 w-full max-w-xs items-center justify-center rounded-full border-[1.5px] border-ink text-[14px] font-extrabold hover:bg-raised">See more ({found.length - n})</button>
      ) : null}
      </div>
      {/* before joining: the join panel, on the cards' paper, held at the bottom over a fade (the approved design) */}
      {preview && outsider ? (
        <div className="sticky bottom-0 z-20 mt-auto px-4 pt-16 pb-5 text-center" style={{ background: "linear-gradient(transparent, var(--canvas) 34%)" }}>
          <div className="mx-auto max-w-md rounded-[20px] border border-[color-mix(in_srgb,var(--ci)_22%,transparent)] p-3.5 text-[14px] leading-[19px]" style={{ background: "var(--cb)", color: "var(--ci)" }}>
            <b className="mb-0.5 block text-[17px]">{outsider.viewer.pendingRequest ? "Waiting to be accepted" : preview.total > preview.items.length ? `Join to see all ${preview.total}` : preview.total ? "Join to buy" : "Join to hear about new products"}</b>
            {outsider.viewer.pendingRequest ? "You'll see the whole shop once an owner accepts you." : needPoints ? `You need ${needPoints.toLocaleString("en-NG")} points to join.` : "It's free. You can message the seller and buy."}
            <div className="mt-3">
              <JoinButton
                size="md"
                community={outsider as CommunityCardDTO}
                onChange={(next) => onJoined?.(next as CommunityDTO)}
                custom={({ label, onClick, busy, disabled }) => (
                  <button type="button" onClick={onClick} disabled={busy || disabled} aria-busy={busy || undefined} className="block w-full disabled:cursor-default">
                    {look?.btn ? <LookButton k={look.btn} paper={look.cards ? shopLook(look.cards)?.card : null} className={cx("w-full", (busy || disabled) && "opacity-60")}>{label}</LookButton> : <span className={cx("inline-flex h-12 w-full items-center justify-center rounded-full bg-accent text-[15px] font-bold text-accent-ink", (busy || disabled) && "opacity-60")}>{label}</span>}
                  </button>
                )}
              />
            </div>
          </div>
        </div>
      ) : null}
      {/* Shop name (the owner's ⋯): the sign's live preview while typing; the Shop button still says Shop */}
      {naming !== null ? (
        <Modal open onClose={() => setNaming(null)} title="Shop name">
          <div className="space-y-3">
            {look?.front ? <div className="overflow-hidden rounded-2xl"><LookFront k={look.front} name={naming.trim() || "Shop"} height={128} still /></div> : <p className="rounded-2xl bg-raised p-4 text-center text-[20px] font-extrabold">{naming.trim() || "Shop"}</p>}
            <label className="block space-y-1.5">
              <span className="flex justify-between text-[14px] font-bold">Name on your shop<span className="font-medium text-ink-muted">{naming.length}/{SHOP_SIGN_MAX}</span></span>
              <input autoFocus value={naming} maxLength={SHOP_SIGN_MAX} onChange={(e) => setNaming(e.target.value)} placeholder="Shop" className="h-12 w-full rounded-[14px] border-[1.5px] border-line bg-canvas px-3.5 text-[16px] font-semibold text-ink outline-none focus:border-ink" />
            </label>
            <p className="text-[14px] text-ink-muted">The button on your community still says Shop.</p>
            <div className="flex gap-2.5">
              <Button className="flex-1" onClick={() => setNaming(null)}>Cancel</Button>
              <Button variant="primary" className="flex-1" disabled={savingName || naming.trim() === (shop.signName ?? "")} onClick={() => void saveName()}>Save</Button>
            </div>
          </div>
        </Modal>
      ) : null}
      {/* a fifth pin: which one it takes the place of */}
      {replacing ? (
        <Modal open onClose={() => setReplacing(null)} title={`You already have ${SHOP_MAX_PINS} pinned`}>
          <p className="mb-2 text-[14px] text-ink-muted">Which one should {replacing.name} replace?</p>
          <ul className="divide-y divide-line">
            {pins.map((id) => shop.items.find((y) => y.id === id)).filter((y): y is ShopItemDTO => !!y).map((y) => (
              <li key={y.id}>
                <button type="button" onClick={() => void pin(replacing, "pin", y.id)} className="flex min-h-[56px] w-full items-center gap-3 text-left text-[15px] font-semibold">
                  <span className="size-10 shrink-0 overflow-hidden rounded-lg bg-raised">{y.imageUrl ? <img src={img(y.imageUrl, 120)} alt="" className="size-full object-cover" /> : null}</span>
                  <span className="min-w-0 flex-1 truncate">{y.name}</span>
                  <span className="text-[14px] font-medium text-ink-muted">Replace</span>
                </button>
              </li>
            ))}
          </ul>
        </Modal>
      ) : null}
      {open ? (
        <Modal open stickyHead onClose={() => setOpenId(null)} title={shop.signName || shop.community.name} size="xl">
          <ItemView key={open.id} onOpen={setOpenId} onChanged={() => void reload()} onRemoved={() => (setOpenId(null), void reload())} shop={shop} x={open} slug={slug} canReport={!!user && !shop.canManage} canMessage={!!shop.seller && user?.id !== shop.seller.id && shop.canMessage !== false} onMessage={(choice) => void messageSeller(open.id, choice)} onLead={() => void CommunityService.countShopItem(slug, open.id, "tap").catch(() => {})} />
        </Modal>
      ) : null}
      {/* owner and admins: a round lime + to add a product, right here */}
      {shop.canManage ? (
        <button type="button" aria-label="Add product" onClick={() => setAdding(true)} className="fixed bottom-6 right-6 z-30 grid size-14 place-items-center rounded-full bg-accent text-accent-ink shadow-lg">
          <Icon name="plus" size={24} />
        </button>
      ) : null}
      {adding ? <ProductForm slug={slug} item={null} onClose={() => setAdding(false)} onSaved={() => (setAdding(false), void reload())} /> : null}
      {editingItem ? <ProductForm slug={slug} item={editingItem} onClose={() => setEditingItem(null)} onSaved={() => (setEditingItem(null), void reload())} /> : null}
      <ReportDialog open={!!reportingItem} onClose={() => setReportingItem(null)} targetType="shopItem" targetId={reportingItem?.id ?? ""} subject="this product" />
      {/* a short shop's extra room, just enough to reach where the bar appears (ShopBar sets it) */}
      <div ref={roomRef} aria-hidden className="shrink-0" />
    </div>
  );
  // its own page: the look's backdrop across the whole window, the shop in a column up to 1,280px wide
  return full ? (
    <div className={cx("min-h-[calc(100dvh-57px)] overflow-x-clip", dressed && lookClasses(look))} style={dressed ? lookStyle(look) : undefined}>
      {page}
    </div>
  ) : (
    page
  );
}

/**
 * A digital item in Klique: "Unlock for N Hype" (or free), then its files to download. Bought once, yours for good, no
 * refunds. The seller and admins download theirs from here too.
 */
function Unlock({ shop, x: item, slug, btn, dressed }: { shop: ShopDTO; x: ShopItemDTO; slug: string; /** the shop look's button: every button here follows the look (Dec 2026, Jonah) */ btn?: string | null; dressed?: boolean }) {
  const toast = useToast();
  const { user } = useAuth();
  const files = item.files ?? [];
  if (item.bought || (shop.canManage && (files.length || item.unlockUrl))) {
    return (
      <div className={cx("space-y-2 rounded-[20px] p-4", dressed ? "border-[1.5px] border-ink" : "bg-raised")}>
        <p className="text-[14px] font-bold">{shop.canManage ? "What buyers get" : "Yours: open it any time"}</p>
        {item.unlockUrl && btn ? (
          <a href={item.unlockUrl} target="_blank" rel="noopener noreferrer nofollow" className={cx("lk-sb !grid w-full !h-12", `lkb-${btn}`)}>
            <span>Open the link</span>
          </a>
        ) : item.unlockUrl ? (
          <a href={item.unlockUrl} target="_blank" rel="noopener noreferrer nofollow" className={cx("flex h-11 items-center gap-2 px-4 text-[14px] font-extrabold", dressed ? "rounded-[14px] border-[1.5px] border-ink hover:bg-raised" : "rounded-full bg-accent text-accent-ink")}>
            <Icon name="link" size={15} /> Open the link
          </a>
        ) : null}
        <ul className="space-y-1.5">
          {files.map((f) => (
            <li key={f.key}>
              <button type="button" onClick={() => void downloadFile(slug, item.id, f.key, toast)} className={cx("flex w-full items-center gap-2 px-4 py-2.5 text-left text-[14px]", dressed ? "rounded-[14px] border-[1.5px] border-ink hover:bg-raised" : "rounded-full bg-surface hover:bg-line")}>
                <Icon name="download" size={15} /> <span className="min-w-0 flex-1 truncate font-semibold">{f.name}</span> <span className="text-[12px] text-ink-muted">{fileSize(f.size)}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    );
  }
  // not theirs yet: what they get, here; the button is in the bar at the bottom (Dec 2026, ProductBar)
  if (!user || item.soldOut) return null;
  return (
    <div className="space-y-1.5">
      <p className="text-center text-[12px] text-ink-muted">{[item.hasUnlockLink ? "A link" : null, item.fileCount ? `${item.fileCount} ${item.fileCount === 1 ? "file" : "files"} to download` : null].filter(Boolean).join(" and ")}. Yours for good; Hype isn&apos;t refunded.</p>
    </div>
  );
}

/** One item: its photos (arrows and thumbnails), price, words, and Message / WhatsApp / Call. */
function ItemView({ shop, x, slug, canReport, canMessage, onMessage, onLead, onOpen, onChanged, onRemoved }: { shop: ShopDTO; x: ShopItemDTO; slug: string; canReport: boolean; canMessage: boolean; /** with the size and colour picked, if it has options */ onMessage: (choice: string[] | null) => void; onLead: () => void; /** another product (More from this shop) */ onOpen?: (id: string) => void; onChanged?: () => void; onRemoved?: () => void }) {
  useLookDesigns();
  const toast = useToast();
  const [i, setI] = useState(0);
  const [reporting, setReporting] = useState(false);
  // ⋯: Report (buyers: to the shop's owner, or to Klique), or Edit, Sold out, Hide, Remove (the owner and admins)
  const [menu, setMenu] = useState(false);
  const [toKlique, setToKlique] = useState(false);
  const [editing, setEditing] = useState(false);
  // a photo whole, full screen (the page shows them square): swipe and pinch there
  const [zoom, setZoom] = useState(false);
  // the size and colour picked (Dec 2026): one from each option before messaging or calling
  const groups = x.kind !== "digital" ? (x.options?.groups ?? []) : [];
  const [picked, setPicked] = useState<(string | null)[]>(() => groups.map(() => null));
  const need = groups.length ? toPick(groups, picked) : null;
  const [askPick, setAskPick] = useState(false);
  const pick = (next: (string | null)[]) => {
    setPicked(next);
    setAskPick(false);
    // a colour with its own photo shows it
    const photoOf = choiceImage(groups, next);
    const at = photoOf ? x.images.indexOf(photoOf) : -1;
    if (at >= 0) setI(at);
  };
  const extra = choiceExtra(groups, picked);
  const priced = extra ? { ...x, price: x.price + extra, salePrice: x.salePrice != null ? x.salePrice + extra : null } : x;
  const left = !need && groups.length ? comboLeft(x.options, picked as string[]) : null;
  const message = () => (need ? setAskPick(true) : onMessage(groups.length ? (picked as string[]) : null));
  const change = async (patch: Partial<ShopItemInput>, done: string) => {
    setMenu(false);
    try {
      await CommunityService.updateShopItem(slug, x.id, patch);
      toast(done, "success");
      onChanged?.();
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  };
  const remove = async () => {
    setMenu(false);
    if (!window.confirm(removeAsk(x))) return;
    try {
      await CommunityService.removeShopItem(slug, x.id);
      toast("Removed", "success");
      onRemoved?.();
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  };
  const [reason, setReason] = useState<string | null>(null);
  const [details, setDetails] = useState("");
  const [sending, setSending] = useState(false);
  const send = async () => {
    if (!reason) return;
    setSending(true);
    try {
      await CommunityService.reportShopItem(slug, x.id, { reason, details: details.trim() || undefined });
      toast("Reported to the community's owner", "success");
      setReporting(false);
    } catch (e) {
      toast(errorMessage(e), "error");
    }
    setSending(false);
  };
  // unlocked from the bar: it's theirs now, and the page shows what they got
  const [own, setOwn] = useState<ShopItemDTO | null>(null);
  const item = own ?? x;
  const photo = x.images[i] ?? x.imageUrl;
  const items: { label: string; onClick: () => void; danger?: boolean }[] = shop.canManage
    ? [
        { label: "Edit product", onClick: () => (setMenu(false), setEditing(true)) },
        { label: x.soldOut ? "Back in stock" : "Mark sold out", onClick: () => void change({ soldOut: !x.soldOut }, x.soldOut ? "Back in stock" : "Marked sold out") },
        { label: x.hidden ? "Show in the shop" : "Hide from the shop", onClick: () => void change({ hidden: !x.hidden }, x.hidden ? "Showing in the shop" : "Hidden from buyers") },
        ...(onSale(x) ? [{ label: "End the sale", onClick: () => void change({ salePrice: null, saleEndsAt: null }, "Sale ended") }] : []),
        { label: "Remove", danger: true, onClick: () => void remove() },
      ]
    : canReport
      ? [
          { label: "Report to the shop's owner", danger: true, onClick: () => (setMenu(false), setReporting(true)) },
          { label: "Report to Klique", danger: true, onClick: () => (setMenu(false), setToKlique(true)) },
        ]
      : [];
  // the shop's look (Dec 2026): its backdrop, a frame round the photo, its price tag and button, words on solid panels
  const look = shop.look ?? null;
  const dressed = hasLook(look);
  const panel = dressed ? "rounded-[18px] p-3" : "";
  const panelStyle = dressed ? CARD_VARS : undefined;
  return (
    <div className={cx("space-y-4", dressed && cx(lookClasses(look), "-m-1 rounded-[24px] p-3"))} style={dressed ? lookStyle(look) : undefined}>
      {/* ⋯ in the page's top bar, beside ✕ (it stays put while the product scrolls, Dec 2026) */}
      {items.length ? (
        <ModalActions>
        <div className="relative flex justify-end">
          <button type="button" aria-label="Product options" aria-expanded={menu} onClick={() => setMenu((m) => !m)} className="grid size-9 place-items-center rounded-full bg-raised hover:bg-line">
            <Icon name="more" size={17} />
          </button>
          {menu ? (
            <>
              <button type="button" aria-label="Close menu" className="fixed inset-0 z-30 cursor-default" onClick={() => setMenu(false)} />
              <ul className="absolute right-0 top-11 z-40 w-56 overflow-hidden rounded-[18px] bg-surface p-1.5 shadow-lg ring-1 ring-line">
                {items.map((m) => (
                  <li key={m.label}>
                    <button type="button" onClick={m.onClick} className={cx("w-full rounded-[12px] px-3 py-2 text-left text-[14px] font-semibold hover:bg-raised", m.danger && "text-danger")}>{m.label}</button>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </div>
        </ModalActions>
      ) : null}
      {/* wider screens (the full-screen design): the photos on the left, staying put, and everything else beside them */}
      <div className={cx(photo && "md:grid md:grid-cols-2 md:items-start md:gap-5")}>
      {photo ? (
        <div className="space-y-2 md:sticky md:top-[76px]">
          <div className={cx("relative bg-raised", look?.cards ? "lk-card" : "overflow-hidden rounded-[22px]")}>
            {look?.tags ? <span className="lk-tagbox"><span className={cx("lk-tag origin-top-right scale-125", x.soldOut && "lk-out-tag")}>{x.kind === "digital" && x.hype != null ? (x.hype ? `${x.hype.toLocaleString("en-NG")} Hype` : "Free") : money(priceNow(x), x.currency)}</span></span> : null}
            <button type="button" aria-label="See the whole photo" onClick={() => setZoom(true)} className="block w-full cursor-zoom-in">
              <span className="relative block aspect-square w-full"><ShopImg key={photo} src={img(photo, 900)} alt={x.images.length > 1 ? `${x.name}, photo ${i + 1} of ${x.images.length}` : x.name} className={cx("size-full object-cover", x.soldOut && "lk-out-ph")} /></span>
            </button>
            {x.soldOut ? <SoldOutMark k={look?.tags} big /> : null}
            {x.images.length > 1 ? (
              <>
                <button type="button" aria-label="Previous photo" onClick={() => setI((i - 1 + x.images.length) % x.images.length)} className="absolute left-2 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-full bg-black/55 text-white"><Icon name="chevron-left" size={18} /></button>
                <button type="button" aria-label="Next photo" onClick={() => setI((i + 1) % x.images.length)} className="absolute right-2 top-1/2 grid size-9 -translate-y-1/2 rotate-180 place-items-center rounded-full bg-black/55 text-white"><Icon name="chevron-left" size={18} /></button>
                <span className="absolute bottom-2 right-2 rounded-full bg-black/60 px-2 text-[11px] font-bold text-white">{i + 1}/{x.images.length}</span>
              </>
            ) : null}
          </div>
          {x.images.length > 1 ? (
            <div className="flex gap-2 overflow-x-auto">
              {x.images.map((u, n) => (
                <button key={u} type="button" onClick={() => setI(n)} className={cx("size-14 shrink-0 overflow-hidden rounded-[12px] bg-raised", n === i ? "ring-2 ring-accent" : "opacity-70")}>
                  <span className="relative block size-full"><ShopImg src={img(u, 120)} className="size-full object-cover" /></span>
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
      <div className={cx("space-y-4", photo && "mt-4 md:mt-0")}>
      <div className={cx("space-y-1", panel)} style={panelStyle}>
        <p className={cx("text-[12px] font-extrabold uppercase tracking-wide", dressed ? "opacity-70" : "text-ink-muted")}>{x.kind === "digital" ? "Digital" : "Physical"}{x.category ? ` · ${x.category}` : ""}</p>
        {x.kind === "digital" && x.hype != null ? <p className="text-[26px] font-extrabold">{x.hype ? `${x.hype.toLocaleString("en-NG")} Hype` : "Free"}</p> : <Price x={priced} big />}
        {/* the name in the look's own font (as on the app and the before-joining page); the words under it in the site's */}
        <h2 className="line-clamp-3 pt-1 text-[20px] font-bold leading-snug" style={look?.btn || look?.cards ? { fontFamily: lookFontStack(LOOK_BUTTON_FONT[(look.btn || look.cards)!] ?? "Figtree"), fontWeight: 400 } : undefined}>{x.name}</h2>
        {onSale(x) && x.saleEndsAt ? <p className="text-[12px] text-ink-muted">Sale ends {shortDate(x.saleEndsAt)}</p> : null}
        <RatingLine r={x.rating} className="text-[13px]" />
        {x.soldOut ? <p className="text-[13px] font-bold">Sold out: ask the seller when it&apos;s back.</p> : left != null && left > 0 && left <= 10 ? <p className="text-[13px] font-bold">Only {left} left in {picked.join(", ")}</p> : !groups.length && lowStock(x) ? <p className="text-[13px] font-bold">Only {lowStock(x)}</p> : null}
      </div>
      {/* its options (Dec 2026): picked here, they go with the message to the seller */}
      {groups.length && !x.soldOut ? (
        <div className={cx("space-y-2", panel)} style={panelStyle}>
          <OptionPicker options={x.options!} picked={picked} onPick={pick} currency={x.currency} dressed={dressed} />
          {askPick && need ? <p role="alert" className="text-[13px] font-bold text-danger">{need} first.</p> : null}
        </div>
      ) : null}
      {x.description ? <p className={cx("whitespace-pre-line text-[14px] leading-relaxed", panel)} style={panelStyle}><Linkified text={x.description} /></p> : null}
      {/* in a look: the ways to buy, the note and the seller on the card's paper, every button with a clear shape (the
          first way to buy is the look's own button; the rest outlined in the card's ink) */}
      <div className={cx("space-y-3", dressed && panel)} style={panelStyle}>
      {/* the seller's links: a button each, with their own words on it (they open in a new tab) */}
      {/* sold out: the buy button's place says so, as a line that can't be pressed */}
      {x.soldOut && x.links?.length ? (
        <p aria-disabled className={cx("grid h-[54px] place-items-center rounded-full text-[15px] font-extrabold", dressed ? "bg-[color-mix(in_srgb,var(--ci)_10%,transparent)] opacity-80" : "bg-raised text-ink-muted")}>Sold out</p>
      ) : x.links?.length ? (
        <div className="flex flex-col gap-2">
          {x.links.map((l, n) => (
            dressed && look?.btn && n === 0 && x.kind !== "digital" ? (
              <a key={l.url} href={l.url} target="_blank" rel="noopener noreferrer nofollow ugc" className={cx("block", buttonOutline(look.btn, look.cards ? shopLook(look.cards)?.card : null) && "rounded-[14px] p-[3px]")} style={buttonOutline(look.btn, look.cards ? shopLook(look.cards)?.card : null) ? { border: `2px dashed ${buttonOutline(look.btn, look.cards ? shopLook(look.cards)?.card : null)}` } : undefined}><span className={cx("lk-sb !grid w-full !h-[54px]", `lkb-${look.btn}`)}><span>{l.label}</span></span></a>
            ) : (
              <a key={l.url} href={l.url} target="_blank" rel="noopener noreferrer nofollow ugc" className={cx("inline-flex h-11 items-center justify-center gap-2 px-5 text-[14px] font-extrabold text-ink transition", dressed ? "h-12 rounded-[14px] border-[1.5px] border-ink hover:bg-raised" : "rounded-full bg-raised hover:bg-line")}>
                <Icon name="link" size={15} />
                <span className="truncate">{l.label}</span>
              </a>
            )
          ))}
        </div>
      ) : null}
      {shop.seller ? (
        <div className={cx("flex items-center gap-2 text-[13px]", dressed ? "border-t border-line pt-3" : "rounded-[18px] bg-raised p-3")}>
          <Avatar name={shop.seller.displayName} src={shop.seller.avatarUrl} size={32} />
          <div className="min-w-0">
            <p className="font-bold">Sold by {shop.seller.displayName}</p>
            <p className="text-ink-muted">{shop.community.name}</p>
          </div>
        </div>
      ) : null}
      {/* a digital item is unlocked right here, and that's all: no messaging, calling or links out (Dec 2026) */}
      {x.kind === "digital" ? (x.hype != null ? <Unlock shop={shop} x={item} slug={slug} btn={look?.btn} dressed={dressed} /> : <p className="text-[14px] text-ink-muted">The seller hasn&apos;t added what you get yet.</p>) : null}
      {/* Message to buy and Call are in the bar at the bottom now (Dec 2026, ProductBar) */}
      {/* sold directly: said here, on the product */}
      {x.kind !== "digital" ? (
        <p className={cx("flex gap-2 bg-raised p-3 text-[13px] leading-snug text-ink-muted", dressed ? "rounded-[14px]" : "rounded-[18px]")}>
          <Icon name="info" size={16} className="mt-0.5 shrink-0" /> {deliveryLines(shop.delivery).length ? `${deliveryLines(shop.delivery).join(". ")}. ` : ""}You pay the seller directly. Klique doesn&apos;t take the payment or handle delivery, so agree on both before you pay.
        </p>
      ) : null}
      </div>
      {reporting ? (
        <div className="space-y-3 rounded-[20px] bg-raised p-4">
          <p className="text-[14px] font-bold">Report this item to the community&apos;s owner</p>
          <div className="flex flex-wrap gap-2">
            {SHOP_REPORT_REASONS.map((r) => (
              <Chip key={r.id} on={reason === r.id} onClick={() => setReason(r.id)}>{r.label}</Chip>
            ))}
          </div>
          <TextArea label="More details (optional)" value={details} onChange={(e) => setDetails(e.target.value)} maxLength={500} />
          <div className="flex gap-2">
            <Button variant="primary" disabled={!reason || sending} onClick={() => void send()}>Send report</Button>
            <Button variant="ghost" onClick={() => setReporting(false)}>Cancel</Button>
          </div>
        </div>
      ) : null}
      {canReport && !reporting ? <p className="text-[12px]"><button type="button" onClick={() => setReporting(true)} className="font-bold text-ink-muted underline">Report this product</button></p> : null}
      {dressed ? <div className={panel} style={panelStyle}><ProductReviews slug={slug} item={x} /></div> : <ProductReviews slug={slug} item={x} />}
      </div>
      </div>
      {zoom && photo ? <PhotoViewer images={x.images.length ? x.images : [photo]} start={Math.min(i, Math.max(0, x.images.length - 1))} alt={x.name} onIndex={setI} onClose={() => setZoom(false)} /> : null}
      <ReportDialog open={toKlique} onClose={() => setToKlique(false)} targetType="shopItem" targetId={x.id} subject="this product" />
      {editing ? <ProductForm slug={slug} item={x} onClose={() => setEditing(false)} onSaved={() => (setEditing(false), onChanged?.())} /> : null}
      {/* more from this shop (as every store does): the rest, live ones first */}
      {onOpen && shop.items.some((y) => y.id !== x.id && !y.hidden) ? (
        <div className="space-y-2 border-t border-line pt-4">
          <div className="flex items-center">
            <p className="flex-1 text-[15px] font-bold">More from {shop.signName || shop.name}</p>
            {/* the rest of the shop: closes this and shows them all */}
            {shop.items.filter((y) => y.id !== x.id && !y.hidden).length > 6 ? <button type="button" onClick={() => onOpen("")} className="text-[14px] font-extrabold hover:underline">See all</button> : null}
          </div>
          <ul className="flex gap-3 overflow-x-auto pb-1">
            {shop.items.filter((y) => y.id !== x.id && !y.hidden).sort((a2, b2) => Number(a2.soldOut) - Number(b2.soldOut)).slice(0, 6).map((y) => (
              <li key={y.id} className="w-32 shrink-0">
                <button type="button" onClick={() => onOpen(y.id)} className="block w-full text-left">
                  <span className="relative block aspect-square overflow-hidden rounded-[16px] bg-raised">
                    {y.imageUrl || y.images[0] ? <ShopImg src={cdn(y.imageUrl ?? y.images[0], { w: 260 })} className={cx("size-full object-cover", y.soldOut && "!opacity-50")} /> : null}
                  </span>
                  <span className="mt-1 block truncate text-[13px] font-semibold">{y.name}</span>
                  <Price x={y} />
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <ProductBar shop={shop} x={item} slug={slug} canMessage={canMessage} onMessage={message} onCall={(e) => (need ? (e.preventDefault(), setAskPick(true)) : onLead())} onBought={setOwn} />
    </div>
  );
}

/**
 * The product's bar, pinned to the bottom of the product pop-up and page (Dec 2026, Jonah); everything scrolls under it.
 * A physical item: Call on the left (with a phone number), Message to buy on the right, wider. A digital item: one
 * button across, "N Hype to unlock", the same whatever their balance (short of Hype, tapping opens the top-up for exactly
 * what's missing, then they unlock);
 * theirs, Download. Sold out: a line. Nothing to do (the shop's own product, nothing to buy): no bar. It wears the look.
 */
function ProductBar({ shop, x, slug, canMessage, onMessage, onCall, onBought }: { shop: ShopDTO; x: ShopItemDTO; slug: string; canMessage: boolean; onMessage: () => void; onCall: (e: React.MouseEvent) => void; onBought: (x: ShopItemDTO) => void }) {
  const toast = useToast();
  const { user, requireAuth } = useAuth();
  const look = shop.look ?? null;
  const dressed = hasLook(look);
  const btn = look?.btn ?? null;
  const digital = x.kind === "digital";
  const owned = digital && (x.bought || (shop.canManage && ((x.files ?? []).length > 0 || !!x.unlockUrl)));
  const wantsHype = digital && !owned && !!x.hype && !!user && !x.soldOut;
  const wallet = useApi(wantsHype ? () => HypeService.wallet() : null, [wantsHype, x.id], { key: "hype-wallet" });
  const balance = wallet.data?.balance ?? null;
  const short = wantsHype && balance !== null && x.hype ? Math.max(0, x.hype - balance) : 0;
  const [busy, setBusy] = useState(false);
  const [topUp, setTopUp] = useState<number | null>(null);
  const off = digital && !!x.hype && !shop.hypeOn;
  const unlock = async () => {
    if (!requireAuth()) return;
    if (x.hype && !window.confirm(`Unlock ${x.name} for ${x.hype.toLocaleString("en-NG")} Hype? It's yours for good. Hype isn't refunded.`)) return;
    setBusy(true);
    try {
      onBought((await CommunityService.unlockShopItem(slug, x.id)).data);
      toast("Unlocked: it's in My purchases too", "success");
    } catch (e) {
      if ((e as { code?: string })?.code === "not_enough_hype" && x.hype) {
        const w = await HypeService.wallet().catch(() => null);
        setTopUp(Math.max(1, x.hype - (w?.data.balance ?? 0)));
      } else toast(errorMessage(e), "error");
    }
    setBusy(false);
  };
  const pressDigital = () => {
    if (owned) {
      const f = x.files?.[0];
      if (f) return void downloadFile(slug, x.id, f.key, toast);
      if (x.unlockUrl) window.open(x.unlockUrl, "_blank", "noopener");
      return;
    }
    if (short > 0) return setTopUp(short);
    void unlock();
  };
  const physical = !digital && canMessage && !x.soldOut;
  const showDigital = digital && x.hype != null && !!user && !x.soldOut && !(shop.canManage && !owned);
  if (!physical && !showDigital && !x.soldOut) return null;
  // the main button: the look's own button, else Klique's ink one; words wrap to two lines, never cut
  const main = (label: string, sub?: string) =>
    btn ? (
      <span className={cx("lk-sb !grid w-full !h-auto min-h-[54px] py-1.5 text-center", `lkb-${btn}`)}>
        <span className="whitespace-normal">{label}{sub ? <span className="block text-[12px] opacity-80">{sub}</span> : null}</span>
      </span>
    ) : (
      <span className="flex min-h-[54px] w-full flex-col items-center justify-center rounded-full bg-ink px-5 py-1.5 text-center text-[15px] leading-tight font-extrabold text-canvas">
        <span>{label}</span>
        {sub ? <span className="text-[12px] font-bold opacity-80">{sub}</span> : null}
      </span>
    );
  return (
    // pinned to the bottom of the pop-up or page it's in; on the look's card paper when it wears one
    <div className={cx("sticky bottom-0 z-20 -mx-1 flex items-center gap-2.5 border-t border-line px-1 pt-3 pb-[max(12px,env(safe-area-inset-bottom))]", dressed ? "rounded-t-[18px]" : "bg-canvas")} style={dressed ? { ...CARD_VARS, background: "var(--cb, var(--canvas))" } : undefined}>
      {topUp !== null ? <HypeTopUp need={topUp} what={`to unlock ${x.name}`} onClose={() => (setTopUp(null), void wallet.reload())} /> : null}
      {x.soldOut ? (
        <p aria-disabled className={cx("grid h-[54px] flex-1 place-items-center rounded-full text-[15px] font-extrabold", dressed ? "bg-[color-mix(in_srgb,var(--ci)_10%,transparent)] opacity-80" : "bg-raised text-ink-muted")}>Sold out</p>
      ) : physical ? (
        <>
          {shop.phone ? (
            <a href={`tel:${shop.phone}`} onClick={onCall} className={cx("inline-flex h-[54px] flex-1 items-center justify-center gap-2 border-[1.5px] px-4 text-[15px] font-bold", dressed ? "rounded-[14px] border-ink hover:bg-raised" : "rounded-full border-line hover:bg-raised")}>
              Call
            </a>
          ) : null}
          <button type="button" onClick={onMessage} className="flex-[1.5]">{main("Buy")}</button>
        </>
      ) : (
        <button type="button" disabled={busy || off} onClick={pressDigital} className="flex-1 disabled:opacity-60">
          {owned ? main(x.files?.length ? "Download" : "Open the link") : off ? main("Unlocking with Hype is coming soon") : main(x.hype ? `${x.hype.toLocaleString("en-NG")} Hype to unlock` : "Get it free")}
        </button>
      )}
    </div>
  );
}

/* ------------------------------- admin ------------------------------- */

/** Admin → Shop: the price of a single look part and each plan's room for digital files (each look is in LooksAdmin). */
export function ShopNeedsPro() {
  const toast = useToast();
  const { data, setData } = useApi(() => AdminService.shop(), [], { key: "admin:shop" });
  const [busy, setBusy] = useState(false);
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [sizes, setSizes] = useState<Record<string, string>>({});
  const set = async (patch: Parameters<typeof AdminService.setShop>[0]) => {
    setBusy(true);
    try {
      setData((await AdminService.setShop(patch)).data);
      toast("Saved", "success");
    } catch (e) {
      toast(errorMessage(e), "error");
    }
    setBusy(false);
  };
  return (
    <Panel title="Shop settings">
      <div className="space-y-4 p-4">
        {/* the Shop is free for every community (Dec 2026): plans only change its room for digital files */}
        <div>
          <p className="text-sm font-medium">Room for digital files</p>
          <p className="mb-2 text-[13px] text-ink-muted">Every community&apos;s shop is free. Its owner&apos;s plan sets how much room its digital products&apos; files get. Over it (a plan that ended): uploads pause, then after {SHOP_STORAGE_GRACE_DAYS} days the newest digital products past the room are hidden (never deleted).</p>
          <div className="flex flex-wrap gap-3">
            {(["free", "lite", "pro"] as const).map((k) => (
              <label key={k} className="flex items-center gap-2 text-[13px]">
                <span className="w-10 font-semibold capitalize">{k}</span>
                <input
                  aria-label={`${k} room in MB`}
                  value={sizes[k] ?? (data?.storage ? String(Math.round(data.storage[k] / 1024 / 1024)) : "")}
                  inputMode="numeric"
                  onChange={(e) => setSizes((x) => ({ ...x, [k]: e.target.value.replace(/[^\d]/g, "").slice(0, 7) }))}
                  onBlur={() => {
                    const mb = Number(sizes[k]);
                    if (sizes[k] && mb >= 50 && data?.storage && mb * 1024 * 1024 !== data.storage[k]) void set({ storage: { [k]: mb * 1024 * 1024 } });
                  }}
                  className="h-9 w-24 rounded-full bg-raised px-3 text-right text-[14px] outline-none"
                />
                <span className="text-ink-muted">MB</span>
              </label>
            ))}
          </div>
        </div>
        {/* shop looks (Dec 2026): bought once with Hype, the shop's forever; off: not sold, shops that own it keep it */}
        <div>
          <p className="text-sm font-medium">A single part of a look</p>
          <p className="mb-2 text-[13px] text-ink-muted">Owners buy a whole look, or single parts, once with Hype: it stays with their shop forever. Each look&apos;s own price is above.</p>
          <p className="mt-3 mb-2 text-[13px] text-ink-muted">The price of each part (buying all of a look&apos;s parts never costs more than the whole look):</p>
          <div className="flex flex-wrap gap-3">
            {LOOK_PARTS.map((k) => (
              <label key={k} className="flex items-center gap-2 text-[13px]">
                <span className="font-semibold">{LOOK_PART_NAMES[k]}</span>
                <input
                  aria-label={`${LOOK_PART_NAMES[k]} price in Hype`}
                  value={prices[`part:${k}`] ?? (data?.partPrices ? String(data.partPrices[k]) : "")}
                  inputMode="numeric"
                  onChange={(e) => setPrices((p) => ({ ...p, [`part:${k}`]: e.target.value.replace(/[^\d]/g, "").slice(0, 7) }))}
                  onBlur={() => {
                    const raw = prices[`part:${k}`];
                    const v = Number(raw);
                    if (raw !== undefined && raw !== "" && v >= 0 && v !== data?.partPrices?.[k]) void set({ parts: { [k]: { price: v } } });
                  }}
                  className="h-9 w-20 rounded-full bg-raised px-3 text-right text-[14px] outline-none"
                />
              </label>
            ))}
          </div>
        </div>
      </div>
    </Panel>
  );
}

/**
 * Taking an item out of the shop (Dec 2026): one people bought leaves the shop but stays theirs (the server keeps it
 * and its files for them); one nobody bought is deleted.
 */
const removeAsk = (x: Pick<ShopItemDTO, "name" | "sales">) => (x.sales ? `Remove “${x.name}” from your shop? People who bought it keep it.` : `Remove “${x.name}” from your shop? This can't be undone.`);

/* ------------------------------ My purchases ------------------------------ */

/** Everything you unlocked in community shops, with its files to download (the website's My purchases). */
/** purchases loaded at a time on My purchases */
const PURCHASES_PAGE = 30;

const COMPLAINT_REASONS = [
  { id: "not_received", label: "I paid and got nothing" },
  { id: "broken", label: "The file or link doesn't work" },
  { id: "not_as_described", label: "It's not what was described" },
  { id: "other", label: "Something else" },
];

export function MyPurchases() {
  const toast = useToast();
  const [complaining, setComplaining] = useState<ShopPurchaseDTO | null>(null);
  const [why, setWhy] = useState("");
  const [details, setDetails] = useState("");
  const [sending, setSending] = useState(false);
  const complain = async () => {
    if (!complaining) return;
    setSending(true);
    try {
      await CommunityService.complainPurchase(complaining.id, { reason: why, details: details.trim() || undefined });
      toast("Sent. Klique will tell you what happens.", "success");
      setComplaining(null);
      setWhy("");
      setDetails("");
    } catch (e) {
      toast(errorMessage(e), "error");
    }
    setSending(false);
  };
  const { data: first, loading, error, reload } = useApi(() => CommunityService.myShopPurchases(null, PURCHASES_PAGE), [], { key: "my-shop-purchases" });
  // the next ones as the bottom comes into view (MoreOnScroll, like every long list)
  const [older, setOlder] = useState<ShopPurchaseDTO[]>([]);
  const [end, setEnd] = useState(false);
  const [more, setMore] = useState(false);
  useEffect(() => (setOlder([]), setEnd(false)), [first]);
  const data = first ? [...first, ...older] : null;
  const hasMore = !!first && first.length >= PURCHASES_PAGE && !end;
  const [show, setShow] = useState<"all" | "orders" | "downloads">("all");
  // the counts on the chips: once the whole list is loaded (one still paging shows none rather than a wrong one)
  const orders = useApi(() => OrdersApi.mine(), [], { key: "my-orders" });
  const orderCount = orders.data && !orders.data.hasMore ? orders.data.items.length : 0;
  const downloadCount = data && !hasMore ? data.length : 0;
  const loadMore = async () => {
    const last = data?.[data.length - 1];
    if (!last || more) return;
    setMore(true);
    try {
      const r = (await CommunityService.myShopPurchases(last.createdAt, PURCHASES_PAGE)).data;
      setOlder((x) => [...x, ...r.filter((p) => !x.some((y) => y.id === p.id))]);
      if (r.length < PURCHASES_PAGE) setEnd(true);
    } catch (e) {
      toast(errorMessage(e), "error");
    }
    setMore(false);
  };
  return (
    <div className="mx-auto max-w-2xl space-y-4 p-4">
      <h1 className="text-[24px] font-extrabold">My purchases</h1>
      {/* what shows (Dec 2026, Jonah): everything, just the orders shops made for you, or just what you unlocked */}
      <div className="no-bar flex gap-2 overflow-x-auto">
        <Chip on={show === "all"} onClick={() => setShow("all")}>All</Chip>
        <Chip on={show === "orders"} onClick={() => setShow("orders")}>Orders{orderCount ? <span className="ml-1.5 font-mono text-[12px] opacity-75">{orderCount}</span> : null}</Chip>
        <Chip on={show === "downloads"} onClick={() => setShow("downloads")}>Downloads{downloadCount ? <span className="ml-1.5 font-mono text-[12px] opacity-75">{downloadCount}</span> : null}</Chip>
      </div>
      {/* orders shops made for you (Dec 2026): every shop, with their stage */}
      {show !== "downloads" ? <MyOrders empty={show === "orders"} /> : null}
      {show === "orders" ? null : <>
      {data && data.length > 0 ? <h2 className="text-[17px] font-extrabold">Downloads</h2> : null}
      {loading && !data ? (
        <RowSkeleton rows={3} />
      ) : error || !data ? (
        <ErrorState message={error} onRetry={reload} />
      ) : !data.length ? (
        <EmptyState icon="bag" title="Nothing yet">Digital items you unlock in community shops show here, ready to download.</EmptyState>
      ) : (
        <ul className="space-y-3">
          {data.map((p) => (
            <li key={p.id} className="space-y-3 rounded-[22px] bg-surface p-4">
              <div className="flex items-center gap-3">
                <div className="size-14 shrink-0 overflow-hidden rounded-[16px] bg-raised">{p.item.imageUrl ? <img src={img(p.item.imageUrl, 120)} alt="" className="size-full object-cover" /> : null}</div>
                <div className="min-w-0 flex-1">
                  <p className="flex min-w-0 items-center gap-2">
                    <span className="truncate text-[15px] font-bold">{p.item.name}</span>
                    {p.removed ? <span className="shrink-0 rounded-full bg-raised px-2 py-0.5 text-[11px] font-semibold text-ink-muted">No longer sold</span> : null}
                  </p>
                  {/* taken out of the shop: no link to a page that's gone */}
                  {p.removed ? <p className="text-[13px] text-ink-muted">{p.shopName} · {p.community.name}</p> : <Link href={shopHref(p.community.slug, p.item.id)} className="text-[13px] text-ink-muted hover:underline">{p.shopName} · {p.community.name}</Link>}
                  <p className="text-[12px] text-ink-muted">{p.hype ? `${p.hype.toLocaleString("en-NG")} Hype` : "Free"} · {shortDate(p.createdAt)}</p>
                </div>
              </div>
              {p.unlockUrl ? (
                <a href={p.unlockUrl} target="_blank" rel="noopener noreferrer nofollow" className="flex items-center gap-2 rounded-full bg-raised px-4 py-2.5 text-[14px] font-bold hover:bg-line">
                  <Icon name="link" size={14} /> Open the link
                </a>
              ) : null}
              {p.files.length ? (
                <ul className="space-y-1.5">
                  {p.files.map((f) => (
                    <li key={f.key}>
                      <button type="button" onClick={() => void downloadFile(p.community.slug, p.item.id, f.key, toast)} className="flex w-full items-center gap-2 rounded-full bg-raised px-4 py-2.5 text-left text-[14px] hover:bg-line">
                        <Icon name="download" size={15} /> <span className="min-w-0 flex-1 truncate font-semibold">{f.name}</span> <span className="text-[12px] text-ink-muted">{fileSize(f.size)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-[13px] text-ink-muted">The seller removed the files. Message them if you still need it.</p>
              )}
              {/* something went wrong with it (Dec 2026): to Klique, not the seller; they hear how it goes */}
              <button type="button" onClick={() => setComplaining(p)} className="text-[13px] font-semibold text-ink-muted underline">Problem with this purchase</button>
            </li>
          ))}
        </ul>
      )}
      <MoreOnScroll hasMore={hasMore} loading={more} count={data?.length ?? 0} onLoad={loadMore} />
      </>}
      {complaining ? (
        <Modal open onClose={() => setComplaining(null)} title="Problem with this purchase" size="sm">
          <div className="space-y-3">
            <p className="text-[14px] text-ink-muted">{complaining.item.name}. Klique looks at it and tells you what happens. If it was paid with Hype, it can be refunded.</p>
            <div className="flex flex-wrap gap-2">{COMPLAINT_REASONS.map((r) => <Chip key={r.id} on={why === r.id} onClick={() => setWhy(r.id)}>{r.label}</Chip>)}</div>
            <TextArea label="What happened (optional)" value={details} onChange={(e) => setDetails(e.target.value)} maxLength={1000} />
            <Button variant="primary" disabled={!why || sending} loading={sending} onClick={() => void complain()}>Send to Klique</Button>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}

