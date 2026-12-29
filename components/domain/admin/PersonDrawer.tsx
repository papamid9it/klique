"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { errorMessage } from "@/app/ApiCore";
import { AdminService } from "@/app/services/AdminService";
import { HypeService } from "@/app/services/HypeService";
import { PointsService } from "@/app/services/PointsService";
import { useConfirm } from "@/components/providers/ConfirmProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { profileHref } from "@/components/providers/ProfileCardProvider";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { TextArea } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { SlideOver } from "@/components/ui/SlideOver";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/States";
import { formatDateLong } from "@/lib/format";
import { useApi } from "@/lib/hooks/useApi";
import { placeShort } from "@/lib/places";
import type { AdminSpendDTO, AdminUserDetailDTO, AdminUserDTO } from "@/lib/types";
import { AuditRow, Badge, ConfirmDialog } from "./AdminParts";

const EXTRAS: { kind: "kliqueStart" | "kliqueIn" | "communityCreate" | "communityJoin"; label: string; hint: string }[] = [
  { kind: "kliqueStart", label: "Kliques to start", hint: "extra this month" },
  { kind: "kliqueIn", label: "Kliques to be in", hint: "at once" },
  { kind: "communityCreate", label: "Communities to make", hint: "use within the month" },
  { kind: "communityJoin", label: "Communities to join", hint: "use within the month" },
];

/**
 * Their Hype: give some (prizes, making something right; Hype Klique gives is free Hype, which earns nobody money) or
 * take some away, a number or all of it (never below zero), with a reason they see. All in the audit log. (Dec 2026:
 * giving moved here, where you'd look for someone, from the old Points page.)
 */
function HypeBlock({ userId, hype, onChange }: { userId: string; hype: number; onChange: () => void }) {
  const toast = useToast();
  // one at a time: a double press never gives or takes twice
  const going = useRef(false);
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  async function give() {
    if (going.current) return;
    const n = Math.floor(Number(amount) || 0);
    if (n < 1) return toast("Enter how much Hype to give.", "error");
    if (!reason.trim()) return toast("Say why: they see it.", "error");
    setBusy(true);
    try {
      going.current = true;
      await HypeService.adminGrant(userId, n, reason.trim());
      toast(`Gave ${n.toLocaleString("en-NG")} Hype`, "success");
      setAmount("");
      setReason("");
      onChange();
    } catch (e) {
      toast(errorMessage(e), "error");
    }
    going.current = false;
    setBusy(false);
  }
  async function remove(all: boolean) {
    if (going.current) return;
    const n = Math.floor(Number(amount) || 0);
    if (!all && n < 1) return toast("Enter how much Hype to remove.", "error");
    if (!reason.trim()) return toast("Say why: they see it.", "error");
    setBusy(true);
    try {
      going.current = true;
      const r = await AdminService.removeHype(userId, all ? "all" : n, reason.trim());
      toast(r.data.removed < (all ? hype : n) ? `Removed ${r.data.removed.toLocaleString("en-NG")} Hype (all they had left)` : `Removed ${r.data.removed.toLocaleString("en-NG")} Hype`, "success");
      setAmount("");
      setReason("");
      onChange();
    } catch (e) {
      toast(errorMessage(e), "error");
    }
    going.current = false;
    setBusy(false);
  }
  return (
    <section>
      <h3 className="eyebrow mb-2">Hype · {hype.toLocaleString("en-NG")}</h3>
      <div className="space-y-2 rounded-control border border-line p-3">
        <div className="flex flex-wrap items-center gap-2">
          <input type="number" min={1} max={hype} value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="How much" aria-label="How much Hype" className="h-9 w-28 rounded-control border border-line bg-raised px-3 text-sm" />
          <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="Reason (they see it)" aria-label="Reason" className="h-9 min-w-0 flex-1 rounded-control border border-line bg-raised px-3 text-sm" />
        </div>
        <div className="flex justify-end gap-2">
          <Button size="sm" loading={busy} onClick={() => void give()}>
            Give Hype
          </Button>
          {hype > 0 ? (
            <Button size="sm" variant="ghost" className="text-danger" loading={busy} onClick={() => void remove(true)}>
              Remove all
            </Button>
          ) : null}
          <Button size="sm" variant="danger" loading={busy} onClick={() => void remove(false)}>
            Remove Hype
          </Button>
        </div>
      </div>
    </section>
  );
}

