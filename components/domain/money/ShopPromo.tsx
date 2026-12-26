"use client";

import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { Icon, type IconName } from "@/components/ui/Icon";
import { Switch } from "@/components/ui/Field";
import { cx } from "@/components/ui/cx";
import { deliveryLines } from "@/lib/shop";
import type { ShopDTO } from "@/lib/types";

/*
 * The shop's Sale and Delivery, each on its own page from the ⋯ in Shop settings (Dec 2026, Jonah: "more
 * professional"), the same as the app's: what's live at the top, grouped choices with presets instead of bare
 * number boxes, and a preview of exactly what buyers will see before saving.
 */

type SaleInput = { percent: number; startsAt?: string | null; endsAt: string; name?: string; scope?: "all" | "category" | "items"; category?: string; itemIds?: string[] };
type DeliveryInput = { areas: string; fee: number | null; pickup: string };

const DAY = 86_400_000;
const day = (d: Date | string) => new Date(d).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });

function Group({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="px-1 text-[12px] font-extrabold tracking-[0.08em] text-ink-muted uppercase">{title}</h3>
      <div className="space-y-4 rounded-[20px] border border-line bg-surface p-5">{children}</div>
      {hint ? <p className="px-1 text-[13px] text-ink-muted">{hint}</p> : null}
    </section>
  );
}

