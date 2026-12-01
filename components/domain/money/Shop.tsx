"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { errorMessage } from "@/app/ApiCore";
import { AdminService } from "@/app/services/AdminService";
import { CommunityService } from "@/app/services/CommunityService";
import { MessageService } from "@/app/services/MessageService";
import { UploadService } from "@/app/services/UploadService";
import { Panel } from "@/components/domain/admin/AdminParts";
import { useAuth } from "@/components/providers/AuthProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { Switch, TextArea, TextField } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { RowSkeleton } from "@/components/ui/Skeleton";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { cx } from "@/components/ui/cx";
import { cdn } from "@/lib/cdn";
import { useApi } from "@/lib/hooks/useApi";
import { SHOP_FILE_BYTES, SHOP_FILES_PER_ITEM, fileSize, SHOP_MAX_PHOTOS, SHOP_REPORT_REASONS, SHOP_SORTS, SHOP_STATUSES, shopReportLabel, discountPct, naira, onSale, priceNow, searchShop, shopDecor, statusMatch, type ShopSort, type ShopStatus } from "@/lib/shop";
import { checkFile } from "@/lib/uploads";
import type { CommunityDTO, ShopDTO, ShopDecorOfferDTO, ShopFileDTO, ShopItemDTO, ShopItemInput } from "@/lib/types";

/*
 * A community's Shop on the website (Dec 2026; server/services/shop.service, rules in lib/shop): the seller's
 * dashboard in community settings (Overview with views and leads, Products, Shop settings, decorations), the buyers'
 * page (search, price range, sort, items with photos and discounts), and Admin → Plans → Shop. Buyers message or call
 * the seller; nothing is paid on Klique.
 */

const waLink = (phone: string, text: string) => `https://wa.me/${phone.replace(/[^\d]/g, "")}?text=${encodeURIComponent(text)}`;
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

const shortDate = (d: string) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

/* ------------------------------ shared bits ------------------------------ */

/** A Christmas hat, drawn: it sits over the Shop button's top-left edge. */
function Hat({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size * 0.8} viewBox="0 0 40 32" aria-hidden>
      <path d="M5 24C9 11 19 3 32 6c-4 4-5 10-4 18Z" fill="#E53935" />
      <rect x="2" y="21" width="30" height="8" rx="4" fill="#fff" stroke="#e5e5e5" strokeWidth="0.8" />
      <circle cx="33" cy="6" r="4.2" fill="#fff" stroke="#e5e5e5" strokeWidth="0.8" />
    </svg>
  );
}

/** A decoration on the edge of a round button (lib/shop SHOP_DECORATIONS). */
export function DecorArt({ decor, big }: { decor: string | null | undefined; big?: boolean }) {
  const d = shopDecor(decor);
  if (!d) return null;
  return d.art === "hat" ? (
    <span className={cx("pointer-events-none absolute -rotate-[22deg]", big ? "-left-3 -top-5" : "-left-2.5 -top-3.5")}>
      <Hat size={big ? 40 : 26} />
    </span>
  ) : (
    <span className={cx("pointer-events-none absolute -rotate-12 leading-none", big ? "-left-2 -top-4 text-[26px]" : "-left-1.5 -top-2.5 text-[16px]")}>{d.art}</span>
  );
}

/** The round lime Shop button (with its decoration), as on the community page. */
export function ShopButton({ slug, name, decor, className }: { slug: string; name: string; decor?: string | null; className?: string }) {
  return (
    <Link href={`/communities/${slug}/shop`} className={cx("relative inline-flex h-10 max-w-full items-center gap-2 rounded-full bg-accent px-4 text-[14px] font-extrabold text-black", className)}>
      <DecorArt decor={decor} />
      <Icon name="bag" size={16} /> <span className="truncate">{name}</span>
    </Link>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className={cx("h-9 shrink-0 rounded-full px-4 text-[13px] font-bold", on ? "bg-ink text-canvas" : "bg-raised text-ink hover:bg-line")}>
      {children}
    </button>
  );
}

/** "₦8,000 ₦10,000 −20%": the price now, the old price struck through, and a lime badge while on sale. */
function Price({ x, big }: { x: Pick<ShopItemDTO, "price" | "salePrice" | "saleEndsAt">; big?: boolean }) {
  const sale = onSale(x);
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
      <span className={cx("font-extrabold", big ? "text-[22px]" : "text-[14px]")}>{naira(priceNow(x))}</span>
      {sale ? (
        <>
          <span className={cx("text-ink-muted line-through", big ? "text-[15px]" : "text-[12px]")}>{naira(x.price)}</span>
          <span className="rounded-full bg-accent px-2 py-0.5 text-[11px] font-extrabold text-black">−{discountPct(x.price, x.salePrice!)}%</span>
        </>
      ) : null}
    </span>
  );
}

/* --------------------------- the seller's side --------------------------- */

type DashTab = "overview" | "products" | "reports" | "settings";

