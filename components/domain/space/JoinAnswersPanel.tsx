"use client";

import { useState } from "react";
import { cx } from "@/components/ui/cx";
import { SpaceService } from "@/app/services/SpaceService";
import { PersonRow } from "@/components/domain/PersonRow";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { RowSkeleton } from "@/components/ui/Skeleton";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { useDebounced, usePaged } from "@/lib/hooks/useApi";
import { relativeStamp } from "@/lib/format";
import type { JoinAnswersDTO } from "@/lib/types";
import { EntryAnswers } from "./EntryQuestions";

/**
 * Who can join → Answers (Dec 2026): what everyone answered to the entry questions, newest first, in one place
 * (before, you opened each member to read theirs). Owners and admins only. Search by name or by what they wrote.
 */
export function JoinAnswersPanel({ slug }: { slug: string }) {
  const [q, setQ] = useState("");
  const dq = useDebounced(q.trim(), 300);
  // one question's answers only (its id), or all of them
  const [question, setQuestion] = useState<string | null>(null);
  // the questions for the pills: they come with the list
  const [questions, setQuestions] = useState<{ id: string; prompt: string }[]>([]);
  const { items, loading, loadingMore, error, hasMore, loadMore, reload } = usePaged<JoinAnswersDTO>(
    (p) =>
      SpaceService.joinAnswers(slug, p, dq || undefined, question ?? undefined).then((r) => {
        setQuestions(r.data.questions);
        return r;
      }),
    [slug, dq, question],
    { keepPrevious: true, key: `join-answers:${slug}:${dq}:${question ?? ""}` },
  );

  const search = (
    <>
    <label className="relative mb-3 block">
      <span className="sr-only">Search answers</span>
      <Icon name="search" size={15} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-ink-muted" />
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or answer" className="h-10 w-full rounded-full border border-line bg-surface pr-3 pl-10 text-sm text-ink placeholder:text-ink-muted/70 focus:border-accent-text focus:outline-none" />
    </label>
    {questions.length > 1 && (
      <div role="radiogroup" aria-label="Question" className="mb-4 flex flex-wrap gap-2">
        {[{ id: null, prompt: "All" }, ...questions].map((x) => (
          <button key={x.id ?? "all"} type="button" role="radio" aria-checked={question === x.id} onClick={() => setQuestion(x.id)} className={cx("h-8 max-w-full truncate rounded-control border px-3.5 text-sm font-semibold transition", question === x.id ? "border-ink bg-ink text-canvas" : "border-line bg-surface text-ink hover:bg-raised")}>
            {x.prompt}
          </button>
        ))}
      </div>
    )}
    </>
  );

  if (loading && !items.length) return <div>{search}<RowSkeleton /></div>;
  if (error) return <div>{search}<ErrorState message={error} onRetry={reload} /></div>;
  if (!items.length) return <div>{search}<EmptyState icon="users" title={dq ? `Nothing matches “${dq}”` : question ? "Nobody answered this one yet" : "No answers yet"} compact>{dq || question ? null : "When people answer your questions to join, their answers show here."}</EmptyState></div>;

  return (
    <div>
      {search}
      <ul className="space-y-4">
        {items.map((a) => (
          <li key={a.user.id}>
            <PersonRow user={a.user} action={<span className="text-[13px] text-ink-muted">Joined {relativeStamp(a.joinedAt)}</span>} />
            <EntryAnswers answers={a.answers} className="mt-1.5" />
          </li>
        ))}
      </ul>
      {hasMore && (
        <div className="mt-3 flex justify-center">
          <Button size="sm" variant="secondary" onClick={() => void loadMore()} disabled={loadingMore}>{loadingMore ? "Loading…" : "Show more"}</Button>
        </div>
      )}
    </div>
  );
}