function Segments<K extends string>({ value, options, onChange, label }: { value: K; options: { id: K; label: string }[]; onChange: (k: K) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex rounded-[14px] bg-raised p-[3px]">
      {options.map((o) => (
        <button key={o.id} type="button" role="radio" aria-checked={o.id === value} onClick={() => onChange(o.id)} className={cx("h-9 flex-1 truncate rounded-[11px] px-2 text-[14px] transition", o.id === value ? "bg-surface font-extrabold text-ink shadow-sm" : "font-semibold text-ink-muted hover:text-ink")}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Presets<V extends string | number>({ value, options, onChange, label }: { value: V; options: { v: V; label: string }[]; onChange: (v: V) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((o) => (
        <button key={String(o.v)} type="button" role="radio" aria-checked={o.v === value} onClick={() => onChange(o.v)} className={cx("h-[38px] min-w-14 rounded-[12px] border-[1.5px] px-3.5 text-[14px] font-extrabold transition", o.v === value ? "border-ink bg-ink text-canvas" : "border-line text-ink hover:border-ink")}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Stepper({ value, min, max, onChange, suffix }: { value: number; min: number; max: number; onChange: (n: number) => void; suffix: string }) {
  const btn = (text: string, to: number, label: string) => (
    <button type="button" aria-label={label} disabled={to < min || to > max} onClick={() => onChange(Math.min(max, Math.max(min, to)))} className="grid size-10 place-items-center rounded-full bg-raised text-[20px] font-bold hover:bg-line disabled:opacity-40">
      {text}
    </button>
  );
  return (
    <div className="flex items-center gap-3.5">
      {btn("−", value - 1, "Less")}
      <span className="min-w-20 text-center text-[17px] font-extrabold">{value} {suffix}</span>
      {btn("+", value + 1, "More")}
    </div>
  );
}

function Preview({ icon, lines }: { icon: IconName; lines: string[] }) {
  return (
    <div className="space-y-1.5 rounded-[16px] border-[1.5px] border-dashed border-line p-4">
      <p className="text-[12px] font-extrabold tracking-[0.08em] text-ink-muted uppercase">Buyers see</p>
      {lines.length ? lines.map((l) => (
        <p key={l} className="flex items-start gap-2 text-[14px] font-semibold">
          <Icon name={icon} size={16} className="mt-0.5 shrink-0" /> {l}
        </p>
      )) : <p className="text-[14px] text-ink-muted">Nothing yet.</p>}
    </div>
  );
}

const input = "h-11 w-full rounded-[12px] bg-raised px-3.5 text-[15px] text-ink placeholder:text-ink-muted/80 focus:outline-none focus:ring-1 focus:ring-accent-text";

/** The shop's sale: what's on now (or coming), then the offer, when, and what it covers, with the line buyers see. */
export function ShopSalePage({ shop, busy, save }: { shop: ShopDTO; busy: boolean; save: (p: { sale: SaleInput | null }) => Promise<unknown> }) {
  const s = shop.sale;
  const [now] = useState(() => Date.now());
  const live = !!s && (!s.startsAt || +new Date(s.startsAt) <= now) && +new Date(s.endsAt) > now;
  const [editing, setEditing] = useState(!s);
  const [name, setName] = useState(s?.name ?? "");
  const [pct, setPct] = useState(s?.percent ?? 20);
  const [custom, setCustom] = useState(false);
  const [startIn, setStartIn] = useState(0);
  const [days, setDays] = useState(s ? Math.max(1, Math.round((+new Date(s.endsAt) - Math.max(now, s.startsAt ? +new Date(s.startsAt) : now)) / DAY)) : 3);
  const [scope, setScope] = useState<"all" | "category" | "items">(s?.scope ?? "all");
  const [category, setCategory] = useState(s?.category ?? shop.categories[0] ?? "");
  const [picked, setPicked] = useState<string[]>(s?.itemIds ?? []);
  const start = new Date(now + startIn * DAY);
  const end = new Date(+start + days * DAY);
  const what = scope === "category" ? category || "a category" : scope === "items" ? `${picked.length} ${picked.length === 1 ? "product" : "products"}` : "everything";
  const ok = pct >= 5 && pct <= 90 && days >= 1 && (scope !== "category" || !!category) && (scope !== "items" || picked.length > 0);
  const banner = `${name.trim() ? `${name.trim()}: ` : ""}${pct}% off ${what} until ${day(end)}`;
  const progress = s && live ? Math.min(100, Math.max(4, ((now - +new Date(s.startsAt ?? now)) / Math.max(1, +new Date(s.endsAt) - +new Date(s.startsAt ?? now))) * 100)) : 0;

  return (
    <div className="max-w-xl space-y-6">
      {s ? (
        <div className="space-y-2.5 rounded-[24px] bg-ink p-6 text-canvas">
          <p className="flex items-center gap-2 text-[12px] font-extrabold tracking-[0.08em] uppercase opacity-80">
            <span className={cx("size-2 rounded-full", live ? "bg-[#3ddc84]" : "bg-[#f5b83d]")} /> {live ? "Live now" : `Starts ${day(s.startsAt!)}`}
          </p>
          <p className="text-[36px] leading-none font-black">{s.percent}% off</p>
          <p className="text-[15px] font-bold">{s.name || "Sale"} · {s.scope === "category" ? s.category : s.scope === "items" ? `${s.itemIds?.length ?? 0} products` : "Everything"}</p>
          <p className="text-[14px] opacity-75">Ends {day(s.endsAt)}</p>
          {live ? <div className="h-1.5 overflow-hidden rounded-full bg-white/20"><div className="h-full bg-canvas" style={{ width: `${progress}%` }} /></div> : null}
          <div className="flex gap-2 pt-1">
            <button type="button" onClick={() => setEditing(true)} className="h-10 flex-1 rounded-[12px] bg-canvas text-[14px] font-extrabold text-ink">Change</button>
            <button type="button" disabled={busy} onClick={() => void save({ sale: null }).then((ok) => ok !== false && setEditing(true))} className="h-10 flex-1 rounded-[12px] border-[1.5px] border-canvas text-[14px] font-extrabold">End it now</button>
          </div>
        </div>
      ) : (
        <div className="space-y-1.5 rounded-[24px] border border-line bg-surface p-6">
          <span className="grid size-11 place-items-center rounded-[14px] bg-raised"><Icon name="megaphone" size={22} /></span>
          <p className="pt-1.5 text-[18px] font-extrabold">No sale running</p>
          <p className="text-[14px] text-ink-muted">Run a sale like Black Friday: a % off for everything, one category or products you pick. Members hear about it when it starts, and a banner shows on your shop while it runs.</p>
        </div>
      )}
      {editing ? (
        <>
          <Group title="Offer">
            <label className="block space-y-1.5">
              <span className="text-[14px] font-bold">Name</span>
              <input value={name} maxLength={40} placeholder="Black Friday" onChange={(e) => setName(e.target.value)} className={input} />
            </label>
            <div className="space-y-2">
              <p className="text-[14px] font-bold">Discount</p>
              <Presets label="Discount" value={custom ? -1 : pct} options={[10, 15, 20, 30, 50].map((v) => ({ v, label: `${v}%` })).concat([{ v: -1, label: "Other" }])} onChange={(v) => (v === -1 ? setCustom(true) : (setCustom(false), setPct(v)))} />
              {custom ? <Stepper value={pct} min={5} max={90} onChange={setPct} suffix="% off" /> : null}
            </div>
          </Group>
          <Group title="When">
            <div className="space-y-2">
              <p className="text-[14px] font-bold">Starts</p>
              <Presets label="Starts" value={startIn} options={[{ v: 0, label: "Now" }, { v: 1, label: "Tomorrow" }, { v: 3, label: "In 3 days" }, { v: 7, label: "In a week" }]} onChange={setStartIn} />
            </div>
            <div className="space-y-2">
              <p className="text-[14px] font-bold">Runs for</p>
              <Presets label="Runs for" value={days} options={[1, 3, 7, 14].map((v) => ({ v, label: v === 1 ? "1 day" : `${v} days` }))} onChange={setDays} />
              <Stepper value={days} min={1} max={60} onChange={setDays} suffix={days === 1 ? "day" : "days"} />
            </div>
            <p className="text-[14px] font-semibold text-ink-muted">{startIn ? day(start) : "Today"} → {day(end)}</p>
          </Group>
          <Group title="Applies to" hint="A product with its own discount keeps whichever price is lower.">
            <Segments label="Applies to" value={scope} onChange={setScope} options={[{ id: "all", label: "Everything" }, ...(shop.categories.length ? [{ id: "category" as const, label: "A category" }] : []), { id: "items", label: "Pick products" }]} />
            {scope === "category" ? <Presets label="Category" value={category} options={shop.categories.map((c) => ({ v: c, label: c }))} onChange={setCategory} /> : null}
            {scope === "items" ? (
              <ul className="divide-y divide-line">
                {shop.items.filter((x) => !x.hidden).map((x) => {
                  const on = picked.includes(x.id);
                  return (
                    <li key={x.id}>
                      <label className="flex cursor-pointer items-center gap-3 py-2">
                        <span className="size-11 shrink-0 overflow-hidden rounded-[10px] bg-raised">{x.imageUrl ? <img src={x.imageUrl} alt="" className="size-full object-cover" /> : null}</span>
                        <span className="min-w-0 flex-1 truncate text-[15px] font-semibold">{x.name}</span>
                        <input type="checkbox" checked={on} onChange={() => setPicked((p) => (on ? p.filter((id) => id !== x.id) : [...p, x.id]))} className="size-5 accent-[var(--color-ink)]" />
                      </label>
                    </li>
                  );
                })}
              </ul>
            ) : null}
          </Group>
          <Preview icon="megaphone" lines={[banner]} />
          <div className="flex gap-2">
            <Button variant="primary" loading={busy} disabled={!ok} onClick={() => void save({ sale: { percent: pct, startsAt: startIn ? start.toISOString() : null, endsAt: end.toISOString(), name: name.trim(), scope, ...(scope === "category" ? { category } : {}), ...(scope === "items" ? { itemIds: picked } : {}) } }).then((ok) => ok !== false && setEditing(false))}>
              {s ? "Save the sale" : startIn ? "Schedule the sale" : "Start the sale"}
            </Button>
            {s ? <Button disabled={busy} onClick={() => setEditing(false)}>Cancel</Button> : null}
          </div>
        </>
      ) : null}
    </div>
  );
}

/** Delivery and pickup: where you deliver and for how much, and where buyers can collect, with the lines buyers see. */
export function ShopDeliveryPage({ shop, busy, save }: { shop: ShopDTO; busy: boolean; save: (p: { delivery: DeliveryInput | null }) => Promise<unknown> }) {
  const d = shop.delivery;
  const [delivers, setDelivers] = useState(!!(d?.areas || d?.fee != null));
  const [areas, setAreas] = useState(d?.areas ?? "");
  const [feeKind, setFeeKind] = useState<"free" | "fixed" | "agree">(d?.fee == null ? "agree" : d.fee === 0 ? "free" : "fixed");
  const [fee, setFee] = useState(d?.fee ? String(d.fee) : "");
  const [picks, setPicks] = useState(!!d?.pickup);
  const [pickup, setPickup] = useState(d?.pickup ?? "");
  const next: DeliveryInput = { areas: delivers ? areas.trim() : "", fee: delivers ? (feeKind === "free" ? 0 : feeKind === "fixed" && fee ? Number(fee) : null) : null, pickup: picks ? pickup.trim() : "" };
  const changed = next.areas !== (d?.areas ?? "") || next.fee !== (d?.fee ?? null) || next.pickup !== (d?.pickup ?? "");
  const ok = (!delivers || !!next.areas) && (!picks || !!next.pickup) && (feeKind !== "fixed" || !delivers || !!fee);
  return (
    <div className="max-w-xl space-y-6">
      <Group title="Delivery" hint="Klique doesn't handle delivery: you and the buyer agree on it before they pay.">
        <div className="flex items-center gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-[12px] bg-raised"><Icon name="send" size={18} /></span>
          <div className="min-w-0 flex-1"><Switch checked={delivers} onChange={setDelivers} label="I deliver" hint="Send orders to buyers" /></div>
        </div>
        {delivers ? (
          <>
            <label className="block space-y-1.5">
              <span className="text-[14px] font-bold">Areas</span>
              <input value={areas} maxLength={160} placeholder="Lagos Island and Lekki" onChange={(e) => setAreas(e.target.value)} className={input} />
            </label>
            <div className="space-y-2">
              <p className="text-[14px] font-bold">Fee</p>
              <Segments label="Delivery fee" value={feeKind} onChange={setFeeKind} options={[{ id: "free", label: "Free" }, { id: "fixed", label: "Fixed fee" }, { id: "agree", label: "Agree later" }]} />
              {feeKind === "fixed" ? (
                <div className="flex items-center gap-2">
                  <span className="text-[18px] font-extrabold">₦</span>
                  <input value={fee} inputMode="numeric" maxLength={8} placeholder="2,000" aria-label="Delivery fee in naira" onChange={(e) => setFee(e.target.value.replace(/[^\d]/g, ""))} className={input} />
                </div>
              ) : null}
            </div>
          </>
        ) : null}
      </Group>
      <Group title="Pickup">
        <div className="flex items-center gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-[12px] bg-raised"><Icon name="pin" size={18} /></span>
          <div className="min-w-0 flex-1"><Switch checked={picks} onChange={setPicks} label="Buyers can collect" hint="A place to pick up orders" /></div>
        </div>
        {picks ? (
          <label className="block space-y-1.5">
            <span className="text-[14px] font-bold">Pickup point</span>
            <input value={pickup} maxLength={160} placeholder="Yaba, near the tech hub" onChange={(e) => setPickup(e.target.value)} className={input} />
          </label>
        ) : null}
      </Group>
      <Preview icon="info" lines={deliveryLines(next)} />
      <Button variant="primary" loading={busy} disabled={!changed || !ok} onClick={() => void save({ delivery: next.areas || next.fee != null || next.pickup ? next : null })}>Save</Button>
    </div>
  );
}
