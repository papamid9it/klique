"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { errorMessage } from "@/app/ApiCore";
import { AdminService } from "@/app/services/AdminService";
import { Badge, LoadMore, Panel, SearchBox, Segmented } from "@/components/domain/admin/AdminParts";
import { LookButton, LookFront, keepAdminLookDesigns, useLookDesigns } from "@/components/domain/money/ShopLooks";
import { LookDesigner, NewLookDialog } from "@/components/domain/admin/LookDesigner";
import { setLookDesigns } from "@/lib/look-design";
import { useConfirm } from "@/components/providers/ConfirmProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { Switch, TextField } from "@/components/ui/Field";
import { RowSkeleton } from "@/components/ui/Skeleton";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { cx } from "@/components/ui/cx";
import { cdn } from "@/lib/cdn";
import { useApi } from "@/lib/hooks/useApi";
import { LOOK_PART_NAMES, LOOK_PARTS } from "@/lib/shop-looks";
import type { AdminLookShopDTO, AdminShopDTO, ShopLookOfferDTO } from "@/lib/types";

/*
 * Admin → Shop (Dec 2026, Jonah's approved "Admin: shop decorations"): every look in the store with its price,
 * whether it's sold and how many shops have it; pick one to change its name, line, price and whether it's in the
 * store, with a preview, and see the communities that have it. Jonah's rules, said before each save: a shop that has
 * a look (bought, or taken while free) keeps it for good, even when it leaves the store or its price goes up; a change
 * to a look reaches every shop wearing it. The single parts' prices and file room are under it, on the same page.
 */

const hype = (n: number) => (n ? `${n.toLocaleString("en-NG")} Hype` : "Free");
const shops = (n: number) => `${n.toLocaleString("en-NG")} ${n === 1 ? "shop" : "shops"}`;

