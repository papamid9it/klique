"use client";

import { useState } from "react";
import { errorMessage } from "@/app/ApiCore";
import { CommunityService } from "@/app/services/CommunityService";
import { useToast } from "@/components/providers/ToastProvider";
import { Icon } from "@/components/ui/Icon";
import { cx } from "@/components/ui/cx";
import { SHOP_SELLER_TERMS } from "@/lib/shop";
import type { ShopDTO } from "@/lib/types";

/**
 * Opening a shop for the first time (Dec 2026, the approved design, the same as the app's): a lime welcome, the Seller
 * Terms with a box that has to be ticked (Continue stays off until it is; the server keeps when and who agreed), the
 * shop's name, line and number, then it opens and the owner is on the dashboard. Shown to the community's owner until
 * they've agreed (ShopDTO.termsAgreed).
 */
export function ShopSetup({ slug, shop, communityName, onClose, onDone }: { slug: string; shop: ShopDTO; communityName: string; onClose: () => void; onDone: (d: ShopDTO) => void }) {
  const toast = useToast();
  const [step, setStep] = useState(0);
  const [agreed, setAgreed] = useState(false);
  const [name, setName] = useState(shop.name && shop.name !== "Shop" ? shop.name : `${communityName} Shop`.slice(0, 30));
  const [tagline, setTagline] = useState(shop.tagline ?? "");
  const [phone, setPhone] = useState(shop.phone ?? "");
  const [busy, setBusy] = useState(false);
  const details = { agreeTerms: true, name: name.trim(), tagline: tagline.trim(), phone: phone.trim() || null };
  const open = async () => {
    setBusy(true);
    try {
      onDone((await CommunityService.updateShop(slug, { ...details, on: true })).data);
      toast("Your shop is open", "success");
    } catch (e) {
      // the Shop needs Pro here: the terms and details are kept, it just stays closed
      if ((e as { code?: string })?.code === "needs_pro") {
        const d = await CommunityService.updateShop(slug, details).catch(() => null);
        toast("Your shop is set up. Upgrade to Pro to open it to members.", "success");
        if (d) onDone(d.data);
      } else toast(errorMessage(e), "error");
    }
    setBusy(false);
  };
  const lime = step === 0;
  const field = "h-12 w-full rounded-[16px] bg-raised px-4 text-[16px] outline-none";
  return (
    <div role="dialog" aria-modal="true" aria-label="Set up your shop" className="fixed inset-0 z-[70] grid place-items-center bg-black/50 p-0 sm:p-6">
      <div className={cx("flex h-full w-full max-w-[440px] flex-col overflow-hidden p-5 sm:h-auto sm:max-h-[90dvh] sm:rounded-[32px]", lime ? "bg-accent text-black" : "bg-canvas text-ink")}>
        <div className="flex h-11 items-center justify-between">
          <button type="button" aria-label={step ? "Back" : "Close"} onClick={() => (step ? setStep(step - 1) : onClose())} className={cx("grid size-11 place-items-center rounded-full", lime ? "bg-black/10" : "bg-raised")}>
            <Icon name={step ? "chevron-left" : "x"} size={18} />
          </button>
          <div aria-label={`Step ${step + 1} of 3`} className="flex gap-1">
            {[0, 1, 2].map((i) => <span key={i} className={cx("h-1 w-7 rounded-full", i <= step ? (lime ? "bg-black" : "bg-ink") : lime ? "bg-black/20" : "bg-line")} />)}
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto py-5">
          {step === 0 ? (
            <div className="space-y-5">
              <span className="grid size-24 place-items-center rounded-[30px] bg-black text-accent"><Icon name="bag" size={44} /></span>
              <h2 className="text-[38px] font-black leading-[1.05] tracking-tight">{communityName}<br />has a shop now.</h2>
              <p className="text-[17px] font-medium leading-snug">Sell kit, tickets and digital things to your members, right where they already are.</p>
              <ul className="space-y-2.5 text-[15px] leading-snug">
                <li><b>Things you deliver.</b> Buyers message you; you agree payment and delivery.</li>
                <li><b>Digital unlocks.</b> Files or a link, unlocked with Hype, theirs at once.</li>
                <li><b>Reviews.</b> Buyers rate what they got, so new members trust you.</li>
              </ul>
            </div>
          ) : step === 1 ? (
            <div className="space-y-4">
              <h2 className="text-[32px] font-black leading-tight">The rules, quickly</h2>
              <p className="text-[15px] text-ink-muted">Please read these before you open your shop.</p>
              <ol className="rounded-[20px] bg-surface px-4 py-1">
                {SHOP_SELLER_TERMS.map((rule, i) => (
                  <li key={rule} className={cx("flex gap-3 py-3 text-[14px] leading-snug", i > 0 && "border-t border-line")}>
                    <span className="grid size-6 shrink-0 place-items-center rounded-full bg-ink text-[12px] font-bold text-canvas">{i + 1}</span>
                    {rule}
                  </li>
                ))}
              </ol>
              <a href="/terms" target="_blank" className="inline-block text-[14px] font-bold underline">Read the full terms</a>
              <label className={cx("flex cursor-pointer gap-3 rounded-[18px] border-[1.5px] p-3.5 text-[15px] leading-snug", agreed ? "border-ink" : "border-line")}>
                <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-0.5 size-5 shrink-0 accent-black" />
                I agree to the Seller Terms, and I&apos;m allowed to sell what I list.
              </label>
            </div>
          ) : (
            <div className="space-y-4">
              <h2 className="text-[32px] font-black leading-tight">Make it yours</h2>
              <p className="text-[15px] text-ink-muted">You can change all of this later in the shop&apos;s settings.</p>
              <label className="block space-y-1.5"><span className="text-[13px] font-semibold text-ink-muted">Shop name</span><input value={name} onChange={(e) => setName(e.target.value)} maxLength={30} className={field} /></label>
              <label className="block space-y-1.5"><span className="text-[13px] font-semibold text-ink-muted">A short line (optional)</span><input value={tagline} onChange={(e) => setTagline(e.target.value)} maxLength={80} placeholder="Official kit and training plans" className={field} /></label>
              <label className="block space-y-1.5">
                <span className="text-[13px] font-semibold text-ink-muted">Phone for WhatsApp and calls (optional)</span>
                <input value={phone} onChange={(e) => setPhone(e.target.value.replace(/[^\d+ ]/g, "").slice(0, 20))} inputMode="tel" placeholder="+234 803 000 0000" className={field} />
                <span className="block text-[12px] text-ink-muted">For physical items. Buyers can always message you on Klique. Digital items are unlocked here, with no messaging or calling.</span>
              </label>
            </div>
          )}
        </div>
        {step === 0 ? (
          <button type="button" onClick={() => setStep(1)} className="h-14 w-full rounded-full bg-black text-[17px] font-extrabold text-white">Let&apos;s go</button>
        ) : step === 1 ? (
          <button type="button" disabled={!agreed} onClick={() => setStep(2)} className="h-14 w-full rounded-full bg-ink text-[17px] font-extrabold text-canvas disabled:bg-raised disabled:text-ink-muted">Continue</button>
        ) : (
          <button type="button" disabled={busy || name.trim().length < 2} onClick={() => void open()} className="h-14 w-full rounded-full bg-ink text-[17px] font-extrabold text-canvas disabled:opacity-50">{busy ? "Opening…" : "Open my shop"}</button>
        )}
      </div>
    </div>
  );
}
