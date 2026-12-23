"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import ApiClient, { errorMessage } from "@/app/ApiCore";
import { useAuth } from "@/components/providers/AuthProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/States";
import { cx } from "@/components/ui/cx";
import { LogoMark } from "@/components/layout/Logo";
import { BotTag } from "@/components/domain/space/WebhooksPanel";
import { useApi } from "@/lib/hooks/useApi";
import { cdn } from "@/lib/cdn";
import { BOT_PERMISSIONS, READ_MESSAGES } from "@/lib/roles";
import type { Envelope, UserBrief } from "@/lib/types";

const api = new ApiClient();
type Invite = {
  bot: { id: string; name: string; description: string; avatarUrl: string | null; permissions: string[]; commands: { name: string; description: string }[]; user: UserBrief | null; communities?: number };
  owner: UserBrief | null;
  communities: { slug: string; name: string; image?: string | null; members?: number; already: boolean; full: boolean; cap: number }[];
};

/** one line of what it will (or won't) be able to do */
function Can({ on, children }: { on?: boolean; children: React.ReactNode }) {
  return (
    <li className={cx("flex items-start gap-3 px-2 py-2 text-[14.5px]", on ? "font-semibold" : "text-ink-muted")}>
      <span aria-hidden className={cx("mt-px grid size-5 shrink-0 place-items-center rounded-full text-[11px] font-extrabold", on ? "bg-accent/15 text-accent-text" : "bg-raised")}>{on ? <Icon name="check" size={12} /> : "–"}</span>
      <span className="min-w-0">{children}</span>
    </li>
  );
}

/** the page around the card: full screen, the card in the middle (Dec 2026, like Discord's "Add to server") */
function Frame({ children }: { children: React.ReactNode }) {
  return (
    <main className="relative flex min-h-dvh flex-col items-center bg-canvas px-4 pt-20 pb-10 sm:justify-center sm:py-16">
      <Link href="/" aria-label="Klique home" className="absolute top-4 left-4 inline-flex sm:top-5 sm:left-6">
        <LogoMark size={30} />
      </Link>
      <div className="w-full max-w-[440px]">{children}</div>
    </main>
  );
}

/**
 * A bot's invite link (Dec 2026, redesigned like Discord's): full screen, the bot and you side by side, what it is and
 * its commands, then pick one of your communities from a list and what it may do there, and Add bot.
 */