export function LooksAdmin() {
  const { data, error, loading, reload, setData } = useApi(() => AdminService.shop(), [], { key: "admin:shop" });
  const usage = useApi(() => AdminService.lookUsage(), [], { key: "admin:look-usage" });
  const [sel, setSel] = useState<string | null>(null);
  const [part, setPart] = useState<"details" | "design" | "shops">("details");
  const [making, setMaking] = useState(false);
  // the list: searchable, 20 at a time (like the shop's products)
  const [find, setFind] = useState("");
  const [shown, setShown] = useState(20);
  // every look's design as saved, drafts too, drawn here (the editor's preview adds the one being changed)
  const designs = useMemo(() => data?.designs ?? {}, [data]);
  keepAdminLookDesigns();
  useEffect(() => setLookDesigns(designs), [designs]);
  useLookDesigns();
  const looks = useMemo(() => data?.looks ?? [], [data]);
  const pick = sel ?? looks[0]?.key ?? null;
  const look = looks.find((l) => l.key === pick) ?? null;
  if (loading && !data) return <RowSkeleton rows={6} />;
  if (error || !data) return <ErrorState message={error} onRetry={reload} />;
  const count = (k: string) => usage.data?.[k] ?? { using: 0, owns: 0 };
  const term = find.trim().toLowerCase();
  const matching = term ? looks.filter((o) => o.name.toLowerCase().includes(term) || o.desc.toLowerCase().includes(term)) : looks;
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <NewLookDialog open={making} onClose={() => setMaking(false)} onMade={(key, d) => (setData(d), setSel(key), setPart("design"), setMaking(false))} />
      <Panel title={`All looks · ${looks.length}`} action={<Button size="sm" onClick={() => setMaking(true)}>New look</Button>}>
        <div className="border-b border-line p-3"><SearchBox value={find} onChange={(v) => (setFind(v), setShown(20))} placeholder="Search looks" /></div>
        <ul className="divide-y divide-line">
          {matching.slice(0, shown).map((o) => {
            const n = count(o.key);
            return (
              <li key={o.key}>
                <button type="button" onClick={() => setSel(o.key)} aria-current={o.key === pick ? "true" : undefined} className={cx("flex w-full items-center gap-3 px-3 py-2.5 text-left transition hover:bg-raised", o.key === pick && "bg-raised")}>
                  <span className="relative h-[46px] w-[96px] shrink-0 overflow-hidden rounded-[10px]"><LookFront k={o.key} name={o.name} height={46} still className="!absolute inset-0" /></span>
                  <span className="min-w-0 flex-1 leading-tight">
                    <b className="block truncate text-[14px]">{o.name}</b>
                    <small className="block truncate text-[12px] text-ink-muted">{`${hype(o.price)} · ${usage.data ? `${shops(n.using)} using${n.owns ? `, ${n.owns} more own it` : ""}` : "…"}`}</small>
                  </span>
                  <Badge tone={o.on ? "good" : designs[o.key]?.draft ? "accent" : "neutral"}>{o.on ? "In store" : designs[o.key]?.draft ? "Draft" : "Hidden"}</Badge>
                </button>
              </li>
            );
          })}
        </ul>
        {!matching.length ? <p className="p-4 text-center text-[14px] text-ink-muted">No looks match.</p> : null}
        <div className="p-3"><LoadMore hasMore={matching.length > shown} loading={false} onClick={() => setShown((n) => n + 20)} /></div>
      </Panel>
      {look ? (
        // on a wide screen it stays in view while the long list scrolls (Dec 2026), scrolling on its own when it's taller
        // than the window, so Save and Cancel are always reachable; on a narrow one it sits under the list as before
        <div className="min-w-0 space-y-4 lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)] lg:overflow-y-auto lg:overscroll-contain lg:pb-1">
          <Segmented label="Edit" value={part} onChange={setPart} options={[{ id: "details", label: "Details" }, { id: "design", label: "Colours, front and button" }, { id: "shops", label: "Communities", count: count(look.key).using + count(look.key).owns }]} />
          {part === "details" ? (
            <LookEditor key={look.key} look={look} draft={!!designs[look.key]?.draft} custom={!!designs[look.key]?.custom} using={count(look.key).using} owns={count(look.key).owns} onSaved={(d) => (setData(d), void usage.reload())} />
          ) : part === "design" ? (
            <LookDesigner key={`d-${look.key}`} look={look} designs={designs} using={count(look.key).using} onSaved={setData} />
          ) : (
            <LookShops key={`s-${look.key}`} look={look} using={count(look.key).using} owns={count(look.key).owns} />
          )}
        </div>
      ) : null}
    </div>
  );
}

