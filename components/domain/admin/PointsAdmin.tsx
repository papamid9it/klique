"use client";

import { useEffect, useRef, useState } from "react";
import { AdminUserPicker } from "@/components/domain/admin/AdminUserPicker";
import { errorMessage } from "@/app/ApiCore";
import { PointsService } from "@/app/services/PointsService";
import { Panel } from "@/components/domain/admin/AdminParts";
import { useToast } from "@/components/providers/ToastProvider";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/Field";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/States";
import { UserName } from "@/components/ui/UserName";
import { useApi } from "@/lib/hooks/useApi";
import { POINT_ACTIONS, type PointsConfig } from "@/lib/points";
import type { AdminWalletUserDTO } from "@/lib/types";

const n = (v: number) => v.toLocaleString("en-NG");
const num = (v: string, min = 0) => Math.max(min, Math.round(Number(v) || 0));

/**
 * Look someone up by @handle: their points, and give or take some with a note. (The same is on their page in Admin →
 * People, beside their Hype, where Hype is given or taken; this page's old Hype history was of the retired currency.)
 */
export function PointsPeople({ initial }: { initial?: string }) {
  const toast = useToast();
  const [who, setWho] = useState(initial ?? "");
  const [person, setPerson] = useState<AdminWalletUserDTO | null>(null);
  const [finding, setFinding] = useState(false);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  // points only here (Hype is given or taken on the person's page in Admin → People)
  const [currency] = useState<"hype" | "points">("points");
  const [busy, setBusy] = useState<"give" | "take" | null>(null);
  // opened from the audit log (?who=handle): show them straight away
  const opened = useRef(false);
  useEffect(() => {
    if (!initial || opened.current) return;
    opened.current = true;
    PointsService.adminUser(initial)
      .then((r) => setPerson(r.data))
      .catch(() => {});
  }, [initial]);

  async function find(e?: React.FormEvent) {
    e?.preventDefault();
    if (!who.trim()) return;
    setFinding(true);
    try {
      setPerson((await PointsService.adminUser(who.trim())).data);
    } catch (err) {
      setPerson(null);
      toast(errorMessage(err), "error");
    } finally {
      setFinding(false);
    }
  }

  async function adjust(sign: 1 | -1) {
    if (!person) return;
    const v = num(amount);
    const unit = currency === "hype" ? "Hype" : "points";
    if (!v) return toast(`Enter how much ${unit}.`, "error");
    setBusy(sign > 0 ? "give" : "take");
    try {
      const res = await PointsService.adjust(person.user.handle, currency, sign * v, note);
      setPerson(res.data);
      setAmount("");
      setNote("");
      toast(sign > 0 ? `Gave @${person.user.handle} ${n(v)} ${unit}` : `Took ${n(v)} ${unit} from @${person.user.handle}`, "success");
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4">
      <form onSubmit={find} className="flex max-w-md items-end gap-2">
        <AdminUserPicker label="Person" value={who} onChange={setWho} />
        <Button type="submit" loading={finding} className="mb-0.5">
          Find
        </Button>
      </form>
      {person && (
        <div className="grid max-w-md gap-4">
          <div className="space-y-4">
            <Panel>
              <div className="flex items-center gap-3 p-4">
                <Avatar name={person.user.displayName} src={person.user.avatarUrl} size={44} frame={person.user.avatarFrame} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold"><UserName name={person.user.displayName} effect={person.user.nameEffect} /></span>
                  <span className="block text-sm text-ink-muted">@{person.user.handle}</span>
                </span>
              </div>
              <div className="border-t border-line px-4 py-2.5 text-center">
                <span className="block font-mono text-lg font-semibold">{n(person.points)}</span>
                <span className="text-[12px] text-ink-muted">points (earned)</span>
              </div>
            </Panel>
            <Panel title="Give or take">
              <div className="space-y-3 p-4">
                <TextField label={currency === "hype" ? "Hype" : "Points"} type="number" min={1} inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} />
                <TextField label="Note (they'll see it)" placeholder="e.g. Winner of the Lagos skate jam" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
                <div className="flex gap-2">
                  <Button variant="primary" loading={busy === "give"} disabled={!!busy} onClick={() => void adjust(1)}>
                    Give
                  </Button>
                  <Button variant="danger" loading={busy === "take"} disabled={!!busy} onClick={() => void adjust(-1)}>
                    Take
                  </Button>
                </div>
              </div>
            </Panel>
          </div>
        </div>
      )}
    </div>
  );
}

