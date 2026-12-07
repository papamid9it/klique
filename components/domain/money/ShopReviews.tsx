"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { errorMessage } from "@/app/ApiCore";
import { CommunityService } from "@/app/services/CommunityService";
import { ReportDialog } from "@/components/domain/ReportDialog";
import { useAuth } from "@/components/providers/AuthProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { Avatar } from "@/components/ui/Avatar";
import { Modal } from "@/components/ui/Modal";
import { cx } from "@/components/ui/cx";
import { SHOP_REPLY_MAX, SHOP_REVIEW_MAX } from "@/lib/shop";
import type { ShopItemDTO, ShopReviewDTO, ShopReviewsDTO } from "@/lib/types";

/*
 * Product reviews on the website (Dec 2026), the same as the app's: the rating, the two newest, "Write a review", and
 * "See all N reviews" opening a pop-up (not a page) with the bars, filters (All, 5★…1★) and more loading as you scroll.
 * Who may write one is the server's call (unlocked it, or messaged the seller about it). The seller replies once and
 * can report a review to Klique; nobody but its writer can delete it.
 */

const when = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

export function Stars({ n, className }: { n: number; className?: string }) {
  return (
    <span role="img" aria-label={`${n} out of 5 stars`} className={cx("tracking-[1px]", className)}>
      {[1, 2, 3, 4, 5].map((i) => (
        <span key={i} className={i <= Math.round(n) ? "text-ink" : "text-line"}>★</span>
      ))}
    </span>
  );
}

/** "★ 4.8 (12)" for a card, or nothing before the first review. */
export function RatingLine({ r, className }: { r: ShopItemDTO["rating"]; className?: string }) {
  if (!r?.count) return null;
  return (
    <span className={cx("inline-flex items-center gap-1 text-[12px]", className)}>
      <span aria-hidden>★</span>
      <b>{r.avg.toFixed(1)}</b>
      <span className="text-ink-muted">({r.count})</span>
    </span>
  );
}

function Bars({ d }: { d: Pick<ShopReviewsDTO, "bars" | "count"> }) {
  return (
    <div className="flex-1 space-y-1">
      {[5, 4, 3, 2, 1].map((s) => {
        const n = d.bars[s - 1] ?? 0;
        return (
          <div key={s} className="flex items-center gap-2 text-[12px] text-ink-muted">
            <span className="w-2.5">{s}</span>
            <span className="h-[7px] flex-1 overflow-hidden rounded-full bg-raised"><span className="block h-full rounded-full bg-ink" style={{ width: `${d.count ? Math.round((n / d.count) * 100) : 0}%` }} /></span>
            <span className="w-6 text-right">{n}</span>
          </div>
        );
      })}
    </div>
  );
}

function Row({ r, slug, canReply, onChanged, onReport }: { r: ShopReviewDTO; slug: string; canReply: boolean; onChanged: (r: ShopReviewDTO) => void; onReport: (r: ShopReviewDTO) => void }) {
  const toast = useToast();
  const [replying, setReplying] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    try {
      const done = (await CommunityService.replyShopReview(slug, r.id, text.trim())).data;
      onChanged({ ...r, ...done });
      setReplying(false);
    } catch (e) {
      toast(errorMessage(e), "error");
    }
    setBusy(false);
  };
  return (
    <li className="space-y-1.5 border-b border-line py-3.5">
      <div className="flex items-center gap-2">
        {r.by ? <Avatar name={r.by.displayName} src={r.by.avatarUrl} size={28} /> : <span className="size-7 rounded-full bg-raised" />}
        <div className="min-w-0 flex-1">
          <p className="truncate text-[14px] font-bold">{r.mine ? "You" : (r.by?.displayName ?? "Someone")}</p>
          <p className="truncate text-[12px] text-ink-muted">{r.via === "unlocked" ? "Unlocked" : "Messaged the seller"} · {when(r.createdAt)}{r.editedAt ? " · edited" : ""}</p>
        </div>
        <Stars n={r.stars} className="text-[13px]" />
      </div>
      {r.body ? <p className="whitespace-pre-line text-[15px] leading-relaxed">{r.body}</p> : null}
      {r.reply ? (
        <div className="rounded-[14px] bg-raised p-2.5">
          <p className="text-[12px] font-extrabold">Seller replied</p>
          <p className="text-[14px] leading-relaxed">{r.reply}</p>
        </div>
      ) : null}
      {canReply ? (
        <div className="flex gap-4 text-[13px]">
          {!r.reply && !replying ? <button type="button" onClick={() => setReplying(true)} className="font-extrabold">Reply</button> : null}
          <button type="button" onClick={() => onReport(r)} className="font-semibold text-ink-muted">Report</button>
        </div>
      ) : null}
      {replying ? (
        <div className="space-y-2">
          <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={SHOP_REPLY_MAX} rows={3} placeholder="Your reply (once, shown to everyone)" className="w-full resize-none rounded-[14px] bg-raised p-3 text-[15px] outline-none" />
          <div className="flex gap-2">
            <button type="button" onClick={() => setReplying(false)} className="h-10 flex-1 rounded-full bg-raised text-[14px] font-bold">Cancel</button>
            <button type="button" disabled={busy || !text.trim()} onClick={() => void send()} className="h-10 flex-1 rounded-full bg-accent text-[14px] font-extrabold text-black disabled:opacity-50">Reply</button>
          </div>
        </div>
      ) : null}
    </li>
  );
}

