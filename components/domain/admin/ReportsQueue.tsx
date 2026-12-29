"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type MutableRefObject } from "react";
import { errorMessage } from "@/app/ApiCore";
import { AdminService } from "@/app/services/AdminService";
import { useToast } from "@/components/providers/ToastProvider";
import { profileHref } from "@/components/providers/ProfileCardProvider";
import { Segmented } from "./AdminParts";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { TextArea } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { Skeleton } from "@/components/ui/Skeleton";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { REPORT_REASONS } from "@/lib/constants";
import { isChatVoice } from "@/lib/media-size";
import { VoiceNotePlayer } from "@/components/domain/chat/VoiceNote";
import { relativeStamp } from "@/lib/format";
import { usePaged } from "@/lib/hooks/useApi";
import type { ReportAction, ReportDTO, ReportStatus } from "@/lib/types";

const STATUSES: { id: ReportStatus; label: string }[] = [
  { id: "open", label: "Open" },
  { id: "reviewing", label: "Reviewing" },
  { id: "actioned", label: "Actioned" },
  { id: "dismissed", label: "Dismissed" },
];
const KIND: Record<ReportDTO["targetType"], string> = {
  shopPurchase: "Purchase complaint", causeGift: "Contribution complaint", topic: "Board post", feedComment: "Post comment", crewMessage: "Klique message", shopOrder: "Order complaint", shopItem: "Shop product",
  shopReview: "Shop review",
  live: "Live stream",
  user: "Person",
  post: "Group update",
  feedPost: "Post",
  event: "Event",
  community: "Community",
  subcommunity: "Group",
  channelMessage: "Channel message",
  message: "Direct message",
  ad: "Ad",
  klique: "Klique",
};
/** complaints (a shop purchase, a gift to a cause) have their own reasons */
const COMPLAINT_REASON: Record<string, string> = { not_received: "Paid and got nothing", broken: "File or link doesn't work", not_as_described: "Not what was described", mistake: "Contributed by mistake or the wrong amount", not_me: "Didn't make this contribution", misleading: "The cause isn't what it said", other: "Something else" };
const reasonLabel = (id: string) => REPORT_REASONS.find((r) => r.id === id)?.label ?? COMPLAINT_REASON[id] ?? id;

/** what the keys do on the report you're on (set by that card, used by the list's key handler) */
type Keys = { dismiss: () => void; remove: (() => void) | null; suspend: (() => void) | null; reviewing: (() => void) | null; open: (() => void) | null; busy: boolean };