/** What each action earns in points, and the most anyone can earn from it in a day. */
export function EarningSettings() {
  const toast = useToast();
  const { data, loading, error, reload, setData } = useApi(() => PointsService.adminEarning(), [], { key: "admin-points-earning" });
  const [draft, setDraft] = useState<PointsConfig | null>(null);
  const [saving, setSaving] = useState(false);
  const c = draft ?? data;
  if (loading) return <Skeleton className="h-96 w-full rounded-card" />;
  if (error || !c) return <ErrorState message={error} onRetry={reload} />;

  async function save() {
    if (!draft) return;
    setSaving(true);
    try {
      const res = await PointsService.setEarning(draft);
      setData(res.data);
      setDraft(null);
      toast("Saved. Points already earned stay.", "success");
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <Panel title="Points per action">
        <div className="divide-y divide-line">
          {POINT_ACTIONS.map((a) => (
            <div key={a.id} className="grid items-end gap-3 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_8rem_10rem]">
              <span className="min-w-0 pb-1.5">
                <span className="block text-sm font-semibold">{a.label}</span>
                <span className="block text-[12px] text-ink-muted">{a.hint}</span>
              </span>
              <TextField label="Points" type="number" min={0} value={String(c.actions[a.id])} onChange={(e) => setDraft({ ...c, actions: { ...c.actions, [a.id]: num(e.target.value) } })} />
              <TextField label="Most per day" type="number" min={0} value={String(c.caps[a.id])} onChange={(e) => setDraft({ ...c, caps: { ...c.caps, [a.id]: num(e.target.value) } })} />
            </div>
          ))}
        </div>
      </Panel>
      <Panel title="Hosting">
        <div className="grid items-end gap-3 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_8rem]">
          <span className="min-w-0 pb-1.5">
            <span className="block text-sm font-semibold">Hosting counts from</span>
            <span className="block text-[12px] text-ink-muted">A host earns &quot;Someone came to your event&quot; points only once at least this many people came (confirmed, or watched the stream long enough). Then for all of them, the first ones too. 0 or 1: from the first person.</span>
          </span>
          <TextField label="People" type="number" min={0} value={String(c.hostMinAttendees)} onChange={(e) => setDraft({ ...c, hostMinAttendees: num(e.target.value) })} />
        </div>
        <div className="grid items-end gap-3 border-t border-line px-4 py-3 sm:grid-cols-[minmax(0,1fr)_8rem]">
          <span className="min-w-0 pb-1.5">
            <span className="block text-sm font-semibold">Watching counts as coming after</span>
            <span className="block text-[12px] text-ink-muted">A streamed event: someone who watches its live this many minutes in a row is marked as there, and earns &quot;Came to an event&quot; (and counts toward the host&apos;s). Leaving for more than a couple of minutes starts the clock again.</span>
          </span>
          <TextField label="Minutes" type="number" min={1} value={String(c.streamAttendMinutes)} onChange={(e) => setDraft({ ...c, streamAttendMinutes: Math.max(1, num(e.target.value)) })} />
        </div>
      </Panel>
      <p className="text-sm text-ink-muted">Only other people&apos;s actions count, each person counts once per post or message, and nothing takes points away by itself. 0 turns an action off.</p>
      <div className="flex gap-2">
        <Button variant="primary" onClick={() => void save()} loading={saving} disabled={!draft}>
          Save
        </Button>
        {draft && (
          <Button variant="ghost" onClick={() => setDraft(null)}>
            Undo
          </Button>
        )}
      </div>
    </div>
  );
}