function WriteReview({ slug, item, mine, onClose, onSaved }: { slug: string; item: ShopItemDTO; mine: ShopReviewDTO | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [stars, setStars] = useState(mine?.stars ?? 0);
  const [body, setBody] = useState(mine?.body ?? "");
  const [busy, setBusy] = useState(false);
  const words = ["Tap to rate", "Poor", "Not great", "Okay", "Good", "Excellent"];
  const save = async () => {
    setBusy(true);
    try {
      await CommunityService.reviewShopItem(slug, item.id, { stars, body: body.trim() });
      onSaved();
    } catch (e) {
      toast(errorMessage(e), "error");
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!window.confirm("Delete your review?")) return;
    try {
      await CommunityService.removeShopReview(slug, item.id);
      onSaved();
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  };
  return (
    <Modal open onClose={onClose} title={mine ? "Your review" : "Write a review"} description={item.name}>
      <div className="space-y-4">
        <p className="text-center text-[15px] font-extrabold">{words[stars]}</p>
        <div className="flex justify-center gap-1">
          {[1, 2, 3, 4, 5].map((i) => (
            <button key={i} type="button" aria-label={`${i} ${i === 1 ? "star" : "stars"}`} onClick={() => setStars(i)} className={cx("grid size-12 place-items-center text-[36px] leading-none", i <= stars ? "text-ink" : "text-line")}>★</button>
          ))}
        </div>
        <label className="block space-y-1.5">
          <span className="text-[13px] font-semibold text-ink-muted">Tell others about it</span>
          <textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={SHOP_REVIEW_MAX} rows={5} placeholder="What did you like? How was the seller?" className="w-full resize-none rounded-[16px] bg-raised p-3.5 text-[15px] outline-none" />
        </label>
        <p className="text-[12px] text-ink-muted">Shown with your name. One review per product; you can change it later.</p>
        <button type="button" disabled={!stars || busy} onClick={() => void save()} className="h-12 w-full rounded-full bg-accent text-[15px] font-extrabold text-black disabled:opacity-50">{mine ? "Save review" : "Post review"}</button>
        {mine ? <button type="button" onClick={() => void remove()} className="h-10 w-full text-[14px] font-bold text-danger">Delete my review</button> : null}
      </div>
    </Modal>
  );
}

const FILTERS: { id: number | null; label: string }[] = [{ id: null, label: "All" }, { id: 5, label: "5★" }, { id: 4, label: "4★" }, { id: 3, label: "3★" }, { id: 2, label: "2★" }, { id: 1, label: "1★" }];

/** "See all": the pop-up. Its list loads more as you scroll to the bottom. */
function AllReviews({ slug, item, first, onClose, onWrite, onReport }: { slug: string; item: ShopItemDTO; first: ShopReviewsDTO; onClose: () => void; onWrite?: () => void; onReport: (r: ShopReviewDTO) => void }) {
  const [stars, setStars] = useState<number | null>(null);
  const [rows, setRows] = useState<ShopReviewDTO[]>(first.items);
  const [next, setNext] = useState<string | null>(first.next);
  const [loading, setLoading] = useState(false);
  const end = useRef<HTMLLIElement>(null);
  const load = useCallback(
    async (s: number | null, before?: string) => {
      setLoading(true);
      try {
        const d = (await CommunityService.shopReviews(slug, item.id, { ...(s ? { stars: s } : {}), ...(before ? { before } : {}) })).data;
        setRows((old) => (before ? [...old, ...d.items.filter((x) => !old.some((o) => o.id === x.id))] : d.items));
        setNext(d.next);
      } catch {
        // stays as it is
      }
      setLoading(false);
    },
    [slug, item.id],
  );
  // the bottom comes into view: the next page
  useEffect(() => {
    const el = end.current;
    if (!el || !next) return;
    const io = new IntersectionObserver((e) => {
      if (e[0]?.isIntersecting && !loading) void load(stars, next);
    });
    io.observe(el);
    return () => io.disconnect();
  }, [next, loading, stars, load]);
  return (
    <Modal open onClose={onClose} title={`${first.count} ${first.count === 1 ? "review" : "reviews"}`} size="lg">
      <div className="space-y-4">
        <div className="flex items-center gap-4">
          <div className="text-center">
            <p className="text-[40px] font-extrabold leading-none">{first.avg.toFixed(1)}</p>
            <Stars n={first.avg} className="text-[12px]" />
          </div>
          <Bars d={first} />
        </div>
        <div className="flex gap-2 overflow-x-auto pb-1">
          {FILTERS.map((f) => (
            <button key={f.label} type="button" aria-pressed={stars === f.id} onClick={() => (setStars(f.id), setRows([]), void load(f.id))} className={cx("h-9 shrink-0 rounded-full px-4 text-[14px] font-extrabold", stars === f.id ? "bg-ink text-canvas" : "bg-raised")}>{f.label}</button>
          ))}
        </div>
        {onWrite ? <button type="button" onClick={onWrite} className="h-10 w-full rounded-full bg-raised text-[14px] font-extrabold">{first.mine ? "Edit your review" : "Write a review"}</button> : null}
        <ul className="max-h-[60dvh] overflow-y-auto">
          {rows.map((r) => <Row key={r.id} r={r} slug={slug} canReply={first.canReply} onReport={onReport} onChanged={(x) => setRows((l) => l.map((o) => (o.id === x.id ? x : o)))} />)}
          {!rows.length && !loading ? <li className="py-8 text-center text-[14px] text-ink-muted">No reviews with this filter yet.</li> : null}
          <li ref={end} aria-hidden className="h-4" />
          {loading ? <li className="py-3 text-center text-[13px] text-ink-muted">Loading…</li> : null}
        </ul>
      </div>
    </Modal>
  );
}

/** On the product: the rating, the two newest reviews, "Write a review" and "See all N reviews". */
export function ProductReviews({ slug, item }: { slug: string; item: ShopItemDTO }) {
  const { user } = useAuth();
  const [d, setD] = useState<ShopReviewsDTO | null>(null);
  const [all, setAll] = useState(false);
  const [writing, setWriting] = useState(false);
  const [reporting, setReporting] = useState<ShopReviewDTO | null>(null);
  const load = useCallback(() => void CommunityService.shopReviews(slug, item.id).then((r) => setD(r.data), () => {}), [slug, item.id]);
  useEffect(load, [load]);
  if (!d) return null;
  const canWrite = !!user && d.canReview;
  const write = canWrite ? () => (setAll(false), setWriting(true)) : undefined;
  return (
    <section className="space-y-3 border-t border-line pt-4">
      <div className="flex items-center">
        <h3 className="flex-1 text-[17px] font-extrabold">Reviews</h3>
        {canWrite ? <button type="button" onClick={write} className="text-[14px] font-extrabold">{d.mine ? "Edit yours" : "Write one"}</button> : null}
      </div>
      {d.count ? (
        <>
          <div className="flex items-center gap-4">
            <div className="text-center">
              <p className="text-[36px] font-extrabold leading-none">{d.avg.toFixed(1)}</p>
              <Stars n={d.avg} className="text-[12px]" />
              <p className="text-[12px] text-ink-muted">{d.count} {d.count === 1 ? "review" : "reviews"}</p>
            </div>
            <Bars d={d} />
          </div>
          <ul>{d.items.slice(0, 2).map((r) => <Row key={r.id} r={r} slug={slug} canReply={d.canReply} onReport={setReporting} onChanged={load} />)}</ul>
          {d.count > 2 ? <button type="button" onClick={() => setAll(true)} className="h-11 w-full rounded-full border-[1.5px] border-ink text-[15px] font-extrabold hover:bg-raised">See all {d.count} reviews</button> : null}
        </>
      ) : (
        <p className="text-[14px] text-ink-muted">{canWrite ? "No reviews yet. Be the first." : `No reviews yet.${user && d.whyNot && !d.canReply ? ` ${d.whyNot}` : ""}`}</p>
      )}
      {all ? <AllReviews slug={slug} item={item} first={d} onClose={() => setAll(false)} onWrite={write} onReport={setReporting} /> : null}
      {writing ? <WriteReview slug={slug} item={item} mine={d.mine} onClose={() => setWriting(false)} onSaved={() => (setWriting(false), load())} /> : null}
      <ReportDialog open={!!reporting} onClose={() => setReporting(null)} targetType="shopReview" targetId={reporting?.id ?? ""} subject="this review" />
    </section>
  );
}
