"use client";

import { useState } from "react";
import { errorMessage } from "@/app/ApiCore";
import { SpaceService } from "@/app/services/SpaceService";
import { useToast } from "@/components/providers/ToastProvider";
import { Switch, TextField } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/States";
import { cx } from "@/components/ui/cx";
import { useApi } from "@/lib/hooks/useApi";
import { useAutoSave } from "@/lib/hooks/useAutoSave";
import { useSubPage } from "@/lib/hooks/useSubPage";
import type { ScreeningDTO, ScreeningQuestion } from "@/lib/types";
import { Row, RowMenu, Rows, RowsHeading, SaveTop, SubPage } from "./SettingsList";

// the server's limits (screeningSchema): 5 questions, 2 to 8 choices
const MAX = 5;
const MAX_OPTIONS = 8;
const newId = () => Math.random().toString(36).slice(2, 10);
const KINDS: { id: ScreeningQuestion["kind"]; label: string }[] = [
  { id: "text", label: "Short answer" },
  { id: "choice", label: "Choice" },
  { id: "agree", label: "I agree" },
];
const kindLabel = (k: ScreeningQuestion["kind"]) => KINDS.find((x) => x.id === k)?.label ?? k;

/** "Short answer · Required", "Choice · 4 options · Optional" */
export const questionLine = (q: ScreeningQuestion) => [kindLabel(q.kind), q.kind === "choice" ? `${q.options.length} options` : null, q.required ? "Required" : "Optional"].filter(Boolean).join(" · ");

/**
 * Who can join → Questions for new members (Dec 2026, simpler): the switch, then a plain list of the questions,
 * "+ Add" at the top. A question opens its own page (Back and Save); its ⋯ (or a right-click) moves or deletes it.
 * Each change saves at once. Changing these doesn't affect people already in.
 */
export function ScreeningPanel({ slug, onBack }: { slug: string; onBack: () => void }) {
  const toast = useToast();
  const { data, loading, error, reload, setData } = useApi(() => SpaceService.screening(slug), [slug], { key: `screening:${slug}` });
  const sub = useSubPage("question");
  const onSave = useAutoSave<boolean>();

  async function persist(next: ScreeningDTO, done?: string) {
    const body = { enabled: next.enabled && next.questions.length > 0, questions: next.questions.map((q) => ({ ...q, options: q.kind === "choice" ? q.options.map((o) => o.trim()).filter(Boolean) : [] })) };
    const res = await SpaceService.setScreening(slug, body);
    setData(res.data);
    if (done) toast(done, "success");
  }

  const add = data && data.questions.length < MAX ? <button type="button" onClick={() => sub.open("new")} className="inline-flex h-9 items-center gap-1.5 rounded-full bg-accent px-4 text-[13px] font-extrabold text-accent-ink hover:opacity-90"><Icon name="plus" size={14} /> Add</button> : undefined;

  if (loading && !data) return <SubPage title="Questions for new members" onBack={onBack}><Skeleton className="h-60 w-full rounded-card" /></SubPage>;
  if (error || !data) return <SubPage title="Questions for new members" onBack={onBack}><ErrorState message={error} onRetry={reload} /></SubPage>;

  // a question's own page
  if (sub.page) {
    const at = data.questions.findIndex((q) => q.id === sub.page);
    const editing = at >= 0 ? data.questions[at] : null;
    if (editing || (sub.page === "new" && data.questions.length < MAX))
      return (
        <QuestionPage
          question={editing}
          onBack={sub.back}
          onSave={async (q) => {
            try {
              await persist({ ...data, questions: editing ? data.questions.map((x) => (x.id === q.id ? q : x)) : [...data.questions, q] }, editing ? "Question saved" : "Question added");
              sub.back();
            } catch (e) {
              toast(errorMessage(e), "error");
            }
          }}
        />
      );
  }

  const move = (i: number, by: -1 | 1) => {
    const list = [...data.questions];
    [list[i], list[i + by]] = [list[i + by], list[i]];
    persist({ ...data, questions: list }).catch((e) => toast(errorMessage(e), "error"));
  };
  const remove = (i: number) => persist({ ...data, questions: data.questions.filter((_, j) => j !== i) }, "Question deleted").catch((e) => toast(errorMessage(e), "error"));

  return (
    <SubPage title="Questions for new members" onBack={onBack} action={add}>
      <Switch
        checked={onSave.pending ?? data.enabled}
        status={onSave.status}
        disabled={!data.questions.length}
        onChange={(v) => void onSave.run(() => persist({ ...data, enabled: v }), v)}
        label="Ask new members questions"
        hint={data.questions.length ? "Everyone joining answers these first. People already in aren't asked." : "Add a question first."}
      />
      <RowsHeading>{`${data.questions.length} of ${MAX}`}</RowsHeading>
      {data.questions.length ? (
        <Rows>
          {data.questions.map((q, i) => (
            <Row
              key={q.id}
              title={q.prompt}
              sub={questionLine(q)}
              onClick={() => sub.open(q.id)}
              right={
                <RowMenu
                  label={`${q.prompt} options`}
                  items={[
                    { label: "Edit", icon: "edit", onSelect: () => sub.open(q.id) },
                    ...(i > 0 ? [{ label: "Move up", icon: "arrowdown" as const, onSelect: () => move(i, -1) }] : []),
                    ...(i < data.questions.length - 1 ? [{ label: "Move down", icon: "arrowdown" as const, onSelect: () => move(i, 1) }] : []),
                    { type: "sep" as const },
                    { label: "Delete", icon: "trash", danger: true, onSelect: () => void remove(i) },
                  ]}
                />
              }
            />
          ))}
        </Rows>
      ) : (
        <button type="button" onClick={() => sub.open("new")} className="flex w-full items-center justify-center gap-2 rounded-card border border-dashed border-line py-6 text-sm font-semibold text-ink-muted hover:bg-raised">
          <Icon name="plus" size={15} /> Add a question
        </button>
      )}
    </SubPage>
  );
}

