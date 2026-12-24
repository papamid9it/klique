"use client";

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
import { LookFront, lookClasses, lookStyle } from "./ShopLooks";

/*
 * Members only (Dec 2026, the approved "Join to shop" design). Someone who hasn't joined and opens the Shop gets
 * "Join to open the shop" with the community's own join (its rules, questions and 18+ checks still apply), and the shop
 * opens once they're in. A public community's shared product link still shows that one product (photo, price, name,
 * description) with "Join to buy"; a private one's: "This product is for members". The server checks all of it too.
 */

const img = (u: string, w: number) => cdn(u.split("#")[0], { w });

export function ShopJoin({ c, itemId, onJoined }: { c: CommunityDTO; itemId: string | null; onJoined: (next: CommunityDTO) => void }) {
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

  // a shared product, in a public community: that one product, then "Join to buy"
  if (preview) {
    const x = preview.item;
    const dressed = !!(preview.look.back || preview.look.cards);
    return (
      <div className={dressed ? lookClasses(preview.look) : undefined} style={dressed ? lookStyle(preview.look) : undefined}>
        <div className="mx-auto max-w-xl space-y-3 p-4">
          {/* back to the shop's first four (or wherever they came from) */}
          <button type="button" onClick={() => goBack(router, shopHref(c.slug))} aria-label="Back" className="grid size-11 place-items-center rounded-full bg-raised"><Icon name="chevron-left" size={20} /></button>
          {x.imageUrl ? <img src={img(x.imageUrl, 900)} alt="" className="aspect-square w-full rounded-[22px] object-cover" /> : null}
          <div className="space-y-2 rounded-[20px] border border-line p-4" style={dressed ? { background: "var(--cb)", color: "var(--ci)" } : undefined}>
            <p className="text-[22px] font-extrabold">{x.kind === "digital" ? (priceNow(x) ? `${Math.ceil(priceNow(x) / 10).toLocaleString("en-NG")} Hype` : "Free") : money(priceNow(x), x.currency)}{onSale(x) ? <s className="ml-2 text-[15px] font-semibold opacity-70">{money(x.price, x.currency)}</s> : null}</p>
            <h1 className="text-[21px] font-bold">{x.name}</h1>
            {x.description ? <p className="text-[15px] whitespace-pre-line opacity-85">{x.description}</p> : null}
            <div className="mt-2 space-y-2 rounded-[14px] p-4 text-center text-[15px]" style={{ background: "color-mix(in srgb, currentColor 7%, transparent)" }}>
              <b className="block text-[16px]">Join {c.name} to buy</b>
              <span className="opacity-85">Members can message the seller, read reviews and see the whole shop.</span>
              <div className="flex justify-center pt-2">{join}</div>
            </div>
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
