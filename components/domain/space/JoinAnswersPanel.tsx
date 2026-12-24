"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { errorMessage } from "@/app/ApiCore";
import { MessageService } from "@/app/services/MessageService";
import { SpaceService } from "@/app/services/SpaceService";
import { useProfileCard } from "@/components/providers/ProfileCardProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { RowSkeleton } from "@/components/ui/Skeleton";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { UserName } from "@/components/ui/UserName";
import { useDebounced, usePaged } from "@/lib/hooks/useApi";
import { useSubPage } from "@/lib/hooks/useSubPage";
import { relativeStamp } from "@/lib/format";
import type { EntryAnswer, JoinAnswersDTO } from "@/lib/types";
import { EntryAnswers } from "./EntryQuestions";
import { MemberRolesModal } from "./RolesPanel";
import { RowMenu, SubPage } from "./SettingsList";

/** A question cut to its first few words, for the small chips ("Where are you from?" → "Where are you from"). */
export function shortPrompt(prompt: string) {
  const words = prompt.replace(/[?.!:]+$/, "").split(/\s+/);
  let out = "";
  for (const w of words) {
    if ((out + " " + w).trim().length > 22) return `${out}…`;
    out = (out + " " + w).trim();
  }
  return out;
}
const shortAnswer = (a: string) => (a.length > 40 ? `${a.slice(0, 38).trimEnd()}…` : a);

/** One person's answers, small: "<question>: <answer>" chips, then "✓ <I agree question>" lines. */
function AnswerChips({ answers }: { answers: EntryAnswer[] }) {
  const plain = answers.filter((a) => !a.agreed);
  const agreed = answers.filter((a) => a.agreed);
  return (
    <>
      {plain.length > 0 && (
        <span className="mt-1.5 flex flex-wrap gap-1.5">
          {plain.map((a, i) => (
            <span key={i} className="max-w-full truncate rounded-full bg-raised px-2.5 py-1 text-[12.5px] text-ink">
              <span className="text-ink-muted">{shortPrompt(a.prompt)}:</span> {shortAnswer(a.answer)}
            </span>
          ))}
        </span>
      )}
      {agreed.map((a, i) => (
        <span key={i} className="mt-1.5 block truncate text-[12.5px] font-semibold text-accent-text">✓ {a.prompt}</span>
      ))}
    </>
  );
}

/**
 * Who can join → Answers (Dec 2026): what everyone answered to the entry questions, newest first, with a search
 * (names or answers). Each person is one short row; tapping opens their page with the full answers. Owners and
 * admins only. Opening the list clears the "N new" on Who can join.
 */
export function JoinAnswersPanel({ slug, onBack }: { slug: string; onBack: () => void }) {
  const [q, setQ] = useState("");
  const dq = useDebounced(q.trim(), 300);
  const person = useSubPage("person");
  const { items, loading, loadingMore, error, hasMore, loadMore, reload, setItems } = usePaged<JoinAnswersDTO>((p) => SpaceService.joinAnswers(slug, p, dq || undefined), [slug, dq], { keepPrevious: true, key: `join-answers:${slug}:${dq}` });
  const opened = person.page ? (items.find((x) => x.user.id === person.page) ?? null) : null;

  if (opened)
    return (
      <PersonPage
        slug={slug}
        a={opened}
        onBack={person.back}
        onRoles={(roleIds) => setItems((list) => list.map((x) => (x.user.id === opened.user.id ? { ...x, roleIds } : x)))}
      />
    );

  const search = (
    <label className="relative mb-3 block">
      <span className="sr-only">Search answers</span>
      <Icon name="search" size={15} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-ink-muted" />
      <input type="search" maxLength={80} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search people or answers" className="h-10 w-full rounded-full border border-line bg-surface pr-3 pl-10 text-sm text-ink placeholder:text-ink-muted/70 focus:border-accent-text focus:outline-none" />
    </label>
  );

  return (
    <SubPage title="Answers" onBack={onBack}>
      {search}
      {loading && !items.length ? (
        <RowSkeleton />
      ) : error ? (
        <ErrorState message={error} onRetry={reload} />
      ) : !items.length ? (
        <EmptyState icon="users" title={dq ? `Nothing matches “${dq}”` : "No answers yet"} compact>
          {dq ? null : "When people answer your questions to join, their answers show here."}
        </EmptyState>
      ) : (
        <>
          <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface">
            {items.map((a) => (
              <li key={a.user.id}>
                <button type="button" onClick={() => person.open(a.user.id)} className="flex w-full items-start gap-3 px-3 py-3 text-left transition hover:bg-raised">
                  <Avatar name={a.user.displayName} src={a.user.avatarUrl} frame={a.user.avatarFrame} size={38} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline gap-1.5">
                      <span className="truncate text-[14px] font-semibold"><UserName name={a.user.displayName} effect={a.user.nameEffect} /></span>
                      <span className="shrink-0 text-[12px] text-ink-muted">{relativeStamp(a.joinedAt)}</span>
                    </span>
                    <AnswerChips answers={a.answers} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {hasMore && (
            <div className="mt-3 flex justify-center">
              <Button size="sm" variant="secondary" onClick={() => void loadMore()} disabled={loadingMore}>{loadingMore ? "Loading…" : "Show more"}</Button>
            </div>
          )}
        </>
      )}
    </SubPage>
  );
}

/** One person: who they are, everything they answered, then Message, Roles and ⋯. */
function PersonPage({ slug, a, onBack, onRoles }: { slug: string; a: JoinAnswersDTO; onBack: () => void; onRoles: (roleIds: string[]) => void }) {
  const router = useRouter();
  const toast = useToast();
  const profile = useProfileCard();
  const [roles, setRoles] = useState(false);
  const [busy, setBusy] = useState(false);
  async function message() {
    setBusy(true);
    try {
      const res = await MessageService.start(a.user.handle);
      router.push(`/messages/${res.data.conversation.id}`);
    } catch (e) {
      toast(errorMessage(e), "error");
      setBusy(false);
    }
  }
  return (
    <SubPage title={a.user.displayName} onBack={onBack} action={<RowMenu label={`${a.user.displayName} options`} items={[{ label: "View profile", icon: "user", onSelect: () => profile.openFull(a.user.handle) }]} />}>
      <div className="mb-4 flex items-center gap-3">
        <Avatar name={a.user.displayName} src={a.user.avatarUrl} frame={a.user.avatarFrame} size={56} />
        <div className="min-w-0">
          <p className="truncate text-[17px] font-semibold"><UserName name={a.user.displayName} effect={a.user.nameEffect} /></p>
          <p className="truncate text-[13px] text-ink-muted">@{a.user.handle} · Joined {relativeStamp(a.joinedAt)}</p>
        </div>
      </div>
      <EntryAnswers answers={a.answers} className="text-[14px]" />
      <div className="mt-4 flex gap-2">
        <Button variant="primary" className="flex-1" loading={busy} onClick={() => void message()}>
          <Icon name="message" size={15} /> Message
        </Button>
        <Button className="flex-1" onClick={() => setRoles(true)}>
          <Icon name="shield" size={15} /> Roles
        </Button>
      </div>
      {roles && <MemberRolesModal slug={slug} user={a.user} current={a.roleIds} onClose={() => setRoles(false)} onSaved={(r) => onRoles(r.map((x) => x.id))} />}
    </SubPage>
  );
}
