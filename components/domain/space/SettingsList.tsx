"use client";

import type { ReactNode } from "react";
import { Avatar } from "@/components/ui/Avatar";
import { Icon, type IconName } from "@/components/ui/Icon";
import { cx } from "@/components/ui/cx";

/**
 * The one pattern for community settings (Dec 2026, like the Groups page people liked): a short line on top with one
 * lime add button at the right, then a list of rows (a picture, icon or colour dot, a name, one muted line, ›); a
 * row opens its own page, with "‹ Back" at the top. No long paragraphs.
 */
export function ListTop({ line, children }: { /** a short count or state ("4 rooms", "2 of 10 used") */ line?: ReactNode; /** the add button(s) */ children?: ReactNode }) {
  return (
    <div className="mb-3 flex min-h-9 flex-wrap items-center justify-between gap-2">
      <p className="text-[13px] text-ink-muted">{line}</p>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

/** the lime add button for the top right of a list */
export function AddButton({ label, onClick, disabled, ...rest }: { label: string; onClick?: (e: React.MouseEvent) => void; disabled?: boolean } & Record<string, unknown>) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} {...rest} className="inline-flex h-9 items-center gap-1.5 rounded-full bg-accent px-4 text-[13px] font-extrabold text-accent-ink transition hover:opacity-90 disabled:opacity-40">
      <Icon name="plus" size={14} /> {label}
    </button>
  );
}

export function Rows({ children, className }: { children: ReactNode; className?: string }) {
  return <ul className={cx("divide-y divide-line overflow-hidden rounded-card border border-line bg-surface", className)}>{children}</ul>;
}

/** a heading over a run of rows (a section of rooms, a group) */
export function RowsHeading({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mt-5 mb-1.5 flex items-center justify-between gap-2 px-1 first:mt-0">
      <p className="text-[12px] font-bold tracking-wide text-ink-muted uppercase">{children}</p>
      {action}
    </div>
  );
}

/** one row: what it is, a short line, › (and anything else at the right, like a ⋯ menu) */
export function Row({ icon, dot, image, imageName, title, sub, tag, onClick, right, danger }: { icon?: IconName; dot?: string | null; image?: string | null; /** with `image`: the name for its initials when there's no picture */ imageName?: string; title: ReactNode; sub?: ReactNode; tag?: ReactNode; onClick?: () => void; right?: ReactNode; danger?: boolean }) {
  const lead =
    imageName !== undefined ? (
      <Avatar name={imageName} src={image ?? null} size={36} />
    ) : dot !== undefined ? (
      <span aria-hidden className="ml-1 size-3 shrink-0 rounded-full" style={{ background: dot ?? "var(--color-ink-muted)" }} />
    ) : icon ? (
      <span className={cx("grid size-9 shrink-0 place-items-center rounded-full bg-raised", danger ? "text-danger" : "text-ink-muted")}>
        <Icon name={icon} size={17} />
      </span>
    ) : null;
  const body = (
    <>
      {lead}
      <span className="min-w-0 flex-1">
        <span className={cx("flex items-center gap-1.5 text-[15px] font-semibold", danger && "text-danger")}>
          <span className="truncate">{title}</span>
          {tag}
        </span>
        {sub && <span className="block truncate text-[13px] text-ink-muted">{sub}</span>}
      </span>
    </>
  );
  return (
    <li className="flex items-center gap-1 pr-2">
      {onClick ? (
        <button type="button" onClick={onClick} className="flex min-h-[60px] min-w-0 flex-1 items-center gap-3 px-4 py-2.5 text-left transition hover:bg-raised/50">
          {body}
          {!right && <Icon name="chevron-right" size={16} className="shrink-0 text-ink-muted" />}
        </button>
      ) : (
        <div className="flex min-h-[60px] min-w-0 flex-1 items-center gap-3 px-4 py-2.5">{body}</div>
      )}
      {right}
    </li>
  );
}

/** a row's own page, inside the settings pane: "‹ Back" then its title */
export function SubPage({ title, onBack, children, action }: { title: ReactNode; onBack: () => void; children: ReactNode; action?: ReactNode }) {
  return (
    <div>
      <button type="button" onClick={onBack} className="mb-2 inline-flex items-center gap-1 text-[13px] font-semibold text-ink-muted hover:text-ink">
        <Icon name="arrow-left" size={13} /> Back
      </button>
      <div className="mb-4 flex items-center justify-between gap-2">
        <h3 className="min-w-0 truncate text-lg font-bold">{title}</h3>
        {action}
      </div>
      <div className="space-y-4">{children}</div>
    </div>
  );
}
