"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { CommunityService } from "@/app/services/CommunityService";
import { JoinButton } from "@/components/domain/JoinButton";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Skeleton } from "@/components/ui/Skeleton";
import { cdn } from "@/lib/cdn";
import type { CommunityCardDTO } from "@/lib/types";
import { compactCount } from "@/lib/format";

/**
 * A community's QR code link, getklique.app/c/<slug> (Dec 2026). A public community: straight to it. A private one
 * (?k=<code>): its join card, to ask to join (the owner approves); an old code says so.
 */
export function QrView() {
  const { slug } = useParams<{ slug: string }>();
  const key = useSearchParams().get("k");
  const router = useRouter();
  const [card, setCard] = useState<CommunityCardDTO | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void CommunityService.scanQr(slug, key).then(
      (r) => {
        if (!live) return;
        // a public community (or one you're already in): just open it
        if (!r.data.private || r.data.community.viewer?.isMember) router.replace(`/communities/${r.data.community.slug}`);
        else setCard(r.data.community);
      },
      (e: unknown) => live && setError(e instanceof Error ? e.message : "This QR code doesn't work any more."),
    );
    return () => {
      live = false;
    };
  }, [slug, key, router]);

  return (
    <div className="mx-auto flex min-h-[70dvh] max-w-sm flex-col items-center justify-center px-4 text-center">
      {error ? (
        <>
          <span className="grid size-14 place-items-center rounded-full bg-raised text-ink-muted"><Icon name="lock" size={22} /></span>
          <p className="mt-4 text-[17px] font-bold">{error}</p>
          <Button href="/communities" className="mt-5">Find communities</Button>
        </>
      ) : !card ? (
        <>
          <Skeleton className="size-24 rounded-full" />
          <Skeleton className="mt-4 h-6 w-40 rounded-[7px]" />
          <Skeleton className="mt-2 h-4 w-28 rounded-[6px]" />
        </>
      ) : (
        <>
          {card.coverImage ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={cdn(card.coverImage, { w: 200 })} alt="" className="size-24 rounded-full object-cover" />
          ) : (
            <span className="grid size-24 place-items-center rounded-full bg-raised text-[32px] font-bold">{card.name.slice(0, 1).toUpperCase()}</span>
          )}
          <h1 className="mt-4 text-[22px] font-semibold">{card.name}</h1>
          <p className="mt-1 text-[14px] text-ink-muted">Private community{card.memberCount != null ? ` · ${compactCount(card.memberCount)} members` : ""}</p>
          <p className="mt-3 text-[14px] text-ink-muted">You were given its QR code. Ask to join and its owner will let you in.</p>
          <div className="mt-5">
            <JoinButton size="md" community={card} onChange={(next) => (next.viewer?.isMember ? router.replace(`/communities/${next.slug}`) : setCard(next))} />
          </div>
        </>
      )}
    </div>
  );
}