export default function BotInvitePage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const toast = useToast();
  const { status, requireAuth } = useAuth();
  const { data, loading, error, reload } = useApi(() => api.get<Envelope<Invite>>(`/api/bots/${id}`), [id, status], { key: `bot-invite:${id}:${status}` });
  const [community, setCommunity] = useState("");
  const [perms, setPerms] = useState<Set<string> | null>(null);
  const [busy, setBusy] = useState(false);

  if (loading && !data) {
    return (
      <Frame>
        <Skeleton className="h-[520px] w-full rounded-[28px]" />
      </Frame>
    );
  }
  if (error || !data) {
    return (
      <Frame>
        <ErrorState message={error} onRetry={reload} />
      </Frame>
    );
  }

  // reading messages is only ever on if you tick it
  const chosen = perms ?? new Set(data.bot.permissions.filter((p) => p !== READ_MESSAGES.id));
  const places = data.communities.filter((c) => !c.already && !c.full);
  const pick = community || places[0]?.slug || "";
  const asks = BOT_PERMISSIONS.filter((p) => data.bot.permissions.includes(p.id));
  const target = data.communities.find((c) => c.slug === pick);
  // the big ones it didn't ask for, said plainly so owners aren't surprised
  const cant = [
    !["kick", "ban", "timeout"].some((x) => data.bot.permissions.includes(x)) && "Can't remove, ban or time out anyone",
    !data.bot.permissions.includes("deleteMessages") && "Can't delete anyone's messages",
    !data.bot.permissions.includes(READ_MESSAGES.id) && "Can't read what people write",
  ].filter(Boolean) as string[];
  const toggle = (p: string, on: boolean) =>
    setPerms(() => {
      const n = new Set(chosen);
      if (on) n.add(p);
      else n.delete(p);
      return n;
    });

  const add = async () => {
    setBusy(true);
    try {
      const res = await api.post<Envelope<{ community: string }>>(`/api/bots/${id}/install`, { community: pick, permissions: [...chosen] });
      toast(`${data.bot.name} added`, "success");
      router.push(`/communities/${res.data.community}`);
    } catch (e) {
      toast(errorMessage(e), "error");
      setBusy(false);
    }
  };

  return (
    <Frame>
      <section className="overflow-hidden rounded-[28px] border border-line bg-surface">
        {/* you and the bot, side by side */}
        <div className="px-6 pt-8 pb-6 text-center">
          {/* the bot and the community it joins, side by side */}
          <div className="flex items-center justify-center gap-3">
            <Avatar name={data.bot.name} src={data.bot.avatarUrl} size={64} />
            {target ? (
              <>
                <span className="flex items-center gap-1 text-ink-muted" aria-hidden>
                  <span className="size-1.5 rounded-full bg-current opacity-30" />
                  <span className="size-1.5 rounded-full bg-current opacity-60" />
                  <span className="size-1.5 rounded-full bg-current" />
                </span>
                {target.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={cdn(target.image, { w: 128 })} alt="" className="size-16 shrink-0 rounded-full object-cover" />
                ) : (
                  <Avatar name={target.name} size={64} />
                )}
              </>
            ) : null}
          </div>
          <h1 className="mt-4 flex items-center justify-center gap-2 text-[22px] font-extrabold tracking-[-0.02em]">
            {data.bot.name} <BotTag />
          </h1>
          <p className="mt-1 text-[14px] text-ink-muted">
            by <span className="font-semibold text-ink">{data.owner?.displayName ?? "someone"}</span>
            {data.bot.communities ? ` · in ${data.bot.communities.toLocaleString("en-NG")} ${data.bot.communities === 1 ? "community" : "communities"}` : ""}
          </p>
          {data.bot.description && <p className="mx-auto mt-3 max-w-[360px] text-[15px] leading-relaxed whitespace-pre-wrap">{data.bot.description}</p>}
          {data.bot.commands.length > 0 && (
            <div className="mt-4 flex flex-wrap justify-center gap-1.5">
              {data.bot.commands.map((c) => (
                <span key={c.name} title={c.description || undefined} className="rounded-full bg-raised px-2.5 py-1 font-mono text-[12.5px] font-semibold">
                  /{c.name}
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="border-t border-line px-6 py-6">
          {status !== "authed" ? (
            <Button variant="primary" className="w-full" onClick={() => requireAuth()}>
              Sign in to add it
            </Button>
          ) : !data.communities.length ? (
            <p className="text-center text-[14px] text-ink-muted">You can add bots to communities you own or manage. You don&apos;t have one yet.</p>
          ) : (
            <>
              <h2 className="mb-2 text-[13px] font-bold tracking-wide text-ink-muted uppercase">Add to</h2>
              <ul role="radiogroup" aria-label="Community" className="max-h-[248px] space-y-1 overflow-y-auto">
                {data.communities.map((c) => {
                  const off = c.already || c.full;
                  const on = !off && pick === c.slug;
                  return (
                    <li key={c.slug}>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={on}
                        disabled={off}
                        onClick={() => setCommunity(c.slug)}
                        className={cx("flex w-full items-center gap-3 rounded-2xl border px-3 py-2.5 text-left transition", on ? "border-accent-text bg-raised" : "border-transparent hover:bg-raised", off && "cursor-not-allowed opacity-50 hover:bg-transparent")}
                      >
                        {c.image ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={cdn(c.image, { w: 80 })} alt="" className="size-10 shrink-0 rounded-full object-cover" />
                        ) : (
                          <Avatar name={c.name} size={40} />
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[15px] font-semibold">{c.name}</span>
                          <span className="block truncate text-[12.5px] text-ink-muted">{c.already ? "Already added" : c.full ? `All ${c.cap} bot and webhook slots used` : `${(c.members ?? 0).toLocaleString("en-NG")} ${c.members === 1 ? "member" : "members"}`}</span>
                        </span>
                        <span className={cx("grid size-5 shrink-0 place-items-center rounded-full border-2", on ? "border-accent-text bg-accent-text text-canvas" : "border-line")}>{on && <Icon name="check" size={12} />}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>

              <h2 className="mt-6 mb-2 text-[13px] font-bold tracking-wide text-ink-muted uppercase">It will be able to</h2>
              <ul className="space-y-0.5">
                <Can on>Answer slash commands{data.bot.commands[0] ? ` like /${data.bot.commands[0].name}` : ""}</Can>
                <Can on>Post messages in rooms it can see</Can>
                {/* what it asks for: on unless you switch one off (reading messages only if you tick it) */}
                {asks.map((p) => (
                  <li key={p.id}>
                    <label className="flex cursor-pointer items-start gap-3 rounded-2xl px-2 py-2 transition hover:bg-raised">
                      <input type="checkbox" checked={chosen.has(p.id)} onChange={(e) => toggle(p.id, e.target.checked)} className="peer sr-only" />
                      <span aria-hidden className={cx("mt-px grid size-5 shrink-0 place-items-center rounded-full text-[11px] font-extrabold peer-focus-visible:ring-2 peer-focus-visible:ring-accent-text", chosen.has(p.id) ? "bg-accent/15 text-accent-text" : "bg-raised text-ink-muted")}>
                        {chosen.has(p.id) ? <Icon name="check" size={12} /> : "–"}
                      </span>
                      <span className="min-w-0">
                        <span className={cx("block text-[14.5px] font-semibold", !chosen.has(p.id) && "text-ink-muted")}>{p.label}</span>
                        <span className="block text-[12.5px] leading-snug text-ink-muted">{p.hint}</span>
                      </span>
                    </label>
                  </li>
                ))}
                {cant.map((t) => (
                  <Can key={t}>{t}</Can>
                ))}
              </ul>
              {asks.length > 0 && <p className="mt-2 px-2 text-[12px] leading-snug text-ink-muted">Tap one to leave it out. It gets its own role just under yours and can only act on people below it. Remove it any time in community settings → Bots and connections.</p>}

              <div className="mt-6 grid grid-cols-2 gap-2">
                <Button href="/" className="w-full">
                  Cancel
                </Button>
                <Button variant="primary" className="w-full" loading={busy} disabled={!pick} onClick={() => void add()}>
                  Add bot
                </Button>
              </div>
            </>
          )}
        </div>
      </section>
      <p className="mt-4 px-2 text-center text-[12px] text-ink-muted">
        Bots are made by other people, not Klique. Only add ones you trust.{" "}
        <Link href="/developers" className="underline underline-offset-2 hover:text-ink">
          How bots work
        </Link>
      </p>
    </Frame>
  );
}
