"use client";

import { useState } from "react";
import { AdminService } from "@/app/services/AdminService";
import { Avatar } from "@/components/ui/Avatar";
import { TextField } from "@/components/ui/Field";
import { useApi, useDebounced } from "@/lib/hooks/useApi";

/**
 * An account field for Admin (Dec 2026): type a @username, a name or an email and pick from the people it finds
 * (picture, name, @username, email). Picking fills the field with their @username; typing a @username yourself still
 * works. Uses the admin-only people search.
 */
export function AdminUserPicker({ label, value, onChange, hint }: { label: string; value: string; onChange: (handle: string) => void; hint?: string }) {
  const [open, setOpen] = useState(false);
  const q = useDebounced(value.trim().replace(/^@/, ""), 250);
  const found = useApi(open && q.length >= 2 ? () => AdminService.users({ q, filter: "all", page: 1 }) : null, [open, q], { keepPrevious: true });
  const list = q.length >= 2 ? (found.data?.items ?? []).slice(0, 6) : [];
  return (
    <div className="relative">
      <TextField
        label={label}
        hint={hint}
        type="search" maxLength={80}
        autoComplete="off"
        placeholder="@username, name or email"
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        // a moment, so a tap on a suggestion lands first
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        aria-autocomplete="list"
        aria-expanded={open && list.length > 0}
      />
      {open && q.length >= 2 ? (
        <ul role="listbox" aria-label="Matching people" className="absolute inset-x-0 z-20 mt-1 max-h-80 overflow-y-auto rounded-control border border-line bg-surface shadow-sm">
          {found.loading && !list.length ? (
            <li className="px-3 py-2 text-sm text-ink-muted">Searching…</li>
          ) : list.length ? (
            list.map((u) => (
              <li key={u.id} role="option" aria-selected={value.replace(/^@/, "").toLowerCase() === u.handle.toLowerCase()}>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    onChange(`@${u.handle}`);
                    setOpen(false);
                  }}
                  className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-raised/60"
                >
                  <Avatar name={u.displayName} src={u.avatarUrl} size={32} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">{u.displayName}</span>
                    <span className="block truncate text-[12px] text-ink-muted">@{u.handle} · {u.email}</span>
                  </span>
                </button>
              </li>
            ))
          ) : (
            <li className="px-3 py-2 text-sm text-ink-muted">No one matches.</li>
          )}
        </ul>
      ) : null}
    </div>
  );
}