/** Their points (earned reputation): give some (prizes) or take some (mistakes), with a note they see. In the audit log. */
function PointsBlock({ handle, points, onChange }: { handle: string; points: number; onChange: () => void }) {
  const toast = useToast();
  const going = useRef(false);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  async function adjust(sign: 1 | -1) {
    if (going.current) return;
    const n = Math.floor(Number(amount) || 0);
    if (n < 1) return toast("Enter how many points.", "error");
    going.current = true;
    setBusy(true);
    try {
      await PointsService.adjust(handle, "points", sign * n, note.trim());
      toast(sign > 0 ? `Gave ${n.toLocaleString("en-NG")} points` : `Took ${n.toLocaleString("en-NG")} points`, "success");
      setAmount("");
      setNote("");
      onChange();
    } catch (e) {
      toast(errorMessage(e), "error");
    }
    going.current = false;
    setBusy(false);
  }
  return (
    <section>
      <h3 className="eyebrow mb-2">Points · {points.toLocaleString("en-NG")}</h3>
      <div className="space-y-2 rounded-control border border-line p-3">
        <div className="flex flex-wrap items-center gap-2">
          <input type="number" min={1} value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="How many" aria-label="How many points" className="h-9 w-28 rounded-control border border-line bg-raised px-3 text-sm" />
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="Note (they see it)" aria-label="Note" className="h-9 min-w-0 flex-1 rounded-control border border-line bg-raised px-3 text-sm" />
        </div>
        <div className="flex justify-end gap-2">
          <Button size="sm" loading={busy} onClick={() => void adjust(1)}>Give points</Button>
          <Button size="sm" variant="danger" loading={busy} onClick={() => void adjust(-1)}>Take points</Button>
        </div>
      </div>
    </section>
  );
}

const SPEND_KIND: Record<AdminSpendDTO["kind"], string> = { shop: "Shop", group: "Paid group", look: "Shop look", cause: "Contribution to a cause" };

/**
 * Their Hype spends (Dec 2026): a shop unlock, a paid group, a shop look, each with Refund (once, with a reason they
 * see). A group payment asks whether to take them out of the group too. Top-ups, plans and ads are refunded where
 * their money is (Paystack, the App Store, Google Play).
 */
function SpendsBlock({ userId, onChange }: { userId: string; onChange: () => void }) {
  const toast = useToast();
  const list = useApi(() => AdminService.spends(userId), [userId], { key: `admin-spends:${userId}` });
  const [open, setOpen] = useState<AdminSpendDTO | null>(null);
  const [reason, setReason] = useState("");
  const [leave, setLeave] = useState(false);
  const [busy, setBusy] = useState(false);
  const rows = list.data ?? [];
  if (!rows.length) return null;
  const go = async () => {
    if (!open) return;
    if (!reason.trim()) return toast("Say why: they see it.", "error");
    setBusy(true);
    try {
      const r = await AdminService.refundSpend(userId, open.id, reason.trim(), open.kind === "group" && leave);
      toast(`${r.data.refunded.toLocaleString("en-NG")} Hype went back`, "success");
      setOpen(null);
      setReason("");
      setLeave(false);
      void list.reload();
      onChange();
    } catch (e) {
      toast(errorMessage(e), "error");
    }
    setBusy(false);
  };
  return (
    <section>
      <h3 className="eyebrow mb-2">Hype spent</h3>
      <ul className="divide-y divide-line rounded-control border border-line">
        {rows.map((x) => (
          <li key={x.id} className="flex items-center gap-3 px-3 py-2">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold">{x.note}</span>
              <span className="block text-[12px] text-ink-muted">{SPEND_KIND[x.kind]} · {x.hype.toLocaleString("en-NG")} Hype · {formatDateLong(x.at)}</span>
            </span>
            {x.refunded ? <span className="text-[12px] font-semibold text-ink-muted">Refunded</span> : <Button size="sm" onClick={() => setOpen(x)}>Refund</Button>}
          </li>
        ))}
      </ul>
      <p className="mt-1.5 text-[12px] text-ink-muted">Top-ups, plans and ads are refunded in Paystack, the App Store or Google Play.</p>
      <Modal open={!!open} onClose={() => setOpen(null)} title="Refund this?" description={open ? `${open.hype.toLocaleString("en-NG")} Hype for ${open.note}` : ""}>
        <div className="space-y-3">
          <p className="text-sm text-ink-muted">{open?.kind === "look" ? "The Hype goes back and the shop no longer has the look (it was Klique's money)." : "The Hype goes back and its share comes off the community's earnings (off its next payout if it was paid out). They and the owner are told."}</p>
          <TextArea label="Why" hint="They see this." value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
          {open?.kind === "group" && open.inGroup ? (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={leave} onChange={(e) => setLeave(e.target.checked)} className="size-4" />
              Also take them out of the group
            </label>
          ) : null}
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <Button onClick={() => setOpen(null)}>Cancel</Button>
          <Button variant="danger" loading={busy} onClick={() => void go()}>Refund</Button>
        </div>
      </Modal>
    </section>
  );
}

