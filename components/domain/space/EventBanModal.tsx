"use client";

import { useState } from "react";
import { errorMessage } from "@/app/ApiCore";
import { SpaceService } from "@/app/services/SpaceService";
import { useToast } from "@/components/providers/ToastProvider";
import { Button } from "@/components/ui/Button";
import { SelectField, TextField } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";

const UNTIL_LIFTED = "ban";
/** how long someone can be stopped from suggesting events */
export const EVENT_BAN_STEPS = [
  { seconds: 86_400, label: "1 day" },
  { seconds: 7 * 86_400, label: "7 days" },
  { seconds: 30 * 86_400, label: "30 days" },
] as const;

/**
 * Stop someone suggesting events here (Dec 2026), for a while or until it's lifted. They're told, with the reason, and
 * stay in the community: they can still go to its events and chat.
 */
export function EventBanModal({ slug, user, onClose, onDone }: { slug: string; user: { id: string; displayName: string }; onClose: () => void; onDone: (eventBan: { until: string | null; reason: string | null } | null) => void }) {
  const toast = useToast();
  const [how, setHow] = useState<string>(String(7 * 86_400));
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      const res = await SpaceService.setEventBan(slug, user.id, how === UNTIL_LIFTED ? null : Number(how), reason.trim());
      toast("Done. They've been told.", "success");
      onDone(res.data.eventBan);
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal open onClose={onClose} title={`Stop ${user.displayName} suggesting events`} description="They can't send events in for approval here. They stay in the community and can still go to its events and chat." size="sm">
      <div className="space-y-4">
        <SelectField label="How long" value={how} onChange={(e) => setHow(e.target.value)}>
          {EVENT_BAN_STEPS.map((t) => (
            <option key={t.seconds} value={t.seconds}>
              {t.label}
            </option>
          ))}
          <option value={UNTIL_LIFTED}>Until you lift it</option>
        </SelectField>
        <TextField label="Reason (optional)" hint="They'll see this." value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger" loading={busy} onClick={() => void save()}>
            Stop them
          </Button>
        </div>
      </div>
    </Modal>
  );
}