/** One question on its own page: the words, its type, its choices, required or not. Save at the top. */
function QuestionPage({ question, onBack, onSave }: { question: ScreeningQuestion | null; onBack: () => void; onSave: (q: ScreeningQuestion) => Promise<void> }) {
  const [q, setQ] = useState<ScreeningQuestion>(() => question ?? { id: newId(), kind: "text", prompt: "", options: [], required: true });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const edit = (patch: Partial<ScreeningQuestion>) => setQ((x) => ({ ...x, ...patch }));
  const choices = q.options.map((o) => o.trim()).filter(Boolean);
  return (
    <SubPage title={question ? "Edit question" : "New question"} onBack={onBack} action={<SaveTop form="screening-question" busy={busy} />}>
      <form
        id="screening-question"
        className="space-y-5"
        onSubmit={async (e) => {
          e.preventDefault();
          if (q.prompt.trim().length < 2) return setProblem("Write the question.");
          if (q.kind === "choice" && choices.length < 2) return setProblem("Add at least 2 options.");
          setProblem(null);
          setBusy(true);
          await onSave({ ...q, prompt: q.prompt.trim(), options: q.kind === "choice" ? choices : [] });
          setBusy(false);
        }}
      >
        <TextField label="Question" value={q.prompt} onChange={(e) => edit({ prompt: e.target.value })} maxLength={200} placeholder={q.kind === "agree" ? "I agree to the rules" : "Where are you from?"} autoFocus={!question} />
        <div>
          <p className="mb-1.5 text-[13px] font-semibold">Type</p>
          <div role="radiogroup" aria-label="Type" className="flex flex-wrap gap-2">
            {KINDS.map((k) => (
              <button key={k.id} type="button" role="radio" aria-checked={q.kind === k.id} onClick={() => edit({ kind: k.id, options: k.id === "choice" && q.options.length < 2 ? ["", ""] : q.options })} className={cx("h-8 rounded-full border px-3.5 text-sm font-semibold transition", q.kind === k.id ? "border-accent bg-accent text-accent-ink" : "border-line bg-surface text-ink hover:bg-raised")}>
                {k.label}
              </button>
            ))}
          </div>
        </div>
        {q.kind === "choice" && (
          <div>
            <p className="mb-1.5 text-[13px] font-semibold">Options</p>
            <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface">
              {q.options.map((o, k) => (
                <li key={k} className="flex items-center gap-1 pr-1.5">
                  <input value={o} onChange={(e) => edit({ options: q.options.map((x, n) => (n === k ? e.target.value : x)) })} maxLength={80} placeholder={`Option ${k + 1}`} aria-label={`Option ${k + 1}`} className="h-11 min-w-0 flex-1 bg-transparent px-3.5 text-[15px] text-ink placeholder:text-ink-muted/70 focus:outline-none" />
                  {q.options.length > 2 && (
                    <button type="button" aria-label={`Remove option ${k + 1}`} onClick={() => edit({ options: q.options.filter((_, n) => n !== k) })} className="inline-flex size-8 shrink-0 items-center justify-center rounded-full text-ink-muted hover:bg-raised">
                      <Icon name="x" size={14} />
                    </button>
                  )}
                </li>
              ))}
              {q.options.length < MAX_OPTIONS && (
                <li>
                  <button type="button" onClick={() => edit({ options: [...q.options, ""] })} className="flex h-11 w-full items-center gap-1.5 px-3.5 text-[15px] font-semibold text-accent-text hover:bg-raised">
                    <Icon name="plus" size={14} /> Add option
                  </button>
                </li>
              )}
            </ul>
          </div>
        )}
        <Switch checked={q.required} onChange={(required) => edit({ required })} label="Required" hint={q.kind === "agree" ? "They must agree to join." : "They must answer to join."} />
        {problem && <p className="text-[13px] font-semibold text-danger">{problem}</p>}
      </form>
    </SubPage>
  );
}
