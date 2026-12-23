"use client";

import { useMoney } from "@/lib/hooks/useMoney";
import { formatMoney } from "@/lib/fx";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { errorMessage } from "@/app/ApiCore";
import { CampaignService } from "@/app/services/CampaignService";
import { useAuth } from "@/components/providers/AuthProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { ConfirmModal } from "@/components/domain/space/parts";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { Cover } from "@/components/ui/Cover";
import { Dropdown, type MenuEntry } from "@/components/ui/Dropdown";
import { Icon, type IconName } from "@/components/ui/Icon";
import { EmptyState } from "@/components/ui/States";
import { cx } from "@/components/ui/cx";
import { AD_PLACEMENTS, AD_REACHES } from "@/lib/ads";
import { formatPrice } from "@/lib/format";
import { useApi, useNow } from "@/lib/hooks/useApi";
import { softNavigate } from "@/lib/nav";
import { useSubPage } from "@/lib/hooks/useSubPage";
import { MoreButton, RowMenu } from "@/components/domain/space/SettingsList";
import { usePayments } from "@/lib/hooks/usePayments";
import type { AdCampaignDTO, AdCampaignPhase, PayProvider } from "@/lib/types";
import { usePayWith } from "@/components/domain/payments/PayWith";
import { PhaseBadge, phaseLine, placementLabel, timeLeft } from "./CampaignParts";

export type AdsTab = "overview" | "ads" | "billing" | "help" | "create";

const NAV: { id: Exclude<AdsTab, "create">; label: string; icon: IconName }[] = [
  { id: "overview", label: "Overview", icon: "home" },
  { id: "ads", label: "Ads", icon: "megaphone" },
  { id: "billing", label: "Billing", icon: "ticket" },
  { id: "help", label: "How ads work", icon: "info" },
];

const hrefOf = (t: Exclude<AdsTab, "create">) => (t === "overview" ? "/ads" : `/ads?tab=${t}`);
const short = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Africa/Lagos" });
const rate = (views: number, taps: number) => (views ? `${((taps / views) * 100).toFixed(1)}%` : "–");

/** Your ads, shared by every part of Ads Manager (one fetch, kept in memory). */
export function useMyAds() {
  const { status } = useAuth();
  return useApi(status === "authed" ? () => CampaignService.mine() : null, [status], { key: "my-ads" });
}

export function totalsOf(list: AdCampaignDTO[]) {
  const paid = list.filter((c) => c.status === "paid");
  return {
    running: list.filter((c) => c.phase === "live").length,
    waiting: list.filter((c) => c.phase === "pending").length,
    action: list.filter((c) => c.phase === "approved" || c.phase === "changes").length,
    spent: paid.reduce((s, c) => s + c.amount, 0),
    views: paid.reduce((s, c) => s + c.impressions, 0),
    taps: paid.reduce((s, c) => s + c.clicks, 0),
  };
}

/* ------------------------------ the panel ------------------------------ */

/**
 * Going to a section. On Ads Manager's own page the tabs swap without a page load; from Create ad it's another page,
 * where only changing the address would leave you looking at the same form.
 */
/** what an ad cost: the exact dollars paid when it was paid in dollars, else its price in the viewer's money */
const paidText = (c: AdCampaignDTO, price: (naira: number) => string) => (c.status === "paid" && c.paidUsd ? formatMoney(c.paidUsd, "USD") : price(c.amount));

function useAdsNav(tab: AdsTab) {
  const router = useRouter();
  return (href: string) => (tab === "create" ? router.push(href) : softNavigate(href));
}

