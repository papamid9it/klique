"use client";

import { CommunityService } from "@/app/services/CommunityService";
import { GiftService } from "@/app/services/GiftService";
import { SubscriptionService } from "@/app/services/SubscriptionService";
import { useAuth } from "@/components/providers/AuthProvider";
import { Icon } from "@/components/ui/Icon";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/States";
import { useApi } from "@/lib/hooks/useApi";
import { GIFTS_ANY_ENABLED, GIFT_EARNINGS_ENABLED, HYPE_ENABLED } from "@/lib/gifts";
import { PLAN_NAMES, type PlanId } from "@/lib/plans";
import { PlanBadge } from "./PlanTab";

const ng = (n: number) => n.toLocaleString("en-NG");
const shortDay = (d: string | Date) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
/** kliques started reset on the 1st of each month */
const nextMonth = () => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth() + 1, 1);
};

/**
 * Settings → Your perks, the same as the app's: your plan with its badge, a bar for each limit, Hype (bought) beside
 * points (earned), and money paid to you. Lite and Pro come up as one quiet line at the bottom, never more.
 */
export function PerksTab({ go }: { go: (tab: "plan" | "hype" | "earnings") => void }) {
  const { user } = useAuth();
  const sub = useApi(() => SubscriptionService.mine(), [], { key: "my-plan" });
  // Hype and award earnings are off for now (lib/gifts HYPE_ENABLED, GIFT_EARNINGS_ENABLED)
  const wallet = useApi(HYPE_ENABLED ? () => GiftService.wallet() : null, [], { key: "gift-wallet" });
  const mine = useApi(() => CommunityService.mine(), [], { key: "my-communities" });
  const earnings = useApi(GIFT_EARNINGS_ENABLED ? () => GiftService.earnings() : null, [], { key: "gift-earnings" });
  const s = sub.data;
  // the page's own shape while it loads: the plan card, the four rings two by two, the points row
  if (sub.loading && !s)
    return (
      <div className="grid max-w-xl gap-4" aria-busy="true">
        <Skeleton className="h-44 w-full rounded-[26px]" />
        <Skeleton className="h-6 w-40" />
        <div className="grid grid-cols-2 gap-2.5">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[78px] rounded-[22px]" />)}</div>
        <Skeleton className="h-[68px] rounded-[22px]" />
      </div>
    );
  if (sub.error || !s) return <ErrorState message={sub.error} onRetry={sub.reload} />;
  const plan: PlanId = s.plan;
  const cfg = s.config;
  const owned = (mine.data ?? []).filter((c) => c.role === "owner").length;
  const e = earnings.data?.totals;
  const waiting = e ? e.available + e.onHold + e.requested : null;
  const badge = s.siteAdmin ? "team" : plan === "free" ? null : plan;
  const box = "rounded-[18px] border border-line bg-surface";

  // one limit as a ring (the redesign, Dec 2026, the same as the app): no limit, a quiet grey ring; 0, an empty one
  const ring = (label: string, used: number, max: number | null) => {
    const C = 2 * Math.PI * 20;
    const share = max === null || max <= 0 ? 0 : Math.min(1, used / max);
    const full = max !== null && max > 0 && used >= max;
    return (
      <li key={label} className="flex items-center gap-3 rounded-[22px] bg-surface p-3.5">
        <svg width="50" height="50" viewBox="0 0 50 50" role="img" aria-label={`${label}: ${max === null ? `${used}, no limit` : `${used} of ${max}`}`} className="shrink-0">
          <circle cx="25" cy="25" r="20" fill="none" stroke="var(--color-raised)" strokeWidth="6" />
          {share > 0 && <circle cx="25" cy="25" r="20" fill="none" stroke="var(--color-ink)" strokeWidth="6" strokeLinecap="round" strokeDasharray={`${share * C} ${C}`} transform="rotate(-90 25 25)" />}
        </svg>
        <span className="min-w-0">
          <span className="block text-[20px] font-extrabold tabular-nums">{max === null ? ng(used) : `${ng(used)}/${ng(max)}`}</span>
          <span className="block text-[12.5px] leading-4 text-ink-muted">{max === null ? `${label} · no limit` : full ? `${label} · full` : label}</span>
        </span>
      </li>
    );
  };
  const line = s.siteAdmin ? "Everything is on for the Klique team." : plan === "pro" ? "Everything's on: bigger kliques, more bots, your full gallery." : plan === "lite" ? "A step up: more kliques and a bigger gallery." : "The basics, free forever.";
  const chips = [`${ng(cfg.create[plan])} kliques a month`, `${ng(cfg.mediaSlots[plan])} gallery spots`, `${ng(cfg.communitiesCreate[plan])} communities`];
  const badgeBg = s.siteAdmin ? "bg-white text-black" : plan === "pro" ? "bg-[#1d9bf0] text-white" : plan === "lite" ? "bg-[#a7b0ba] text-white" : "bg-[#3a3a3a] text-white";

  return (
    <div className="grid max-w-xl gap-4">
      {/* your plan: a black card with its badge, when it renews, Manage, one line and its key limits (no price here) */}
      <section aria-label="Your plan" className="grid gap-3.5 rounded-[26px] bg-[#0a0a0a] p-[18px] text-[#fafafa]">
        <div className="flex items-center gap-3">
          <span className={`inline-flex h-[30px] items-center gap-1.5 rounded-full px-3 text-[13px] font-extrabold ${badgeBg}`}>
            {badge && <PlanBadge plan={badge} size={14} />}
            {s.siteAdmin ? "KLIQUE TEAM" : PLAN_NAMES[plan].toUpperCase()}
          </span>
          <span className="min-w-0 flex-1 truncate text-[13px] text-[#bdbdbd]">{s.siteAdmin ? "" : plan === "free" ? "Free forever" : s.until ? `${s.renews ? "Renews" : "Ends"} ${shortDay(s.until)}` : ""}</span>
          {!s.siteAdmin && (
            <button type="button" onClick={() => go("plan")} className="h-[34px] rounded-full bg-[#262626] px-3.5 text-[13px] font-bold hover:bg-[#333]">
              {plan === "free" ? "Upgrade" : "Manage"}
            </button>
          )}
        </div>
        <p className="text-[21px] leading-[26px] font-extrabold">{line}</p>
        <div className="flex flex-wrap gap-2">
          {chips.map((c) => <span key={c} className="inline-flex h-7 items-center rounded-full bg-[#1a1a1a] px-2.5 text-[12px] font-bold text-accent">{c}</span>)}
        </div>
      </section>

      {/* this month, as rings two by two */}
      <div className="flex items-baseline justify-between px-1">
        <h3 className="text-[17px] font-extrabold">This month</h3>
        <span className="text-[13px] text-ink-muted">Resets {shortDay(nextMonth())}</span>
      </div>
      <ul className="grid grid-cols-2 gap-2.5">
        {ring("Kliques started", s.usage.started, cfg.create[plan])}
        {ring("Kliques you're in", s.usage.inNow, cfg.join[plan])}
        {ring("Gallery", user?.media?.length ?? 0, cfg.mediaSlots[plan])}
        {ring("Communities you own", owned, cfg.communitiesCreate[plan])}
      </ul>

      {/* points (and Hype, where buying it is on): one row each */}
      <button type="button" onClick={() => go("plan")} className="flex items-center gap-3 rounded-[22px] bg-surface p-3.5 text-left transition hover:bg-raised">
        <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-accent text-black"><Icon name="heart" size={20} /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-[20px] font-extrabold tabular-nums">{ng(user?.points ?? 0)} points</span>
          <span className="block text-[12.5px] text-ink-muted">{GIFTS_ANY_ENABLED ? "From likes, awards and showing up at events" : "From likes and showing up at events"}</span>
        </span>
        <Icon name="chevron-right" size={16} className="text-ink-muted" />
      </button>
      {HYPE_ENABLED && (
        <button type="button" onClick={() => go("hype")} className="flex items-center gap-3 rounded-[22px] bg-surface p-3.5 text-left transition hover:bg-raised">
          <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-raised"><Icon name="gift" size={20} /></span>
          <span className="min-w-0 flex-1">
            <span className="block text-[20px] font-extrabold tabular-nums">{ng(wallet.data?.balance ?? 0)} Hype</span>
            <span className="block text-[12.5px] text-ink-muted">{GIFTS_ANY_ENABLED ? "For sending awards" : "For community causes"}</span>
          </span>
          <Icon name="chevron-right" size={16} className="text-ink-muted" />
        </button>
      )}

      {GIFT_EARNINGS_ENABLED && (
      <button type="button" onClick={() => go("earnings")} className={`${box} flex items-center gap-3 px-4 py-3.5 text-left transition hover:bg-raised`}>
        <Icon name="coin" size={21} className="shrink-0" />
        <span className="min-w-0 flex-1">
          <span className="block text-base font-semibold">Earnings</span>
          <span className="block text-[13px] text-ink-muted">{waiting === null ? "Awards and contributions paid to you" : `₦${ng(waiting)} waiting · awards paid to you`}</span>
        </span>
        <Icon name="chevron-right" size={16} className="text-ink-muted" />
      </button>
      )}

    </div>
  );
}
