"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { errorMessage } from "@/app/ApiCore";
import { AdminService } from "@/app/services/AdminService";
import { UploadService } from "@/app/services/UploadService";
import { Panel, Segmented } from "@/components/domain/admin/AdminParts";
import { LookButton, LookFront, LookNewTag, SoldOutMark, lookClasses, lookStyle, useLookDesigns } from "@/components/domain/money/ShopLooks";
import { useConfirm } from "@/components/providers/ConfirmProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { TextField } from "@/components/ui/Field";
import { cx } from "@/components/ui/cx";
import {
  BUTTON_EDGES,
  BUTTON_PATTERNS,
  BUTTON_SHAPES,
  DESIGN_COLOR_KEYS,
  DESIGN_COLOR_NAMES,
  MAX_PIECES,
  PIECE_MOTIONS,
  PIECE_NAMES,
  PIECE_SVG,
  buttonDesign,
  contrastWarnings,
  designColors,
  isDrawnLook,
  setLookDesigns,
  type LookDesign,
  type LookPiece,
  type PieceKind,
} from "@/lib/look-design";
import { LOOK_BUTTON_FONT, LOOK_FONT_FILE, SHOP_LOOKS, shopLook } from "@/lib/shop-looks";
import type { AdminShopDTO, ShopLookOfferDTO } from "@/lib/types";
import { lookFontStack } from "@/components/domain/money/lookFonts";

/*
 * Admin → Shop → a look's design (Dec 2026, the approved "Shop look editor", lib/look-design): its eight colours (with
 * a contrast check), its font, its front (its drawing or a picture with the name on it, plus up to four moving
 * pieces) and its Shop button (shape, edge, pattern). Every change shows at once in the preview (Shop, Product, Join
 * to buy, Community bar, Decorate); nothing changes for shops until Save, and then it changes for all of them.
 */

const FONTS = Object.keys(LOOK_FONT_FILE);
const PIECE_KINDS = Object.keys(PIECE_SVG) as Exclude<PieceKind, "image">[];

/** the designs as saved, plus this one as it's being edited (the preview draws from them) */
function usePreviewDesign(saved: Record<string, LookDesign>, k: string, working: LookDesign | null) {
  useEffect(() => {
    setLookDesigns(working ? { ...saved, [k]: working } : saved);
  }, [saved, k, working]);
  useEffect(() => () => setLookDesigns(saved), [saved]);
}

export function LookDesigner({ look, designs, using, onSaved }: { look: ShopLookOfferDTO; designs: Record<string, LookDesign>; using: number; onSaved: (d: AdminShopDTO) => void }) {
  const toast = useToast();
  const ask = useConfirm();
  const k = look.key;
  const saved = designs[k] ?? null;
  const drawn = isDrawnLook(k);
  const start = useMemo<LookDesign>(() => saved ?? { base: k }, [saved, k]);
  const [d, setD] = useState<LookDesign>(start);
  const [tab, setTab] = useState<"colours" | "front" | "button">("colours");
  const [busy, setBusy] = useState(false);
  usePreviewDesign(designs, k, d);
  useLookDesigns();
  const changed = JSON.stringify(d) !== JSON.stringify(start);
  const c = designColors(k);
  const warnings = contrastWarnings(c);
  const set = (patch: Partial<LookDesign>) => setD((x) => ({ ...x, ...patch }));

  const save = async () => {
    if (!changed || busy) return;
    const body = `The new design shows straight away on the ${using.toLocaleString("en-NG")} ${using === 1 ? "shop" : "shops"} using ${look.name}, on the website and in the app. Nobody pays again.${drawn ? " You can put its own design back any time." : ""}`;
    if (!(await ask({ title: `Save ${look.name}?`, body, confirmLabel: "Save", danger: false }))) return;
    setBusy(true);
    try {
      onSaved((await AdminService.saveLookDesign(k, d)).data);
      toast("Saved", "success");
    } catch (e) {
      toast(errorMessage(e), "error");
    }
    setBusy(false);
  };
  const reset = async () => {
    if (!saved || busy) return;
    if (!(await ask({ title: `Put ${look.name}'s own design back?`, body: `Its drawn colours, font, front and button come back for the ${using} ${using === 1 ? "shop" : "shops"} using it.`, confirmLabel: "Put it back", danger: false }))) return;
    setBusy(true);
    try {
      onSaved((await AdminService.resetLookDesign(k)).data);
      setD({ base: k });
      toast("Its own design is back", "success");
    } catch (e) {
      toast(errorMessage(e), "error");
    }
    setBusy(false);
  };

  return (
    <Panel title="Design">
      <div className="grid gap-4 p-4 xl:grid-cols-[minmax(0,1fr)_280px]">
        <div className="min-w-0 space-y-4">
          <Segmented label="Part" value={tab} onChange={setTab} options={[{ id: "colours", label: "Colours and font" }, { id: "front", label: "Front and pieces" }, { id: "button", label: "Shop button" }]} />
          {tab === "colours" ? <ColoursTab d={d} k={k} set={set} warnings={warnings} /> : tab === "front" ? <FrontTab d={d} set={set} /> : <ButtonTab d={d} k={k} set={set} />}
          <div className="flex flex-wrap gap-2 border-t border-line pt-3">
            <Button onClick={() => void save()} loading={busy} disabled={!changed}>Save changes</Button>
            <Button variant="ghost" disabled={!changed || busy} onClick={() => setD(start)}>Cancel</Button>
            {drawn && saved ? <Button variant="ghost" disabled={busy} onClick={() => void reset()}>Back to its own design</Button> : null}
          </div>
        </div>
        <LookPreview k={k} />
      </div>
    </Panel>
  );
}

