"use client";

import { useState } from "react";
import { errorMessage } from "@/app/ApiCore";
import { ShopInboxService } from "@/app/services/ShopInboxService";
import { useToast } from "@/components/providers/ToastProvider";
import { Button } from "@/components/ui/Button";
import { SettingsBlock } from "@/components/ui/SettingsShell";
import { Skeleton } from "@/components/ui/Skeleton";
import { cx } from "@/components/ui/cx";
import { useApi } from "@/lib/hooks/useApi";
import type { ShopInboxSettingsDTO } from "@/lib/types";

const CHOICES = [
  ["owner", "Only me"],
  ["admins", "Me and the admins"],
  ["roles", "Me and roles I choose"],
] as const;

/**
 * "Who runs the shop" (Dec 2026, Jonah): one setting, under Roles where who-can-do-what lives. Whoever it names adds
 * and edits products, answers shop messages and makes orders; money is always the owner's alone. Only the owner
 * changes it; everyone else who can see Roles sees it as it is.
 */
export function ShopRunners({ slug }: { slug: string }) {
  const toast = useToast();
  const q = useApi(() => ShopInboxService.settings(slug), [slug], { key: `shop-inbox-settings:${slug}` });
  const [draft, setDraft] = useState<Pick<ShopInboxSettingsDTO, "runBy" | "runRoles"> | null>(null);
  const [busy, setBusy] = useState(false);
  const s = q.data;
  if (q.error) return null;
  if (!s) return <SettingsBlock title="Who runs the shop"><Skeleton className="h-28 w-full rounded-card" /></SettingsBlock>;
  const d = draft ?? { runBy: s.runBy, runRoles: s.runRoles };
  const changed = d.runBy !== s.runBy || d.runRoles.join() !== s.runRoles.join();
  const save = async () => {
    setBusy(true);
    try {
      const r = await ShopInboxService.saveSettings(slug, { runBy: d.runBy, runRoles: d.runBy === "roles" ? d.runRoles : [] });
      q.setData(r.data);
      setDraft(null);
      toast("Saved", "success");
    } catch (e) {
      toast(errorMessage(e), "error");
    }
    setBusy(false);
  };
  return (
    <SettingsBlock title="Who runs the shop" intro="They add and edit products, answer shop messages and make orders. Money is always yours alone: only you ask for a payout.">
      <div className="space-y-3 rounded-card border border-line bg-surface p-4">
        <div role="radiogroup" aria-label="Who runs the shop" className="space-y-1">
          {CHOICES.map(([k, label]) => (
            <label key={k} className={cx("flex items-center gap-3 rounded-[12px] px-2 py-2", s.canSetRunBy ? "cursor-pointer hover:bg-raised" : "opacity-70")}>
              <input type="radio" name="runBy" disabled={!s.canSetRunBy} checked={d.runBy === k} onChange={() => setDraft({ ...d, runBy: k })} className="size-4" />
              <span className="text-[15px] font-semibold">{label}</span>
            </label>
          ))}
        </div>
        {d.runBy === "roles" ? (
          <div className="flex flex-wrap gap-2" aria-label="Roles that run the shop">
            {[{ id: "admin", name: "Admins" }, ...s.roles].map((r) => {
              const on = d.runRoles.includes(r.id);
              return (
                <button key={r.id} type="button" disabled={!s.canSetRunBy} aria-pressed={on} onClick={() => setDraft({ ...d, runRoles: on ? d.runRoles.filter((x) => x !== r.id) : [...d.runRoles, r.id] })} className={cx("h-8 rounded-full border px-3 text-[13px] font-semibold transition", on ? "border-ink bg-ink text-canvas" : "border-line hover:bg-raised")}>
                  {on ? "✓ " : ""}{r.name}
                </button>
              );
            })}
            {!d.runRoles.length ? <p className="w-full text-[13px] text-danger">Pick at least one.</p> : null}
            {!s.roles.length ? <p className="w-full text-[13px] text-ink-muted">Make roles above to choose them here.</p> : null}
          </div>
        ) : null}
        {!s.canSetRunBy ? <p className="text-[13px] text-ink-muted">Only the community&apos;s owner can change this.</p> : null}
        {s.canSetRunBy && changed ? (
          <div className="flex gap-2">
            <Button variant="primary" size="sm" loading={busy} disabled={d.runBy === "roles" && !d.runRoles.length} onClick={() => void save()}>Save</Button>
            <Button size="sm" onClick={() => setDraft(null)}>Cancel</Button>
          </div>
        ) : null}
      </div>
    </SettingsBlock>
  );
}
