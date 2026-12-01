"use client";

import { useState } from "react";
import { errorMessage } from "@/app/ApiCore";
import { AdminService } from "@/app/services/AdminService";
import { useToast } from "@/components/providers/ToastProvider";
import { Button } from "@/components/ui/Button";
import { REELS_MIN_VIDEOS } from "@/lib/constants";
import { GIFT_EARNINGS_ENABLED } from "@/lib/gifts";
import { AdminHeader, Badge, Panel } from "@/components/domain/admin/AdminParts";
import { AdminGate } from "@/components/domain/admin/AdminShell";
import { Icon } from "@/components/ui/Icon";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/States";
import { cx } from "@/components/ui/cx";
import { SwitchButton } from "@/components/ui/Field";
import type { PayProvider } from "@/lib/types";
import { useApi } from "@/lib/hooks/useApi";

/**
 * Paying on the website: which payment companies are on (one, several or none) and donations. None on: people buy in
 * the phone app (Google Play and Apple). A company that isn't connected yet can't be switched on.
 */
function PaymentsSwitch() {
  const toast = useToast();
  const { data, setData } = useApi(() => AdminService.payments(), []);
  const [busy, setBusy] = useState<string | null>(null);
  async function flip(id: PayProvider | "donations" | "earnings", on: boolean, label: string) {
    setBusy(id);
    try {
      setData((await AdminService.setPayments({ [id]: on })).data);
      toast(`${label} ${on ? "on" : "off"}`, "success");
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setBusy(null);
    }
  }
  const live = data?.live ?? [];
  return (
    <div className="mb-6">
      <Panel title="Payments on the website" action={data ? <Badge tone={live.length ? "good" : "bad"}>{live.length ? "On" : "Off"}</Badge> : undefined}>
        <p className="px-4 pt-3.5 text-sm text-ink-muted">
          {live.length
            ? `People can pay on the website with ${live.map((p) => data!.providers.find((x) => x.id === p)?.label).join(" and ")}.${live.length > 1 ? " They choose which at checkout." : ""}`
            : "Off: people buy Lite, Pro and Hype in the phone app (Google Play and Apple). Payments already made are still confirmed."}
        </p>
        <ul className="divide-y divide-line">
          {(data?.providers ?? []).map((p) => {
            const active = live.includes(p.id);
            const hookMissing = p.connected && p.missing.length > 0;
            return (
            <li key={p.id} className="flex items-center justify-between gap-4 px-4 py-3">
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                  {p.label}
                  {active && <Badge tone="good">{live[0] === p.id && live.length > 1 ? "Active · first choice" : "Active"}</Badge>}
                  {p.on && !p.connected && <Badge tone="bad">On, but not connected</Badge>}
                  {p.connected && p.test && <Badge tone="neutral">Test keys</Badge>}
                </p>
                <p className="text-xs text-ink-muted">
                  {!p.connected
                    ? `Not connected: set ${p.missing.filter((k) => k !== "FLUTTERWAVE_WEBHOOK_HASH").join(", ")} in Vercel, then redeploy`
                    : hookMissing
                      ? `Connected (from Vercel). Set ${p.missing.join(", ")} too, so payments still confirm when someone closes the tab`
                      : p.on
                        ? "Connected (from Vercel)"
                        : "Connected (from Vercel). Off: not offered at checkout"}
                </p>
              </div>
              <SwitchButton on={p.on} disabled={!p.connected && !p.on} busy={busy === p.id} onChange={(v) => void flip(p.id, v, p.label)} label={`Take payments with ${p.label}`} />
            </li>
            );
          })}
          {data && (
            <li className="flex items-center justify-between gap-4 px-4 py-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold">Causes</p>
                <p className="text-xs text-ink-muted">People give Hype to a community&apos;s causes, and its owner gets their share paid to their bank. Off: causes still take Hype and show what they raised, but owners can&apos;t ask for payouts. What was raised is kept.</p>
              </div>
              <SwitchButton on={data.donations} busy={busy === "donations"} onChange={(v) => void flip("donations", v, "Causes")} label="Causes" />
            </li>
          )}
          {/* award earnings are off for now (lib/gifts GIFT_EARNINGS_ENABLED), so their switch is hidden */}
          {data && GIFT_EARNINGS_ENABLED && (
            <li className="flex items-center justify-between gap-4 px-4 py-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold">Award earnings</p>
                <p className="text-xs text-ink-muted">People who qualify earn a share of the awards they receive (on posts, board posts, comments and live streams), paid to their bank, or in USDT outside Nigeria. Off: awards still send and show, but nobody earns from them and payouts can&apos;t be asked for. What was earned is kept.</p>
              </div>
              <SwitchButton on={data.earnings} busy={busy === "earnings"} onChange={(v) => void flip("earnings", v, "Award earnings")} label="Award earnings" />
            </li>
          )}
        </ul>
      </Panel>
    </div>
  );
}

