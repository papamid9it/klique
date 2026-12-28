"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { Switch } from "@/components/ui/Field";
import { cx } from "@/components/ui/cx";
import { cdn } from "@/lib/cdn";
import { choiceOut, comboKey, fillStock, filledOptions, money, optionCombos, relabelChoice, SHOP_OPTION_GROUPS_MAX, SHOP_OPTION_LABEL_MAX, SHOP_OPTION_NAME_MAX, SHOP_OPTION_VALUES_MAX, type ShopOptionGroup, type ShopOptions } from "@/lib/shop";

const img = (u: string | null | undefined, w = 400) => (u ? cdn(u.split("#")[0], { w }) : "");
/** the viewer's picture: whole even with data saver on (it was opened on purpose) */
const fullImg = (u: string) => cdn(u.split("#")[0], { w: 1800, full: true });
const field = "h-10 min-w-0 rounded-control bg-raised px-3 text-[15px] focus:outline-none focus:ring-1 focus:ring-accent-text";

/**
 * The seller's options on a physical product (Dec 2026): up to 2 groups they name (Size, Colour), each with a few
 * choices, an extra price on a choice if it costs more, and a photo for a choice (picking Black shows the black one).
 * Optional: none means the product works as before.
 */
export { filledOptions };

export function OptionsEditor({ value, onChange, images, symbol, cents }: { value: ShopOptions | null; onChange: (v: ShopOptions | null) => void; images: string[]; symbol: string; cents: boolean }) {
  const groups = value?.groups ?? [];
  // the choice whose photo is being picked: "group:value"
  const [photoFor, setPhotoFor] = useState<string | null>(null);
  const set = (next: ShopOptionGroup[]) => onChange(next.length ? { groups: next, stock: value?.stock ? fillStock(next, value.stock) : null } : null);
  const setGroup = (gi: number, g: ShopOptionGroup) => set(groups.map((x, i) => (i === gi ? g : x)));
  const add = () => set([...groups, { name: groups.length ? "Colour" : "Size", values: [{ label: "", extra: 0 }] }]);
  return (
    <div className="space-y-3">
      <div>
        <p className="text-[15px] font-bold">Options (optional)</p>
        <p className="text-[13px] text-ink-muted">Like size and colour. Buyers pick one before they message or call you.</p>
      </div>
      {groups.map((g, gi) => (
        <div key={gi} className="space-y-2 rounded-[16px] bg-raised p-3">
          <div className="flex items-center gap-2">
            <input aria-label="Option name" value={g.name} maxLength={SHOP_OPTION_NAME_MAX} placeholder={gi ? "Colour" : "Size"} onChange={(e) => setGroup(gi, { ...g, name: e.target.value })} className={cx(field, "flex-1 bg-surface font-bold")} />
            <button type="button" aria-label={`Remove ${g.name || "this option"}`} onClick={() => set(groups.filter((_, i) => i !== gi))} className="grid size-10 place-items-center rounded-full hover:bg-line"><Icon name="trash" size={16} /></button>
          </div>
          <ul className="space-y-2">
            {g.values.map((v, vi) => {
              const k = `${gi}:${vi}`;
              return (
                <li key={vi} className="space-y-2">
                  <div className="flex items-center gap-2">
                    {/* its photo: one of the product's own */}
                    <button type="button" aria-label={v.image ? `Change ${v.label || "this choice"}'s photo` : `Give ${v.label || "this choice"} a photo`} aria-expanded={photoFor === k} disabled={!images.length} onClick={() => setPhotoFor(photoFor === k ? null : k)} className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-[10px] border border-line bg-surface disabled:opacity-40">
                      {v.image ? <img src={img(v.image, 80)} alt="" className="size-full object-cover" /> : <Icon name="image" size={16} />}
                    </button>
                    <input aria-label="Choice" value={v.label} maxLength={SHOP_OPTION_LABEL_MAX} placeholder={gi ? "Black" : "M"} onChange={(e) => value && onChange(relabelChoice(value, gi, vi, e.target.value.replace(/\//g, "-")))} className={cx(field, "flex-1 bg-surface")} />
                    <label className="flex items-center gap-1 text-[13px] text-ink-muted">
                      +{symbol}
                      <input aria-label={`Extra price for ${v.label || "this choice"}`} inputMode={cents ? "decimal" : "numeric"} value={v.extra ? String(v.extra) : ""} placeholder="0" onChange={(e) => setGroup(gi, { ...g, values: g.values.map((y, j) => (j === vi ? { ...y, extra: Number(e.target.value.replace(cents ? /[^\d.]/g : /\D/g, "").slice(0, 9)) || 0 } : y)) })} className={cx(field, "w-20 bg-surface")} />
                    </label>
                    <button type="button" aria-label={`Remove ${v.label || "this choice"}`} onClick={() => setGroup(gi, { ...g, values: g.values.filter((_, j) => j !== vi) })} className="grid size-9 place-items-center rounded-full text-ink-muted hover:bg-line hover:text-ink"><Icon name="x" size={14} /></button>
                  </div>
                  {photoFor === k ? (
                    <div className="flex flex-wrap gap-2 pl-12">
                      <button type="button" onClick={() => (setGroup(gi, { ...g, values: g.values.map((y, j) => (j === vi ? { ...y, image: null } : y)) }), setPhotoFor(null))} className={cx("grid size-12 place-items-center rounded-[10px] border border-line text-[11px] font-bold", !v.image && "ring-2 ring-accent")}>None</button>
                      {images.map((u) => (
                        <button key={u} type="button" aria-label="Use this photo" onClick={() => (setGroup(gi, { ...g, values: g.values.map((y, j) => (j === vi ? { ...y, image: u } : y)) }), setPhotoFor(null))} className={cx("size-12 overflow-hidden rounded-[10px]", v.image === u && "ring-2 ring-accent")}>
                          <img src={img(u, 100)} alt="" className="size-full object-cover" />
                        </button>
                      ))}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
          {g.values.length < SHOP_OPTION_VALUES_MAX ? (
            <button type="button" onClick={() => setGroup(gi, { ...g, values: [...g.values, { label: "", extra: 0 }] })} className="inline-flex h-9 items-center gap-1 rounded-full border border-line px-3 text-[13px] font-semibold hover:bg-surface"><Icon name="plus" size={12} /> Add a choice</button>
          ) : null}
        </div>
      ))}
      {groups.length < SHOP_OPTION_GROUPS_MAX ? (
        <button type="button" onClick={add} className="inline-flex h-10 items-center gap-1.5 rounded-full border border-line px-4 text-[14px] font-bold hover:bg-raised"><Icon name="plus" size={14} /> {groups.length ? "Add another option" : "Add options"}</button>
      ) : null}
    </div>
  );
}

/** How many of each combination (Dec 2026): on, the product's count is them all together and each one sells out alone. */
export function ComboStock({ value, onChange }: { value: ShopOptions; onChange: (v: ShopOptions) => void }) {
  const opts = filledOptions(value);
  if (!opts) return null;
  const on = !!value.stock;
  const combos = optionCombos(opts.groups);
  return (
    <div className="space-y-2">
      <Switch checked={on} onChange={(v) => onChange({ ...value, stock: v ? fillStock(value.groups, {}) : null })} label={`Count how many of each ${opts.groups.map((g) => g.name.toLowerCase()).join(" and ")}`} hint="Each one is sold out by itself at 0; the product only when they all are." />
      {on ? (
        <ul className="divide-y divide-line rounded-[14px] border border-line">
          {combos.map((c) => {
            const key = comboKey(c);
            return (
              <li key={key} className="flex items-center gap-2 px-3 py-2 text-[14px]">
                <span className="min-w-0 flex-1 truncate font-semibold">{c.join(", ")}</span>
                <input aria-label={`How many ${c.join(", ")}`} inputMode="numeric" value={String(value.stock?.[key] ?? 0)} onChange={(e) => onChange({ ...value, stock: { ...fillStock(value.groups, value.stock ?? {}), [key]: Math.min(100_000, Number(e.target.value.replace(/\D/g, "")) || 0) } })} className={cx(field, "w-20 text-center")} />
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

/**
 * The buyer's pick on the product page: a row of choices per option, the extra price on those that cost more, and
 * the ones with none left struck through. `btnClass` dresses them in the shop's look.
 */
export function OptionPicker({ options, picked, onPick, currency, dressed }: { options: ShopOptions; picked: (string | null)[]; onPick: (next: (string | null)[]) => void; currency?: string | null; dressed?: boolean }) {
  return (
    <div className="space-y-3">
      {options.groups.map((g, gi) => (
        <div key={g.name} role="radiogroup" aria-label={g.name} className="space-y-1.5">
          <p className="text-[13px] font-bold">
            {g.name}
            {picked[gi] ? <span className={cx("font-normal", dressed ? "opacity-70" : "text-ink-muted")}>: {picked[gi]}</span> : null}
          </p>
          <div className="flex flex-wrap gap-2">
            {g.values.map((v) => {
              const on = picked[gi] === v.label;
              const out = choiceOut(options, picked, gi, v.label);
              return (
                <button
                  key={v.label}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  aria-disabled={out}
                  aria-label={`${v.label}${v.extra ? `, ${money(v.extra, currency)} more` : ""}${out ? ", sold out" : ""}`}
                  onClick={() => !out && onPick(picked.map((x, i) => (i === gi ? (on ? null : v.label) : x)))}
                  className={cx("inline-flex h-10 items-center gap-1.5 rounded-[12px] border-[1.5px] px-3 text-[14px] font-semibold transition", on ? "border-ink bg-ink text-canvas" : "border-line hover:border-ink", out && "cursor-not-allowed line-through opacity-45")}
                >
                  {v.image ? <img src={img(v.image, 60)} alt="" className="-ml-1.5 size-6 rounded-[6px] object-cover" /> : null}
                  {v.label}
                  {v.extra ? <span className={cx("text-[12px]", on ? "opacity-80" : "opacity-60")}>+{money(v.extra, currency)}</span> : null}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * A product's photos full screen (Dec 2026): swipe or the arrows for the next one, pinch or double-tap (or the wheel)
 * to zoom, drag when zoomed, Esc or ✕ to close.
 */
export function PhotoViewer({ images, start, alt, onClose, onIndex }: { images: string[]; start: number; alt: string; onClose: () => void; onIndex?: (i: number) => void }) {
  const [i, setI] = useState(start);
  const [scale, setScale] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [drag, setDrag] = useState(0);
  // a finger or the mouse is down: the photo follows it at once (no easing)
  const [touching, setTouching] = useState(false);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ dist: number; scale: number; x: number; y: number; pan: { x: number; y: number }; moved: boolean } | null>(null);
  const lastTap = useRef(0);
  const go = (n: number) => {
    const next = (n + images.length) % images.length;
    setI(next);
    setScale(1);
    setPan({ x: 0, y: 0 });
    onIndex?.(next);
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight" && images.length > 1) go(i + 1);
      else if (e.key === "ArrowLeft" && images.length > 1) go(i - 1);
    };
    window.addEventListener("keydown", key);
    const html = document.documentElement;
    const was = html.style.overflow;
    html.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", key);
      html.style.overflow = was;
    };
  });
  const points = () => [...pointers.current.values()];
  const down = (e: React.PointerEvent) => {
    (e.target as Element).setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const p = points();
    const dist = p.length > 1 ? Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) : 0;
    gesture.current = { dist, scale, x: e.clientX, y: e.clientY, pan, moved: false };
    setTouching(true);
  };
  const move = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId) || !gesture.current) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current;
    const p = points();
    if (p.length > 1 && g.dist) {
      g.moved = true;
      setScale(Math.min(4, Math.max(1, (g.scale * Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y)) / g.dist)));
      return;
    }
    const dx = e.clientX - g.x;
    const dy = e.clientY - g.y;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) g.moved = true;
    if (scale > 1) setPan({ x: g.pan.x + dx, y: g.pan.y + dy });
    else if (images.length > 1) setDrag(dx);
  };
  const up = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    const g = gesture.current;
    if (pointers.current.size) return;
    gesture.current = null;
    setTouching(false);
    if (scale <= 1.02) {
      setScale(1);
      setPan({ x: 0, y: 0 });
    }
    if (drag) {
      if (Math.abs(drag) > 60) go(drag < 0 ? i + 1 : i - 1);
      setDrag(0);
      return;
    }
    // a tap: twice zooms in and out
    if (g && !g.moved) {
      const now = Date.now();
      if (now - lastTap.current < 300) {
        setScale(scale > 1 ? 1 : 2.5);
        setPan({ x: 0, y: 0 });
        lastTap.current = 0;
      } else lastTap.current = now;
    }
  };
  return (
    <div role="dialog" aria-modal="true" aria-label={`${alt}: photos`} className="fixed inset-0 z-[80] flex flex-col bg-black/95 text-white">
      <div className="flex h-14 shrink-0 items-center gap-3 px-4">
        <span className="flex-1 text-[14px] font-bold">{images.length > 1 ? `${i + 1} of ${images.length}` : ""}</span>
        <button type="button" aria-label="Close" onClick={onClose} className="grid size-10 place-items-center rounded-full bg-white/15 hover:bg-white/25"><Icon name="x" size={18} /></button>
      </div>
      <div
        className="relative min-h-0 flex-1 touch-none select-none overflow-hidden"
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onWheel={(e) => setScale((s) => Math.min(4, Math.max(1, s - e.deltaY * 0.002)))}
      >
        <img
          src={fullImg(images[i])}
          alt={images.length > 1 ? `${alt}, photo ${i + 1} of ${images.length}` : alt}
          draggable={false}
          className="absolute inset-0 m-auto max-h-full max-w-full object-contain"
          style={{ transform: `translate(${pan.x + drag}px, ${pan.y}px) scale(${scale})`, transition: touching ? "none" : "transform 150ms ease-out" }}
        />
        {images.length > 1 ? (
          <>
            <button type="button" aria-label="Previous photo" onPointerDown={(e) => e.stopPropagation()} onClick={() => go(i - 1)} className="absolute left-3 top-1/2 hidden size-11 -translate-y-1/2 place-items-center rounded-full bg-white/15 hover:bg-white/25 sm:grid"><Icon name="chevron-left" size={20} /></button>
            <button type="button" aria-label="Next photo" onPointerDown={(e) => e.stopPropagation()} onClick={() => go(i + 1)} className="absolute right-3 top-1/2 hidden size-11 -translate-y-1/2 rotate-180 place-items-center rounded-full bg-white/15 hover:bg-white/25 sm:grid"><Icon name="chevron-left" size={20} /></button>
          </>
        ) : null}
      </div>
      {images.length > 1 ? (
        <div className="flex shrink-0 justify-center gap-2 overflow-x-auto px-4 py-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {images.map((u, n) => (
            <button key={u} type="button" aria-label={`Photo ${n + 1}`} aria-current={n === i} onClick={() => go(n)} className={cx("size-12 shrink-0 overflow-hidden rounded-[10px]", n === i ? "ring-2 ring-white" : "opacity-50")}>
              <img src={img(u, 100)} alt="" className="size-full object-cover" />
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
