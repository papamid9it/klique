"use client";

import { Linkified } from "@/components/ui/Linkified";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CommunityService } from "@/app/services/CommunityService";
import { JoinButton } from "@/components/domain/JoinButton";
import { Icon } from "@/components/ui/Icon";
import { cdn } from "@/lib/cdn";
import { money, onSale, priceNow } from "@/lib/shop";
import type { CommunityCardDTO, CommunityDTO, ShopProductPreviewDTO } from "@/lib/types";
import { goBack } from "@/lib/nav";
import { shopHref } from "./Shop";
import { LookButton, LookFront, lookClasses, lookStyle, useLookDesigns } from "./ShopLooks";
import { lookFontStack } from "./lookFonts";
import { LOOK_BUTTON_FONT, shopLook } from "@/lib/shop-looks";
import { cx } from "@/components/ui/cx";
import { useAuth } from "@/components/providers/AuthProvider";

/*
 * Members only (Dec 2026, the approved "Join to shop" design). Someone who hasn't joined and opens the Shop gets
 * "Join to open the shop" with the community's own join (its rules, questions and 18+ checks still apply), and the shop
 * opens once they're in. A public community's shared product link still shows that one product (photo, price, name,
 * description) with "Join to buy"; a private one's: "This product is for members". The server checks all of it too.
 */

const img = (u: string, w: number) => cdn(u.split("#")[0], { w });

