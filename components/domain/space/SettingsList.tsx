"use client";

import type { ReactNode } from "react";
import { Avatar } from "@/components/ui/Avatar";
import { Icon, type IconName } from "@/components/ui/Icon";
import { cx } from "@/components/ui/cx";
import { useSubPageShown } from "@/components/ui/SettingsShell";
import { Dropdown, type MenuEntry } from "@/components/ui/Dropdown";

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
    // right-click opens the row's ⋯ menu, when it has one
    <li
      className="flex items-center gap-1 pr-2"
      onContextMenu={
        right
          ? (e) => {
              const more = e.currentTarget.querySelector<HTMLButtonElement>('[aria-haspopup="menu"]');
              if (!more) return;
              e.preventDefault();
              more.click();
            }
          : undefined
      }
    >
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

/**
 * A row's own page (Dec 2026, like the Groups page): a top bar with "‹ Back" at the left and the page's main action
 * (or ⋯) at the right, then its title (with a picture, a tag and a short line when it has them). Inside settings it
 * takes the place of the section's title.
 */
export function SubPage({ title, onBack, children, action, lead, tag, line }: { title: ReactNode; onBack: () => void; children: ReactNode; /** top right: the main action, or a ⋯ menu */ action?: ReactNode; /** a picture before the title */ lead?: ReactNode; /** beside the title (BOT, a status) */ tag?: ReactNode; /** one muted line under the title */ line?: ReactNode }) {
  useSubPageShown();
  return (
    <div>
      <div className="mb-4 flex min-h-9 items-center justify-between gap-2">
        <button type="button" onClick={onBack} className="-ml-2 inline-flex h-9 items-center gap-1 rounded-full px-2 text-[14px] font-semibold text-ink hover:bg-raised">
          <Icon name="arrow-left" size={15} /> Back
        </button>
        {action && <div className="flex items-center gap-2">{action}</div>}
      </div>
      <div className="mb-4 flex min-w-0 items-center gap-3">
        {lead}
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            <h2 className="min-w-0 truncate text-xl font-semibold tracking-[-0.02em]">{title}</h2>
            {tag}
          </div>
          {line && <p className="mt-0.5 text-[13px] text-ink-muted">{line}</p>}
        </div>
      </div>
      <div className="space-y-4">{children}</div>
    </div>
  );
}

/** the round ⋯ button for a page's or row's menu */
export function MoreButton({ label, ...props }: { label: string } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" {...props} aria-label={label} className="inline-flex size-9 shrink-0 items-center justify-center rounded-full text-ink-muted hover:bg-raised hover:text-ink">
      <Icon name="more" size={17} />
    </button>
  );
}

/** a page's Save, at its top right (it submits the page's form by its id) */
export function SaveTop({ form, label = "Save", busy, disabled }: { form: string; label?: string; busy?: boolean; disabled?: boolean }) {
  return (
    <button type="submit" form={form} disabled={disabled || busy} aria-busy={busy || undefined} className="inline-flex h-9 items-center gap-1.5 rounded-full bg-accent px-4 text-[13px] font-extrabold text-accent-ink transition hover:opacity-90 disabled:opacity-40">
      {busy ? <span aria-hidden className="size-3.5 animate-spin rounded-full border-2 border-accent-ink/30 border-t-accent-ink" /> : null}
      {label}
    </button>
  );
}

/** a row's ⋯ menu (right-clicking the row opens it too) */
export function RowMenu({ items, label }: { items: MenuEntry[]; label: string }) {
  return <Dropdown items={items} align="right" width={200} label={label} trigger={({ props }) => <MoreButton label={label} {...props} />} />;
}
