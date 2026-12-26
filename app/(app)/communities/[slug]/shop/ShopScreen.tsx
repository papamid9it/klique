"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { CommunityService } from "@/app/services/CommunityService";
import { ShopJoin } from "@/components/domain/money/ShopJoin";
import { ShopPage } from "@/components/domain/money/Shop";
import { useAuth } from "@/components/providers/AuthProvider";
import { Avatar } from "@/components/ui/Avatar";
import { Icon } from "@/components/ui/Icon";
import { ShopSkeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/States";
import { useApi } from "@/lib/hooks/useApi";
import { goBack } from "@/lib/nav";
import type { CommunityDTO } from "@/lib/types";

/*
 * A community's shop on its own page (Dec 2026, the approved full-screen design): no site rail or room list, the
 * shop's look across the whole window, and a slim bar on top (‹, the community's picture and name, Open community)
 * for the way back. The shop's own stuck search bar carries the ‹ once this bar has scrolled away.
 */
export function ShopScreen() {
  // from the address (like the workspace), so it's right however the page was reached
  const pathname = usePathname();
  const slug = decodeURIComponent(/^\/communities\/([^/]+)/.exec(pathname)?.[1] ?? "");
  return <Screen key={slug} slug={slug} />;
}

function Screen({ slug }: { slug: string }) {
  const sp = useSearchParams();
  const router = useRouter();
  const { user } = useAuth();
  // the same copy the community's workspace uses, so going back and forth costs nothing
  const { data: c, loading, error, reload, setData } = useApi(() => CommunityService.get(slug), [slug, user?.id], { key: `community:${slug}` });
  const name = c?.shop?.name ?? c?.name;
  useEffect(() => {
    if (name) document.title = `${name} · klique.`;
  }, [name]);
  // opening the Shop: its "something new" dot goes (here at once, and on the server)
  const news = !!c?.news?.shop;
  useEffect(() => {
    if (!news) return;
    setData((d: CommunityDTO | null) => (d ? { ...d, news: { ...d.news, shop: false } } : d));
    void CommunityService.seen(slug, "shop").catch(() => {});
  }, [news, slug, setData]);
  // an 18+ community they can't enter yet: its own page asks for what's missing
  const ageGate = !!c?.ageGate;
  useEffect(() => {
    if (ageGate) router.replace(`/communities/${slug}`);
  }, [ageGate, router, slug]);

  const joined = (next: CommunityDTO) => {
    setData(next);
    void reload();
  };

  const outsider = !!c && !c.viewer.isMember && !c.viewer.canManage && !user?.isAdmin;
  return (
    <main id="main" className="min-h-dvh bg-canvas">
      <CommunityBar slug={slug} c={c ?? null} onBack={() => goBack(router, `/communities/${slug}`)} />
      {loading && !c ? (
        <div className="mx-auto max-w-[1280px]">
          <ShopSkeleton />
        </div>
      ) : error || !c ? (
        <div className="p-4">
          <ErrorState message={error} onRetry={reload} />
        </div>
      ) : ageGate ? null : outsider && (c.locked || c.privacy !== "public" || c.adult || sp.get("item")) ? (
        // members only: a private shop, an 18+ one, or a shared product, before joining
        <ShopJoin c={c} itemId={sp.get("item")} onJoined={joined} />
      ) : (
        <ShopPage slug={slug} full knownLook={c.shop?.look} knownRev={c.shop?.lookRev} knownName={c.shop?.name ?? c.name} outsider={outsider ? c : null} onJoined={joined} />
      )}
    </main>
  );
}

/** the way back: ‹ (to where they came from), the community's picture and name, and Open community */
function CommunityBar({ slug, c, onBack }: { slug: string; c: CommunityDTO | null; onBack: () => void }) {
  return (
    <div className="border-b border-line bg-canvas">
      <div className="mx-auto flex h-14 max-w-[1280px] items-center gap-3 px-3 lg:px-6">
        <button type="button" onClick={onBack} aria-label="Back" className="grid size-9 shrink-0 place-items-center rounded-full border border-line text-ink transition hover:bg-raised">
          <Icon name="chevron-left" size={18} />
        </button>
        <Link href={`/communities/${slug}`} className="flex min-w-0 items-center gap-2.5 rounded-control py-1 pr-2 hover:opacity-80">
          {c ? <Avatar name={c.name} src={c.coverImage} size={30} /> : <span className="size-[30px] shrink-0 rounded-full bg-raised" />}
          <span className="truncate text-[15px] font-bold">{c?.name ?? ""}</span>
          <span className="shrink-0 font-mono text-[11px] font-semibold tracking-[0.08em] text-ink-muted uppercase">Shop</span>
        </Link>
        <span className="flex-1" />
        <Link href={`/communities/${slug}`} className="hidden h-9 shrink-0 items-center rounded-full border border-line px-4 text-[13px] font-semibold text-ink transition hover:bg-raised sm:inline-flex">
          Open community
        </Link>
      </div>
    </div>
  );
}
