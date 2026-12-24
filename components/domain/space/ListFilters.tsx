"use client";

import { Icon } from "@/components/ui/Icon";
import { cx } from "@/components/ui/cx";

/** A chip in a list's filter row (6px corners, filled when on), as in the app. */
export function FilterChip({ label, on, onClick }: { label: string; on: boolean; onClick: () => void }) {
  return (
    <button type="button" role="tab" aria-selected={on} onClick={onClick} className={cx("inline-flex h-9 shrink-0 items-center rounded-full px-4 text-[14px] transition", on ? "bg-ink font-extrabold text-canvas" : "bg-raised font-bold text-ink hover:bg-line")}>
      {label}
    </button>
  );
}

/** A small dropdown in the filter row ("When: Any ▾"), highlighted when it isn't "Any". */
export function FilterSelect<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { id: T; label: string }[]; onChange: (v: T) => void }) {
  const on = value !== options[0]?.id;
  return (
    <label className={cx("relative inline-flex h-9 shrink-0 items-center rounded-full pr-8 pl-4 text-[14px] font-bold transition", on ? "bg-ink text-canvas" : "bg-raised text-ink hover:bg-line")}>
      <span className={on ? "text-canvas/70" : "text-ink-muted"}>{label}:&nbsp;</span>
      <span>{options.find((o) => o.id === value)?.label}</span>
      <Icon name="chevron-down" size={14} className={cx("pointer-events-none absolute right-3", on ? "text-canvas/70" : "text-ink-muted")} />
      <select value={value} onChange={(e) => onChange(e.target.value as T)} aria-label={label} className="absolute inset-0 cursor-pointer opacity-0">
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

/** The search box at the start of a filter row. */
export function FilterSearch({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <label className="relative flex h-9 min-w-44 flex-1 items-center sm:max-w-64">
      <span className="sr-only">{placeholder}</span>
      <Icon name="search" size={15} className="pointer-events-none absolute left-3.5 text-ink-muted" />
      <input maxLength={60} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="h-9 w-full rounded-full border-[1.5px] border-transparent bg-raised pr-4 pl-9 text-[14px] outline-none focus:border-accent-text" />
    </label>
  );
}
