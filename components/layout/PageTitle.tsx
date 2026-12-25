import type { ReactNode } from "react";
import { compactCount } from "@/lib/format";

/** A page's title, app-sized (Dec 2026, the desktop polish: like Discord's and Slack's, so the content starts near the top). */
export function PageTitle({ eyebrow, title, action, children }: { eyebrow?: string; title: string; action?: ReactNode; children?: ReactNode }) {
  void eyebrow;
  return (
    <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-[22px] leading-tight font-semibold tracking-[-0.01em]">{title}</h1>
        {children && <p className="mt-1 max-w-xl text-[14px] text-ink-muted">{children}</p>}
      </div>
      {action}
    </header>
  );
}

/**
 * The wide pages' header (Saved, Communities, Search): the title, a line of text, actions on the right and an optional
 * slot underneath (tabs, filters). App-sized since Dec 2026 (the desktop polish): no big banner, the content starts near
 * the top. `eyebrow` is no longer shown (it repeated the title).
 */
export function PageBanner({ eyebrow, title, action, children, footer }: { eyebrow?: string; title: string; action?: ReactNode; children?: ReactNode; footer?: ReactNode }) {
  void eyebrow;
  return (
    <header className="mb-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-[22px] leading-tight font-semibold tracking-[-0.01em]">{title}</h1>
          {children && <p className="mt-1 max-w-xl text-[14px] text-ink-muted">{children}</p>}
        </div>
        {action}
      </div>
      {footer && <div className="mt-4">{footer}</div>}
    </header>
  );
}

/** Pill-style segmented switch with an icon and an optional count. */
export function PillTabs<T extends string>({ label, items, active, onChange }: { label: string; items: { id: T; label: string; icon?: ReactNode; count?: number | null }[]; active: T; onChange: (id: T) => void }) {
  return (
    <div role="tablist" aria-label={label} className="no-bar -mx-1 flex gap-2 overflow-x-auto px-1">
      {items.map((t) => {
        const on = t.id === active;
        return (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onChange(t.id)}
            className={`inline-flex h-10 shrink-0 items-center gap-2 rounded-full border px-4 text-sm font-semibold transition ${on ? "border-transparent bg-ink text-canvas" : "border-line bg-canvas/40 text-ink-muted hover:border-ink-muted/50 hover:text-ink"}`}
          >
            {t.icon}
            {t.label}
            {t.count != null && t.count > 0 && <span className={`font-mono text-[12px] ${on ? "opacity-70" : "text-ink-muted"}`}>{compactCount(t.count)}</span>}
          </button>
        );
      })}
    </div>
  );
}
