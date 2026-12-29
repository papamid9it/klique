"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { errorMessage } from "@/app/ApiCore";
import { SubcommunityService } from "@/app/services/SubcommunityService";
import { useToast } from "@/components/providers/ToastProvider";
import { Button } from "@/components/ui/Button";
import { TextArea, TextField } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { ImageField } from "@/components/ui/ImageField";
import { Avatar } from "@/components/ui/Avatar";
import { SaveBar, SettingsBlock, SettingsShell, type SettingsGroup } from "@/components/ui/SettingsShell";
import { LIMITS } from "@/lib/constants";
import type { SubcommunityDTO } from "@/lib/types";
import { InvitesPanel } from "./InvitesPanel";
import { MembersPanel } from "./MembersPanel";
import { ConfirmModal } from "./parts";
import { GroupPrice } from "./GroupPrice";
import { useGroupDeleteLine } from "./GroupRenewal";

export type GroupTab = "overview" | "members" | "invites" | "delete";
const TITLES: Record<GroupTab, string> = { overview: "Name, picture and description", members: "Members", invites: "Invite links", delete: "Delete group" };

/** Discord-style full-screen group settings. */
export function GroupSettings({ g, tab, onTab, onClose, onChanged }: { g: SubcommunityDTO; tab: string; onTab: (t: GroupTab) => void; onClose: () => void; onChanged: () => Promise<void> | void }) {
  const toast = useToast();
  const router = useRouter();
  const parent = g.parent.slug;
  const canDelete = g.viewer.role === "owner" || !!g.viewer.canModerate;
  const [name, setName] = useState(g.name);
  const [description, setDescription] = useState(g.description);
  // its picture (Dec 2026): uploaded, then moved and zoomed in a round frame; empty: its letter icon
  const [image, setImage] = useState(g.imageUrl ?? "");
  // its price (the community's owner only)
  const [price, setPrice] = useState(g.price ?? 0);
  const [billing, setBilling] = useState<"once" | "monthly">(g.billing ?? "once");
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const deleteLine = useGroupDeleteLine(parent, g.slug, deleting, (g.price ?? 0) > 0);
  const dirty = name !== g.name || description !== g.description || image !== (g.imageUrl ?? "") || (!!g.canPrice && (price !== (g.price ?? 0) || billing !== (g.billing ?? "once")));
  const active = ((Object.keys(TITLES) as GroupTab[]).includes(tab as GroupTab) ? tab : "overview") as GroupTab;

  async function save() {
    setBusy(true);
    try {
      const res = await SubcommunityService.update(parent, g.slug, { name: name.trim(), description: description.trim(), ...(image !== (g.imageUrl ?? "") ? { imageUrl: image || null } : {}), ...(g.canPrice ? { price, billing } : {}) });
      toast("Group updated", "success");
      if (res.data.slug !== g.slug) router.replace(`/communities/${parent}?g=${res.data.slug}&settings=overview`);
      else await onChanged();
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  }

  const groups: SettingsGroup[] = [
    {
      title: g.name,
      items: [
        { id: "overview", label: "Name, picture and description", icon: "edit", hint: "How the group looks" },
        { id: "members", label: "Members", icon: "users", hint: "Add people, give titles, remove" },
        { id: "invites", label: "Invite links", icon: "link", hint: "Links that let people in", hidden: !g.viewer.canManage },
      ],
    },
    { items: [{ id: "delete", label: "Delete group", icon: "trash", hint: "Removes it for everyone", danger: true, hidden: !canDelete }] },
  ];

  return (
    <SettingsShell heading="Group settings" groups={groups} active={active} onSelect={(id) => onTab(id as GroupTab)} onClose={onClose} title={TITLES[active]}>
      {active === "overview" && (
        <>
          <div className="space-y-5">
            <ImageField kind="avatar" shape="round" label="Group picture (optional)" value={image} onChange={setImage} noLinks fallback={<Avatar name={name || g.name} size={64} />} reposition={{ aspect: 1, round: true, title: "Position the group's picture", description: "Drag to move it and zoom to fit the circle." }} hint="Shown round wherever the group appears. None: its letter." />
            <TextField label="Group name" value={name} onChange={(e) => setName(e.target.value)} maxLength={LIMITS.communityName} required />
            <TextArea label="Description" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={LIMITS.communityDescription} counter={LIMITS.communityDescription} />
            <p className="flex items-center gap-2 text-xs text-ink-muted">
              <Icon name="lock" size={12} /> Private group: only people you add from {g.parent.name} or send a link can see it, up to {LIMITS.groupMembers}.
            </p>
            {g.canPrice && <GroupPrice value={price} onChange={setPrice} billing={billing} onBilling={setBilling} />}
            {/* who a new monthly price reaches, and when, before it's saved (Dec 2026) */}
            {g.canPrice && g.billing === "monthly" && billing === "monthly" && price > 0 && (g.price ?? 0) > 0 && price !== g.price && (g.payers ?? 0) > 0 ? (
              <p role="status" className="rounded-control bg-raised p-3 text-sm">
                {price > (g.price ?? 0)
                  ? `${g.payers === 1 ? "1 person pays" : `${g.payers!.toLocaleString("en-NG")} people pay`} monthly. They're told when you save, and the new price starts at each one's first renewal at least 7 days from now, so nobody pays more without a week's notice. Until then they pay ${(g.price ?? 0).toLocaleString("en-NG")}.`
                  : `${g.payers === 1 ? "1 person pays" : `${g.payers!.toLocaleString("en-NG")} people pay`} monthly. They're told when you save, and pay the lower price from their next renewal.`}
              </p>
            ) : null}
            {g.canPrice && g.earnings && (
              <p className="text-sm text-ink-muted">
                {g.earnings.sales.toLocaleString("en-NG")} {g.earnings.sales === 1 ? "person has" : "people have"} paid · {g.earnings.hype.toLocaleString("en-NG")} Hype so far
              </p>
            )}
          </div>
          <SaveBar
            dirty={dirty}
            busy={busy}
            disabled={!name.trim()}
            onReset={() => {
              setName(g.name);
              setDescription(g.description);
              setPrice(g.price ?? 0);
              setBilling(g.billing ?? "once");
            }}
            onSave={() => void save()}
          />
        </>
      )}
      {active === "members" && <MembersPanel slug={parent} subSlug={g.slug} group={{ name: g.name, communityName: g.parent.name, memberCount: g.memberCount ?? 0, canAdd: g.viewer.canManage, onChanged: () => void onChanged() }} />}
      {active === "invites" && <InvitesPanel slug={parent} subSlug={g.slug} spaceName={g.name} />}
      {active === "delete" && (
        <SettingsBlock danger>
          <p className="text-sm font-medium">Delete this group</p>
          <p className="mt-1 mb-4 text-sm text-ink-muted">Removes its channels, messages, events and memberships. The community stays.</p>
          <Button variant="danger" onClick={() => setDeleting(true)}>
            <Icon name="trash" size={15} /> Delete group
          </Button>
        </SettingsBlock>
      )}
      <ConfirmModal
        open={deleting}
        onClose={() => setDeleting(false)}
        title="Delete this group?"
        description={deleteLine}
        confirmLabel="Delete group"
        requireText={g.name}
        onConfirm={async () => {
          await SubcommunityService.remove(parent, g.slug);
          toast("Group deleted", "success");
          router.replace(`/communities/${parent}`);
        }}
      />
    </SettingsShell>
  );
}