/** a look's name, line, price and place in the store, with a preview; each save says first what it does to shops */
function LookEditor({ look, draft, custom, using, owns, onSaved }: { look: ShopLookOfferDTO; draft: boolean; custom: boolean; using: number; owns: number; onSaved: (d: AdminShopDTO) => void }) {
  const toast = useToast();
  const ask = useConfirm();
  const [name, setName] = useState(look.name);
  const [desc, setDesc] = useState(look.desc);
  const [price, setPrice] = useState(String(look.price));
  const [on, setOn] = useState(look.on);
  const [busy, setBusy] = useState(false);
  const p = price === "" ? NaN : Number(price);
  const patch: { name?: string; desc?: string; price?: number; on?: boolean } = {};
  if (name.trim() && name.trim() !== look.name) patch.name = name.trim();
  if (desc.trim() !== look.desc) patch.desc = desc.trim();
  if (Number.isFinite(p) && p !== look.price) patch.price = p;
  if (on !== look.on) patch.on = on;
  const changed = Object.keys(patch).length > 0;
  const have = using + owns;

  const save = async () => {
    if (!changed || busy) return;
    // what this does to the shops that have it, in plain words (Jonah's rules)
    const lines: string[] = [];
    if (patch.on === false) lines.push(`It leaves the store: no new shop can buy it. The ${shops(have)} that have it keep it, can keep using it and can switch back to it any time.`);
    if (patch.on === true) lines.push(draft ? "It goes in the store for the first time: every shop can see it and get it." : "It goes back in the store: any shop can get it again.");
    if (patch.price !== undefined && look.price === 0 && patch.price > 0) lines.push(`It stops being free. The ${shops(have)} that already have it keep it free forever; only shops that don't have it yet pay ${hype(patch.price)}.`);
    else if (patch.price === 0) lines.push("It becomes free for every shop.");
    else if (patch.price !== undefined && patch.price > look.price) lines.push(`The price goes up to ${hype(patch.price)}. Shops that bought it keep it and never pay again; a shop that bought only some parts pays the new price for the parts it doesn't have.`);
    else if (patch.price !== undefined) lines.push(`The price comes down to ${hype(patch.price)}. Nobody is refunded.`);
    if (patch.name !== undefined || patch.desc !== undefined) lines.push(`The new ${patch.name !== undefined ? "name" : "description"} shows for every shop, including the ${shops(using)} using it now.`);
    if (!(await ask({ title: `Save ${look.name}?`, body: lines.join("\n\n"), confirmLabel: "Save", danger: patch.on === false }))) return;
    setBusy(true);
    try {
      // a new look's name and line live with its design; a draft put in the store stops being a draft
      const designs = (await AdminService.shop()).data.designs ?? {};
      const mine = designs[look.key];
      if (mine?.custom && (patch.name !== undefined || patch.desc !== undefined || (patch.on && mine.draft))) {
        await AdminService.saveLookDesign(look.key, { ...mine, ...(patch.name !== undefined ? { name: patch.name } : {}), ...(patch.desc !== undefined ? { desc: patch.desc } : {}), ...(patch.on ? { draft: false } : {}) });
      }
      onSaved((await AdminService.setShop({ looks: { [look.key]: patch } })).data);
      toast("Saved", "success");
    } catch (e) {
      toast(errorMessage(e), "error");
    }
    setBusy(false);
  };

  return (
    <Panel title="Edit look">
      <div className="grid gap-4 p-4 md:grid-cols-[minmax(0,1fr)_220px]">
        <div className="space-y-3">
          <TextField label="Name" value={name} maxLength={30} onChange={(e) => setName(e.target.value)} />
          <TextField label="Description" value={desc} maxLength={90} onChange={(e) => setDesc(e.target.value)} />
          <TextField label="Price in Hype (0 is free)" value={price} inputMode="numeric" maxLength={7} onChange={(e) => setPrice(e.target.value.replace(/[^\d]/g, ""))} />
          <Switch checked={on} onChange={setOn} label="In the store" hint={on ? "Shops can buy it." : draft ? "A draft: only you see it, here. Switch it on to put it in the store." : custom ? "Hidden: no new shop can buy it. Shops that have it keep it (a look you made is never deleted, only hidden)." : "Hidden: no new shop can buy it. Shops that have it keep it."} />
          <p className="text-[13px] text-ink-muted">{`${shops(using)} use it now${owns ? `, and ${shops(owns)} more own it without using it` : ""}. They keep it whatever you change here; a change to it shows on their shops too.`}</p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => void save()} loading={busy} disabled={!changed || (price !== "" && !Number.isFinite(p))}>Save changes</Button>
            <Button variant="ghost" disabled={!changed || busy} onClick={() => (setName(look.name), setDesc(look.desc), setPrice(String(look.price)), setOn(look.on))}>Cancel</Button>
          </div>
        </div>
        {/* the look as shops see it: its front with the shop's name, and its Shop button */}
        <div className="space-y-2">
          <div className="relative h-[90px] overflow-hidden rounded-[12px]"><LookFront k={look.key} name="Thrift Lagos" height={90} still className="!absolute inset-0" /></div>
          <div className="flex justify-center py-1"><LookButton k={look.key} still className="max-w-full">Shop</LookButton></div>
          <p className="text-center text-[13px] leading-snug"><b className="block">{name.trim() || look.name}</b><span className="text-ink-muted">{desc.trim()}</span></p>
          <p className="text-center text-[13px] font-semibold">{Number.isFinite(p) ? hype(p) : ""}</p>
        </div>
      </div>
    </Panel>
  );
}