const STORE_NAME = { apple: "App Store", google: "Google Play" } as const;
const HOW: Record<string, string> = { paystack: "paid on the website", flutterwave: "paid on the website", opay: "paid on the website", store: "bought in the app", grant: "given by the Klique Team", hype: "from Hype" };

/** Their Lite or Pro: how they got it and until when, and "Remove plan" (Free at once; they're told why). */
function PlanBlock({ userId, plan, onChange }: { userId: string; plan: NonNullable<AdminUserDetailDTO["plan"]>; onChange: () => void }) {
  const toast = useToast();
  const [asking, setAsking] = useState(false);
  const name = plan.id === "pro" ? "Pro" : "Lite";
  const store = plan.store ? STORE_NAME[plan.store] : null;
  return (
    <section>
      <h3 className="eyebrow mb-2">Plan</h3>
      <div className="flex flex-wrap items-center gap-3 rounded-control border border-line px-3 py-2.5">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">{name}</p>
          <p className="text-xs text-ink-muted">
            {[plan.source ? HOW[plan.source] : null, plan.until ? `${plan.renews ? "renews" : "until"} ${formatDateLong(plan.until)}` : null].filter(Boolean).join(" · ")}
          </p>
        </div>
        <Button size="sm" variant="ghost" className="text-danger" onClick={() => setAsking(true)}>
          Remove plan
        </Button>
      </div>
      <ConfirmDialog
        open={asking}
        title={`Remove their ${name} plan?`}
        description={`They go to Free straight away and are told, with your reason.${store ? ` Bought in ${store}: cancel or refund it in the ${store} console too, or they may keep being charged.` : plan.renews ? " Its renewing on the website is switched off." : ""}`}
        confirm="Remove plan"
        noteLabel="Reason (they see it)"
        onCancel={() => setAsking(false)}
        onConfirm={async (note) => {
          try {
            await AdminService.removePlan(userId, note);
            toast(`${name} removed`, "success");
            setAsking(false);
            onChange();
          } catch (e) {
            toast(errorMessage(e), "error");
          }
        }}
      />
    </section>
  );
}

/**
 * Extra on top of their plan, for a month from now: kliques to start, to be in at once, communities to make or join
 * (what they make or join with it stays). They're told, and it goes in the audit log. 0 takes it away.
 */