/** Reels stay off until you turn them on: tapping a post just opens it. */
function ReelsSwitch() {
  const toast = useToast();
  const { data, setData } = useApi(() => AdminService.reels(), []);
  const [busy, setBusy] = useState(false);
  async function flip() {
    if (!data) return;
    setBusy(true);
    try {
      setData((await AdminService.setReels(!data.on)).data);
      toast(data.on ? "Reels are off" : "Reels are on", "success");
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="mb-6">
      <Panel title="Reels" action={data ? <Badge tone={data.on ? "good" : "bad"}>{data.on ? "On" : "Off"}</Badge> : undefined}>
        <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-3.5">
          <p className="min-w-0 flex-1 text-sm text-ink-muted">
            {data?.on
              ? `Tapping a picture or video opens reels for anyone who can see at least ${REELS_MIN_VIDEOS} recent videos. Everyone else just gets the post.`
              : "Tapping a picture or video just opens the post. Turn this on when there's enough to swipe through."}
            {data ? ` ${data.recentVideos.toLocaleString("en-US")} ${data.recentVideos === 1 ? "video" : "videos"} posted in the last 30 days. After turning them on, it can take about 10 minutes to reach everyone, or as soon as the app is reopened.` : ""}
          </p>
          <Button variant={data?.on ? "secondary" : "primary"} onClick={() => void flip()} disabled={!data} loading={busy}>
            {data?.on ? "Turn reels off" : "Turn reels on"}
          </Button>
        </div>
      </Panel>
    </div>
  );
}

function AdminSystemPageContent() {
  const { data: s, loading, error, reload } = useApi(() => AdminService.system(), []);
  const needed = s ? s.checks.filter((c) => !c.ok && !c.optional).length : 0;

  return (
    <>
      <AdminHeader title="System">What&apos;s switched on for this deployment. Settings live in your environment variables (Vercel → Settings → Environment Variables); change them there and redeploy.</AdminHeader>
      <PaymentsSwitch />
      <ReelsSwitch />
      {loading ? (
        <Skeleton className="h-80 w-full rounded-card" />
      ) : error || !s ? (
        <ErrorState message={error} onRetry={reload} />
      ) : (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
          <Panel title="Services" action={needed ? <Badge tone="bad">{needed} need setting up</Badge> : <Badge tone="good">All required services on</Badge>}>
            <ul className="divide-y divide-line">
              {s.checks.map((c) => (
                <li key={c.id} className="flex gap-3 px-4 py-3.5">
                  <span className={cx("mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full", c.ok ? "bg-success/15 text-success" : c.optional ? "bg-raised text-ink-muted" : "bg-danger/15 text-danger")}>
                    <Icon name={c.ok ? "check" : c.optional ? "info" : "x"} size={13} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                      {c.label}
                      {c.ok ? <Badge tone="good">On</Badge> : c.optional ? <Badge>Optional · off</Badge> : <Badge tone="bad">Off</Badge>}
                    </p>
                    <p className="mt-0.5 text-[13px] text-ink-muted">{c.detail}</p>
                  </div>
                </li>
              ))}
            </ul>
          </Panel>
          <div className="space-y-6">
            <Panel title="Site admins">
              <ul className="divide-y divide-line">
                {s.admins.map((a) => (
                  <li key={a} className="flex items-center gap-2 px-4 py-2.5 font-mono text-[13px]">
                    <Icon name="shield" size={13} className="text-ink-muted" /> {a}
                  </li>
                ))}
              </ul>
              <p className="border-t border-line px-4 py-3 text-xs text-ink-muted">Set by ADMIN_EMAILS (comma-separated). Admins can&apos;t be suspended from the console.</p>
            </Panel>
            <Panel title="Settings">
              <dl className="divide-y divide-line text-sm">
                {[
                  ["Environment", s.environment],
                  ["App address", s.appUrl],
                ].map(([k, v]) => (
                  <div key={k} className="flex flex-wrap justify-between gap-x-4 gap-y-0.5 px-4 py-2.5">
                    <dt className="text-ink-muted">{k}</dt>
                    <dd className="font-mono text-[13px] break-all">{v}</dd>
                  </div>
                ))}
              </dl>
            </Panel>
          </div>
        </div>
      )}
    </>
  );
}

export default function AdminSystemPage() {
  return (
    <AdminGate>
      <AdminSystemPageContent />
    </AdminGate>
  );
}