const partsLine = (x: AdminLookShopDTO) => (x.whole ? "Whole look" : x.parts.map((p) => LOOK_PART_NAMES[p]).join(", ") || "None");
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : null);

/** the communities with a look: wearing it now, or owning it without wearing it; searchable, a page at a time */
function LookShops({ look, using, owns }: { look: ShopLookOfferDTO; using: number; owns: number }) {
  const [tab, setTab] = useState<"using" | "owns">("using");
  const [q, setQ] = useState("");
  const [term, setTerm] = useState("");
  const [items, setItems] = useState<AdminLookShopDTO[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [state, setState] = useState<"loading" | "more" | "done" | "error">("loading");
  const [tick, setTick] = useState(0);
  // a short pause after typing before it searches
  useEffect(() => {
    const t = setTimeout(() => setTerm(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => {
    let live = true;
    setState("loading");
    AdminService.lookShops(look.key, tab, term)
      .then((r) => live && (setItems(r.data.items), setNext(r.data.nextCursor), setState("done")))
      .catch(() => live && setState("error"));
    return () => {
      live = false;
    };
  }, [look.key, tab, term, tick]);
  const more = async () => {
    if (!next) return;
    setState("more");
    try {
      const r = await AdminService.lookShops(look.key, tab, term, next);
      setItems((x) => [...x, ...r.data.items]);
      setNext(r.data.nextCursor);
      setState("done");
    } catch {
      setState("error");
    }
  };
  return (
    <Panel title={`Communities with ${look.name}`}>
      <div className="space-y-3 p-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <Segmented label="Which communities" value={tab} onChange={setTab} options={[{ id: "using", label: "Using it", count: using }, { id: "owns", label: "Own it, not using", count: owns }]} />
          <SearchBox value={q} onChange={setQ} placeholder="Search communities" />
        </div>
        {state === "loading" ? (
          <RowSkeleton rows={3} />
        ) : state === "error" && !items.length ? (
          <ErrorState message="Couldn't load them." onRetry={() => setTick((n) => n + 1)} />
        ) : !items.length ? (
          <EmptyState icon="bag" title={term ? "No matches" : tab === "using" ? "Nobody is using it" : "Nobody else owns it"}>{tab === "using" ? "Shops wearing any part of this look show here." : "Shops that own some of it but wear something else show here."}</EmptyState>
        ) : (
          <ul className="divide-y divide-line rounded-control border border-line">
            {items.map((x) => (
              <li key={x.id}>
                <Link href={`/communities/${x.slug}`} className="flex items-center gap-3 px-3 py-2.5 hover:bg-raised">
                  <Avatar name={x.name} src={x.picture ? cdn(x.picture, { w: 96 }) : null} size={36} />
                  <span className="min-w-0 flex-1 leading-tight">
                    <b className="block truncate text-[14px]">{x.name}</b>
                    <small className="block truncate text-[12px] text-ink-muted">
                      {[partsLine(x), x.paid ? `paid ${hype(x.paid)}` : "got it free", when(x.since) ? `since ${when(x.since)}` : null, tab === "using" && x.wearing.length < LOOK_PARTS.length ? `wearing ${x.wearing.map((p) => LOOK_PART_NAMES[p]).join(", ")}` : null].filter(Boolean).join(" · ")}
                    </small>
                  </span>
                  <span aria-hidden className="text-ink-muted">›</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        <LoadMore hasMore={!!next} loading={state === "more"} onClick={() => void more()} />
      </div>
    </Panel>
  );
}
