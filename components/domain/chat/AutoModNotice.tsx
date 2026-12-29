"use client";

import { useEffect, useState } from "react";
import { isApiError } from "@/app/ApiCore";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { formatTime } from "@/lib/format";
import { emitAppEvent } from "@/lib/appEvents";

/** Why the community's auto-filter stopped something you wrote, as the server says it (never the word or the site). */
export interface AutoModInfo {
  rule: string;
  ruleName: string;
  reason: string;
  had: string;
  /** "10 minutes", when it came with a timeout */
  timeoutFor?: string;
  timeoutUntil?: string;
  /** already timed out (they tried to write anyway): by a moderator, or earlier by the auto-filter */
  already?: "staff" | "automod";
}

/** The auto-filter's reason in an error from the server, or null (an older server: just its message). */
export function autoModOf(e: unknown): AutoModInfo | null {
  if (!isApiError(e)) return null;
  const x = e.errors ?? {};
  // timed out already (a moderator did it, or the auto-filter earlier): the timed-out pop-up, with their reason
  if (e.code === "timed_out" && x.timeoutUntil) return { rule: "", ruleName: x.by === "automod" ? "Auto-filter" : "Timed out by staff", reason: x.reason ?? "", had: "", timeoutUntil: x.timeoutUntil, already: x.by === "automod" ? "automod" : "staff" };
  if (e.code !== "automod") return null;
  return { rule: x.rule ?? "", ruleName: x.ruleName ?? "Auto-filter", reason: x.reason ?? e.message, had: x.had ?? "something this community doesn't allow", timeoutFor: x.timeoutFor, timeoutUntil: x.timeoutUntil };
}

type Shown = { info: AutoModInfo; text?: string; onEdit?: () => void };
let show: ((s: Shown) => void) | null = null;
const timedOut = new Set<(until: string | null) => void>();
/** the timeout was lifted early (or ended): unlock the box everywhere it's open */
export function clearAutoModTimeout() {
  for (const l of timedOut) l(null);
}

/**
 * The pop-up when the community's auto-filter stops your message (Dec 2026): "Message not sent" with the rule in plain
 * words, your words struck through, Edit message and OK; or, with a timeout, "You're timed out for …", the rule and when
 * you can chat again. Any chat box that's open locks itself until then.
 */
export function showAutoMod(info: AutoModInfo, opts: { text?: string; onEdit?: () => void } = {}) {
  if (info.timeoutUntil) for (const l of timedOut) l(info.timeoutUntil);
  show?.({ info, ...opts });
}

/** A chat box hears about a timeout the auto-filter just gave, so it locks at once (no reload). */
export function useAutoModTimeout() {
  const [until, setUntil] = useState<string | null>(null);
  useEffect(() => {
    const l = (u: string | null) => setUntil(u);
    timedOut.add(l);
    return () => void timedOut.delete(l);
  }, []);
  return until;
}

export function AutoModHost() {
  const [s, setS] = useState<Shown | null>(null);
  useEffect(() => {
    show = setS;
    return () => void (show = null);
  }, []);
  if (!s) return null;
  const close = () => setS(null);
  const { info } = s;
  if (info.timeoutUntil)
    return (
      <Modal
        open
        onClose={close}
        title={info.timeoutFor ? `You're timed out for ${info.timeoutFor}` : "You're timed out"}
        description={info.already === "staff" ? "A moderator timed you out here, so your message wasn't sent. You can still read." : info.already === "automod" ? "The community's auto-filter timed you out earlier, so your message wasn't sent. You can still read." : `Your message had ${info.had}, so it wasn't sent.`}
        size="sm"
        icon={{ name: "clock", danger: true }}
      >
        <div className="space-y-2">
          <p className="flex justify-between gap-3 rounded-[12px] bg-raised px-3 py-2.5 text-[14px]"><span className="shrink-0 text-ink-muted">{info.already ? "By" : "Rule"}</span><span className="text-right font-semibold">{info.ruleName}</span></p>
          {info.already && info.reason && <p className="flex justify-between gap-3 rounded-[12px] bg-raised px-3 py-2.5 text-[14px]"><span className="shrink-0 text-ink-muted">Reason</span><span className="text-right font-semibold break-words">{info.reason}</span></p>}
          <p className="flex justify-between rounded-[12px] bg-raised px-3 py-2.5 text-[14px]"><span className="text-ink-muted">You can chat again</span><span className="font-semibold text-danger">{formatTime(info.timeoutUntil)}</span></p>
          <Button variant="primary" className="mt-2 w-full" autoFocus onClick={close}>OK</Button>
          {/* the community's welcome screen, with its rules */}
          <Button variant="ghost" className="w-full" onClick={() => { close(); emitAppEvent("welcome"); }}>See community rules</Button>
        </div>
      </Modal>
    );
  return (
    <Modal open onClose={close} title="Message not sent" description={info.reason} size="sm" icon={{ name: "shield" }}>
      <div className="space-y-2">
        {s.text && <p className="line-clamp-4 rounded-[12px] bg-raised px-3 py-2.5 text-[14px] break-words text-ink-muted line-through">{s.text}</p>}
        {s.onEdit && (
          <Button variant="primary" className="mt-2 w-full" autoFocus onClick={() => { s.onEdit?.(); close(); }}>Edit message</Button>
        )}
        <Button className="w-full" autoFocus={!s.onEdit} onClick={close}>OK</Button>
      </div>
    </Modal>
  );
}

/** For a form's error: the auto-filter's pop-up when it was that (true), else nothing (false: show the error as usual). */
export function autoModPopup(e: unknown, text?: string): boolean {
  const info = autoModOf(e);
  if (!info) return false;
  showAutoMod(info, { text });
  return true;
}
