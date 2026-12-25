"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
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
import { compactCount } from "@/lib/format";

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

type Place = Invite["communities"][number];

function PlacePic({ c, size }: { c: Pick<Place, "image" | "name">; size: number }) {
  return c.image ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={cdn(c.image, { w: size * 2 })} alt="" style={{ width: size, height: size }} className="shrink-0 rounded-full object-cover" />
  ) : (
    <Avatar name={c.name} size={size} />
  );
}

const placeLine = (c: Place) => (c.already ? "Already added" : c.full ? `All ${c.cap} bot and webhook slots used` : `${compactCount((c.members ?? 0))} ${c.members === 1 ? "member" : "members"}`);

/** "Add to": the picked community, and a drop-down list of the rest (a search box once there are many) */
function CommunityPicker({ list, value, onChange }: { list: Place[]; value: string; onChange: (slug: string) => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const picked = list.find((c) => c.slug === value);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
  const shown = q.trim() ? list.filter((c) => c.name.toLowerCase().includes(q.trim().toLowerCase())) : list;
  return (
    <div ref={box} className="relative">
      <button type="button" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((v) => !v)} className={cx("flex w-full items-center gap-3 rounded-2xl border bg-raised px-3 py-2.5 text-left transition", open ? "border-accent-text" : "border-line hover:border-ink-muted")}>
        {picked ? <PlacePic c={picked} size={36} /> : <span className="size-9 shrink-0 rounded-full bg-surface" />}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-semibold">{picked?.name ?? "Pick a community"}</span>
          {picked && <span className="block truncate text-[12.5px] text-ink-muted">{placeLine(picked)}</span>}
        </span>
        <Icon name="arrowdown" size={16} className={cx("shrink-0 text-ink-muted transition", open && "rotate-180")} />
      </button>
      {open && (
        <div className="absolute inset-x-0 top-full z-20 mt-1.5 overflow-hidden rounded-2xl border border-line bg-surface shadow-[0_12px_32px_rgba(0,0,0,0.45)]">
          {list.length > 6 && (
            <div className="border-b border-line p-2">
              <input maxLength={60} autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search your communities" aria-label="Search your communities" className="h-9 w-full rounded-control bg-raised px-3 text-[14px] outline-none placeholder:text-ink-muted" />
            </div>
          )}
          <ul role="listbox" aria-label="Community" className="max-h-[280px] overflow-y-auto p-1.5">
            {shown.length === 0 && <li className="px-3 py-4 text-center text-[13px] text-ink-muted">No community called that.</li>}
            {shown.map((c) => {
              const off = c.already || c.full;
              const on = c.slug === value;
              return (
                <li key={c.slug}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={on}
                    disabled={off}
                    onClick={() => {
                      onChange(c.slug);
                      setOpen(false);
                      setQ("");
                    }}
                    className={cx("flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition", on ? "bg-raised" : "hover:bg-raised", off && "cursor-not-allowed opacity-50 hover:bg-transparent")}
                  >
                    <PlacePic c={c} size={32} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14.5px] font-semibold">{c.name}</span>
                      <span className="block truncate text-[12px] text-ink-muted">{placeLine(c)}</span>
                    </span>
                    {on && <Icon name="check" size={15} className="shrink-0 text-accent-text" />}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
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
  // ?community=<slug> (from Bots and apps → "A bot from a link"): that one picked to start with
  const [community, setCommunity] = useState(() => (typeof window === "undefined" ? "" : (new URLSearchParams(window.location.search).get("community") ?? "")));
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
  // the one asked for (or picked), if it can take the bot; else the first that can
  const pick = (places.some((p) => p.slug === community) ? community : "") || places[0]?.slug || "";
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
              <CommunityPicker list={data.communities} value={pick} onChange={setCommunity} />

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
