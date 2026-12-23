"use client";

import { useState } from "react";
import { errorMessage } from "@/app/ApiCore";
import { TopicService } from "@/app/services/TopicService";
import { Button } from "@/components/ui/Button";
import { SelectField, TextArea, TextField } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { SaveTop, SubPage } from "@/components/domain/space/SettingsList";
import { LIMITS } from "@/lib/constants";
import type { BoardDTO } from "@/lib/types";

/** Create or edit a board: admins choose its name ("Updates", "Projects"…) and who may post in it. */
export function BoardFormModal({ slug, board, onClose, onSaved, onDelete, page }: { slug: string; board?: BoardDTO; onClose: () => void; onSaved: (b: BoardDTO) => void; /** editing: a Delete button at the bottom (settings, Dec 2026) */ onDelete?: () => void; /** settings: its own page ("‹ Back", Save at the top right) instead of a pop-up */ page?: boolean }) {
  const [name, setName] = useState(board?.name ?? "");
  const [description, setDescription] = useState(board?.description ?? "");
  const [postPolicy, setPostPolicy] = useState<"members" | "admins">(board?.postPolicy ?? "members");
  const [rules, setRules] = useState(board?.rules ?? "");
  const [busy, setBusy] = useState(false);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string>();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrs({});
    setErr(undefined);
    try {
      const input = { name: name.trim(), description: description.trim(), postPolicy };
      const res = board ? await TopicService.updateBoard(slug, board.id, { ...input, rules: rules.trim() }) : await TopicService.createBoard(slug, input);
      onSaved(res.data);
    } catch (e2) {
      setErrs((e2 as { errors?: Record<string, string> }).errors ?? {});
      setErr(errorMessage(e2));
    } finally {
      setBusy(false);
    }
  }

  const form = (
      <form id="board-form" onSubmit={submit} className="space-y-4">
        <TextField label="Name" hint="Small letters, whatever fits: updates, projects, questions…" value={name} onChange={(e) => setName(e.target.value.toLowerCase())} autoCapitalize="none" maxLength={LIMITS.boardName} required autoFocus error={errs.name} />
        <TextArea label="Description (optional)" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={LIMITS.boardDescription} rows={2} />
        <SelectField label="Who can post" value={postPolicy} onChange={(e) => setPostPolicy(e.target.value as "members" | "admins")}>
          <option value="members">Everyone in the community</option>
          <option value="admins">Only owners and admins</option>
        </SelectField>
        {board && <TextArea label="Rules (optional)" hint="One per line. Shown to people posting here." value={rules} onChange={(e) => setRules(e.target.value)} maxLength={LIMITS.boardRules} rows={3} />}
        {err && !errs.name && <p role="alert" className="text-sm text-danger">{err}</p>}
        {page ? (
          board && onDelete && (
            <button type="button" onClick={onDelete} className="text-[14px] font-semibold text-danger hover:underline">
              Delete board
            </button>
          )
        ) : (
          <div className="flex justify-end gap-2">
            {board && onDelete && (
              <Button variant="ghost" className="mr-auto text-danger" onClick={onDelete}>
                Delete board
              </Button>
            )}
            <Button onClick={onClose}>Cancel</Button>
            <Button type="submit" variant="primary" loading={busy} disabled={!name.trim()}>
              {board ? "Save" : "Create board"}
            </Button>
          </div>
        )}
      </form>
  );
  if (page)
    return (
      <SubPage title={board ? board.name : "New board"} onBack={onClose} action={<SaveTop form="board-form" label={board ? "Save" : "Create"} busy={busy} disabled={!name.trim()} />}>
        {form}
      </SubPage>
    );
  return (
    <Modal open onClose={onClose} title={board ? "Edit board" : "New board"} size="sm">
      {form}
    </Modal>
  );
}