function ReportCard({ r, onDone, active, keys, onPick }: { r: ReportDTO; onDone: (id: string) => void; /** the one the keys work on */ active?: boolean; keys?: MutableRefObject<Keys | null>; onPick?: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState<ReportAction | null>(null);
  const [suspendWith, setSuspendWith] = useState<"suspend" | "remove-and-suspend" | null>(null);
  const [note, setNote] = useState("");
  const closed = r.status === "actioned" || r.status === "dismissed";
  const author = r.target.author;

  async function act(action: ReportAction, why = "") {
    setBusy(action);
    try {
      const res = await AdminService.actOnReport(r.id, action, why);
      toast(res.data.status === "dismissed" ? "Report dismissed" : res.data.status === "reviewing" ? "Marked as reviewing" : "Done. Related reports are closed too.", "success");
      setSuspendWith(null);
      onDone(r.id);
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setBusy(null);
    }
  }

  // the keys work on this one while it's the one you're on (a decision only moves on once it has saved: onDone)
  const removable = r.target.removable && !r.target.gone;
  useEffect(() => {
    if (!active || !keys || closed) return;
    keys.current = {
      busy: !!busy || !!suspendWith,
      dismiss: () => void act("dismiss"),
      remove: removable ? () => void act("remove") : null,
      suspend: author ? () => setSuspendWith(removable ? "remove-and-suspend" : "suspend") : null,
      reviewing: r.status === "open" ? () => void act("reviewing") : null,
      open: r.target.href ? () => window.open(r.target.href!, "_blank", "noopener") : null,
    };
    return () => {
      keys.current = null;
    };
  });

  return (
    <article id={`report-${r.id}`} onClick={onPick} className={`rounded-card border bg-surface p-4 sm:p-5 ${active ? "border-ink ring-1 ring-ink" : "border-line"}`}>
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="eyebrow">
            {r.priority === 2 && <span className="mr-1.5 rounded-full bg-danger px-1.5 py-0.5 text-[12px] font-bold text-white uppercase">Urgent · hidden</span>}
            {r.priority === 1 && <span className="mr-1.5 rounded-full border border-danger px-1.5 py-0.5 text-[12px] font-bold text-danger">18+</span>}
            {KIND[r.targetType]} · {reasonLabel(r.reason)}
            {r.openCount > 1 && <span className="ml-2 text-danger">{r.openCount} open reports</span>}
          </p>
          <h3 className="mt-1 text-[15px] font-semibold break-words">{r.target.title}</h3>
        </div>
        <span className="font-mono text-[12px] text-ink-muted">{relativeStamp(r.createdAt)}</span>
      </header>

      {(r.target.body || r.target.images.length > 0) && (
        <div className="mt-3 rounded-control border border-line bg-raised p-3">
          {r.target.body && <p className="line-clamp-6 text-sm whitespace-pre-wrap break-words">{r.target.body}</p>}
          {/* a voice note: played right here */}
          {r.target.images.length === 1 && isChatVoice(r.target.images[0]) ? (
            <VoiceNotePlayer url={r.target.images[0]} />
          ) : r.target.images.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-2">
              {r.target.images.slice(0, 4).map((src) => (
                <a key={src} href={src} target="_blank" rel="noreferrer" className="block size-20 overflow-hidden rounded-control border border-line">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img loading="lazy" src={src} alt="" className="size-full object-cover" />
                </a>
              ))}
            </div>
          )}
        </div>
      )}
      {r.target.gone && <p className="mt-3 text-sm text-ink-muted">This has already been deleted.</p>}

      <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
        <div className="flex min-w-0 items-center gap-2">
          <dt className="text-ink-muted">By</dt>
          <dd className="flex min-w-0 items-center gap-1.5">
            {author ? (
              <>
                <Avatar name={author.displayName} src={author.avatarUrl} size={22} />
                <Link href={profileHref(author.handle)} className="truncate hover:underline">
                  @{author.handle}
                </Link>
              </>
            ) : (
              <span className="text-ink-muted">Unknown</span>
            )}
          </dd>
        </div>
        <div className="flex min-w-0 items-center gap-2">
          <dt className="text-ink-muted">Reported by</dt>
          <dd className="truncate">{r.reporter ? `@${r.reporter.handle}` : "Deleted user"}</dd>
        </div>
      </dl>
      {r.details && <p className="mt-2 text-sm text-ink-muted">&ldquo;{r.details}&rdquo;</p>}

      {!closed && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {/* one plain question (Dec 2026 redesign); deciding closes every report about the same thing */}
          <span className="w-full text-sm font-semibold">What should happen?</span>
          {r.target.href && (
            <Button size="sm" variant="ghost" href={r.target.href}>
              <Icon name="link" size={14} /> Open
            </Button>
          )}
          <Button size="sm" onClick={() => act("dismiss")} loading={busy === "dismiss"} disabled={!!busy}>
            <Icon name="x" size={14} /> Dismiss
          </Button>
          {r.status === "open" && (
            <Button size="sm" variant="ghost" onClick={() => act("reviewing")} loading={busy === "reviewing"} disabled={!!busy}>
              Mark reviewing
            </Button>
          )}
          {/* shop (Dec 2026): give a purchase's Hype back; ask the owner to take the product down (hidden at once) */}
          {r.target.refundable && (
            <Button size="sm" variant="primary" onClick={() => { const why = window.prompt(r.targetType === "causeGift" ? "Refund the contribution. A line for the contributor (they see it):" : "Refund the Hype. A line for the buyer and the shop's owner (optional):") ?? null; if (why !== null) void act("refund", why.trim()); }} loading={busy === "refund"} disabled={!!busy}>
              <Icon name="coin" size={14} /> Refund Hype
            </Button>
          )}
          {(r.targetType === "shopItem" || r.targetType === "shopPurchase") && !r.target.gone && (
            <Button size="sm" variant="ghost" onClick={() => { const why = window.prompt("Why should it come down? The owner sees this:") ?? ""; if (why.trim()) void act("takedown", why.trim()); }} loading={busy === "takedown"} disabled={!!busy}>
              <Icon name="eye" size={14} /> Ask the owner to take it down
            </Button>
          )}
          {r.target.removable && !r.target.gone && (
            <Button size="sm" variant="danger" onClick={() => act("remove")} loading={busy === "remove"} disabled={!!busy}>
              <Icon name="trash" size={14} /> {r.targetType === "ad" ? "Pause ad" : "Delete content"}
            </Button>
          )}
          {author && (
            <Button size="sm" variant="danger" onClick={() => setSuspendWith(r.target.removable && !r.target.gone ? "remove-and-suspend" : "suspend")} disabled={!!busy}>
              <Icon name="ban" size={14} /> Suspend @{author.handle}
            </Button>
          )}
        </div>
      )}

      <Modal open={!!suspendWith} onClose={() => setSuspendWith(null)} title={`Suspend @${author?.handle ?? ""}?`} description="They're signed out everywhere and can't sign in or use Klique until you restore them from the Hosts tab." size="sm">
        <div className="space-y-4">
          <TextArea label="Reason (they won't see it)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder={`Reported for ${reasonLabel(r.reason).toLowerCase()}`} />
          {r.target.removable && !r.target.gone && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={suspendWith === "remove-and-suspend"} onChange={(e) => setSuspendWith(e.target.checked ? "remove-and-suspend" : "suspend")} className="accent-[var(--accent-text)]" />
              Also delete the reported content
            </label>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setSuspendWith(null)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={() => suspendWith && act(suspendWith, note.trim())} loading={busy === suspendWith}>
              Suspend
            </Button>
          </div>
        </div>
      </Modal>
    </article>
  );
}

