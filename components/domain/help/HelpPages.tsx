"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { guideBySlug, HELP_GROUPS, HELP_GUIDES, searchHelp, type HelpGuide } from "@/lib/help";

/** "?c=<community slug>": opened from that community's settings, so a guide's button goes straight there */
const withC = (href: string, c: string | null) => (c ? `${href}${href.includes("?") ? "&" : "?"}c=${encodeURIComponent(c)}` : href);

function Row({ g, c }: { g: HelpGuide; c: string | null }) {
  return (
    <li>
      <Link href={withC(`/help/${g.slug}`, c)} className="flex items-center gap-3 px-4 py-3 transition hover:bg-raised">
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-semibold">{g.title}</span>
          <span className="block truncate text-[13px] text-ink-muted">{g.summary}</span>
        </span>
        <Icon name="chevron-right" size={16} className="shrink-0 text-ink-muted" />
      </Link>
    </li>
  );
}

/**
 * Help (Dec 2026, like Discord's Help Center but inside Klique): a search, "Start here" in four numbered cards, then
 * every guide by group. The words come from lib/help (the app shows the same).
 */
export function HelpHome() {
  const c = useSearchParams().get("c");
  const [q, setQ] = useState("");
  const found = q.trim() ? searchHelp(q) : null;
  const starts = HELP_GUIDES.filter((g) => g.group === "start");
  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-6 md:py-10">
      <h1 className="mb-4 text-2xl font-extrabold tracking-[-0.02em]">Help</h1>
      <label className="relative mb-6 block">
        <span className="sr-only">Search help</span>
        <Icon name="search" size={16} className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-ink-muted" />
        <input type="search" maxLength={80} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search help, e.g. block links" className="h-12 w-full rounded-full border border-line bg-surface pr-4 pl-11 text-[15px] text-ink placeholder:text-ink-muted/70 focus:border-accent-text focus:outline-none" />
      </label>
      {found ? (
        found.length ? (
          <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface">{found.map((g) => <Row key={g.slug} g={g} c={c} />)}</ul>
        ) : (
          <p className="rounded-card border border-dashed border-line p-6 text-center text-[14px] text-ink-muted">Nothing found for “{q.trim()}”. Try other words.</p>
        )
      ) : (
        <>
          <p className="eyebrow mb-2">Start here</p>
          <ul className="mb-7 grid grid-cols-2 gap-2.5">
            {starts.map((g, i) => (
              <li key={g.slug}>
                <Link href={withC(`/help/${g.slug}`, c)} className="flex h-full flex-col gap-1.5 rounded-card border border-line bg-surface p-3.5 transition hover:bg-raised">
                  <span className="grid size-7 place-items-center rounded-full bg-accent text-[13px] font-extrabold text-accent-ink">{i + 1}</span>
                  <span className="text-[15px] font-semibold">{g.title}</span>
                  <span className="text-[12.5px] text-ink-muted">{g.summary}</span>
                </Link>
              </li>
            ))}
          </ul>
          {HELP_GROUPS.filter((x) => x.id !== "start").map((grp) => (
            <section key={grp.id} className="mb-6">
              <p className="eyebrow mb-2">{grp.title}</p>
              <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface">
                {HELP_GUIDES.filter((g) => g.group === grp.id).map((g) => <Row key={g.slug} g={g} c={c} />)}
              </ul>
            </section>
          ))}
        </>
      )}
    </div>
  );
}

/** One guide: what it does, the steps, a tip, good to know, and a button to the setting itself. */
export function HelpGuidePage() {
  const { slug } = useParams<{ slug: string }>();
  const c = useSearchParams().get("c");
  const g = guideBySlug(slug);
  const [vote, setVote] = useState<"yes" | "no" | null>(null);
  // "Was this helpful?" stays on this device (no account needed)
  useEffect(() => {
    try {
      setVote((localStorage.getItem(`help-vote:${slug}`) as "yes" | "no" | null) ?? null);
    } catch {
      /* private mode */
    }
  }, [slug]);
  const answer = (v: "yes" | "no") => {
    setVote(v);
    try {
      localStorage.setItem(`help-vote:${slug}`, v);
    } catch {
      /* private mode */
    }
  };
  if (!g)
    return (
      <div className="mx-auto max-w-2xl px-4 py-10">
        <p className="text-ink-muted">That guide isn&apos;t here any more.</p>
        <Link href="/help" className="mt-3 inline-block text-accent-text underline">All help</Link>
      </div>
    );
  const open = g.community && c ? { href: `/communities/${c}?settings=${g.community}`, label: `Open ${g.title}` } : g.settings ? { href: `/settings#${g.settings}`, label: `Open ${g.title}` } : null;
  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-6 md:py-10">
      <Link href={withC("/help", c)} className="mb-4 inline-flex items-center gap-1 text-[15px] font-semibold text-ink-muted hover:text-ink">
        <Icon name="chevron-left" size={16} /> Help
      </Link>
      <h1 className="text-2xl font-extrabold tracking-[-0.02em]">{g.title}</h1>
      {g.who && <p className="mt-2 inline-flex rounded-full bg-raised px-2.5 py-0.5 text-[12.5px] font-semibold text-ink-muted">{g.who}</p>}
      <p className="mt-3 text-[15px] leading-relaxed text-ink-muted">{g.summary}</p>
      <p className="eyebrow mt-6 mb-2.5">How to</p>
      <ol className="space-y-3">
        {g.steps.map((s, i) => (
          <li key={i} className="flex gap-3">
            <span className="grid size-7 shrink-0 place-items-center rounded-full bg-accent text-[13px] font-extrabold text-accent-ink">{i + 1}</span>
            <span className="pt-0.5 text-[15px] leading-relaxed">{s}</span>
          </li>
        ))}
      </ol>
      {g.tip && (
        <div className="mt-6 rounded-card border border-line bg-surface p-4">
          <p className="text-[14px] font-bold text-accent-text">Tip</p>
          <p className="mt-1 text-[14px] leading-relaxed">{g.tip}</p>
        </div>
      )}
      {g.good?.length ? (
        <>
          <p className="eyebrow mt-6 mb-2">Good to know</p>
          <ul className="list-disc space-y-1.5 pl-5 text-[14px] leading-relaxed text-ink-muted">{g.good.map((x, i) => <li key={i}>{x}</li>)}</ul>
        </>
      ) : null}
      {open ? (
        <Link href={open.href} className="mt-8 flex h-12 items-center justify-center rounded-full bg-accent text-[15px] font-extrabold text-accent-ink hover:opacity-90">{open.label}</Link>
      ) : g.community ? (
        <p className="mt-8 rounded-card border border-dashed border-line p-4 text-center text-[14px] text-ink-muted">Find it in your community: open it, then ⋯ → Settings.</p>
      ) : null}
      <p className="mt-5 text-center text-[13px] text-ink-muted">
        {vote ? "Thanks for telling us." : (
          <>Was this helpful? <button type="button" onClick={() => answer("yes")} className="font-semibold text-accent-text hover:underline">Yes</button> · <button type="button" onClick={() => answer("no")} className="font-semibold text-accent-text hover:underline">No</button></>
        )}
      </p>
    </div>
  );
}
