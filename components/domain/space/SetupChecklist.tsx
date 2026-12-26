"use client";

import { useEffect, useState } from "react";
import { CommunityService } from "@/app/services/CommunityService";
import { mutateApi } from "@/lib/hooks/useApi";
import type { CommunityDTO } from "@/lib/types";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { cx } from "@/components/ui/cx";

/**
 * A new community's first steps, for its owner (the server sends `setup` only to them, for two weeks): what it's
 * about, a first hello, five people, a first event (the redesign, Dec 2026: a black card with a lime ring). Each row
 * opens the place to do it; "Invite 5 people" shows how far it's got. Hidden once all four are done, or when the owner
 * closes it (remembered on this device). Two "well done" moments, each shown once on any device: 5 people joined, and
 * all four done.
 */
/** whether this community's card was closed on this device (hidden on the server, where there's no device) */
function readHidden(key: string) {
  if (typeof window === "undefined") return true;
  try {
    return localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

export function SetupChecklist({ c, onGo, onInvite }: { c: CommunityDTO; onGo: (href: string) => void; onInvite: () => void }) {
  const key = `klique.setup-hidden.${c.id}`;
  // read straight away (Dec 2026): it used to start hidden and appear a moment later, pushing the rooms under it down
  const [hidden, setHidden] = useState(() => readHidden(key));
  const [seenNow, setSeenNow] = useState<string[]>([]);
  useEffect(() => setHidden(readHidden(key)), [key]);
  const s = c.setup;
  if (!s) return null;
  const others = Math.max(0, (c.memberCount ?? 1) - 1);
  const base = `/communities/${c.slug}`;
  const steps = [
    { done: s.about, label: "Say what it's about", hint: "A short description people see before joining", go: () => onGo(`${base}?settings=overview`) },
    { done: s.welcome, label: "Post a welcome", hint: "Say hello in chat or Posts", go: () => onGo(base) },
    { done: s.invited, label: "Invite 5 people", hint: `${Math.min(5, others)} of 5 so far`, go: onInvite, invite: true },
    { done: s.event, label: "Plan the first event", hint: "Something to meet up for", go: () => onGo(`/events/new?community=${encodeURIComponent(c.slug)}`) },
  ];
  const done = steps.filter((x) => x.done).length;
  const all = done === steps.length;
  const seen = [...(s.seen ?? []), ...seenNow];
  // the "well done" sheet due now: all four first, else five people
  const sheet: "ready" | "invited" | null = all && !seen.includes("ready") ? "ready" : s.invited && !all && !seen.includes("invited") ? "invited" : null;
  const closeSheet = () => {
    if (!sheet) return;
    setSeenNow((l) => [...l, sheet]);
    // the saved copy of the community too, so it can't show again from there before the next fresh one
    mutateApi<CommunityDTO>(`community:${c.slug}`, (prev) => (prev.setup ? { ...prev, setup: { ...prev.setup, seen: [...(prev.setup.seen ?? []), sheet] } } : prev));
    void CommunityService.startSeen(c.slug, sheet).catch(() => {});
  };
  const close = () => {
    setHidden(true);
    try {
      localStorage.setItem(key, "1");
    } catch {
      /* private window: it comes back next visit */
    }
  };
  const ring = 2 * Math.PI * 23;

  return (
    <>
      {sheet && (
        <Modal open onClose={closeSheet} title={sheet === "ready" ? "Your community is ready" : "5 people joined!"} description={sheet === "ready" ? `${c.name} has a description, a welcome, its first people and an event. Nice work.` : `${c.name} has its first five people.`} size="sm">
          <div className="flex flex-col items-center gap-4 pt-1">
            <span className="grid size-20 place-items-center rounded-full bg-accent text-[32px] font-extrabold text-accent-ink" aria-hidden="true">
              {sheet === "ready" ? <Icon name="check" size={36} /> : "5"}
            </span>
            {sheet === "invited" ? (
              <Button variant="primary" className="w-full" onClick={() => (closeSheet(), onInvite())}>Invite more people</Button>
            ) : null}
            <Button className="w-full" onClick={closeSheet}>{sheet === "ready" ? "Done" : "Not now"}</Button>
          </div>
        </Modal>
      )}
      {!hidden && !all && (
        <section aria-label="Get your community going" className="mb-3 rounded-[24px] border border-line bg-surface p-4 text-ink">
          <div className="mb-3 flex items-center gap-3">
            <svg role="img" aria-label={`${done} of ${steps.length} done`} width="52" height="52" viewBox="0 0 56 56" className="shrink-0">
              <circle cx="28" cy="28" r="23" fill="none" stroke="var(--color-line)" strokeWidth="6" />
              <circle cx="28" cy="28" r="23" fill="none" stroke="var(--color-accent)" strokeWidth="6" strokeLinecap="round" strokeDasharray={`${(done / steps.length) * ring} ${ring}`} transform="rotate(-90 28 28)" />
              <text x="28" y="33" textAnchor="middle" fontSize="15" fontWeight="800" fill="currentColor">{done}/{steps.length}</text>
            </svg>
            <div className="min-w-0 flex-1">
              <p className="text-[16px] font-extrabold">Get your community going</p>
              <p className="text-[12.5px] text-ink-muted">{steps.length - done === 1 ? "One more and it's ready for people" : `${steps.length - done} more and it's ready for people`}</p>
            </div>
            <button type="button" onClick={close} aria-label="Hide the checklist" className="grid size-8 shrink-0 place-items-center rounded-full bg-raised text-ink-muted hover:text-ink">
              <Icon name="x" size={14} />
            </button>
          </div>
          <ul className="space-y-1.5">
            {steps.map((x) => (
              <li key={x.label}>
                <div className="flex items-center gap-3 rounded-[16px] bg-raised px-3 py-2.5">
                  <span className={cx("grid size-6 shrink-0 place-items-center rounded-full", x.done ? "bg-accent text-accent-ink" : "border-2 border-ink-muted")} aria-hidden="true">
                    {x.done && <Icon name="check" size={13} />}
                  </span>
                  <button type="button" onClick={x.go} disabled={x.done} className="min-w-0 flex-1 text-left disabled:cursor-default">
                    <span className={cx("block truncate text-[14px]", x.done ? "text-ink-muted line-through" : "font-bold")}>{x.label}</span>
                    {!x.done && x.invite ? (
                      <span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-line" aria-hidden="true">
                        <span className="block h-full rounded-full bg-accent" style={{ width: `${(Math.min(5, others) / 5) * 100}%` }} />
                      </span>
                    ) : !x.done ? (
                      <span className="block truncate text-[12px] text-ink-muted">{x.hint}</span>
                    ) : null}
                  </button>
                  {!x.done && x.invite ? (
                    <>
                      <span className="shrink-0 text-[12px] text-ink-muted">{Math.min(5, others)} of 5</span>
                      <button type="button" onClick={x.go} className="h-8 shrink-0 rounded-full bg-accent px-3 text-[12.5px] font-extrabold text-accent-ink">Invite</button>
                    </>
                  ) : !x.done ? (
                    <Icon name="chevron-right" size={15} className="shrink-0 text-ink-muted" />
                  ) : null}
                  <span className="sr-only">{x.done ? "Done" : ""}</span>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