function ExtraLimits({ u, onChange }: { u: AdminUserDTO; onChange: () => void }) {
  const toast = useToast();
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  async function give(kind: (typeof EXTRAS)[number]["kind"]) {
    const n = Math.max(0, Math.floor(Number(values[kind] ?? "") || 0));
    setBusy(kind);
    try {
      await AdminService.setExtra(u.id, kind, n);
      toast(n ? `Given for a month: +${n}` : "Taken away", "success");
      setValues((v) => ({ ...v, [kind]: "" }));
      onChange();
    } catch (e) {
      toast(errorMessage(e), "error");
    }
    setBusy(null);
  }
  return (
    <section>
      <h3 className="eyebrow mb-2">Extra limits</h3>
      <p className="mb-3 text-[13px] text-ink-muted">On top of their plan, for a month from now. They&apos;re told. What they make or join with it stays.</p>
      <ul className="divide-y divide-line rounded-control border border-line">
        {EXTRAS.map((x) => {
          const now = u.extras?.find((e) => e.kind === x.kind);
          return (
            <li key={x.kind} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">{x.label}</p>
                <p className="text-[12px] text-ink-muted">{now ? `+${now.n} until ${formatDateLong(now.until)}` : x.hint}</p>
              </div>
              <input type="number" min={0} max={1000} inputMode="numeric" aria-label={`${x.label}: how many extra`} placeholder={now ? String(now.n) : "0"} value={values[x.kind] ?? ""} onChange={(e) => setValues((v) => ({ ...v, [x.kind]: e.target.value }))} className="h-9 w-20 rounded-control border border-line bg-raised px-2 text-sm" />
              <Button size="sm" loading={busy === x.kind} onClick={() => void give(x.kind)}>{(values[x.kind] ?? "") === "0" ? "Take away" : "Give"}</Button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function UserBadges({ u }: { u: AdminUserDTO }) {
  return (
    <>
      {u.isAdmin && <Badge tone="accent">Admin</Badge>}
      {u.suspended && <Badge tone="bad">Suspended</Badge>}
      {!u.emailVerified && <Badge>Unverified email</Badge>}
    </>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-control border border-line bg-raised/50 px-3 py-2.5">
      <p className="font-mono text-lg leading-none font-semibold tabular-nums">{value}</p>
      <p className="mt-1 text-[12px] text-ink-muted">{label}</p>
    </div>
  );
}

/** Everything about one account, plus the actions an admin can take on it. */
export function PersonDrawer({ userId, onClose, onChange }: { userId: string | null; onClose: () => void; onChange: (u: AdminUserDTO) => void }) {
  const toast = useToast();
  const confirm = useConfirm();
  const { data, loading, error, reload } = useApi(userId ? () => AdminService.user(userId) : null, [userId]);
  const [busy, setBusy] = useState(false);
  const [suspending, setSuspending] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [reason, setReason] = useState("");

  async function update(patch: Parameters<typeof AdminService.updateUser>[1], ok: string) {
    if (!userId) return;
    setBusy(true);
    try {
      const { data: u } = await AdminService.updateUser(userId, patch);
      onChange(u);
      toast(ok, "success");
      setSuspending(false);
      setSigningOut(false);
      setReason("");
      await reload();
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setBusy(false);
    }
  }

  const d = data;
  const u = d?.user;
  return (
    <SlideOver open={!!userId} onClose={onClose} side="right" title="Account details" wide>
      {loading || (!d && !error) ? (
        <div className="space-y-4 p-6">
          <Skeleton className="h-16 w-full rounded-card" />
          <Skeleton className="h-40 w-full rounded-card" />
        </div>
      ) : error || !d || !u ? (
        <div className="p-6">
          <ErrorState message={error} onRetry={reload} />
        </div>
      ) : (
        <div className="space-y-6 p-5 pt-6 sm:p-6">
          <div className="flex items-start gap-4 pr-10">
            <Avatar name={u.displayName} src={u.avatarUrl} size={56} />
            <div className="min-w-0">
              <h2 className="truncate text-lg font-semibold">{u.displayName}</h2>
              <p className="truncate font-mono text-xs text-ink-muted">
                @{u.handle} · {u.email}
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <UserBadges u={u} />
              </div>
            </div>
          </div>

          {u.suspended && (
            <div className="rounded-control border border-danger/30 bg-danger/5 p-3 text-sm">
              <p className="font-semibold text-danger">Suspended</p>
              <p className="mt-0.5 text-ink-muted">{u.suspendedReason || "No reason given."}</p>
            </div>
          )}

          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
            <dt className="text-ink-muted">Joined</dt>
            <dd>{formatDateLong(u.createdAt)}</dd>
            <dt className="text-ink-muted">Based in</dt>
            <dd>{placeShort(u)}</dd>
            <dt className="text-ink-muted">Signs in with</dt>
            <dd>{[d.hasPassword && "Password", d.googleLinked && "Google"].filter(Boolean).join(" + ") || "None"}</dd>
            <dt className="text-ink-muted">Email</dt>
            <dd>{u.emailVerified ? "Verified" : "Not verified"}</dd>
          </dl>

          <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
            <Stat label="Owns" value={d.stats.communitiesOwned} />
            <Stat label="Member of" value={d.stats.memberships} />
            <Stat label="Hosted" value={d.stats.eventsHosted} />
            <Stat label="Reported" value={d.stats.reportsAgainst} />
            <Stat label="Reports filed" value={d.stats.reportsFiled} />
          </div>

          <section>
            <h3 className="eyebrow mb-2">Actions</h3>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" href={profileHref(u.handle)}>
                <Icon name="user" size={14} /> View profile
              </Button>
              <label className="inline-flex items-center gap-2 text-[13px]">
                <span className="text-ink-muted">Gender</span>
                <select
                  value={u.gender}
                  disabled={busy}
                  onChange={async (e) => {
                    const gender = e.target.value as typeof u.gender;
                    if (await confirm({ title: `Change @${u.handle}'s gender?`, body: "People can't change it themselves once it's set, and this is logged.", confirmLabel: "Change it", danger: false })) void update({ gender }, "Gender corrected");
                  }}
                  className="h-9 rounded-control border border-line bg-raised px-2"
                >
                  <option value="unspecified">Not set</option>
                  <option value="woman">Woman</option>
                  <option value="man">Man</option>
                </select>
              </label>
              <Button size="sm" onClick={() => setSigningOut(true)} disabled={busy}>
                <Icon name="logout" size={14} /> Sign out everywhere
              </Button>
              {u.suspended ? (
                <Button size="sm" variant="primary" onClick={() => update({ suspended: false }, `@${u.handle} can use Klique again`)} loading={busy}>
                  <Icon name="check" size={14} /> Restore account
                </Button>
              ) : (
                !u.isAdmin && (
                  <Button size="sm" variant="danger" onClick={() => setSuspending(true)} disabled={busy}>
                    <Icon name="ban" size={14} /> Suspend
                  </Button>
                )
              )}
            </div>
          </section>

          {/* suspended (Dec 2026): everything they run, to hand over or act on */}
          {d.runs ? <WhatTheyRun runs={d.runs} onChanged={() => void reload()} /> : null}

          {(d.communities.length > 0 || d.events.length > 0) && (
            <section className={`grid gap-4 ${d.communities.length && d.events.length ? "sm:grid-cols-2" : ""}`}>
              {d.communities.length > 0 && (
                <div>
                  <h3 className="eyebrow mb-2">Communities they own</h3>
                  <ul className="space-y-1 text-sm">
                    {d.communities.map((c) => (
                      <li key={c.slug} className="flex justify-between gap-2">
                        <Link href={`/communities/${c.slug}`} className="truncate hover:underline">
                          {c.name}
                        </Link>
                        <span className="shrink-0 font-mono text-xs text-ink-muted">{c.memberCount}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {d.events.length > 0 && (
                <div>
                  <h3 className="eyebrow mb-2">Recent events</h3>
                  <ul className="space-y-1 text-sm">
                    {d.events.map((e) => (
                      <li key={e.id} className="flex justify-between gap-2">
                        <Link href={`/events/${e.id}`} className={`truncate hover:underline ${e.cancelled ? "text-ink-muted line-through" : ""}`}>
                          {e.title}
                        </Link>
                        <span className="shrink-0 font-mono text-xs text-ink-muted">{new Date(e.startsAt).toLocaleDateString(undefined, { day: "numeric", month: "short" })}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          )}

          {d.plan && <PlanBlock userId={u.id} plan={d.plan} onChange={() => void reload()} />}
          <HypeBlock userId={u.id} hype={d.hype} onChange={() => void reload()} />
          <PointsBlock handle={u.handle} points={d.points ?? 0} onChange={() => void reload()} />
          <SpendsBlock userId={u.id} onChange={() => void reload()} />

          <ExtraLimits u={u} onChange={() => void reload()} />

          <section>
            <h3 className="eyebrow mb-2">Admin history</h3>
            {d.history.length ? (
              <ul className="divide-y divide-line rounded-control border border-line">
                {d.history.map((e) => (
                  <AuditRow key={e.id} e={e} />
                ))}
              </ul>
            ) : (
              <p className="text-sm text-ink-muted">No admin actions on this account yet.</p>
            )}
          </section>

          <Modal open={suspending} onClose={() => setSuspending(false)} title={`Suspend @${u.handle}?`} description="They're signed out everywhere and can't sign in until you restore them." size="sm">
            <div className="space-y-4">
              <TextArea label="Reason (they won't see it)" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} rows={3} />
              <div className="flex justify-end gap-2">
                <Button variant="ghost" onClick={() => setSuspending(false)}>
                  Cancel
                </Button>
                <Button variant="danger" loading={busy} onClick={() => update({ suspended: true, reason: reason.trim() }, `@${u.handle} is suspended`)}>
                  Suspend
                </Button>
              </div>
            </div>
          </Modal>
          <ConfirmDialog
            open={signingOut}
            title={`Sign @${u.handle} out everywhere?`}
            description="Every phone and browser they're signed in on is signed out. They can sign straight back in, so use this for lost devices, not punishment."
            confirm="Sign out everywhere"
            withNote={false}
            onCancel={() => setSigningOut(false)}
            onConfirm={() => update({ signOut: true }, `@${u.handle} was signed out everywhere`)}
          />
        </div>
      )}
    </SlideOver>
  );
}

const nairaOf = (n: number) => `₦${n.toLocaleString("en-NG")}`;

/** A suspended person's communities (money waiting, shop, admins), upcoming events and kliques, with Hand over. */
function WhatTheyRun({ runs, onChanged }: { runs: NonNullable<AdminUserDetailDTO["runs"]>; onChanged: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const handOver = async (slug: string, name: string, suggested?: string) => {
    const handle = window.prompt(`Hand ${name} over to which member? Their handle:`, suggested ?? "")?.trim();
    if (!handle) return;
    setBusy(slug);
    try {
      const r = await AdminService.handOverCommunity(slug, handle);
      toast(`${name} now belongs to @${r.data.owner}`, "success");
      onChanged();
    } catch (e) {
      toast(errorMessage(e), "error");
    }
    setBusy(null);
  };
  if (!runs.communities.length && !runs.upcomingEvents.length && !runs.kliques.length) return null;
  return (
    <section className="rounded-control border border-danger/40 bg-danger/5 p-3">
      <h3 className="eyebrow mb-2">What they run (suspended)</h3>
      {runs.communities.length ? (
        <ul className="space-y-2 text-sm">
          {runs.communities.map((c) => (
            <li key={c.slug} className="flex flex-wrap items-center justify-between gap-2">
              <span className="min-w-0">
                <Link href={`/communities/${c.slug}`} className="font-semibold hover:underline">{c.name}</Link>
                <span className="block text-[12px] text-ink-muted">
                  {c.memberCount} members{c.shopOpen ? " · shop open" : ""}{c.available ? ` · ${nairaOf(c.available)} waiting` : ""}{c.requested ? ` · ${nairaOf(c.requested)} payout asked for (decide it in Payouts)` : ""}
                  {c.admins.length ? ` · admins: ${c.admins.map((a) => `@${a.handle}`).join(", ")}` : " · no admins"}
                </span>
              </span>
              <Button size="sm" loading={busy === c.slug} onClick={() => void handOver(c.slug, c.name, c.admins[0]?.handle)}>Hand over</Button>
            </li>
          ))}
        </ul>
      ) : null}
      {runs.upcomingEvents.length ? <p className="mt-2 text-[13px] text-ink-muted">Upcoming events they host: {runs.upcomingEvents.map((e) => e.title).join(", ")}</p> : null}
      {runs.kliques.length ? <p className="mt-1 text-[13px] text-ink-muted">Kliques they host: {runs.kliques.map((k) => `${k.title} (${k.memberCount})`).join(", ")}</p> : null}
    </section>
  );
}
