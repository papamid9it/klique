"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { errorMessage } from "@/app/ApiCore";
import { AdminService } from "@/app/services/AdminService";
import { CommunityService } from "@/app/services/CommunityService";
import { MessageService } from "@/app/services/MessageService";
import { Panel } from "@/components/domain/admin/AdminParts";
import { useAuth } from "@/components/providers/AuthProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { Switch, TextArea, TextField } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { ImageField } from "@/components/ui/ImageField";
import { Modal } from "@/components/ui/Modal";
import { RowSkeleton } from "@/components/ui/Skeleton";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { useApi } from "@/lib/hooks/useApi";
import type { CommunityDTO, ShopDTO, ShopItemDTO } from "@/lib/types";

/*
 * A community's Shop on the website (Dec 2026; server/services/shop.service): the seller's dashboard in community
 * settings (open it, rename it, its number, items with their views and taps), the buyers' page, and Admin → Plans'
 * "Shop needs Pro". Physical items only: buyers message or call the seller; nothing is paid on Klique.
 */

const naira = (n: number) => (n ? `₦${n.toLocaleString("en-NG")}` : "Free");
const waLink = (phone: string, text: string) => `https://wa.me/${phone.replace(/[^\d]/g, "")}?text=${encodeURIComponent(text)}`;

