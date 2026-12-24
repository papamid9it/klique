"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "./Icon";
import { cx } from "./cx";

export type PickOption = { id: string; label: string; /** a heading it sits under (a group's name) */ section?: string; /** a little line under it */ hint?: string; /** a colour dot (a role's colour) */ dot?: string | null; /** shown under the row above it (a group's rooms) */ indent?: boolean; /** put in front in the summary so rooms with the same name in different groups can be told apart ("Staff > #general") */ tag?: string; /** its heading is a private group: a lock beside it */ locked?: boolean };

/**
 * A drop-down list you can tick several things in (Dec 2026): one field saying what's picked, and a list that opens
 * under it with a search box once it's long. For roles, rooms and the like, instead of rows of chips.
 */
export function PickList({ label, placeholder, options, value, onChange, error, empty, startOpen }: { label: string; placeholder: string; options: PickOption[]; value: string[]; onChange: (next: string[]) => void; error?: string; /** said when there's nothing to pick */ empty?: string; /** open straight away (just chosen "Chosen rooms…") */ startOpen?: boolean }) {
  const [open, setOpen] = useState(!!startOpen);
  const [q, setQ] = useState("");
  const box = useRef<HTMLDivElement>(null);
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
  const picked = options.filter((o) => value.includes(o.id));
  const shown = q.trim() ? options.filter((o) => `${o.label} ${o.section ?? ""}`.toLowerCase().includes(q.trim().toLowerCase())) : options;
  const flip = (id: string) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);
  const name = (o: PickOption) => (o.tag ? `${o.locked ? "🔒 " : ""}${o.tag} > ${o.label}` : o.label);
  const summary = picked.length === 0 ? placeholder : picked.length <= 2 ? picked.map(name).join(", ") : `${picked.slice(0, 2).map(name).join(", ")} +${picked.length - 2}`;
  let lastSection: string | undefined;
  return (
    <div ref={box} className="relative">
      <p className="mb-1.5 text-[13px] font-medium">{label}</p>
      <button type="button" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((v) => !v)} className={cx("flex h-11 w-full items-center gap-2 rounded-control border bg-surface px-3 text-left text-[14px] transition", open ? "border-accent-text" : error ? "border-danger" : "border-line hover:border-ink-muted")}>
        <span className={cx("min-w-0 flex-1 truncate", !picked.length && "text-ink-muted")}>{summary}</span>
        <Icon name="arrowdown" size={15} className={cx("shrink-0 text-ink-muted transition", open && "rotate-180")} />
      </button>
      {error && <p className="mt-1 text-xs text-danger">{error}</p>}
      {open && (
        <div className="absolute inset-x-0 top-full z-30 mt-1.5 overflow-hidden rounded-card border border-line bg-surface shadow-[0_12px_32px_rgba(0,0,0,0.45)]">
          {options.length > 6 && (
            <div className="border-b border-line p-2">
              <input maxLength={60} autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label={`Search ${label.toLowerCase()}`} className="h-9 w-full rounded-control bg-raised px-3 text-[14px] outline-none placeholder:text-ink-muted" />
            </div>
          )}
          <ul role="listbox" aria-multiselectable="true" aria-label={label} className="max-h-[264px] overflow-y-auto p-1.5">
            {!options.length && <li className="px-3 py-4 text-center text-[13px] text-ink-muted">{empty ?? "Nothing to pick yet."}</li>}
            {options.length > 0 && !shown.length && <li className="px-3 py-4 text-center text-[13px] text-ink-muted">Nothing called that.</li>}
            {shown.map((o) => {
              const head = o.section && o.section !== lastSection ? o.section : null;
              lastSection = o.section;
              const on = value.includes(o.id);
              return (
                <li key={o.id}>
                  {head && (
                    <p className="flex items-center gap-1 px-2.5 pt-2 pb-1 text-[11.5px] font-bold tracking-wide text-ink-muted uppercase">
                      {o.locked && <Icon name="lock" size={11} />}
                      {head}
                    </p>
                  )}
                  <button type="button" role="option" aria-selected={on} onClick={() => flip(o.id)} className={cx("flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition hover:bg-raised", on && "bg-raised", o.indent && "pl-8")}>
                    <span className={cx("grid size-[18px] shrink-0 place-items-center rounded-[5px] border-2", on ? "border-accent-text bg-accent-text text-canvas" : "border-line")} aria-hidden>
                      {on && <Icon name="check" size={11} />}
                    </span>
                    {o.dot !== undefined && <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: o.dot ?? "var(--color-ink-muted)" }} />}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] font-medium">{o.label}</span>
                      {o.hint && <span className="block truncate text-[12px] text-ink-muted">{o.hint}</span>}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="flex items-center justify-between border-t border-line px-3 py-2">
            <span className="text-[12.5px] text-ink-muted">{picked.length ? `${picked.length} picked` : "None picked"}</span>
            <button type="button" onClick={() => setOpen(false)} className="h-8 rounded-full bg-ink px-4 text-[13px] font-bold text-canvas">
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
