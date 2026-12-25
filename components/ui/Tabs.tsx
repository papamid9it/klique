"use client";

import Link from "next/link";
import { cx } from "./cx";
import { compactCount } from "@/lib/format";

export interface TabItem {
  id: string;
  label: string;
  count?: number | null;
  /** render as a link instead of a button */
  href?: string;
}

/** Tabs as round chips, like the app's (Dec 2026; WAI-ARIA tablist). Works as buttons (state) or links (routes). */
export function Tabs({ items, active, onChange, label }: { items: TabItem[]; active: string; onChange?: (id: string) => void; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="-mx-1 flex gap-2 overflow-x-auto no-bar px-1 py-0.5">
      {items.map((t) => {
        const selected = t.id === active;
        const cls = cx(
          "flex h-9 shrink-0 items-center gap-1.5 rounded-full px-4 text-[14px] transition",
          selected ? "bg-ink font-extrabold text-canvas" : "bg-raised font-bold text-ink hover:bg-line",
        );
        const inner = (
          <>
            {t.label}
            {t.count != null && t.count > 0 && <span className={cx("text-[12.5px]", selected ? "text-canvas/70" : "text-ink-muted")}>{compactCount(t.count)}</span>}
          </>
        );
        return t.href ? (
          <Link key={t.id} role="tab" aria-selected={selected} href={t.href} className={cls} scroll={false}>
            {inner}
          </Link>
        ) : (
          <button key={t.id} type="button" role="tab" aria-selected={selected} onClick={() => onChange?.(t.id)} className={cls}>
            {inner}
          </button>
        );
      })}
    </div>
  );
}
