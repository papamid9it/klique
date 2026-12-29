"use client";

import type { ChannelPostPolicy, RoleOverrideDTO } from "@/lib/types";
import { Icon, type IconName } from "@/components/ui/Icon";
import { cx } from "@/components/ui/cx";
import { RoleChip, useRoles } from "@/components/domain/space/RolesPanel";

/** the one line on how room settings and role permissions combine (the server's rule: policies/access) */
export const ROOM_RULE_LINE = "Role permissions (like Mention @everyone) work in every room. These choices add who else can here; they never take a role permission away. Owners and admins always can.";
/** a private group's rooms: its owner decides (the community's roles don't reach in) */
export const GROUP_RULE_LINE = "In a group, these choices decide. The community's roles don't count here; the group's owner and admins, and the community's owner and admins, always can.";

type Choice = ChannelPostPolicy | "invite";
const BASE: { id: ChannelPostPolicy; icon: IconName; title: (group: boolean) => string }[] = [
  { id: "all", icon: "globe", title: (g) => (g ? "Everyone in the group" : "Everyone") },
  { id: "managers", icon: "shield", title: () => "Owner and admins" },
  { id: "staff", icon: "shield", title: () => "Owner, admins and moderators" },
  { id: "roles", icon: "users", title: () => "Roles I choose" },
];
const HINT: Record<"see" | "post" | "ping", Partial<Record<Choice, string>>> = {
  see: { all: "Anyone who can see the space can see this room.", managers: "Hidden from everyone else: a staff room.", staff: "Moderators are people whose roles let them delete messages, time out, remove or ban.", roles: "Owners, admins and the roles you tick.", invite: "Only the people you pick, plus owners and admins." },
  post: { all: "Everyone who can see the room can write in it.", managers: "Everyone else reads (an announcement room).", staff: "Moderators are people whose roles let them delete messages, time out, remove or ban.", roles: "Owners, admins and the roles you tick. They need to be able to see the room too." },
  ping: { all: "Anyone who can post here can use @everyone and @here.", managers: "Plus anyone whose role has Mention @everyone.", staff: "Plus anyone whose role has Mention @everyone.", roles: "Owners, admins, the roles you tick, and anyone whose role has Mention @everyone." },
};

const GROUP_PING_HINT: Partial<Record<Choice, string>> = { all: "Anyone in the group who can post here.", managers: "The group's owner and admins.", staff: "The group's owner, admins and moderators." };

/**
 * One of a room's three "Who can…" settings (Dec 2026): see it, post in it, ping everyone in it. The same four
 * choices for each (seeing also has the private guest list); "Roles I choose" ticks roles, kept in the room's one role
 * list (`overrides`, a role's "allow"), the same list the Roles block below edits.
 */
export function RoomRule({ kind, slug, group, value, onChange, overrides, onOverrides }: { kind: "see" | "post" | "ping"; slug: string; group: boolean; value: Choice; onChange: (v: Choice) => void; overrides: RoleOverrideDTO[]; onOverrides: (o: RoleOverrideDTO[]) => void }) {
  const field = kind === "see" ? "view" : kind;
  const { data } = useRoles(slug);
  const roles = (data?.items ?? []).filter((r) => r.builtin !== "admin");
  // a group's rooms go by the group's own people (no community roles to pick)
  const options: { id: Choice; icon: IconName; title: string }[] = [
    ...BASE.filter((b) => !(group && b.id === "roles")).map((b) => ({ id: b.id, icon: b.icon, title: b.title(group) })),
    ...(kind === "see" ? [{ id: "invite" as const, icon: "lock" as const, title: "Private: only people you pick" }] : []),
  ];
  const ticked = (id: string) => overrides.some((o) => o.roleId === id && o[field] === "allow");
  const tick = (id: string, on: boolean) => {
    const has = overrides.find((o) => o.roleId === id);
    const next = has ? overrides.map((o) => (o.roleId === id ? { ...o, [field]: on ? "allow" : null } : o)) : on ? [...overrides, { roleId: id, view: null, post: null, [field]: "allow" } as RoleOverrideDTO] : overrides;
    onOverrides(next.filter((o) => o.view || o.post || o.ping));
  };
  return (
    <div className="space-y-2" role="radiogroup">
      {options.map((o) => (
        <label key={o.id} className="flex cursor-pointer items-center gap-3 rounded-control border border-line bg-raised p-3 transition has-[:checked]:border-accent-text has-[:checked]:bg-surface">
          <Icon name={o.icon} size={20} className="shrink-0 text-ink-muted" />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">{o.title}</span>
            {(group && kind === "ping" ? GROUP_PING_HINT[o.id] : HINT[kind][o.id]) && <span className="block text-xs text-ink-muted">{group && kind === "ping" ? GROUP_PING_HINT[o.id] : HINT[kind][o.id]}</span>}
          </span>
          <input
            type="radio"
            name={`room-${kind}`}
            checked={value === o.id}
            onChange={() => {
              // away from "Roles I choose": its ticks go too, so they can't quietly let those roles in later
              if (value === "roles" && o.id !== "roles") onOverrides(overrides.map((x) => (x[field] === "allow" ? { ...x, [field]: null } : x)).filter((x) => x.view || x.post || x.ping));
              onChange(o.id);
            }}
            className="size-4 accent-[var(--accent-text)]"
          />
        </label>
      ))}
      {value === "roles" && (
        <div className="rounded-control border border-line bg-surface p-3">
          {roles.length ? (
            <div className="flex flex-wrap gap-2">
              {roles.map((r) => (
                <label key={r.id} className={cx("inline-flex cursor-pointer items-center gap-2 rounded-full border px-2 py-1", ticked(r.id) ? "border-accent-text" : "border-line")}>
                  <input type="checkbox" checked={ticked(r.id)} onChange={(e) => tick(r.id, e.target.checked)} className="size-4 accent-[var(--accent-text)]" />
                  <RoleChip role={r} className="border-0 px-0" />
                </label>
              ))}
            </div>
          ) : (
            <p className="text-sm text-ink-muted">No roles yet. Make some in community settings → Roles first.</p>
          )}
        </div>
      )}
    </div>
  );
}