/** Community settings → Shop: the seller's dashboard (owner and admins; only the owner opens, closes or decorates it). */
export function ShopSettings({ c }: { c: CommunityDTO }) {
  const toast = useToast();
  const { data, loading, error, reload, setData } = useApi(() => CommunityService.shop(c.slug), [c.slug], { key: `shop:${c.slug}` });
  const [tab, setTab] = useState<DashTab>("products");
  const [menuOpen, setMenuOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [decorating, setDecorating] = useState(false);
  const [upgrade, setUpgrade] = useState(false);
  if (loading && !data) return <RowSkeleton rows={3} />;
  if (error || !data) return <ErrorState message={error} onRetry={reload} />;
  const save = async (patch: { on?: boolean; name?: string; tagline?: string; phone?: string | null }) => {
    setBusy(true);
    try {
      const res = await CommunityService.updateShop(c.slug, patch);
      setData(res.data);
      toast("Saved", "success");
    } catch (e) {
      // the trial ran out in the meantime: the upgrade sheet instead of an error
      if ((e as { code?: string })?.code === "needs_pro") setUpgrade(true);
      else toast(errorMessage(e), "error");
    }
    setBusy(false);
  };
  const status = !data.canToggle ? "Only the owner can open or close it." : !data.allowed ? "The Shop comes with Pro." : data.trialEndsAt ? `Free until ${shortDate(data.trialEndsAt)}, then Pro.` : data.on ? "Members see the Shop button on the community." : "Closed: only you and the admins see it.";
  return (
    <div className="space-y-5">
      {/* the part showing, and a round ⋯ at the right with the menu: Overview, Products, Reports, Shop settings */}
      {(() => {
        const reports = data.items.reduce((n, x) => n + (x.reports ?? 0), 0);
        const entries: { id: DashTab; label: string; icon: "eye" | "bag" | "flag" | "sliders"; count?: number }[] = [
          { id: "overview", label: "Overview", icon: "eye" },
          { id: "products", label: "Products", icon: "bag", count: data.items.length },
          { id: "reports", label: "Reports", icon: "flag", count: reports },
          { id: "settings", label: "Shop settings", icon: "sliders" },
        ];
        return (
          <div className="relative flex items-center gap-2">
            <h3 className="flex-1 text-[20px] font-extrabold">{entries.find((e) => e.id === tab)?.label}</h3>
            {reports && tab !== "reports" ? <button type="button" onClick={() => setTab("reports")} className="h-8 rounded-full bg-danger/10 px-3 text-[12px] font-extrabold text-danger">{reports} {reports === 1 ? "report" : "reports"}</button> : null}
            <button type="button" aria-label="Shop menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((o) => !o)} className="grid size-10 place-items-center rounded-full bg-raised hover:bg-line"><Icon name="more" size={18} /></button>
            {menuOpen ? (
              <>
                <button type="button" aria-label="Close menu" className="fixed inset-0 z-30 cursor-default" onClick={() => setMenuOpen(false)} />
                <ul className="absolute right-0 top-12 z-40 w-60 overflow-hidden rounded-[20px] bg-surface p-1.5 shadow-lg ring-1 ring-line">
                  {entries.map((e) => (
                    <li key={e.id}>
                      <button type="button" onClick={() => (setTab(e.id), setMenuOpen(false))} className={cx("flex w-full items-center gap-3 rounded-[14px] px-2.5 py-2 text-left text-[14px] font-bold hover:bg-raised", tab === e.id && "bg-raised")}>
                        <span className={cx("grid size-8 place-items-center rounded-full", e.id === "reports" && e.count ? "bg-danger/10 text-danger" : "bg-raised")}><Icon name={e.icon} size={15} /></span>
                        <span className="flex-1">{e.label}</span>
                        {e.count ? <span className={cx("text-[12px]", e.id === "reports" ? "font-extrabold text-danger" : "text-ink-muted")}>{e.count}</span> : null}
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
          </div>
        );
      })()}
      {/* the shop card (open or closed, decorate) only on Overview and Shop settings; Products and Reports fill the page */}
      {tab === "overview" || tab === "settings" ? (
        <>
      {/* the shop at a glance: its button as members see it, open or closed, decorate */}
          <div className="flex flex-wrap items-center gap-4 rounded-[24px] bg-surface p-5">
            <div className="pt-3">
              <span className="relative inline-flex h-10 items-center gap-2 rounded-full bg-accent px-4 text-[14px] font-extrabold text-black">
                <DecorArt decor={data.decor?.key} />
                <Icon name="bag" size={16} /> {data.name}
              </span>
            </div>
            <div className="min-w-0 flex-1">
              <Switch checked={data.on} disabled={!data.canToggle || busy} onChange={(v) => (v && !data.allowed ? setUpgrade(true) : void save({ on: v }))} label={data.on ? "Your shop is open" : "Open your shop"} hint={status} />
            </div>
            <div className="flex flex-wrap gap-2">
              {data.canToggle ? <Button size="sm" onClick={() => setDecorating(true)}>✨ Decorate</Button> : null}
              {data.on ? <Link href={`/communities/${c.slug}/shop`} className="inline-flex h-9 items-center rounded-full bg-raised px-4 text-[13px] font-bold hover:bg-line">View shop</Link> : null}
            </div>
          </div>
        </>
      ) : null}
      {tab === "overview" ? <Overview slug={c.slug} shop={data} onProducts={() => setTab("products")} /> : null}
      {tab === "products" ? <Products slug={c.slug} shop={data} reload={reload} /> : null}
      {tab === "reports" ? <Reports slug={c.slug} onChanged={() => void reload()} /> : null}
      {tab === "settings" ? <ShopInfo shop={data} busy={busy} save={save} /> : null}
      {upgrade ? (
        <Modal open onClose={() => setUpgrade(false)} title="The Shop comes with Pro" size="sm">
          <div className="space-y-4 text-center">
            <span className="relative mx-auto mt-3 inline-flex h-10 items-center gap-2 rounded-full bg-accent px-4 text-[14px] font-extrabold text-black"><Icon name="bag" size={16} /> {data.name}</span>
            <p className="text-[14px] text-ink-muted">{data.trialEndsAt ? "Your free trial has ended. " : ""}Sell to your members with a shop on Pro: products with photos and discounts, digital downloads, decorations and your shop&apos;s numbers.</p>
            <p className="text-[22px] font-extrabold">₦{data.proPrice.toLocaleString("en-NG")}<span className="text-[14px] font-semibold text-ink-muted"> / month</span></p>
            <Link href="/settings?tab=plan" className="flex h-12 items-center justify-center rounded-full bg-accent text-[15px] font-extrabold text-black">Upgrade to Pro</Link>
            <button type="button" onClick={() => setUpgrade(false)} className="text-[13px] font-bold text-ink-muted">Not now</button>
          </div>
        </Modal>
      ) : null}
      {decorating ? <DecorPicker slug={c.slug} onClose={() => setDecorating(false)} onChanged={() => void reload()} /> : null}
    </div>
  );
}

function Overview({ slug, shop, onProducts }: { slug: string; shop: ShopDTO; onProducts: () => void }) {
  const stats = useApi(() => CommunityService.shopStats(slug), [slug], { key: `shop-stats:${slug}` });
  const [range, setRange] = useState<7 | 30>(7);
  const s = stats.data;
  const totals = s ? (range === 7 ? s.last7 : s.last30) : null;
  const days = s ? s.days.slice(-range) : [];
  const peak = Math.max(1, ...days.map((d) => d.views));
  const live = shop.items.filter((x) => !x.hidden && !x.soldOut).length;
  const onSaleN = shop.items.filter((x) => onSale(x)).length;
  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        <Chip on={range === 7} onClick={() => setRange(7)}>Last 7 days</Chip>
        <Chip on={range === 30} onClick={() => setRange(30)}>Last 30 days</Chip>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { n: totals?.views ?? 0, l: "Views" },
          { n: totals?.leads ?? 0, l: "Leads" },
          { n: totals && totals.views ? Math.round((totals.leads / totals.views) * 100) : 0, l: "Lead rate", pct: true },
          { n: live, l: "Live items" },
          ...(shop.items.some((x) => x.kind === "digital") ? [{ n: shop.items.reduce((a, x) => a + (x.sales ?? 0), 0), l: "Digital sales" }, { n: shop.items.reduce((a, x) => a + (x.hypeEarned ?? 0), 0), l: "Hype earned" }] : []),
        ].map((x: { n: number; l: string; pct?: boolean }) => (
          <div key={x.l} className="rounded-[20px] bg-surface p-4">
            <p className="text-[24px] font-extrabold">{x.n.toLocaleString("en-NG")}{x.pct ? "%" : ""}</p>
            <p className="text-[13px] text-ink-muted">{x.l}</p>
          </div>
        ))}
      </div>
      {/* views a day (bars) and leads (lime) */}
      <div className="rounded-[20px] bg-surface p-4">
        <div className="mb-3 flex items-center justify-between">
          <p className="text-[15px] font-extrabold">Views and leads</p>
          <p className="flex items-center gap-3 text-[12px] text-ink-muted">
            <span className="flex items-center gap-1"><span className="size-2.5 rounded-full bg-line" /> Views</span>
            <span className="flex items-center gap-1"><span className="size-2.5 rounded-full bg-accent" /> Leads</span>
          </p>
        </div>
        {stats.loading && !s ? (
          <RowSkeleton rows={2} />
        ) : (
          <div className="flex h-32 items-end gap-1">
            {days.map((d) => (
              <div key={d.day} className="relative flex h-full flex-1 items-end" title={`${shortDate(d.day)}: ${d.views} views, ${d.leads} leads`}>
                <div className="w-full rounded-t-full bg-line" style={{ height: `${(d.views / peak) * 100}%`, minHeight: d.views ? 4 : 2 }} />
                {d.leads ? <div className="absolute bottom-0 left-1/2 w-1/2 -translate-x-1/2 rounded-t-full bg-accent" style={{ height: `${(d.leads / peak) * 100}%`, minHeight: 4 }} /> : null}
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-[20px] bg-surface p-4">
          <p className="mb-2 text-[15px] font-extrabold">Top items</p>
          {s?.top.length ? (
            <ul className="space-y-2">
              {s.top.map((x, i) => (
                <li key={x.id} className="flex items-center gap-3">
                  <span className="w-4 text-[13px] font-bold text-ink-muted">{i + 1}</span>
                  <div className="size-10 shrink-0 overflow-hidden rounded-full bg-raised">{x.imageUrl ? <img src={img(x.imageUrl, 80)} alt="" className="size-full object-cover" /> : null}</div>
                  <p className="min-w-0 flex-1 truncate text-[14px] font-semibold">{x.name}</p>
                  <p className="text-[12px] text-ink-muted">{x.views} views · {x.leads} {x.leads === 1 ? "lead" : "leads"}</p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[13px] text-ink-muted">Once people look at your items, the best ones show here.</p>
          )}
        </div>
        <div className="rounded-[20px] bg-surface p-4">
          <p className="mb-2 text-[15px] font-extrabold">Your items</p>
          <ul className="space-y-1.5 text-[14px]">
            <li className="flex justify-between"><span className="text-ink-muted">All</span><b>{shop.items.length}</b></li>
            <li className="flex justify-between"><span className="text-ink-muted">Live</span><b>{live}</b></li>
            <li className="flex justify-between"><span className="text-ink-muted">On sale</span><b>{onSaleN}</b></li>
            <li className="flex justify-between"><span className="text-ink-muted">Sold out</span><b>{shop.items.filter((x) => x.soldOut).length}</b></li>
            <li className="flex justify-between"><span className="text-ink-muted">Hidden</span><b>{shop.items.filter((x) => x.hidden).length}</b></li>
          </ul>
          <Button size="sm" className="mt-3" onClick={onProducts}>Manage products</Button>
        </div>
      </div>
    </div>
  );
}

function Products({ slug, shop, reload }: { slug: string; shop: ShopDTO; reload: () => Promise<unknown> | void }) {
  const toast = useToast();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<ShopStatus>("all");
  const [editing, setEditing] = useState<ShopItemDTO | "new" | null>(null);
  const shown = useMemo(() => searchShop(shop.items, { text: q }).filter((x) => statusMatch(x, status)), [shop.items, q, status]);
  const patch = async (x: ShopItemDTO, p: Partial<ShopItemInput>) => {
    try {
      await CommunityService.updateShopItem(slug, x.id, p);
      void reload();
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  };
  const remove = async (x: ShopItemDTO) => {
    if (!window.confirm(`Remove “${x.name}” from the shop? This can't be undone.`)) return;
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
        <div className="relative min-w-[200px] flex-1">
          <Icon name="search" size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-ink-muted" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search your products" className="h-10 w-full rounded-full bg-raised pl-10 pr-4 text-[14px] outline-none" />
        </div>
        <Button variant="primary" onClick={() => setEditing("new")}><Icon name="plus" size={15} /> Add product</Button>
      </div>
      {shop.storage && shop.items.some((x) => x.kind === "digital") ? (
        <div className="rounded-[16px] bg-surface p-3">
          <div className="mb-1.5 flex justify-between text-[12px]"><span className="font-bold">Files for digital items</span><span className="text-ink-muted">{fileSize(shop.storage.used)} of {fileSize(shop.storage.cap)}</span></div>
          <div className="h-2 overflow-hidden rounded-full bg-raised"><div className="h-full rounded-full bg-accent" style={{ width: `${Math.min(100, (shop.storage.used / shop.storage.cap) * 100)}%` }} /></div>
        </div>
      ) : null}
      <div className="flex gap-2 overflow-x-auto">
        {SHOP_STATUSES.map((s) => (
          <Chip key={s.id} on={status === s.id} onClick={() => setStatus(s.id)}>{s.label}</Chip>
        ))}
      </div>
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
      {editing ? <ProductForm slug={slug} item={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={() => (setEditing(null), void reload())} /> : null}
    </div>
  );
}

/** Buyers' reports on items (to the owner and admins, not Klique): what, why, who; open the item or dismiss. */
function Reports({ slug, onChanged }: { slug: string; onChanged: () => void }) {
  const toast = useToast();
  const { data, loading, error, reload } = useApi(() => CommunityService.shopReports(slug), [slug], { key: `shop-reports:${slug}` });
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
    </ul>
  );
}

function ShopInfo({ shop, busy, save }: { shop: ShopDTO; busy: boolean; save: (p: { name?: string; tagline?: string; phone?: string | null }) => Promise<void> }) {
  const [name, setName] = useState(shop.name);
  const [tagline, setTagline] = useState(shop.tagline);
  const [phone, setPhone] = useState(shop.phone ?? "");
  const changed = name.trim() !== shop.name || tagline.trim() !== shop.tagline || phone !== (shop.phone ?? "");
  return (
    <div className="space-y-4 rounded-[20px] bg-surface p-5">
      <TextField label="Shop name" value={name} maxLength={30} onChange={(e) => setName(e.target.value)} />
      <TextField label="Tagline (optional)" hint="A line under the name, like “Jerseys, caps and match-day gear”." value={tagline} maxLength={80} onChange={(e) => setTagline(e.target.value)} />
      <TextField label="Phone for calls and WhatsApp (optional)" hint="Without one, buyers message you on Klique." value={phone} maxLength={24} inputMode="tel" onChange={(e) => setPhone(e.target.value)} />
      <Button variant="primary" disabled={!changed || busy || name.trim().length < 2} onClick={() => void save({ name: name.trim(), tagline: tagline.trim(), phone: phone || null })}>Save</Button>
    </div>
  );
}

/** Photos: up to 8, the first is the cover. Add several at once, remove, or move one to the front. */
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
      <p className="mb-1.5 text-sm font-medium">Photos <span className="text-ink-muted">({value.length}/{SHOP_MAX_PHOTOS}, the first is the cover)</span></p>
      <div className="grid grid-cols-4 gap-2">
        {value.map((u, i) => (
          <div key={u} className="group relative aspect-square overflow-hidden rounded-[16px] bg-raised">
            <img src={img(u, 200)} alt="" className="size-full object-cover" />
            {i === 0 ? <span className="absolute left-1.5 top-1.5 rounded-full bg-accent px-2 text-[10px] font-extrabold text-black">Cover</span> : null}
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
function DigitalFiles({ slug, itemId, files, setFiles, pending, setPending }: { slug: string; itemId: string | null; files: ShopFileDTO[]; setFiles: (f: ShopFileDTO[]) => void; pending: File[]; setPending: (f: File[]) => void }) {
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
      <p className="text-[14px] font-bold">Files buyers get</p>
      <p className="text-[12px] text-ink-muted">Buyers unlock this item with Hype ({files.length + pending.length}/{SHOP_FILES_PER_ITEM} files, up to 500 MB each). Your community gets 90%, paid out through Payouts.</p>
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

const STEPS = ["Photos", "Details", "Price", "Publish"] as const;

/** Add or edit a product, a step at a time: photos → details → price and discount → publish. */
export function ProductForm({ slug, item, onClose, onSaved }: { slug: string; item: ShopItemDTO | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [step, setStep] = useState(0);
  const [images, setImages] = useState<string[]>(item?.images ?? []);
  const [name, setName] = useState(item?.name ?? "");
  const [kind, setKind] = useState<"physical" | "digital">(item?.kind ?? "physical");
  const [category, setCategory] = useState(item?.category ?? "");
  const [description, setDescription] = useState(item?.description ?? "");
  const [price, setPrice] = useState(item ? String(item.price) : "");
  const [discount, setDiscount] = useState(item?.salePrice != null);
  const [mode, setMode] = useState<"price" | "pct">("price");
  const [sale, setSale] = useState(item?.salePrice != null ? String(item.salePrice) : "");
  const [pct, setPct] = useState(item?.salePrice != null && item.price ? String(discountPct(item.price, item.salePrice)) : "");
  const [ends, setEnds] = useState(item?.saleEndsAt ? item.saleEndsAt.slice(0, 10) : "");
  const [hidden, setHidden] = useState(item?.hidden ?? false);
  const [soldOut, setSoldOut] = useState(item?.soldOut ?? false);
  const [busy, setBusy] = useState(false);
  // digital: files already on it, and new ones picked (uploaded after the item is saved)
  const [files, setFiles] = useState<ShopFileDTO[]>(item?.files ?? []);
  const [pending, setPending] = useState<File[]>([]);
  const [progress, setProgress] = useState<string | null>(null);
  const p = Math.floor(Number(price) || 0);
  const salePrice = !discount ? null : mode === "price" ? Math.floor(Number(sale) || 0) : Math.round(p * (1 - Math.min(99, Math.max(1, Number(pct) || 0)) / 100));
  const problem = step === 1 && name.trim().length < 2 ? "Give it a name." : step === 2 && discount && (salePrice == null || salePrice >= p) ? "The sale price has to be lower than the price." : null;
  const save = async () => {
    const input: ShopItemInput = {
      name: name.trim(),
      kind,
      category: category.trim(),
      description: description.trim(),
      price: p,
      salePrice,
      saleEndsAt: discount && ends ? new Date(`${ends}T23:59:00`).toISOString() : null,
      images,
      hidden,
      soldOut,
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
  return (
    <Modal open onClose={onClose} title={item ? "Edit product" : "Add a product"} size="md">
      <div className="space-y-5">
        {/* the steps: any one can be opened when editing */}
        <div className="flex gap-1.5">
          {STEPS.map((s, i) => (
            <button key={s} type="button" disabled={!item && i > step} onClick={() => setStep(i)} className={cx("h-8 flex-1 rounded-full text-[12px] font-bold", i === step ? "bg-ink text-canvas" : i < step || item ? "bg-raised text-ink" : "bg-raised text-ink-muted opacity-60")}>
              {i + 1}. {s}
            </button>
          ))}
        </div>
        {step === 0 ? <PhotosField value={images} onChange={setImages} /> : null}
        {step === 1 ? (
          <div className="space-y-4">
            <TextField label="Name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Club jersey 2026" />
            <div>
              <p className="mb-1.5 text-sm font-medium">Kind</p>
              <div className="flex gap-2">
                <Chip on={kind === "physical"} onClick={() => setKind("physical")}>📦 Physical</Chip>
                <Chip on={kind === "digital"} onClick={() => setKind("digital")}>💾 Digital</Chip>
              </div>
              <p className="mt-1.5 text-[12px] text-ink-muted">{kind === "physical" ? "Something you hand over or deliver." : "A file, a link, a lesson. Buyers still contact you to buy it for now."}</p>
            </div>
            <TextField label="Category (optional)" value={category} onChange={(e) => setCategory(e.target.value)} maxLength={24} placeholder="Jerseys" />
            <TextArea label="Description (optional)" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={600} counter={600} placeholder="Sizes, colours, how you deliver…" />
          </div>
        ) : null}
        {step === 2 ? (
          <div className="space-y-4">
            <TextField label="Price in naira (0 for free)" value={price} inputMode="numeric" onChange={(e) => setPrice(e.target.value.replace(/[^\d]/g, "").slice(0, 9))} placeholder="15000" />
            <Switch checked={discount} onChange={setDiscount} label="Discount" hint="Shows the old price struck through and a −% badge. Members hear about it (at most once a day)." />
            {discount ? (
              <div className="space-y-3 rounded-[16px] bg-raised p-4">
                <div className="flex gap-2">
                  <Chip on={mode === "price"} onClick={() => setMode("price")}>Sale price</Chip>
                  <Chip on={mode === "pct"} onClick={() => setMode("pct")}>Percent off</Chip>
                </div>
                {mode === "price" ? (
                  <TextField label="Sale price in naira" value={sale} inputMode="numeric" onChange={(e) => setSale(e.target.value.replace(/[^\d]/g, "").slice(0, 9))} placeholder="12000" />
                ) : (
                  <TextField label="Percent off" value={pct} inputMode="numeric" onChange={(e) => setPct(e.target.value.replace(/[^\d]/g, "").slice(0, 2))} placeholder="20" />
                )}
                <TextField label="Ends on (optional)" type="date" value={ends} min={new Date().toISOString().slice(0, 10)} onChange={(e) => setEnds(e.target.value)} />
                {salePrice != null && p > 0 && salePrice < p ? <p className="text-[13px]">Buyers see <Price x={{ price: p, salePrice, saleEndsAt: null }} /></p> : null}
              </div>
            ) : null}
          </div>
        ) : null}
        {step === 3 ? (
          <div className="space-y-4">
            <div className="flex gap-3 rounded-[16px] bg-raised p-3">
              <div className="size-20 shrink-0 overflow-hidden rounded-[14px] bg-surface">{images[0] ? <img src={img(images[0], 160)} alt="" className="size-full object-cover" /> : null}</div>
              <div className="min-w-0">
                <p className="truncate text-[15px] font-bold">{name || "No name yet"}</p>
                <Price x={{ price: p, salePrice, saleEndsAt: null }} />
                <p className="text-[12px] text-ink-muted">{kind === "digital" ? "Digital" : "Physical"}{category ? ` · ${category}` : ""} · {images.length} {images.length === 1 ? "photo" : "photos"}</p>
              </div>
            </div>
            {kind === "digital" ? (
              <DigitalFiles slug={slug} itemId={item?.id ?? null} files={files} setFiles={setFiles} pending={pending} setPending={setPending} />
            ) : null}
            {progress ? <p className="text-[13px] text-ink-muted">{progress}</p> : null}
            <Switch checked={!hidden} onChange={(v) => setHidden(!v)} label="Show in the shop" hint={item ? "Off hides it from buyers." : "Members hear about new products (at most once a day)."} />
            <Switch checked={soldOut} onChange={setSoldOut} label="Sold out" hint="Buyers still see it, marked Sold out." />
          </div>
        ) : null}
        {problem ? <p className="text-[13px] text-danger">{problem}</p> : null}
        <div className="flex gap-2">
          {step > 0 ? <Button onClick={() => setStep(step - 1)}>Back</Button> : null}
          <div className="flex-1" />
          {item && step < 3 ? <Button variant="ghost" disabled={busy || name.trim().length < 2} onClick={() => void save()}>Save now</Button> : null}
          {step < 3 ? (
            <Button variant="primary" disabled={!!problem} onClick={() => setStep(step + 1)}>Next</Button>
          ) : (
            <Button variant="primary" disabled={busy || name.trim().length < 2 || (discount && (salePrice == null || salePrice >= p))} onClick={() => void save()}>{item ? "Save product" : hidden ? "Save" : "Publish"}</Button>
          )}
        </div>
      </div>
    </Modal>
  );
}

/** The owner's decorations for the Shop button, paid with Hype for 30 days (Admin → Plans → Shop sets the prices). */
function DecorPicker({ slug, onClose, onChanged }: { slug: string; onClose: () => void; onChanged: () => void }) {
  const toast = useToast();
  const { data, loading, error, reload, setData } = useApi(() => CommunityService.shopDecor(slug), [slug], { key: `shop-decor:${slug}` });
  const [busy, setBusy] = useState<string | null>(null);
  const put = async (key: string | null, o?: ShopDecorOfferDTO) => {
    if (o && !data?.free && !window.confirm(`Put the ${o.name} on your Shop button for 30 days, for ${o.price.toLocaleString("en-NG")} Hype?`)) return;
    setBusy(key ?? "off");
    try {
      setData((await CommunityService.setShopDecor(slug, key)).data);
      onChanged();
      toast(key ? "Your Shop button is decorated" : "Decoration taken off", "success");
    } catch (e) {
      toast(errorMessage(e), "error");
    }
    setBusy(null);
  };
  const open = !!data && (data.hypeOn || data.free);
  return (
    <Modal open onClose={onClose} title="Decorate your Shop button" size="md">
      {loading && !data ? (
        <RowSkeleton rows={3} />
      ) : error || !data ? (
        <ErrorState message={error} onRetry={reload} />
      ) : (
        <div className="space-y-4">
          <p className="text-[13px] text-ink-muted">
            {open ? `Something for the season on your Shop button, for 30 days. ${data.free ? "Free for site admins." : `You have ${data.balance.toLocaleString("en-NG")} Hype.`}` : "Coming soon: decorations are bought with Hype."}
            {data.current ? ` On now: ${shopDecor(data.current.key)?.name ?? ""}, until ${shortDate(data.current.until)}.` : ""}
          </p>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {data.offers.filter((o) => o.on || data.free).map((o) => {
              const current = data.current?.key === o.key;
              return (
                <li key={o.key} className={cx("flex flex-col items-center gap-2 rounded-[20px] bg-raised p-4 pt-6", current && "ring-2 ring-accent")}>
                  <span className="relative inline-flex h-9 items-center gap-1.5 rounded-full bg-accent px-3 text-[13px] font-extrabold text-black">
                    <DecorArt decor={o.key} />
                    <Icon name="bag" size={14} /> Shop
                  </span>
                  <p className="text-[14px] font-bold">{o.name}</p>
                  <p className="text-[12px] text-ink-muted">{o.season} · {o.price.toLocaleString("en-NG")} Hype</p>
                  <Button size="sm" variant={current ? "ghost" : "primary"} disabled={!open || !!busy} onClick={() => void put(o.key, o)}>{!open ? "Coming soon" : current ? "Add 30 days" : "Put on"}</Button>
                </li>
              );
            })}
          </ul>
          {data.current ? <Button variant="ghost" disabled={!!busy} onClick={() => void put(null)}>Take it off</Button> : null}
        </div>
      )}
    </Modal>
  );
}

/* --------------------------- the buyers' side --------------------------- */

/** The buyers' page: search, price range, sort; items two or three across; an item opens with its photos. */
export function ShopPage({ slug }: { slug: string }) {
  const { user } = useAuth();
  const toast = useToast();
  const router = useRouter();
  const sp = useSearchParams();
  const { data, loading, error, reload } = useApi(() => CommunityService.shop(slug), [slug], { key: `shop:${slug}` });
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState<string | null>(sp.get("item"));
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<ShopSort>("new");
  const [kind, setKind] = useState<"all" | "physical" | "digital">("all");
  const [min, setMin] = useState("");
  const [max, setMax] = useState("");
  const [filters, setFilters] = useState(false);
  const shown = useMemo(() => (data ? searchShop(data.items, { text: q, sort, kind, min: min ? Number(min) : null, max: max ? Number(max) : null }) : []), [data, q, sort, kind, min, max]);
  if (loading && !data) return <div className="p-4"><RowSkeleton rows={4} /></div>;
  if (error || !data) return <div className="p-4"><ErrorState message={error} onRetry={reload} /></div>;
  const shop: ShopDTO = data;
  const open = shop.items.find((x) => x.id === openId) ?? null;
  const hasDigital = shop.items.some((x) => x.kind === "digital");
  const messageSeller = async (handle: string, text: string, id: string) => {
    void CommunityService.countShopItem(slug, id, "tap").catch(() => {});
    try {
      const res = await MessageService.start(handle, text);
      router.push(`/messages/${res.data.conversation.id}`);
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  };
  const show = (x: ShopItemDTO) => {
    setOpenId(x.id);
    void CommunityService.countShopItem(slug, x.id, "view").catch(() => {});
  };
  const filtered = !!(q || min || max || kind !== "all" || sort !== "new");
  return (
    <div className="mx-auto flex min-h-[calc(100dvh-4rem)] max-w-3xl flex-col gap-4 p-4">
      <div className="flex items-center gap-3">
        <Link href={`/communities/${slug}`} className="grid size-10 place-items-center rounded-full bg-raised" aria-label="Back"><Icon name="chevron-left" size={18} /></Link>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[22px] font-extrabold">{shop.name}</h1>
          <p className="truncate text-[13px] text-ink-muted">{shop.tagline || shop.community.name}</p>
        </div>
        {shop.canManage ? <Link href={`/communities/${slug}?settings=shop`} className="inline-flex h-10 items-center rounded-full bg-raised px-4 text-[13px] font-bold">Manage</Link> : null}
      </div>
      {!shop.on ? <p className="rounded-[20px] bg-surface p-3 text-[14px] text-ink-muted">The shop is closed. Only you and the admins can see it.</p> : null}
      {/* search, then the filters */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Icon name="search" size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-ink-muted" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${shop.name}`} className="h-11 w-full rounded-full bg-raised pl-10 pr-4 text-[15px] outline-none" />
        </div>
        <button type="button" onClick={() => setFilters((f) => !f)} aria-label="Filters" className={cx("grid size-11 place-items-center rounded-full", filters ? "bg-ink text-canvas" : "bg-raised")}><Icon name="sliders" size={17} /></button>
      </div>
      <div className="flex gap-2 overflow-x-auto pb-1">
        {SHOP_SORTS.map((s) => (
          <Chip key={s.id} on={sort === s.id} onClick={() => setSort(s.id)}>{s.label}</Chip>
        ))}
      </div>
      {filters ? (
        <div className="space-y-3 rounded-[20px] bg-surface p-4">
          <p className="text-[13px] font-bold">Price (₦)</p>
          <div className="flex items-center gap-2">
            <input value={min} inputMode="numeric" onChange={(e) => setMin(e.target.value.replace(/[^\d]/g, ""))} placeholder="Min" className="h-10 w-full rounded-full bg-raised px-4 text-[14px] outline-none" />
            <span className="text-ink-muted">–</span>
            <input value={max} inputMode="numeric" onChange={(e) => setMax(e.target.value.replace(/[^\d]/g, ""))} placeholder="Max" className="h-10 w-full rounded-full bg-raised px-4 text-[14px] outline-none" />
          </div>
          {hasDigital ? (
            <div className="flex gap-2">
              <Chip on={kind === "all"} onClick={() => setKind("all")}>All</Chip>
              <Chip on={kind === "physical"} onClick={() => setKind("physical")}>Physical</Chip>
              <Chip on={kind === "digital"} onClick={() => setKind("digital")}>Digital</Chip>
            </div>
          ) : null}
          {filtered ? <button type="button" onClick={() => (setQ(""), setMin(""), setMax(""), setKind("all"), setSort("new"))} className="text-[13px] font-bold underline">Clear all</button> : null}
        </div>
      ) : null}
      {shown.length === 0 ? (
        <EmptyState icon="bag" title={shop.items.length ? "Nothing matches" : "Nothing here yet"}>{shop.items.length ? "Try another search or price." : "Check back soon."}</EmptyState>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {shown.map((x) => (
            <li key={x.id}>
              <button type="button" onClick={() => show(x)} className="block w-full overflow-hidden rounded-[22px] bg-surface text-left">
                <div className="relative aspect-square bg-raised">
                  {x.imageUrl ? <img src={img(x.imageUrl, 500)} alt="" className={cx("size-full object-cover", x.soldOut && "opacity-50")} /> : null}
                  {onSale(x) ? <span className="absolute left-2 top-2 rounded-full bg-accent px-2 py-0.5 text-[11px] font-extrabold text-black">−{discountPct(x.price, x.salePrice!)}%</span> : null}
                  {x.soldOut ? <span className="absolute right-2 top-2 rounded-full bg-black/70 px-2 py-0.5 text-[11px] font-bold text-white">Sold out</span> : null}
                  {x.images.length > 1 ? <span className="absolute bottom-2 right-2 rounded-full bg-black/60 px-2 text-[11px] font-bold text-white">1/{x.images.length}</span> : null}
                </div>
                <div className="space-y-0.5 p-3">
                  <p className="truncate text-[15px] font-bold">{x.name}</p>
                  <Price x={x} />
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}
      {open ? (
        <Modal open onClose={() => setOpenId(null)} title={open.name} size="md">
          <ItemView shop={shop} x={open} slug={slug} canReport={!!user && !shop.canManage} canMessage={!!shop.seller && user?.id !== shop.seller.id} onMessage={() => void messageSeller(shop.seller!.handle, `Hi, I'm interested in “${open.name}” from ${shop.name}.`, open.id)} onLead={() => void CommunityService.countShopItem(slug, open.id, "tap").catch(() => {})} />
        </Modal>
      ) : null}
      {/* owner and admins: a round lime + to add a product, right here */}
      {shop.canManage ? (
        <button type="button" aria-label="Add product" onClick={() => setAdding(true)} className="fixed bottom-6 right-6 z-30 grid size-14 place-items-center rounded-full bg-accent text-black shadow-lg">
          <Icon name="plus" size={24} />
        </button>
      ) : null}
      {adding ? <ProductForm slug={slug} item={null} onClose={() => setAdding(false)} onSaved={() => (setAdding(false), void reload())} /> : null}
      {/* always at the very bottom of the page */}
      <p className="mt-auto pt-4 text-center text-[12px] text-ink-muted">Physical items are sold directly by the seller. Klique doesn&apos;t handle these payments or deliveries.</p>
    </div>
  );
}

/**
 * A digital item in Klique: "Unlock for N Hype" (or free), then its files to download. Bought once, yours for good, no
 * refunds. The seller and admins download theirs from here too.
 */
function Unlock({ shop, x, slug }: { shop: ShopDTO; x: ShopItemDTO; slug: string }) {
  const toast = useToast();
  const { user, requireAuth } = useAuth();
  const [item, setItem] = useState(x);
  const [busy, setBusy] = useState(false);
  const files = item.files ?? [];
  const unlock = async () => {
    if (!requireAuth()) return;
    if (item.hype && !window.confirm(`Unlock ${item.name} for ${item.hype.toLocaleString("en-NG")} Hype? It's yours for good. Hype isn't refunded.`)) return;
    setBusy(true);
    try {
      setItem((await CommunityService.unlockShopItem(slug, item.id)).data);
      toast("Unlocked: it's in My purchases too", "success");
    } catch (e) {
      toast(errorMessage(e), "error");
    }
    setBusy(false);
  };
  if (item.bought || (shop.canManage && files.length)) {
    return (
      <div className="space-y-2 rounded-[20px] bg-raised p-4">
        <p className="text-[14px] font-bold">{shop.canManage ? "The files buyers get" : "Yours: download it any time"}</p>
        <ul className="space-y-1.5">
          {files.map((f) => (
            <li key={f.key}>
              <button type="button" onClick={() => void downloadFile(slug, item.id, f.key, toast)} className="flex w-full items-center gap-2 rounded-full bg-surface px-4 py-2.5 text-left text-[14px] hover:bg-line">
                <Icon name="download" size={15} /> <span className="min-w-0 flex-1 truncate font-semibold">{f.name}</span> <span className="text-[12px] text-ink-muted">{fileSize(f.size)}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    );
  }
  if (!user || item.soldOut) return null;
  const off = !!item.hype && !shop.hypeOn;
  return (
    <div className="space-y-1.5">
      <button type="button" disabled={busy || off} onClick={() => void unlock()} className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-accent px-5 text-[15px] font-extrabold text-black disabled:opacity-50">
        <Icon name="download" size={16} /> {off ? "Unlocking with Hype is coming soon" : item.hype ? `Unlock for ${item.hype.toLocaleString("en-NG")} Hype` : "Get it free"}
      </button>
      <p className="text-center text-[12px] text-ink-muted">{item.fileCount} {item.fileCount === 1 ? "file" : "files"} to download. Yours for good; Hype isn&apos;t refunded.</p>
    </div>
  );
}

/** One item: its photos (arrows and thumbnails), price, words, and Message / WhatsApp / Call. */
function ItemView({ shop, x, slug, canReport, canMessage, onMessage, onLead }: { shop: ShopDTO; x: ShopItemDTO; slug: string; canReport: boolean; canMessage: boolean; onMessage: () => void; onLead: () => void }) {
  const toast = useToast();
  const [i, setI] = useState(0);
  const [reporting, setReporting] = useState(false);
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
  const photo = x.images[i] ?? x.imageUrl;
  return (
    <div className="space-y-4">
      {photo ? (
        <div className="space-y-2">
          <div className="relative overflow-hidden rounded-[22px] bg-raised">
            <img src={img(photo, 900)} alt="" className="aspect-square w-full object-cover" />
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
                  <img src={img(u, 120)} alt="" className="size-full object-cover" />
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
      <div className="space-y-1">
        <p className="text-[12px] font-extrabold uppercase tracking-wide text-ink-muted">{x.kind === "digital" ? "Digital" : "Physical"}{x.category ? ` · ${x.category}` : ""}</p>
        <Price x={x} big />
        {onSale(x) && x.saleEndsAt ? <p className="text-[12px] text-ink-muted">Sale ends {shortDate(x.saleEndsAt)}</p> : null}
        {x.soldOut ? <p className="text-[13px] font-bold">Sold out: ask the seller when it&apos;s back.</p> : null}
      </div>
      {x.description ? <p className="whitespace-pre-line text-[14px] leading-relaxed">{x.description}</p> : null}
      {shop.seller ? (
        <div className="flex items-center gap-2 rounded-[18px] bg-raised p-3 text-[13px]">
          <Avatar name={shop.seller.displayName} src={shop.seller.avatarUrl} size={32} />
          <div className="min-w-0">
            <p className="font-bold">Sold by {shop.seller.displayName}</p>
            <p className="text-ink-muted">{shop.community.name}</p>
          </div>
        </div>
      ) : null}
      {x.hype != null ? <Unlock shop={shop} x={x} slug={slug} /> : null}
      <div className="flex flex-wrap gap-2">
        {canMessage ? <button type="button" onClick={onMessage} className="inline-flex h-11 flex-1 items-center justify-center rounded-full bg-accent px-5 text-[15px] font-extrabold text-black">Message seller</button> : null}
        {shop.phone ? (
          <>
            <a href={waLink(shop.phone, `Hi, I'm interested in “${x.name}” from ${shop.name} on Klique.`)} target="_blank" rel="noreferrer" onClick={onLead} className="inline-flex h-11 items-center rounded-full bg-raised px-5 text-[15px] font-bold">WhatsApp</a>
            <a href={`tel:${shop.phone}`} onClick={onLead} className="inline-flex h-11 items-center rounded-full bg-raised px-5 text-[15px] font-bold">Call</a>
          </>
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
      <p className="text-[12px] text-ink-muted">
        You pay the seller directly. Klique isn&apos;t part of the sale.
        {canReport && !reporting ? <> <button type="button" onClick={() => setReporting(true)} className="font-bold text-ink underline">Report</button></> : null}
      </p>
    </div>
  );
}

/* ------------------------------- admin ------------------------------- */

/** Admin → Plans → Shop: "Shop needs Pro", and the Shop button decorations (price in Hype for 30 days, on or off). */
export function ShopNeedsPro() {
  const toast = useToast();
  const { data, setData } = useApi(() => AdminService.shop(), [], { key: "admin:shop" });
  const [busy, setBusy] = useState(false);
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [trial, setTrial] = useState<string | null>(null);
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
    <Panel title="Shop">
      <div className="space-y-4 p-4">
        <Switch checked={!!data?.needsPro} disabled={!data || busy} onChange={(v) => void set({ needsPro: v })} label="Shop needs Pro" hint="On: a community's owner needs Pro for its shop, after a free trial. Off: every community's shop is free." />
        <div className="flex flex-wrap items-center gap-3">
          <label htmlFor="shop-trial" className="text-sm font-medium">Free trial</label>
          <input
            id="shop-trial"
            value={trial ?? String(data?.trialDays ?? "")}
            inputMode="numeric"
            onChange={(e) => setTrial(e.target.value.replace(/[^\d]/g, "").slice(0, 3))}
            onBlur={() => trial !== null && trial !== "" && Number(trial) !== data?.trialDays && void set({ trialDays: Math.min(365, Number(trial)) })}
            className="h-9 w-20 rounded-full bg-raised px-3 text-right text-[14px] outline-none"
          />
          <span className="text-[13px] text-ink-muted">days, from when a community first opens its shop (0: no trial)</span>
        </div>
        <div>
          <p className="text-sm font-medium">Shop button decorations</p>
          <p className="mb-2 text-[13px] text-ink-muted">Owners buy these with Hype, for 30 days at a time.</p>
          <ul className="divide-y divide-line rounded-control border border-line">
            {(data?.decor ?? []).map((o) => (
              <li key={o.key} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
                <span className="relative ml-2 mt-2 inline-flex h-8 items-center gap-1 rounded-full bg-accent px-3 text-[12px] font-extrabold text-black">
                  <DecorArt decor={o.key} />
                  Shop
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[14px] font-semibold">{o.name}</p>
                  <p className="text-[12px] text-ink-muted">{o.season}</p>
                </div>
                <input
                  aria-label={`${o.name} price in Hype`}
                  value={prices[o.key] ?? String(o.price)}
                  inputMode="numeric"
                  onChange={(e) => setPrices((p) => ({ ...p, [o.key]: e.target.value.replace(/[^\d]/g, "").slice(0, 7) }))}
                  onBlur={() => {
                    const v = Number(prices[o.key]);
                    if (prices[o.key] !== undefined && v >= 1 && v !== o.price) void set({ decor: { [o.key]: { price: v } } });
                  }}
                  className="h-9 w-24 rounded-full bg-raised px-3 text-right text-[14px] outline-none"
                />
                <span className="text-[12px] text-ink-muted">Hype</span>
                <Switch checked={o.on} disabled={busy} onChange={(v) => void set({ decor: { [o.key]: { on: v } } })} label={o.on ? "On sale" : "Off"} />
              </li>
            ))}
          </ul>
        </div>
      </div>
    </Panel>
  );
}

/* ------------------------------ My purchases ------------------------------ */

/** Everything you unlocked in community shops, with its files to download (the website's My purchases). */
export function MyPurchases() {
  const toast = useToast();
  const { data, loading, error, reload } = useApi(() => CommunityService.myShopPurchases(), [], { key: "my-shop-purchases" });
  return (
    <div className="mx-auto max-w-2xl space-y-4 p-4">
      <h1 className="text-[24px] font-extrabold">My purchases</h1>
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
                  <p className="truncate text-[15px] font-bold">{p.item.name}</p>
                  <Link href={`/communities/${p.community.slug}/shop?item=${p.item.id}`} className="text-[13px] text-ink-muted hover:underline">{p.shopName} · {p.community.name}</Link>
                  <p className="text-[12px] text-ink-muted">{p.hype ? `${p.hype.toLocaleString("en-NG")} Hype` : "Free"} · {shortDate(p.createdAt)}</p>
                </div>
              </div>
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
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