export function ShopJoin({ c, itemId, onJoined }: { c: CommunityDTO; itemId: string | null; onJoined: (next: CommunityDTO) => void }) {
  useLookDesigns();
  const priv = c.privacy !== "public";
  const [preview, setPreview] = useState<ShopProductPreviewDTO | null>(null);
  useEffect(() => {
    if (!itemId || priv) return;
    let live = true;
    CommunityService.shopProductPreview(c.slug, itemId).then((r) => live && setPreview(r.data), () => live && setPreview(null));
    return () => {
      live = false;
    };
  }, [c.slug, itemId, priv]);
  const router = useRouter();
  const { user } = useAuth();
  const look = c.shop?.look ?? null;
  const join = (
    <JoinButton
      size="md"
      community={c as CommunityCardDTO}
      onChange={(next) => onJoined(next as CommunityDTO)}
      custom={({ label, onClick, busy, disabled }) => (
        <button type="button" onClick={onClick} disabled={busy || disabled} className="inline-flex h-12 min-w-[180px] items-center justify-center rounded-full bg-accent px-6 text-[15px] font-bold text-accent-ink disabled:opacity-60">{label}</button>
      )}
    />
  );
  const waiting = c.viewer.pendingRequest;

  // a shared product, in a public community: that one product, then the join card in the shop's own look (Dec 2026,
  // the approved "Sold out and join cards"): a small front with its sign, the words, and the look's Shop button
  if (preview) {
    const x = preview.item;
    const lk = preview.look;
    const dressed = !!(lk.back || lk.cards);
    const sign = preview.signName || c.name;
    const nowText = x.kind === "digital" ? (priceNow(x) ? `${Math.ceil(priceNow(x) / 10).toLocaleString("en-NG")} Hype` : "Free") : money(priceNow(x), x.currency);
    // the name and the heading in the look's own font (the Shop button's); the description in the site's
    const titleFontName = lk.btn ? LOOK_BUTTON_FONT[lk.btn] : lk.cards ? LOOK_BUTTON_FONT[lk.cards] : undefined;
    const titleFont = titleFontName ? { fontFamily: lookFontStack(titleFontName), fontWeight: 400 } : undefined;
    const need = !user?.isAdmin && !user?.badge && (c.minPointsJoin ?? 0) > (user?.points ?? 0) ? c.minPointsJoin : 0;
    const words = waiting ? "You'll see the whole shop once an owner accepts you." : need ? `You need ${need.toLocaleString("en-NG")} points to join.` : "It's free. Message the seller, read reviews and see the whole shop.";
    const joinBtn = (
      <JoinButton
        size="md"
        community={c as CommunityCardDTO}
        onChange={(next) => onJoined(next as CommunityDTO)}
        custom={({ label, onClick, busy, disabled }) => (
          <button type="button" onClick={onClick} disabled={busy || disabled} className="block w-full disabled:cursor-default">
            {lk.btn ? <LookButton k={lk.btn} paper={lk.cards ? shopLook(lk.cards)?.card : null} className={cx("w-full !h-[50px]", (busy || disabled) && "opacity-60")}>{disabled ? label : "Join to buy"}</LookButton> : <span className={cx("inline-flex h-12 w-full items-center justify-center rounded-full bg-accent text-[15px] font-bold text-accent-ink", (busy || disabled) && "opacity-60")}>{disabled ? label : "Join to buy"}</span>}
          </button>
        )}
      />
    );
    return (
      <div className={cx("min-h-full", dressed && lookClasses(lk))} style={dressed ? lookStyle(lk) : undefined}>
        <div className="mx-auto max-w-xl space-y-3 p-4">
          {/* back to the shop's first four (or wherever they came from) */}
          <button type="button" onClick={() => goBack(router, shopHref(c.slug))} aria-label="Back" className="grid size-11 place-items-center rounded-full bg-raised"><Icon name="chevron-left" size={20} /></button>
          {/* the photo, with the look's drawn price tag on it as on the members' product page */}
          <div className="relative">
            {x.imageUrl ? <img src={img(x.imageUrl, 900)} alt="" className="aspect-square w-full rounded-[22px] object-cover" /> : <div className="aspect-square w-full rounded-[22px] bg-raised" />}
            {lk.tags ? <span className="lk-tagbox"><span className="lk-tag origin-top-right scale-125">{nowText}</span></span> : null}
          </div>
          <div className="space-y-1 rounded-[18px] border border-line p-4" style={dressed ? { background: "var(--cb)", color: "var(--ci)" } : undefined}>
            {lk.tags ? null : <p className="text-[22px] font-extrabold">{nowText}</p>}
            {onSale(x) ? <p className="text-[14px] opacity-75"><s>{x.kind === "digital" ? `${Math.ceil(x.price / 10).toLocaleString("en-NG")} Hype` : money(x.price, x.currency)}</s></p> : null}
            <h1 className="line-clamp-3 pt-1 text-[20px] font-bold" style={titleFont}>{x.name}</h1>
            {x.description ? <p className="text-[15px] whitespace-pre-line opacity-85"><Linkified text={x.description} /></p> : null}
          </div>
          <div className="overflow-hidden rounded-[18px] border text-center" style={{ background: dressed ? "var(--cb)" : "var(--surface)", color: dressed ? "var(--ci)" : "var(--ink)", borderColor: dressed ? "color-mix(in srgb, var(--ci) 26%, transparent)" : "var(--line)" }}>
            {lk.front ? <LookFront k={lk.front} name={sign} height={112} still /> : null}
            <h2 className="mx-4 mt-3.5 mb-1 text-[18px] font-bold" style={titleFont}>Join {c.name} to buy</h2>
            <p className="px-[18px] text-[14.5px] leading-snug opacity-90">{words}</p>
            <div className="mx-4 mt-3 mb-4">{joinBtn}</div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-[60dvh] items-center justify-center p-4">
      <div role="dialog" aria-label="Join to open the shop" className="w-full max-w-md overflow-hidden rounded-[26px] border border-line bg-surface text-center">
        {look?.front ? <LookFront k={look.front} name={c.name} height={128} /> : <div className="grid h-24 place-items-center bg-raised"><Icon name="bag" size={30} /></div>}
        <div className="space-y-2 p-5">
          <h2 className="text-[21px] font-bold">{itemId && priv ? "This product is for members" : priv ? "This shop is for members" : "Join to open the shop"}</h2>
          <p className="text-[15px] text-ink-muted">
            {waiting ? "You can shop as soon as an owner accepts you." : itemId && priv ? "The community is private, so its products stay hidden." : priv ? "The community is private, so nothing in the shop is shown." : `This shop is for members of ${c.name}. Joining is free.`}
          </p>
          <div className="flex justify-center pt-2">{join}</div>
        </div>
      </div>
    </div>
  );
}