/** Community settings → Shop: the seller's dashboard (owner and admins; only the owner opens or closes it). */
export function ShopSettings({ c }: { c: CommunityDTO }) {
  const toast = useToast();
  const { data, loading, error, reload, setData } = useApi(() => CommunityService.shop(c.slug), [c.slug], { key: `shop:${c.slug}` });
  const [name, setName] = useState<string | null>(null);
  const [phone, setPhone] = useState<string | null>(null);
  const [editing, setEditing] = useState<ShopItemDTO | "new" | null>(null);
  const [busy, setBusy] = useState(false);
  if (loading && !data) return <RowSkeleton rows={3} />;
  if (error || !data) return <ErrorState message={error} onRetry={reload} />;
  const save = async (patch: { on?: boolean; name?: string; phone?: string | null }) => {
    setBusy(true);
    try {
      const res = await CommunityService.updateShop(c.slug, patch);
      setData(res.data);
      toast("Saved", "success");
    } catch (e) {
      toast(errorMessage(e), "error");
    }
    setBusy(false);
  };
  const toggleHidden = async (x: ShopItemDTO) => {
    try {
      await CommunityService.updateShopItem(c.slug, x.id, { hidden: !x.hidden });
      void reload();
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  };
  const remove = async (x: ShopItemDTO) => {
    if (!window.confirm(`Remove “${x.name}” from the shop?`)) return;
    try {
      await CommunityService.removeShopItem(c.slug, x.id);
      void reload();
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  };
  const views = data.items.reduce((n, x) => n + (x.views ?? 0), 0);
  const taps = data.items.reduce((n, x) => n + (x.taps ?? 0), 0);
  return (
    <div className="space-y-5">
      <div className="rounded-card bg-surface p-4">
        <Switch
          checked={data.on}
          disabled={!data.canToggle || busy || (!data.allowed && !data.on)}
          onChange={(v) => void save({ on: v })}
          label={data.on ? "Your shop is open" : "Open your shop"}
          hint={!data.canToggle ? "Only the owner can open or close it." : !data.allowed ? "The Shop needs Pro after its free month." : data.trialEndsAt ? `Free until ${new Date(data.trialEndsAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}, then Pro.` : "Members see a Shop button on the community."}
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label="Shop name" value={name ?? data.name} maxLength={30} onChange={(e) => setName(e.target.value)} onBlur={() => name !== null && name.trim() !== data.name && void save({ name: name.trim() })} />
        <TextField label="Phone for calls and WhatsApp (optional)" value={phone ?? data.phone ?? ""} maxLength={24} inputMode="tel" onChange={(e) => setPhone(e.target.value)} onBlur={() => phone !== null && phone !== (data.phone ?? "") && void save({ phone: phone || null })} />
      </div>
      <div className="grid grid-cols-3 gap-3">
        {[{ n: data.items.length, l: "Items" }, { n: views, l: "Views" }, { n: taps, l: "Messages and calls" }].map((s) => (
          <div key={s.l} className="rounded-card bg-surface p-3 text-center">
            <p className="text-[20px] font-extrabold">{s.n.toLocaleString("en-NG")}</p>
            <p className="text-[12px] text-ink-muted">{s.l}</p>
          </div>
        ))}
      </div>
      {data.items.length === 0 ? (
        <EmptyState icon="image" title="No items yet">Add what you sell. Buyers message or call you to buy.</EmptyState>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-card bg-surface">
          {data.items.map((x) => (
            <li key={x.id} className="flex items-center gap-3 px-4 py-3">
              <div className="h-12 w-12 shrink-0 overflow-hidden rounded-full bg-raised">{x.imageUrl ? <img src={x.imageUrl.split("#")[0]} alt="" className="h-full w-full object-cover" /> : null}</div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[15px] font-semibold">{x.name}{x.hidden ? <span className="ml-2 rounded-full bg-raised px-2 text-[11px] font-bold text-ink-muted">Hidden</span> : null}</p>
                <p className="truncate text-[13px] text-ink-muted">{naira(x.price)} · {x.views ?? 0} views · {x.taps ?? 0} taps</p>
              </div>
              <Button size="sm" onClick={() => setEditing(x)}>Edit</Button>
              <Button size="sm" variant="ghost" onClick={() => void toggleHidden(x)}>{x.hidden ? "Show" : "Hide"}</Button>
              <Button size="sm" variant="ghost" onClick={() => void remove(x)}>Remove</Button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" onClick={() => setEditing("new")}><Icon name="plus" size={15} /> Add an item</Button>
        {data.on ? <Link href={`/communities/${c.slug}/shop`} className="inline-flex h-10 items-center rounded-full bg-raised px-4 text-[14px] font-bold">View the shop</Link> : null}
      </div>
      {editing ? <ItemForm slug={c.slug} item={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={() => (setEditing(null), void reload())} /> : null}
    </div>
  );
}

function ItemForm({ slug, item, onClose, onSaved }: { slug: string; item: ShopItemDTO | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [name, setName] = useState(item?.name ?? "");
  const [price, setPrice] = useState(item ? String(item.price) : "");
  const [description, setDescription] = useState(item?.description ?? "");
  const [imageUrl, setImageUrl] = useState(item?.imageUrl ?? "");
  const [busy, setBusy] = useState(false);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const input = { name: name.trim(), price: Math.floor(Number(price.replace(/[^\d]/g, "")) || 0), description: description.trim(), imageUrl: imageUrl || null };
    setBusy(true);
    try {
      if (item) await CommunityService.updateShopItem(slug, item.id, input);
      else await CommunityService.addShopItem(slug, input);
      toast(item ? "Item saved" : "Item added", "success");
      onSaved();
    } catch (err) {
      toast(errorMessage(err), "error");
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={onClose} title={item ? "Edit item" : "Add an item"} size="md">
      <form onSubmit={save} className="space-y-4" noValidate>
        <ImageField kind="photo" label="Picture" value={imageUrl} onChange={setImageUrl} />
        <TextField label="Name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Club jersey" />
        <TextField label="Price in naira (0 for free)" value={price} inputMode="numeric" onChange={(e) => setPrice(e.target.value.replace(/[^\d]/g, "").slice(0, 9))} placeholder="15000" />
        <TextArea label="Description (optional)" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={600} counter={600} />
        <Button type="submit" variant="primary" disabled={busy || name.trim().length < 2}>{item ? "Save item" : "Add item"}</Button>
      </form>
    </Modal>
  );
}

/** The buyers' page: the items, and Message / Call / WhatsApp the seller (nothing is paid on Klique). */
export function ShopPage({ slug }: { slug: string }) {
  const { user } = useAuth();
  const toast = useToast();
  const router = useRouter();
  const { data, loading, error, reload } = useApi(() => CommunityService.shop(slug), [slug], { key: `shop:${slug}` });
  const [open, setOpen] = useState<ShopItemDTO | null>(null);
  if (loading && !data) return <div className="p-4"><RowSkeleton rows={4} /></div>;
  if (error || !data) return <div className="p-4"><ErrorState message={error} onRetry={reload} /></div>;
  const shop: ShopDTO = data;
  // opens (or finds) the conversation with the seller, with a first message about the item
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
    setOpen(x);
    void CommunityService.countShopItem(slug, x.id, "view").catch(() => {});
  };
  return (
    <div className="mx-auto max-w-3xl space-y-5 p-4">
      <div className="flex items-center gap-3">
        <Link href={`/communities/${slug}`} className="grid h-9 w-9 place-items-center rounded-full bg-raised" aria-label="Back"><Icon name="chevron-left" size={18} /></Link>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[22px] font-extrabold">{shop.name}</h1>
          <p className="truncate text-[13px] text-ink-muted">{shop.community.name}</p>
        </div>
        {shop.canManage ? <Link href={`/communities/${slug}?settings=shop`} className="inline-flex h-9 items-center rounded-full bg-raised px-4 text-[13px] font-bold">Manage</Link> : null}
      </div>
      {!shop.on ? <p className="rounded-card bg-surface p-3 text-[14px] text-ink-muted">The shop is closed. Only you and the admins can see it.</p> : null}
      {shop.items.length === 0 ? (
        <EmptyState icon="image" title="Nothing here yet">Check back soon.</EmptyState>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {shop.items.map((x) => (
            <li key={x.id}>
              <button type="button" onClick={() => show(x)} className="block w-full overflow-hidden rounded-card bg-surface text-left">
                <div className="aspect-square bg-raised">{x.imageUrl ? <img src={x.imageUrl.split("#")[0]} alt="" className="h-full w-full object-cover" /> : null}</div>
                <div className="p-3">
                  <p className="truncate text-[15px] font-bold">{x.name}</p>
                  <p className="text-[13px] text-ink-muted">{naira(x.price)}</p>
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}
      {open ? (
        <Modal open onClose={() => setOpen(null)} title={open.name} size="md">
          <div className="space-y-4">
            {open.imageUrl ? <img src={open.imageUrl.split("#")[0]} alt="" className="w-full rounded-card object-cover" /> : null}
            <p className="text-[18px] font-extrabold">{naira(open.price)}</p>
            {open.description ? <p className="whitespace-pre-line text-[14px] leading-relaxed text-ink-muted">{open.description}</p> : null}
            {shop.seller ? (
              <div className="flex items-center gap-2 text-[13px] text-ink-muted"><Avatar name={shop.seller.displayName} src={shop.seller.avatarUrl} size={24} /> Sold by {shop.seller.displayName}</div>
            ) : null}
            <div className="flex flex-wrap gap-2">
              {shop.seller && user?.id !== shop.seller.id ? (
                <button type="button" onClick={() => void messageSeller(shop.seller!.handle, `Hi, I'm interested in “${open.name}” from ${shop.name}.`, open.id)} className="inline-flex h-11 items-center rounded-full bg-accent px-5 text-[15px] font-extrabold text-black">Message seller</button>
              ) : null}
              {shop.phone ? (
                <>
                  <a href={waLink(shop.phone, `Hi, I'm interested in “${open.name}” from ${shop.name} on Klique.`)} target="_blank" rel="noreferrer" onClick={() => void CommunityService.countShopItem(slug, open.id, "tap").catch(() => {})} className="inline-flex h-11 items-center rounded-full bg-raised px-5 text-[15px] font-bold">WhatsApp</a>
                  <a href={`tel:${shop.phone}`} onClick={() => void CommunityService.countShopItem(slug, open.id, "tap").catch(() => {})} className="inline-flex h-11 items-center rounded-full bg-raised px-5 text-[15px] font-bold">Call</a>
                </>
              ) : null}
            </div>
            <p className="text-[12px] text-ink-muted">You pay the seller directly. Klique isn&apos;t part of the sale.</p>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}

/** Admin → Plans: "Shop needs Pro" (off: free for every community; on: Pro, with each community's first month free). */
export function ShopNeedsPro() {
  const toast = useToast();
  const { data, setData } = useApi(() => AdminService.shop(), [], { key: "admin:shop" });
  const [busy, setBusy] = useState(false);
  const set = async (v: boolean) => {
    setBusy(true);
    try {
      setData((await AdminService.setShop(v)).data);
      toast("Saved", "success");
    } catch (e) {
      toast(errorMessage(e), "error");
    }
    setBusy(false);
  };
  return (
    <Panel title="Shop">
      <div className="p-4">
        <Switch checked={!!data?.needsPro} disabled={!data || busy} onChange={(v) => void set(v)} label="Shop needs Pro" hint="Off: every community's shop is free. On: the owner needs Pro, and each community's first month of shop is free." />
      </div>
    </Panel>
  );
}