/** never while typing in a box, or with a pop-up open, or with Ctrl, Cmd or Alt held */
const typing = (e: KeyboardEvent) => {
  const el = e.target as HTMLElement | null;
  return e.ctrlKey || e.metaKey || e.altKey || !!el?.closest("input, textarea, select, [contenteditable=true], [role=dialog], dialog[open]") || !!document.querySelector("dialog[open]");
};

function List({ status, onChanged }: { status: ReportStatus; onChanged: () => void }) {
  const { items, loading, loadingMore, error, hasMore, loadMore, reload, setItems } = usePaged<ReportDTO>((page) => AdminService.reports(status, page), [status]);
  // the report the keys work on (Dec 2026): J/K or ↓/↑ to move; D dismiss, R remove, S suspend, V reviewing, O open.
  // A decision that saved takes it out of the list, so the next one is now the one you're on; one that failed stays
  const [cur, setCur] = useState(0);
  const keys = useRef<Keys | null>(null);
  const at = Math.min(cur, Math.max(0, items.length - 1));
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (typing(e) || !items.length) return;
      const k = e.key.toLowerCase();
      const move = (to: number) => {
        e.preventDefault();
        const n = Math.max(0, Math.min(items.length - 1, to));
        setCur(n);
        document.getElementById(`report-${items[n].id}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
      };
      if (k === "j" || k === "arrowdown") return move(at + 1);
      if (k === "k" || k === "arrowup") return move(at - 1);
      const a = keys.current;
      if (!a || a.busy) return;
      const run = k === "d" ? a.dismiss : k === "r" ? a.remove : k === "s" ? a.suspend : k === "v" ? a.reviewing : k === "o" ? a.open : null;
      if (run) {
        e.preventDefault();
        run();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [items, at]);
  if (loading) return <Skeleton className="h-48 w-full rounded-card" />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (items.length === 0) {
    return (
      <EmptyState icon="flag" title={status === "open" ? "Nothing to review" : "Nothing here"} compact>
        {status === "open" ? "When someone reports a person, post, event or message it shows up here." : "Reports you handle end up here."}
      </EmptyState>
    );
  }
  return (
    <div className="space-y-4">
      {status === "open" || status === "reviewing" ? (
        <p className="hidden text-[13px] text-ink-muted md:block">
          Keys: <Kbd>J</Kbd>/<Kbd>K</Kbd> next and back · <Kbd>D</Kbd> dismiss · <Kbd>R</Kbd> remove it · <Kbd>S</Kbd> suspend the person · <Kbd>V</Kbd> mark reviewing · <Kbd>O</Kbd> open it. After a decision saves, the next one is ready.
        </p>
      ) : null}
      {items.map((r, i) => (
        <ReportCard
          key={r.id}
          r={r}
          active={i === at && (status === "open" || status === "reviewing")}
          keys={keys}
          onPick={() => setCur(i)}
          onDone={() => {
            onChanged();
            // acting closes every open report about the same thing
            void reload();
            setItems((list) => list.filter((x) => x.id !== r.id));
          }}
        />
      ))}
      {hasMore && (
        <div className="flex justify-center">
          <Button onClick={loadMore} loading={loadingMore}>
            Load more
          </Button>
        </div>
      )}
    </div>
  );
}

const Kbd = ({ children }: { children: string }) => <kbd className="rounded border border-line px-1 font-mono text-[11px]">{children}</kbd>;

export function ReportsQueue({ counts, onChanged }: { counts: Record<ReportStatus, number> | null; onChanged: () => void }) {
  const [status, setStatus] = useState<ReportStatus>("open");
  return (
    <div className="space-y-5">
      <Segmented label="Report status" value={status} onChange={setStatus} options={STATUSES.map((s) => ({ ...s, count: counts?.[s.id] ?? null }))} />
      <List key={status} status={status} onChanged={onChanged} />
    </div>
  );
}