/** a colour swatch with its #code, opening the browser's own colour picker */
function Swatch({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="flex min-w-0 cursor-pointer items-center gap-2 rounded-control border border-line px-2 py-1.5 text-[13px] font-semibold">
      <span className="relative size-6 shrink-0 overflow-hidden rounded-[6px] border border-black/20" style={{ background: value }}>
        <input type="color" value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} className="absolute inset-0 size-full cursor-pointer opacity-0" />
      </span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <span className="font-mono text-[11px] text-ink-muted">{value}</span>
    </label>
  );
}

function ColoursTab({ d, k, set, warnings }: { d: LookDesign; k: string; set: (p: Partial<LookDesign>) => void; warnings: string[] }) {
  const c = designColors(k);
  const font = d.font ?? LOOK_BUTTON_FONT[d.base] ?? null;
  return (
    <div className="space-y-4">
      <div>
        <p className="mb-2 text-[13px] font-bold">Colours</p>
        <div className="grid gap-2 sm:grid-cols-2">
          {DESIGN_COLOR_KEYS.map((key) => (
            <Swatch key={key} label={DESIGN_COLOR_NAMES[key]} value={c[key]} onChange={(v) => set({ colors: { ...(d.colors ?? {}), [key]: v } })} />
          ))}
        </div>
        {warnings.length ? <ul className="mt-2 space-y-1 text-[13px] text-warning">{warnings.map((w) => <li key={w}>{w}</li>)}</ul> : <p className="mt-2 text-[13px] text-ink-muted">Every pair reads clearly (4.5:1 or more).</p>}
        {isDrawnLook(k) ? <p className="mt-1 text-[12px] text-ink-muted">Changing the tag, button or accent colours draws those parts the simple way, in your colours. A few drawn details keep their own colours.</p> : null}
      </div>
      <div>
        <p className="mb-2 text-[13px] font-bold">Font (name on the front, button, tags)</p>
        <div className="flex max-h-[180px] flex-wrap gap-1.5 overflow-y-auto">
          {FONTS.map((f) => (
            <button key={f} type="button" onClick={() => set({ font: f })} aria-pressed={font === f} className={cx("rounded-control border px-2.5 py-1 text-[15px]", font === f ? "border-ink" : "border-line")} style={{ fontFamily: lookFontStack(f) }}>
              {f}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/** the front: its drawing or a picture (with the name at the top, middle or bottom), and up to four moving pieces */
function FrontTab({ d, set }: { d: LookDesign; set: (p: Partial<LookDesign>) => void }) {
  const toast = useToast();
  const [up, setUp] = useState(false);
  const [sel, setSel] = useState(0);
  const pieces = d.pieces ?? [];
  const front = d.front ?? null;
  const pick = async (file: File | undefined, kind: "photo" | "emoji") => {
    if (!file) return null;
    setUp(true);
    try {
      return (await UploadService.upload(kind, file)).url;
    } catch (e) {
      toast(errorMessage(e), "error");
      return null;
    } finally {
      setUp(false);
    }
  };
  const setPiece = (i: number, patch: Partial<LookPiece>) => set({ pieces: pieces.map((p, j) => (j === i ? { ...p, ...patch } : p)) });
  const addPiece = (kind: PieceKind, src?: string) => {
    if (pieces.length >= MAX_PIECES) return;
    set({ pieces: [...pieces, { kind, src: src ?? null, color: "#ffffff", x: 280 - pieces.length * 30, y: 50, size: 34, motion: "float", speed: "normal", amount: 0.6 }] });
    setSel(pieces.length);
  };
  const p = pieces[sel];
  return (
    <div className="space-y-4">
      <div>
        <p className="mb-2 text-[13px] font-bold">Front</p>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant={front?.image ? "ghost" : "primary"} onClick={() => set({ front: null })}>Its own drawing</Button>
          <label className={cx("inline-flex h-9 cursor-pointer items-center rounded-full border border-line px-3 text-[13px] font-semibold", front?.image && "border-ink")}>
            {up ? "Uploading…" : front?.image ? "Change picture" : "My picture"}
            <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={async (e) => { const url = await pick(e.target.files?.[0], "photo"); if (url) set({ front: { ...(front ?? {}), image: url, pos: front?.pos ?? "bottom" } }); }} />
          </label>
        </div>
        {front?.image ? (
          <div className="mt-2 flex flex-wrap items-center gap-2 text-[13px]">
            <span className="font-semibold">Name:</span>
            {(["top", "middle", "bottom"] as const).map((pos) => (
              <button key={pos} type="button" aria-pressed={(front.pos ?? "bottom") === pos} onClick={() => set({ front: { ...front, pos } })} className={cx("rounded-control border px-2.5 py-1 capitalize", (front.pos ?? "bottom") === pos ? "border-ink" : "border-line")}>{pos}</button>
            ))}
            <Swatch label="Name colour" value={front.ink ?? "#ffffff"} onChange={(v) => set({ front: { ...front, ink: v } })} />
          </div>
        ) : null}
        <p className="mt-1 text-[12px] text-ink-muted">A wide picture, cropped to the front&apos;s shape. A soft shade goes behind the name so it always reads.</p>
      </div>
      <div>
        <div className="mb-2 flex items-center justify-between gap-2">
          <p className="text-[13px] font-bold">{`Moving pieces · ${pieces.length} of ${MAX_PIECES}`}</p>
          <label className="flex items-center gap-2 text-[13px] font-semibold"><input type="checkbox" checked={!!d.still} onChange={(e) => set({ still: e.target.checked })} /> No movement</label>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {PIECE_KINDS.map((kind) => (
            <button key={kind} type="button" disabled={pieces.length >= MAX_PIECES} onClick={() => addPiece(kind)} aria-label={`Add ${PIECE_NAMES[kind]}`} title={PIECE_NAMES[kind]} className="grid size-10 place-items-center rounded-control border border-line text-ink disabled:opacity-40">
              <svg viewBox="0 0 100 100" className="size-6" dangerouslySetInnerHTML={{ __html: PIECE_SVG[kind] }} />
            </button>
          ))}
          <label className={cx("inline-flex h-10 cursor-pointer items-center rounded-control border border-line px-3 text-[13px] font-semibold", pieces.length >= MAX_PIECES && "pointer-events-none opacity-40")}>
            Your own picture
            <input type="file" accept="image/png,image/webp" className="sr-only" onChange={async (e) => { const url = await pick(e.target.files?.[0], "emoji"); if (url) addPiece("image", url); }} />
          </label>
        </div>
        <p className="mt-1 text-[12px] text-ink-muted">Drag a piece on the preview to place it. Your own picture: a PNG or WebP with a see-through background, made small.</p>
        {pieces.length ? (
          <div className="mt-3 space-y-3 rounded-control border border-line p-3">
            <div className="flex flex-wrap gap-1.5">
              {pieces.map((x, i) => (
                <button key={i} type="button" aria-pressed={i === sel} onClick={() => setSel(i)} className={cx("rounded-control border px-2.5 py-1 text-[13px] font-semibold", i === sel ? "border-ink" : "border-line")}>{`${i + 1}. ${PIECE_NAMES[x.kind]}`}</button>
              ))}
            </div>
            {p ? (
              <div className="space-y-3">
                <PieceDrag pieces={pieces} sel={sel} onMove={(x, y) => setPiece(sel, { x, y })} />
                <label className="block text-[13px] font-semibold">Size<input type="range" min={12} max={90} value={p.size} onChange={(e) => setPiece(sel, { size: +e.target.value })} className="block w-full" /></label>
                {p.kind !== "image" ? <Swatch label="Colour" value={p.color ?? "#ffffff"} onChange={(v) => setPiece(sel, { color: v })} /> : null}
                <div className="flex flex-wrap gap-1.5">
                  {PIECE_MOTIONS.map((m) => (
                    <button key={m.id} type="button" aria-pressed={p.motion === m.id} onClick={() => setPiece(sel, { motion: m.id })} className={cx("rounded-control border px-2.5 py-1 text-[13px]", p.motion === m.id ? "border-ink font-semibold" : "border-line")}>{m.label}</button>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-3 text-[13px]">
                  <span className="font-semibold">Speed</span>
                  {(["slow", "normal", "quick"] as const).map((sp) => (
                    <button key={sp} type="button" aria-pressed={p.speed === sp} onClick={() => setPiece(sel, { speed: sp })} className={cx("rounded-control border px-2.5 py-1 capitalize", p.speed === sp ? "border-ink" : "border-line")}>{sp}</button>
                  ))}
                </div>
                <label className="block text-[13px] font-semibold">How much it moves<input type="range" min={20} max={100} value={Math.round(p.amount * 100)} onChange={(e) => setPiece(sel, { amount: +e.target.value / 100 })} className="block w-full" /></label>
                <Button size="sm" variant="ghost" onClick={() => (set({ pieces: pieces.filter((_, j) => j !== sel) }), setSel(0))}>Remove this piece</Button>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** drag the chosen piece on a 360×146 front-shaped box; it can't leave the front */
function PieceDrag({ pieces, sel, onMove }: { pieces: LookPiece[]; sel: number; onMove: (x: number, y: number) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const move = (e: ReactPointerEvent) => {
    const r = box.current?.getBoundingClientRect();
    if (!r || !(e.buttons & 1)) return;
    const s = pieces[sel]?.size ?? 30;
    const x = Math.round(Math.max(s / 2, Math.min(360 - s / 2, ((e.clientX - r.left) / r.width) * 360)));
    const y = Math.round(Math.max(s / 2, Math.min(146 - s / 2, ((e.clientY - r.top) / r.height) * 146)));
    onMove(x, y);
  };
  return (
    <div ref={box} onPointerDown={(e) => (e.currentTarget.setPointerCapture(e.pointerId), move(e))} onPointerMove={move} className="relative aspect-[360/146] w-full touch-none cursor-crosshair overflow-hidden rounded-control border border-dashed border-line bg-raised">
      {pieces.map((p, i) => (
        <span key={i} className={cx("absolute grid place-items-center rounded-full border-2 text-[11px] font-bold", i === sel ? "border-accent-text text-ink" : "border-line text-ink-muted")} style={{ left: `${(p.x / 360) * 100}%`, top: `${(p.y / 146) * 100}%`, width: `${(p.size / 360) * 100}%`, aspectRatio: "1", translate: "-50% -50%" }}>
          {i + 1}
        </span>
      ))}
      <span className="pointer-events-none absolute right-2 bottom-1 text-[11px] text-ink-muted">Drag to place piece {sel + 1}</span>
    </div>
  );
}

function ButtonTab({ d, k, set }: { d: LookDesign; k: string; set: (p: Partial<LookDesign>) => void }) {
  const b = d.button ?? null;
  const now = b ?? buttonDesign(k);
  const row = <T extends string>(title: string, opts: { id: T; label: string }[], value: T, on: (v: T) => void) => (
    <div>
      <p className="mb-1.5 text-[13px] font-bold">{title}</p>
      <div className="flex flex-wrap gap-1.5">
        {opts.map((o) => (
          <button key={o.id} type="button" aria-pressed={value === o.id} onClick={() => on(o.id)} className={cx("rounded-control border px-2.5 py-1 text-[13px]", value === o.id ? "border-ink font-semibold" : "border-line")}>{o.label}</button>
        ))}
      </div>
    </div>
  );
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant={b ? "ghost" : "primary"} onClick={() => set({ button: null })}>{isDrawnLook(k) ? "Its own button" : "The template's shape"}</Button>
        <Button size="sm" variant={b ? "primary" : "ghost"} onClick={() => set({ button: now })}>Design my own</Button>
      </div>
      {b ? (
        <>
          {row("Shape", BUTTON_SHAPES, b.shape, (shape) => set({ button: { ...b, shape } }))}
          {row("Edge", BUTTON_EDGES, b.edge, (edge) => set({ button: { ...b, edge } }))}
          {row("Pattern", BUTTON_PATTERNS, b.pattern, (pattern) => set({ button: { ...b, pattern } }))}
          <p className="text-[12px] text-ink-muted">Its colours are the Shop button, Button words and Accent colours. The same button shows on the community page, in the shop and on every product.</p>
        </>
      ) : null}
    </div>
  );
}

/* ------------------------------ the preview: every place the look shows ------------------------------ */

const PH: CSSProperties[] = [{ background: "linear-gradient(160deg,#8aa0b8,#d9c7b0 60%,#6b5a4a)" }, { background: "linear-gradient(200deg,#e0b38a,#6b3a2e)" }];

export function LookPreview({ k }: { k: string }) {
  useLookDesigns();
  const [tab, setTab] = useState<"shop" | "product" | "join" | "bar" | "decorate">("shop");
  const look = shopLook(k);
  if (!look) return null;
  const on = { front: k, back: k, cards: k, tags: k, btn: k };
  const card = (i: number, sold = false) => (
    <div className="lk-card">
      <div className="lk-ph relative aspect-[4/5] overflow-hidden">
        <div className={cx("absolute inset-0", sold && "lk-out-ph")} style={PH[i % 2]} />
        {sold ? <SoldOutMark k={k} /> : null}
      </div>
      <span className="lk-tagbox"><span className={cx("lk-tag", sold && "lk-out-tag")}>₦12,000</span></span>
      <div className="lk-ti pr-9"><span className="block truncate">{sold ? "Night cap" : "Club tee"}</span><small>★ 4.8 · Tees</small></div>
    </div>
  );
  return (
    <div className="min-w-0 space-y-2">
      <div className="no-bar flex gap-1 overflow-x-auto">
        {([["shop", "Shop"], ["product", "Product"], ["join", "Join to buy"], ["bar", "Community bar"], ["decorate", "Decorate"]] as const).map(([id, label]) => (
          <button key={id} type="button" aria-pressed={tab === id} onClick={() => setTab(id)} className={cx("shrink-0 rounded-full px-3 py-1 text-[12px] font-semibold", tab === id ? "bg-ink text-canvas" : "bg-raised text-ink-muted")}>{label}</button>
        ))}
      </div>
      <div className={cx("overflow-hidden rounded-[18px] border border-line", lookClasses(on))} style={lookStyle(on)}>
        {tab === "shop" ? (
          <>
            <LookFront k={k} name="Thrift Lagos" height={112} />
            <div className="space-y-2 p-2.5">
              <div className="h-8 rounded-full px-3 text-[12px] leading-8" style={{ background: "var(--raised)", color: "var(--ink-muted)" }}>Search Thrift Lagos</div>
              <div className="grid grid-cols-2 gap-2">{card(0)}{card(1, true)}</div>
            </div>
          </>
        ) : tab === "product" ? (
          <div className="space-y-3 p-3">
            {card(0)}
            <p className="text-[18px] font-bold" style={{ fontFamily: LOOK_BUTTON_FONT[k] ? lookFontStack(LOOK_BUTTON_FONT[k]) : undefined }}>Club tee</p>
            <LookButton k={k} className="w-full">Buy · ₦12,000</LookButton>
          </div>
        ) : tab === "join" ? (
          <div className="space-y-3 p-3">
            <LookFront k={k} name="Thrift Lagos" height={90} />
            <div className="rounded-[14px] p-3" style={{ background: "var(--cb)", color: "var(--ci)" }}>
              <p className="text-[15px] font-bold">Join Thrift Lagos to buy</p>
              <p className="text-[13px] opacity-75">4 items, from ₦4,800</p>
            </div>
            <LookButton k={k} className="w-full">Join to buy</LookButton>
          </div>
        ) : tab === "bar" ? (
          <div className="flex items-center gap-2 p-3 pt-5">
            <span className="size-9 shrink-0 rounded-full bg-raised" />
            <b className="min-w-0 flex-1 truncate text-[14px]">Thrift Lagos</b>
            <span className="relative inline-block"><span className="inline-block origin-right scale-[.73]"><LookButton k={k}>Shop</LookButton></span><span className="absolute -top-3 -right-2"><LookNewTag k={k} /></span></span>
          </div>
        ) : (
          <div className="p-3">
            <div className="overflow-hidden rounded-[14px] border border-line bg-surface">
              <LookFront k={k} name="Thrift Lagos" height={76} still />
              <div className="flex items-center justify-between gap-2 px-3 py-2 text-[14px]"><b className="truncate">{look.name}</b><small className="text-ink-muted">Preview</small></div>
            </div>
          </div>
        )}
      </div>
      <p className="text-center text-[12px] text-ink-muted">Live as you change it. Shops see it after you save.</p>
    </div>
  );
}

/* ------------------------------ a new look ------------------------------ */

export function NewLookDialog({ open, onClose, onMade }: { open: boolean; onClose: () => void; onMade: (key: string, d: AdminShopDTO) => void }) {
  const toast = useToast();
  const drawn = SHOP_LOOKS.filter((l) => isDrawnLook(l.key));
  const [base, setBase] = useState(drawn[0]?.key ?? "market");
  const [name, setName] = useState("");
  const [price, setPrice] = useState("1000");
  const [busy, setBusy] = useState(false);
  const make = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      const r = await AdminService.newLook({ base, name: name.trim(), price: Number(price) || 0 });
      onMade(r.data.key, r.data.shop);
      toast("Made. It's a draft until you put it in the store", "success");
      setName("");
    } catch (e) {
      toast(errorMessage(e), "error");
    }
    setBusy(false);
  };
  return (
    <Modal open={open} onClose={onClose} title="New look" description="Pick the look it's built on (its shapes), then its name and price. Colours, font, front, pieces and button come next. It stays a draft, seen only here, until you put it in the store.">
      <div className="space-y-3">
        <div className="grid max-h-[300px] grid-cols-2 gap-2 overflow-y-auto sm:grid-cols-3">
          {drawn.map((l) => (
            <button key={l.key} type="button" aria-pressed={base === l.key} onClick={() => setBase(l.key)} className={cx("overflow-hidden rounded-[12px] border-2 text-left", base === l.key ? "border-accent-text" : "border-transparent")}>
              <span className="relative block h-[56px]"><LookFront k={l.key} name="Shop" height={56} still className="!absolute inset-0" /></span>
              <b className="block truncate px-2 py-1 text-[12px]">{l.name}</b>
            </button>
          ))}
        </div>
        <TextField label="Name" value={name} maxLength={30} placeholder="Harmattan" onChange={(e) => setName(e.target.value)} />
        <TextField label="Price in Hype (0 is free)" value={price} inputMode="numeric" maxLength={7} onChange={(e) => setPrice(e.target.value.replace(/[^\d]/g, ""))} />
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={() => void make()} loading={busy} disabled={!name.trim()}>Make it</Button>
        </div>
      </div>
    </Modal>
  );
}