/** Ads Manager's left panel: who's advertising, a summary and the sections. */
export function AdsPanel({ tab }: { tab: AdsTab }) {
  const money = useMoney();
  const go = useAdsNav(tab);
  const { user } = useAuth();
  const { data } = useMyAds();
  const t = totalsOf(data ?? []);
  return (
    <div className="flex h-full flex-col gap-5 p-4">
      <div className="flex items-center gap-2.5 px-1 pt-1">
        <span className="inline-flex size-9 items-center justify-center rounded-full bg-accent text-accent-ink">
          <Icon name="megaphone" size={17} />
        </span>
        <div className="min-w-0">
          <p className="text-[15px] font-semibold tracking-[-0.01em]">Ads Manager</p>
          {user && (
            <p className="flex items-center gap-1.5 truncate text-xs text-ink-muted">
              <Avatar name={user.displayName} src={user.avatarUrl} size={14} /> {user.displayName}
            </p>
          )}
        </div>
      </div>

      <nav aria-label="Ads Manager">
        <ul className="space-y-0.5">
          {NAV.map((n) => {
            const on = tab === n.id;
            const count = n.id === "ads" ? t.action || null : null;
            return (
              <li key={n.id}>
                <Link href={hrefOf(n.id)} scroll={false} onClick={(e) => { e.preventDefault(); go(hrefOf(n.id)); }} aria-current={on ? "page" : undefined} className={cx("flex h-10 items-center gap-3 rounded-control px-3 text-[14px] font-medium transition", on ? "bg-raised text-ink" : "text-ink-muted hover:bg-raised/60 hover:text-ink")}>
                  <Icon name={n.icon} size={17} />
                  {n.label}
                  {count && <span className="ml-auto inline-flex min-w-5 items-center justify-center rounded-full bg-accent px-1.5 text-[12px] font-bold text-accent-ink">{count}</span>}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <section className="space-y-2.5 rounded-card border border-line bg-surface p-3.5" aria-label="Account summary">
        <p className="eyebrow">Account</p>
        <dl className="space-y-1.5 text-sm">
          <div className="flex justify-between">
            <dt className="text-ink-muted">Running now</dt>
            <dd className="font-mono">{t.running}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-ink-muted">In review</dt>
            <dd className="font-mono">{t.waiting}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-ink-muted">Total spent</dt>
            <dd className="font-mono">{money.checkout(t.spent)}</dd>
          </div>
        </dl>
      </section>
      <p className="mt-auto px-1 text-xs text-ink-muted">Ads are reviewed by the Klique team before they run, and always say &ldquo;Sponsored&rdquo;.</p>
    </div>
  );
}

/** On phones: the sections as a row of tabs, with Create ad. */
export function AdsMobileBar({ tab }: { tab: AdsTab }) {
  const go = useAdsNav(tab);
  return (
    <div className="flex items-center gap-2">
      <div className="no-bar flex min-w-0 flex-1 gap-1.5 overflow-x-auto">
        {NAV.map((n) => (
          <button key={n.id} type="button" onClick={() => go(hrefOf(n.id))} className={cx("h-9 shrink-0 rounded-full border px-3.5 text-[13px] font-semibold", tab === n.id ? "border-transparent bg-accent text-accent-ink" : "border-line bg-surface text-ink-muted")}>
            {n.label}
          </button>
        ))}
      </div>
      <Button size="sm" variant="primary" href="/ads/new" aria-label="Create ad">
        <Icon name="plus" size={14} />
      </Button>
    </div>
  );
}

/* ------------------------------ actions ------------------------------ */

function useAdActions() {
  const money = useMoney();
  const router = useRouter();
  const toast = useToast();
  const { setData } = useMyAds();
  const [paying, setPaying] = useState<string | null>(null);
  // the company to pay with (their last choice, or the first switched on); the menu offers each when there are several
  const { provider } = usePayWith();
  const providers = usePayments()?.providers ?? [];
  const [cancelling, setCancelling] = useState<AdCampaignDTO | null>(null);

  async function pay(c: AdCampaignDTO, using: PayProvider | undefined = provider) {
    setPaying(c.id);
    try {
      window.location.href = (await CampaignService.pay(c.id, using)).data.authorizationUrl;
    } catch (e) {
      toast(errorMessage(e), "error");
      setPaying(null);
    }
  }
  const menu = (c: AdCampaignDTO): MenuEntry[] => [
    ...(c.phase === "approved" && c.canPayOnline
      ? providers.length > 1
        ? providers.map((p): MenuEntry => ({ label: `Pay ${money.checkout(c.amount)} with ${p.label}`, icon: "ticket", onSelect: () => void pay(c, p.id) }))
        : ([{ label: `Pay ${money.checkout(c.amount)}`, icon: "ticket", onSelect: () => void pay(c) }] as MenuEntry[])
      : []),
    ...(["pending", "changes", "rejected", "approved"].includes(c.phase) ? ([{ label: c.phase === "pending" ? "Edit" : "Change and resend", icon: "edit", onSelect: () => router.push(`/ads/new?edit=${c.id}`) }] as MenuEntry[]) : []),
    // running or about to: change its words, picture, link or who it's for, with no new payment (an admin OKs it)
    ...(c.phase === "live" || c.phase === "scheduled" ? ([{ label: c.revision ? "Change it again" : "Edit", icon: "edit", onSelect: () => router.push(`/ads/new?edit=${c.id}`) }] as MenuEntry[]) : []),
    { label: "Run it again", icon: "copy", onSelect: () => router.push(`/ads/new?again=${c.id}`) },
    ...(["pending", "changes", "approved"].includes(c.phase) ? ([{ type: "sep" }, { label: "Cancel ad", icon: "x", danger: true, onSelect: () => setCancelling(c) }] as MenuEntry[]) : []),
  ];
  const confirm = (
    <ConfirmModal
      open={!!cancelling}
      onClose={() => setCancelling(null)}
      title="Cancel this ad?"
      description="It won't run, and you won't be charged."
      confirmLabel="Cancel ad"
      onConfirm={async () => {
        if (!cancelling) return;
        const res = await CampaignService.cancel(cancelling.id);
        setData((list) => (list ?? []).map((x) => (x.id === res.data.id ? res.data : x)));
        setCancelling(null);
        toast("Ad cancelled", "success");
      }}
    />
  );
  return { pay, paying, menu, confirm };
}

/* ------------------------------ overview ------------------------------ */

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="min-w-0 rounded-card border border-line bg-surface p-3.5 sm:p-4">
      <p className="text-xs text-ink-muted">{label}</p>
      <p className="mt-1 truncate font-mono text-xl font-semibold tracking-tight sm:text-2xl">{value}</p>
      {hint && <p className="mt-0.5 hidden text-xs text-ink-muted sm:block">{hint}</p>}
    </div>
  );
}

export function AdsOverview({ list }: { list: AdCampaignDTO[] }) {
  const money = useMoney();
  const now = useNow();
  const t = totalsOf(list);
  const { pay, paying, confirm } = useAdActions();
  const attention = list.filter((c) => c.phase === "approved" || c.phase === "changes");
  if (!list.length) {
    return (
      <EmptyState icon="megaphone" title="Get in front of people looking for things to do" action={<Button variant="primary" href="/ads/new">Create your first ad</Button>}>
        Promote an event you host, a community you run, or your own business, on the homepage, the Events page and search.
      </EmptyState>
    );
  }
  return (
    <div className="space-y-7">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-5">
        <Stat label="Running now" value={String(t.running)} />
        <Stat label="Views" value={t.views.toLocaleString("en-NG")} hint="Times your ads were shown" />
        <Stat label="Taps" value={t.taps.toLocaleString("en-NG")} hint="Times people tapped them" />
        <Stat label="Tap rate" value={rate(t.views, t.taps)} hint="Taps ÷ views" />
        <Stat label="Spent" value={money.checkout(t.spent)} hint="All time" />
      </div>

      {attention.length > 0 && (
        <section aria-label="Needs your attention" className="space-y-2">
          <h2 className="text-base font-semibold">Needs your attention</h2>
          {attention.map((c) => (
            <div key={c.id} className="flex flex-wrap items-center gap-3 rounded-card border border-accent-text/50 bg-surface p-3.5">
              <Icon name={c.phase === "approved" ? "check" : "edit"} size={17} className="text-accent-text" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{c.title}</p>
                <p className="text-xs text-ink-muted">{c.phase === "approved" ? phaseLine(c, now, money.checkout) : `The Klique team asked for a change: ${c.reviewNote}`}</p>
              </div>
              {c.phase === "approved" && c.canPayOnline ? (
                <Button size="sm" variant="primary" loading={paying === c.id} onClick={() => void pay(c)}>
                  Pay {money.checkout(c.amount)}
                </Button>
              ) : c.phase === "approved" ? (
                <span className="basis-full pl-8 text-xs text-ink-muted sm:basis-auto sm:pl-0">We&apos;ll contact you about paying by transfer.</span>
              ) : (
                <Button size="sm" href={`/ads/new?edit=${c.id}`}>
                  Change and resend
                </Button>
              )}
            </div>
          ))}
        </section>
      )}

      <section aria-label="Recent ads" className="space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">Recent ads</h2>
          <button type="button" onClick={() => softNavigate("/ads?tab=ads")} className="text-sm font-semibold text-accent-text hover:underline">
            See all
          </button>
        </div>
        <AdsTable list={list.slice(0, 5)} />
      </section>
      {confirm}
    </div>
  );
}

/* ------------------------------ the table ------------------------------ */

const FILTERS: { id: "all" | "live" | "review" | "action" | "ended"; label: string; match: (p: AdCampaignPhase) => boolean }[] = [
  { id: "all", label: "All", match: () => true },
  { id: "live", label: "Running", match: (p) => p === "live" || p === "scheduled" },
  { id: "review", label: "In review", match: (p) => p === "pending" },
  { id: "action", label: "Needs action", match: (p) => p === "approved" || p === "changes" },
  { id: "ended", label: "Ended", match: (p) => p === "ended" || p === "rejected" || p === "cancelled" },
];

/**
 * Ads Manager → Your ads (Dec 2026, like Groups): a list (picture, title, where it is), "+ New ad" on top; an ad opens
 * its own page with everything about it and what you can do now. ?ad=<id> (from "See promotion") opens that ad.
 */
export function AdsTablePage({ list }: { list: AdCampaignDTO[] }) {
  const [f, setF] = useState<(typeof FILTERS)[number]["id"]>("all");
  // an ad's own page: ?ad=<id> (Back returns to the list)
  const { page: openId, open: setOpenId, back } = useSubPage("ad");
  const open = openId ? list.find((c) => c.id === openId) ?? null : null;
  const shown = list.filter((c) => FILTERS.find((x) => x.id === f)!.match(c.phase));
  // each row's ⋯: open it, then what can be done now (pay, edit, cancel, run again)
  const { menu, confirm } = useAdActions();
  if (open) return <AdPage c={open} onBack={back} />;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[13px] text-ink-muted">{list.length} {list.length === 1 ? "ad" : "ads"}</p>
        <Link href="/ads/new" className="inline-flex h-9 items-center gap-1.5 rounded-full bg-accent px-4 text-[13px] font-extrabold text-accent-ink transition hover:opacity-90">
          <Icon name="plus" size={14} /> New ad
        </Link>
      </div>
      {list.length > 6 && (
        <div role="tablist" aria-label="Filter ads" className="no-bar flex gap-1.5 overflow-x-auto">
          {FILTERS.map((x) => {
            const n = list.filter((c) => x.match(c.phase)).length;
            return (
              <button key={x.id} type="button" role="tab" aria-selected={f === x.id} onClick={() => setF(x.id)} className={cx("inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-[13px] font-semibold", f === x.id ? "border-transparent bg-accent text-accent-ink" : "border-line bg-surface text-ink-muted hover:text-ink")}>
                {x.label}
                <span className="font-mono text-[12px] opacity-80">{n}</span>
              </button>
            );
          })}
        </div>
      )}
      {shown.length ? (
        <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface">
          {shown.map((c) => (
            <li
              key={c.id}
              className="flex items-center gap-1 pr-2"
              onContextMenu={(e) => {
                const more = e.currentTarget.querySelector<HTMLButtonElement>('[aria-haspopup="menu"]');
                if (!more) return;
                e.preventDefault();
                more.click();
              }}
            >
              <button type="button" onClick={() => setOpenId(c.id)} className="flex min-h-[64px] min-w-0 flex-1 items-center gap-3 px-4 py-2.5 text-left transition hover:bg-raised/50">
                <Cover src={adThumb(c)} seed={c.id} interest="art" className="size-11 shrink-0 rounded-control" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-semibold">{c.title}</span>
                  <span className="block truncate text-[13px] text-ink-muted">{c.kind === "event" ? "Event" : c.kind === "community" ? "Community" : "Brand"} · {c.days} {c.days === 1 ? "day" : "days"}</span>
                </span>
                <PhaseBadge phase={c.phase} />
              </button>
              <RowMenu label={`${c.title} options`} items={[{ label: "Open", icon: "chevron-right", onSelect: () => setOpenId(c.id) }, { type: "sep" }, ...menu(c)]} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-card border border-dashed border-line p-8 text-center text-sm text-ink-muted">{list.length ? "No ads here." : "No ads yet. Make one to reach more people."}</p>
      )}
      {confirm}
    </div>
  );
}

const adThumb = (c: AdCampaignDTO) => c.event?.coverImage ?? c.community?.coverImage ?? c.imageUrl;
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

/** one ad's own page: what it shows, where and to whom, when, what it cost, how it's doing, and what you can do now */
function AdPage({ c, onBack }: { c: AdCampaignDTO; onBack: () => void }) {
  const money = useMoney();
  const now = useNow();
  const { paying, menu, confirm } = useAdActions();
  const actions = menu(c).filter((m): m is Extract<MenuEntry, { onSelect: () => void }> => "onSelect" in m);
  const main = actions.find((a) => !a.danger) ?? null;
  const rest: MenuEntry[] = actions.filter((a) => a !== main);
  const facts: [string, string][] = [
    ["What", c.kind === "event" ? `Event: ${c.event?.title ?? c.title}` : c.kind === "community" ? `Community: ${c.community?.name ?? c.title}` : `Brand: ${c.advertiser || c.title}`],
    ["Where on Klique", c.placements.map(placementLabel).join(", ")],
    ["Who sees it", `${c.reach === "world" ? "Everywhere" : c.placeLabel}${c.interests?.length ? ` · into ${c.interests.join(", ")}` : ""}`],
    ["When", c.startsAt && c.endsAt ? `${day(c.startsAt)} – ${day(c.endsAt)}` : `${c.days} ${c.days === 1 ? "day" : "days"}${c.startOn ? ` from ${day(c.startOn)}` : ", from when it's paid"}`],
    ["Cost", paidText(c, money.checkout)],
    ...(c.impressions || c.clicks ? ([["Results", `${c.impressions.toLocaleString("en-NG")} views · ${c.clicks.toLocaleString("en-NG")} taps`]] as [string, string][]) : []),
  ];
  return (
    <div className="space-y-4">
      {/* the top: "‹ Back", and what you can do now at the right (the main one, then ⋯) */}
      <div className="flex min-h-9 items-center justify-between gap-2">
        <button type="button" onClick={onBack} className="-ml-2 inline-flex h-9 items-center gap-1 rounded-full px-2 text-[14px] font-semibold text-ink hover:bg-raised">
          <Icon name="arrow-left" size={15} /> Back
        </button>
        <div className="flex items-center gap-2">
          {main && (
            <Button size="sm" variant="primary" loading={/^Pay/.test(main.label) && paying === c.id} onClick={main.onSelect}>
              {main.label}
            </Button>
          )}
          {rest.length > 0 && <Dropdown items={rest} align="right" width={200} label="Ad options" trigger={({ props }) => <MoreButton label="Ad options" {...props} />} />}
        </div>
      </div>
      <div className="flex items-start gap-4 rounded-card border border-line bg-surface p-4">
        <Cover src={adThumb(c)} seed={c.id} interest="art" className="size-20 shrink-0 rounded-control" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="truncate text-lg font-bold">{c.title}</h3>
            <PhaseBadge phase={c.phase} />
          </div>
          {c.body && <p className="mt-1 line-clamp-2 text-[14px] text-ink-muted">{c.body}</p>}
          <p className="mt-2 text-[13px] text-ink-muted">{phaseLine(c, now, money.checkout)}{c.phase === "live" ? ` · ${timeLeft(c, now)}` : ""}</p>
          {c.reviewNote && c.phase === "changes" && <p className="mt-2 text-[13px] text-danger">The Klique team asked for a change: {c.reviewNote}</p>}
          {c.revision && <p className="mt-2 text-[13px] text-ink-muted">Change waiting for approval.</p>}
        </div>
      </div>
      <dl className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface text-[14px]">
        {facts.map(([k, v]) => (
          <div key={k} className="flex gap-4 px-4 py-3">
            <dt className="w-32 shrink-0 text-ink-muted">{k}</dt>
            <dd className="min-w-0 flex-1">{v}</dd>
          </div>
        ))}
      </dl>
      {confirm}
    </div>
  );
}

/** Facebook-style ads table: one row per ad, its delivery status, schedule, results and cost. Cards on phones. */
export function AdsTable({ list }: { list: AdCampaignDTO[] }) {
  const money = useMoney();
  const now = useNow();
  // ?ad=<id> (from "See promotion" on an event or community): that ad scrolled to and outlined
  const picked = useSearchParams().get("ad");
  useEffect(() => {
    if (!picked || !list.some((c) => c.id === picked)) return;
    // the table on big screens, the cards on phones: whichever is showing
    const el = [...document.querySelectorAll<HTMLElement>(`[data-ad="${picked}"]`)].find((x) => x.offsetParent !== null);
    el?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [picked, list]);
  const { menu, confirm } = useAdActions();
  const reachLabel = (c: AdCampaignDTO) => (c.reach === "world" ? "Everywhere" : c.placeLabel);
  const schedule = (c: AdCampaignDTO) => (c.startsAt && c.endsAt ? `${short(c.startsAt)} – ${short(c.endsAt)}` : `${c.days} ${c.days === 1 ? "day" : "days"}${c.startOn ? ` from ${short(c.startOn)}` : ""}`);
  const thumb = (c: AdCampaignDTO) => c.event?.coverImage ?? c.community?.coverImage ?? c.imageUrl;
  const actions = (c: AdCampaignDTO) => (
    <Dropdown
      items={menu(c)}
      align="right"
      label={`Actions for ${c.title}`}
      trigger={({ open, props }) => (
        <button {...props} aria-label={`Actions for ${c.title}`} className={cx("inline-flex size-8 items-center justify-center rounded-full text-ink-muted hover:bg-raised hover:text-ink", open && "bg-raised text-ink")}>
          <Icon name="more" size={16} />
        </button>
      )}
    />
  );
  return (
    <>
      {/* big screens: a table */}
      <div className="hidden overflow-x-auto rounded-card border border-line bg-surface md:block">
        <table className="w-full min-w-[56rem] text-left text-sm">
          <thead className="border-b border-line text-[12px] font-bold tracking-[0.06em] text-ink-muted uppercase">
            <tr>
              <th className="px-4 py-3 font-bold">Ad</th>
              <th className="px-3 py-3 font-bold">Delivery</th>
              <th className="px-3 py-3 font-bold">Schedule</th>
              <th className="px-3 py-3 text-right font-bold">Views</th>
              <th className="px-3 py-3 text-right font-bold">Taps</th>
              <th className="px-3 py-3 text-right font-bold">Tap rate</th>
              <th className="px-3 py-3 text-right font-bold">Amount</th>
              <th className="w-12 px-2 py-3" />
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {list.map((c) => (
              <tr key={c.id} data-ad={c.id} className={cx("align-middle hover:bg-raised/40", picked === c.id && "bg-accent/10")}>
                <td className="max-w-[20rem] px-4 py-3">
                  <div className="flex items-center gap-3">
                    <Cover src={thumb(c)} seed={c.id} interest="art" className="size-11 shrink-0 rounded-control" />
                    <div className="min-w-0">
                      <p className="truncate font-semibold">{c.title}</p>
                      <p className="truncate text-xs text-ink-muted">
                        {c.kind === "event" ? "Event" : c.kind === "community" ? "Community" : "Your ad"} · {c.placements.map(placementLabel).join(", ")} · {reachLabel(c)}
                      </p>
                    </div>
                  </div>
                </td>
                <td className="px-3 py-3">
                  <PhaseBadge phase={c.phase} />
                  {c.revision && <p className="mt-1 text-xs text-ink-muted">Change waiting for approval</p>}
                  {(c.phase === "changes" || c.phase === "rejected" || (c.status === "paid" && !c.revision)) && c.reviewNote && <p className="mt-1 max-w-[14rem] truncate text-xs text-ink-muted" title={c.reviewNote}>{c.reviewNote}</p>}
                </td>
                <td className="px-3 py-3 whitespace-nowrap text-ink-muted">
                  {schedule(c)}
                  {(c.phase === "live" || c.phase === "scheduled") && <p className="text-xs">{timeLeft(c, now)}</p>}
                </td>
                <td className="px-3 py-3 text-right font-mono">{c.status === "paid" ? c.impressions.toLocaleString("en-NG") : "–"}</td>
                <td className="px-3 py-3 text-right font-mono">{c.status === "paid" ? c.clicks.toLocaleString("en-NG") : "–"}</td>
                <td className="px-3 py-3 text-right font-mono">{c.status === "paid" ? rate(c.impressions, c.clicks) : "–"}</td>
                <td className="px-3 py-3 text-right font-mono whitespace-nowrap">{paidText(c, money.checkout)}</td>
                <td className="px-2 py-3">{actions(c)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* phones: cards */}
      <ul className="space-y-2.5 md:hidden">
        {list.map((c) => (
          <li key={c.id} data-ad={c.id} className={cx("rounded-card border bg-surface p-3.5", picked === c.id ? "border-accent-text" : "border-line")}>
            <div className="flex items-start gap-3">
              <Cover src={thumb(c)} seed={c.id} interest="art" className="size-12 shrink-0 rounded-control" />
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{c.title}</p>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <PhaseBadge phase={c.phase} />
                  <span className="font-mono text-xs text-ink-muted">{paidText(c, money.checkout)}</span>
                </div>
              </div>
              {actions(c)}
            </div>
            <p className="mt-2 text-sm">{phaseLine(c, now, money.checkout)}</p>
            {c.status === "paid" && (
              <p className="mt-1 flex gap-4 font-mono text-xs text-ink-muted">
                <span>{c.impressions.toLocaleString("en-NG")} {c.impressions === 1 ? "view" : "views"}</span>
                <span>{c.clicks.toLocaleString("en-NG")} {c.clicks === 1 ? "tap" : "taps"}</span>
                <span>{rate(c.impressions, c.clicks)}</span>
              </p>
            )}
          </li>
        ))}
      </ul>
      {confirm}
    </>
  );
}

/* ------------------------------ billing ------------------------------ */

export function AdsBilling({ list }: { list: AdCampaignDTO[] }) {
  const money = useMoney();
  const paid = list.filter((c) => c.status === "paid").sort((a, b) => (b.paidAt ?? "").localeCompare(a.paidAt ?? ""));
  const due = list.filter((c) => c.phase === "approved");
  const total = paid.reduce((s, c) => s + c.amount, 0);
  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2">
        <Stat label="Paid, all time" value={money.checkout(total)} hint={`${paid.length} ${paid.length === 1 ? "ad" : "ads"}`} />
        <Stat label="Waiting for payment" value={formatPrice(due.reduce((s, c) => s + c.amount, 0), "NGN")} hint={due.length ? `${due.length} approved, not paid yet` : "Nothing due"} />
      </div>
      <section className="overflow-x-auto rounded-card border border-line bg-surface">
        <table className="w-full min-w-[36rem] text-left text-sm">
          <thead className="border-b border-line text-[12px] font-bold tracking-[0.06em] text-ink-muted uppercase">
            <tr>
              <th className="px-4 py-3">Date</th>
              <th className="px-3 py-3">Ad</th>
              <th className="px-3 py-3">Paid by</th>
              <th className="px-4 py-3 text-right">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {paid.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-4 py-8 text-center text-ink-muted">
                  No payments yet.
                </td>
              </tr>
            ) : (
              paid.map((c) => (
                <tr key={c.id}>
                  <td className="px-4 py-3 whitespace-nowrap text-ink-muted">{c.paidAt ? short(c.paidAt) : "–"}</td>
                  <td className="max-w-[20rem] truncate px-3 py-3 font-medium">{c.title}</td>
                  <td className="px-3 py-3 text-ink-muted">{c.paymentMethod === "apple" ? "Apple" : c.paymentMethod === "google" ? "Google Play" : c.paymentMethod === "manual" ? "Bank transfer" : "Card (Paystack)"}</td>
                  <td className="px-4 py-3 text-right font-mono">{paidText(c, money.checkout)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </section>
    </div>
  );
}

/* ------------------------------ help ------------------------------ */

export function AdsHelp() {
  const money = useMoney();
  const { data: p } = useApi(() => CampaignService.pricing(), [], { key: "ad-pricing" });
  const steps = [
    ["Create", "Pick what to promote, where on Klique it shows, who sees it, and for how many days. You see the price as you go."],
    ["Review", "The Klique team checks every ad, usually within a day. If something needs changing, you'll get a note."],
    ["Pay", "Once it's approved, pay by card (or bank transfer, if we've arranged that with you)."],
    ["Run", "It shows for the days you bought, marked \"Sponsored\". Views and taps update as it runs."],
    ["Finish", "We'll let you know the day before it ends, and send its results when it's done."],
  ];
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <section className="space-y-3">
        <h2 className="text-base font-semibold">How it works</h2>
        <ol className="space-y-2.5">
          {steps.map(([t, d], i) => (
            <li key={t} className="flex gap-3 rounded-card border border-line bg-surface p-3.5">
              <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-accent font-mono text-xs font-bold text-accent-ink">{i + 1}</span>
              <span>
                <span className="block text-sm font-semibold">{t}</span>
                <span className="block text-sm text-ink-muted">{d}</span>
              </span>
            </li>
          ))}
        </ol>
      </section>
      <section className="space-y-3">
        <h2 className="text-base font-semibold">Prices</h2>
        <div className="overflow-hidden rounded-card border border-line bg-surface">
          <ul className="divide-y divide-line text-sm">
            {AD_PLACEMENTS.map((pl) => (
              <li key={pl.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                <span>
                  <span className="block font-medium">{pl.label}</span>
                  <span className="block text-xs text-ink-muted">{pl.hint}</span>
                </span>
                <span className="font-mono whitespace-nowrap">{p ? `${money.checkout(p.perDay[pl.id])}/day` : "…"}</span>
              </li>
            ))}
          </ul>
        </div>
        <p className="text-sm text-ink-muted">
          Reach: {AD_REACHES.map((r) => `${r.label.toLowerCase()} ×${p?.reach[r.id] ?? "…"}`).join(", ")}. Runs of {p?.minDays ?? 1} to {p?.maxDays ?? 30} days.
        </p>
      </section>
    </div>
  );
}
