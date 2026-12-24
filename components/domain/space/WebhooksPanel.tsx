"use client";

import { useRouter } from "next/navigation";
import { Fragment, useState } from "react";
import ApiClient, { errorMessage, isApiError } from "@/app/ApiCore";
import { useToast } from "@/components/providers/ToastProvider";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { SelectField, Switch, TextField } from "@/components/ui/Field";
import { Dropdown, type MenuEntry } from "@/components/ui/Dropdown";
import { PickList, type PickOption } from "@/components/ui/PickList";
import { Icon } from "@/components/ui/Icon";
import { ImageField } from "@/components/ui/ImageField";
import { Modal } from "@/components/ui/Modal";
import { SettingsBlock, useSubPageShown } from "@/components/ui/SettingsShell";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/States";
import { AddButton, ListTop, MoreButton, Row, RowMenu, Rows, SubPage } from "./SettingsList";
import { relativeStamp } from "@/lib/format";
import { POST_EVENTS, READ_MESSAGES } from "@/lib/roles";
import { useApi, useNow } from "@/lib/hooks/useApi";
import { useSubPage } from "@/lib/hooks/useSubPage";
import type { BotCommandRuleDTO, Envelope, UserBrief } from "@/lib/types";
import { cx } from "@/components/ui/cx";
import { useRoles } from "./RolesPanel";
import { ConfirmModal } from "./parts";
import { useConfirm } from "@/components/providers/ConfirmProvider";

const api = new ApiClient();

interface Hook {
  id: string;
  name: string;
  avatarUrl: string | null;
  channel: { id: string; name: string; slug: string; /** a group's room: the group's name */ group?: string | null; groupPrivate?: boolean } | null;
  allowMassMention: boolean;
  createdBy: UserBrief | null;
  lastUsedAt: string | null;
  createdAt: string;
}
interface Hooks {
  items: Hook[];
  createBlock: string | null;
  /** the rooms a webhook (or a bot's rules) can use; a group's rooms carry the group's name and id */
  channels: { id: string; name: string; slug: string; group?: string | null; groupId?: string | null; groupPrivate?: boolean }[];
  cap: number | null;
  used: number;
}

/**
 * Community settings → Webhooks: secret links that let outside tools (Zapier, GitHub, a script) post into a
 * channel, shown with a BOT tag. Make, copy, renew and delete them; the secret link is only shown when it's made or
 * renewed. The community's owner only; how many is set by their plan (Free 2, Lite 5, Pro 10). Webhooks belong
 * to the community, so they keep working if it changes owner.
 */
/**
 * Ready-made bots first, in plain words (as in the app): the Welcome bot (Welcome message settings), Event reminders
 * (the week's events in a channel every Monday) and posting from another app (a webhook, below).
 */
/** Event reminders (a bot Klique runs): the week's events in a room every Monday. Its own page. */
function DigestForm({ slug, data, onDone }: { slug: string; data: Hooks; onDone: () => void }) {
  const toast = useToast();
  const digest = useApi(() => api.get<Envelope<{ channelId: string | null; lastAt: string | null }>>(`/api/communities/${slug}/event-digest`), [slug], { key: `event-digest:${slug}` });
  const on = digest.data?.channelId ?? null;
  const [room, setRoom] = useState("");
  const [busy, setBusy] = useState(false);
  const pick = room || on || data.channels[0]?.id || "";
  async function save(channelId: string | null) {
    setBusy(true);
    try {
      await api.put(`/api/communities/${slug}/event-digest`, { channelId });
      toast(channelId ? "Event reminders are on" : "Event reminders are off", "success");
      await digest.reload();
      onDone();
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setBusy(false);
    }
  }
  return (
    <SettingsBlock>
      <p className="-mt-1 mb-3 text-[13px] text-ink-muted">Every Monday, this week&apos;s events are posted in the room you pick.</p>
      <div className="max-w-sm">
        <RoomSelect label="Posts in" channels={data.channels.filter((c) => !c.groupId)} value={pick} onChange={setRoom} />
      </div>
      <div className="mt-3 flex gap-2">
        {on && <Button onClick={() => void save(null)} disabled={busy}>Turn off</Button>}
        <Button variant="primary" loading={busy} disabled={!pick} onClick={() => void save(pick)}>{on ? "Save" : "Turn on"}</Button>
      </div>
    </SettingsBlock>
  );
}

/** "A bot from a link": paste its invite link, then add it on the bot's own page */
function BotLinkModal({ slug, onClose }: { slug: string; onClose: () => void }) {
  const router = useRouter();
  const [link, setLink] = useState("");
  const id = /\/bots\/([a-f0-9]{24})\b/i.exec(link)?.[1] ?? (/^[a-f0-9]{24}$/i.test(link.trim()) ? link.trim() : null);
  return (
    <Modal open onClose={onClose} title="Add a bot from a link" description="Paste the invite link its maker shared." size="sm">
      <div className="space-y-3">
        <TextField maxLength={500} label="Invite link" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://www.getklique.app/bots/…" autoFocus error={link.trim() && !id ? "That isn't a bot's invite link. It looks like getklique.app/bots/…" : undefined} />
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!id} onClick={() => router.push(`/bots/${id}?community=${encodeURIComponent(slug)}`)}>
            Continue
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export function WebhooksPanel({ slug, onWelcome }: { slug: string; /** opens the Welcome message settings (the Welcome bot) */ onWelcome?: () => void }) {
  const [busy, setBusy] = useState<{ id: string; what: "mass" | "renew" } | null>(null);
  const toast = useToast();
  const confirm = useConfirm();
  const now = useNow();
  const { data, loading, error, reload } = useApi(() => api.get<Envelope<Hooks>>(`/api/communities/${slug}/webhooks`), [slug], { key: `webhooks:${slug}` });
  const [making, setMaking] = useState(false);
  const [shown, setShown] = useState<{ name: string; url: string } | null>(null);
  const [removing, setRemoving] = useState<Hook | null>(null);
  const [editing, setEditing] = useState<Hook | null>(null);
  // which row's page is open, as its own page (?page=hook:<id>, bot:<id> or digest; none: the list)
  const sub = useSubPage();
  const [pageKind, pageId] = (sub.page ?? "").split(":");
  const view = pageKind === "digest" ? { kind: "digest" as const } : (pageKind === "hook" || pageKind === "bot") && pageId ? { kind: pageKind as "hook" | "bot", id: pageId } : null;
  const setView = (v: { kind: "hook" | "bot"; id: string } | { kind: "digest" } | null) => (v ? sub.open(v.kind === "digest" ? "digest" : `${v.kind}:${v.id}`) : sub.back());
  const [linking, setLinking] = useState(false);
  const bots = useApi(() => api.get<Envelope<InstalledBot[]>>(`/api/communities/${slug}/bots`), [slug], { key: `community-bots:${slug}` });
  const digest = useApi(() => api.get<Envelope<{ channelId: string | null; lastAt: string | null }>>(`/api/communities/${slug}/event-digest`), [slug], { key: `event-digest:${slug}` });

  const viewedHook = view?.kind === "hook" ? (data?.items.find((h) => h.id === view.id) ?? null) : null;

  async function renew(h: Hook) {
    if (!(await confirm({ title: "Make a new link?", body: "The old link stops working straight away; anything using it must get the new one.", confirmLabel: "New link" }))) return;
    setBusy({ id: h.id, what: "renew" });
    try {
      const res = await api.patch<Envelope<{ webhook: Hook; url: string | null }>>(`/api/communities/${slug}/webhooks/${h.id}`, { regenerate: true });
      if (res.data.url) setShown({ name: h.name, url: res.data.url });
      toast("New link made. The old one stopped working.", "success");
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setBusy(null);
    }
  }
  async function setMass(h: Hook, on: boolean) {
    setBusy({ id: h.id, what: "mass" });
    try {
      await api.patch(`/api/communities/${slug}/webhooks/${h.id}`, { allowMassMention: on });
      await reload();
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setBusy(null);
    }
  }

  async function removeBot(b: InstalledBot) {
    if (!(await confirm({ title: `Remove ${b.name}?`, body: "It leaves the community and its role goes. You can add it again with its invite link.", confirmLabel: "Remove" }))) return;
    try {
      await api.delete(`/api/communities/${slug}/bots/${b.id}`);
      bots.setData((all) => (all ? all.filter((x) => x.id !== b.id) : all));
      toast("Bot removed", "success");
      void bots.reload();
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  }
  async function digestOff() {
    if (!(await confirm({ title: "Turn off event reminders?", body: "No more weekly events post. You can turn it on again any time.", confirmLabel: "Turn off" }))) return;
    try {
      await api.put(`/api/communities/${slug}/event-digest`, { channelId: null });
      digest.setData((d) => (d ? { ...d, channelId: null } : d));
      toast("Event reminders are off", "success");
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  }

  if (loading && !data) return <Skeleton className="h-60 w-full rounded-card" />;
  if (error || !data) return <ErrorState message={error} onRetry={reload} />;

  return (
    <>
      {/* Dec 2026, simpler: one list of everything (Klique's own bots, webhooks, bots), "+ Add" on top, a row opens
          its own page with all it has */}
      {!view && (
        <>
          <ListTop line={data.cap === null ? `${data.items.length + (bots.data?.length ?? 0)} added` : `${data.used} of ${data.cap} used`}>
            <Dropdown
              items={[
                ...(onWelcome ? ([{ label: "Welcome bot", icon: "heart", onSelect: onWelcome }] as MenuEntry[]) : []),
                { label: "Event reminders", icon: "calendar", onSelect: () => setView({ kind: "digest" }) },
                { label: "Webhook", icon: "link", disabled: !!data.createBlock, onSelect: () => setMaking(true) },
                { label: "A bot from a link", icon: "plus", disabled: !!data.createBlock, onSelect: () => setLinking(true) },
              ]}
              align="right"
              width={320}
              label="Add"
              trigger={({ props }) => <AddButton label="Add" {...props} />}
            />
          </ListTop>
          {data.createBlock && (
            <p className="mb-3 text-[13px] text-ink-muted">
              {data.createBlock}{" "}
              {/Upgrade/.test(data.createBlock) && (
                <a href="/pricing" className="font-medium text-accent-text underline">
                  See plans
                </a>
              )}
            </p>
          )}
          <Rows>
            {onWelcome && <Row icon="heart" title="Welcome bot" sub="Says hello to new members" onClick={onWelcome} />}
            {digest.data?.channelId && <Row icon="calendar" title="Event reminders" sub={`On · #${data.channels.find((c) => c.id === digest.data?.channelId)?.name ?? "a room"} on Mondays`} onClick={() => setView({ kind: "digest" })} right={<RowMenu label="Event reminders options" items={[{ label: "Open", icon: "chevron-right", onSelect: () => setView({ kind: "digest" }) }, { type: "sep" }, { label: "Turn off", icon: "x", danger: true, onSelect: () => void digestOff() }]} />} />}
            {data.items.map((h) => (
              <Row
                key={h.id}
                image={h.avatarUrl}
                imageName={h.name}
                title={h.name}
                tag={<BotTag />}
                sub={`Webhook · ${h.channel ? roomLabel(h.channel) : "deleted room"} · ${h.lastUsedAt && now ? `last post ${relativeStamp(h.lastUsedAt, now)}` : "not used yet"}`}
                onClick={() => setView({ kind: "hook", id: h.id })}
                right={<RowMenu label={`${h.name} options`} items={[{ label: "Open", icon: "chevron-right", onSelect: () => setView({ kind: "hook", id: h.id }) }, { label: "Edit", icon: "edit", onSelect: () => setEditing(h) }, { label: "New link", icon: "link", onSelect: () => void renew(h) }, { type: "sep" }, { label: "Delete webhook", icon: "trash", danger: true, onSelect: () => setRemoving(h) }]} />}
              />
            ))}
            {(bots.data ?? []).map((b) => (
              <Row
                key={b.id}
                image={b.avatarUrl}
                imageName={b.name}
                title={b.name}
                tag={<BotTag />}
                sub={`${b.disabled || b.failures >= 3 ? "Not answering" : "Working"} · ${b.commands.length} ${b.commands.length === 1 ? "command" : "commands"}`}
                onClick={() => setView({ kind: "bot", id: b.id })}
                right={
                  <RowMenu
                    label={`${b.name} options`}
                    items={[
                      { label: "Open", icon: "chevron-right", onSelect: () => setView({ kind: "bot", id: b.id }) },
                      { label: "Copy invite link", icon: "link", onSelect: () => void navigator.clipboard.writeText(b.inviteUrl).then(() => toast("Invite link copied", "success"), () => toast("Couldn't copy it.", "error")) },
                      { type: "sep" },
                      { label: "Remove bot", icon: "trash", danger: true, onSelect: () => void removeBot(b) },
                    ]}
                  />
                }
              />
            ))}
          </Rows>
          {!data.items.length && !bots.data?.length && <p className="mt-3 text-center text-[13px] text-ink-muted">No webhooks or bots yet. Tap Add.</p>}
        </>
      )}

      {view?.kind === "digest" && (
        <SubPage title="Event reminders" onBack={() => setView(null)}>
          <DigestForm slug={slug} data={data} onDone={() => setView(null)} />
        </SubPage>
      )}

      {view?.kind === "hook" && viewedHook && (
        <div className="space-y-4">
          <WebhookCard onBack={() => setView(null)} h={viewedHook} now={now} busy={busy?.id === viewedHook.id ? busy.what : null} onRenew={() => void renew(viewedHook)} onMass={(v) => void setMass(viewedHook, v)} onEdit={() => setEditing(viewedHook)} onDelete={() => setRemoving(viewedHook)} />
      <div id="webhook-help" className="scroll-mt-20" />
      <SettingsBlock title="How to use it">
        <p className="mb-2 text-sm text-ink-muted">Send a POST request with JSON to the webhook&apos;s link. Only <code>content</code> is needed (up to 2000 characters). Up to 30 messages a minute.</p>
        <pre className="overflow-x-auto rounded-control border border-line bg-raised p-3 font-mono text-[12px] leading-relaxed">{`curl -X POST "YOUR_WEBHOOK_LINK" \\
  -H "Content-Type: application/json" \\
  -d '{"content": "New event tonight at 8pm!", "username": "Event bot"}'`}</pre>
        <h4 className="mt-4 text-sm font-semibold">Connect GitHub</h4>
        <ol className="mt-1 list-decimal space-y-1 pl-5 text-sm text-ink-muted">
          <li>In your repo on GitHub, open Settings, then Webhooks, then Add webhook.</li>
          <li>For Payload URL, paste the webhook&apos;s link with <code>/github</code> added to the end.</li>
          <li>Choose which updates to send, then save. A message here confirms it&apos;s connected.</li>
        </ol>
        <p className="mt-2 text-xs text-ink-muted">Pushes, pull requests, issues, comments, releases, stars and forks can show up here. These messages never ping @everyone or @here.{" "}
          <a href="/developers#github" className="font-medium text-accent-text underline">
            Full guide
          </a>
        </p>
        <p className="mt-2 text-xs text-ink-muted">Keep the link secret: anyone with it can post as this webhook. If it leaks, press New link and the old one stops working. Only you, the owner, can manage webhooks. They belong to the community, so they keep working if you hand it to a new owner.</p>
      </SettingsBlock>
        </div>
      )}

      {view?.kind === "bot" && (
        <BotsBlock slug={slug} channels={data.channels} only={view.id} onBack={() => setView(null)} onRemoved={() => setView(null)} />
      )}


      {linking && <BotLinkModal slug={slug} onClose={() => setLinking(false)} />}
      {editing && (
        <NewWebhook
          slug={slug}
          hook={editing}
          channels={data.channels}
          onClose={() => setEditing(null)}
          onMade={async () => {
            setEditing(null);
            toast("Webhook saved", "success");
            await reload();
          }}
        />
      )}
      {making && (
        <NewWebhook
          slug={slug}
          channels={data.channels}
          onClose={() => setMaking(false)}
          onMade={async (name, url) => {
            setMaking(false);
            setShown({ name, url });
            await reload();
          }}
        />
      )}
      <Modal open={!!shown} onClose={() => setShown(null)} title={`${shown?.name ?? "Webhook"}'s link`} description="Copy it now: for safety it won't be shown again. Paste it into the other app." size="sm">
        <div className="space-y-3">
          <input readOnly value={shown?.url ?? ""} onFocus={(e) => e.currentTarget.select()} className="h-10 w-full rounded-control border border-line bg-raised px-3 font-mono text-[12px]" aria-label="Webhook link" />
          <p className="text-xs text-ink-muted">Connecting GitHub? Use Copy GitHub link, and paste it as the Payload URL in your repo&apos;s webhook settings.</p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(`${shown?.url ?? ""}/github`);
                  toast("GitHub link copied", "success");
                } catch {
                  toast("Couldn't copy. Copy the link and add /github to the end.", "error");
                }
              }}
            >
              <Icon name="copy" size={14} /> Copy GitHub link
            </Button>
            <Button
              variant="primary"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(shown?.url ?? "");
                  toast("Link copied", "success");
                } catch {
                  toast("Couldn't copy. Select the link and copy it.", "error");
                }
              }}
            >
              <Icon name="copy" size={14} /> Copy link
            </Button>
            <Button onClick={() => setShown(null)}>Done</Button>
          </div>
        </div>
      </Modal>
      <ConfirmModal
        open={!!removing}
        onClose={() => setRemoving(null)}
        title={`Delete ${removing?.name ?? "this webhook"}?`}
        description="Its link stops working straight away. Messages it already posted stay."
        confirmLabel="Delete webhook"
        onConfirm={async () => {
          await api.delete(`/api/communities/${slug}/webhooks/${removing!.id}`);
          setRemoving(null);
          setView(null);
          toast("Webhook deleted", "success");
          await reload();
        }}
      />
    </>
  );
}

type InstalledBot = {
  id: string;
  name: string;
  description: string;
  avatarUrl: string | null;
  user: UserBrief | null;
  commands: { name: string; description?: string; options?: { name: string; required: boolean }[] }[];
  readMessages: boolean;
  postEvents: boolean;
  asksPostEvents: boolean;
  /** each command's own rule (`own: false`: it follows the bot's default), then the default itself (command "*") */
  rules: (BotCommandRuleDTO & { own?: boolean })[];
  maker: string | null;
  role: { id: string; name: string; color: string | null } | null;
  failures: number;
  disabled: boolean;
  inviteUrl: string;
};

const ALL = "*";
const plainRule = (command: string): BotCommandRuleDTO => ({ command, who: "everyone", roleIds: [], channelIds: [], groupIds: [], noGroups: false, cooldownSec: 0 });

/** a room as people tell it apart: "#general", or a group's "🔒 Staff > #general" (groups can have a #general too) */
const roomLabel = (c: { name: string; group?: string | null; groupPrivate?: boolean }) => (c.group ? `${c.groupPrivate ? "🔒 " : ""}${c.group} > #${c.name}` : `#${c.name}`);

/** "Works in" in words */
function whereText(r: BotCommandRuleDTO, channels: Hooks["channels"]) {
  if (r.noGroups) return "All rooms except groups";
  // a group's room says which group (several groups can each have a #general)
  const rooms = r.channelIds.map((id) => channels.find((c) => c.id === id)).filter(Boolean).map((c) => roomLabel(c!));
  const groups = (r.groupIds ?? []).map((id) => channels.find((c) => c.groupId === id)).filter(Boolean).map((c) => `${c!.groupPrivate ? "🔒 " : ""}All of ${c!.group}`);
  const all = [...groups, ...rooms];
  return all.length ? (all.length > 2 ? `${all.slice(0, 2).join(", ")} +${all.length - 2}` : all.join(", ")) : "All rooms";
}
/** "Who can use it" in words */
const whoText = (r: BotCommandRuleDTO, roles: { id: string; name: string }[]) => (r.who === "mods" ? "Owner, admins and moderators" : r.who === "roles" ? roles.filter((x) => r.roleIds.includes(x.id)).map((x) => x.name).join(", ") || "Chosen roles" : "Everyone");

/** The community's bots (added with their invite links), each as a card (Dec 2026 redesign). */
function BotsBlock({ slug, channels, only, onBack, onRemoved }: { slug: string; channels: Hooks["channels"]; /** just this bot (its own page) */ only?: string; /** its own page: "‹ Back" at the top */ onBack?: () => void; onRemoved?: () => void }) {
  const toast = useToast();
  const router = useRouter();
  const { data, reload } = useApi(() => api.get<Envelope<InstalledBot[]>>(`/api/communities/${slug}/bots`), [slug], { key: `community-bots:${slug}` });
  const [removing, setRemoving] = useState<{ id: string; name: string } | null>(null);
  const [ruling, setRuling] = useState<{ id: string; focus: "default" | "commands" } | null>(null);
  const ruled = data?.find((b) => b.id === ruling?.id) ?? null;
  const [saving, setSaving] = useState<string | null>(null);
  const roles = useRoles(slug).data?.items ?? [];
  const setAccess = async (id: string, change: { readMessages?: boolean; postEvents?: boolean }) => {
    setSaving(id);
    try {
      await api.patch(`/api/communities/${slug}/bots/${id}`, change);
      await reload();
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setSaving(null);
    }
  };
  return (
    <div>
      {!data?.length ? (
        <p className="text-sm text-ink-muted">Loading…</p>
      ) : (
        <div className="space-y-3">
          {data.filter((b) => !only || b.id === only).map((b) => {
            const def = b.rules.find((r) => r.command === ALL) ?? plainRule(ALL);
            const own = b.rules.filter((r) => r.command !== ALL && r.own);
            const down = b.disabled || b.failures >= 3;
            return (
              <Fragment key={b.id}>
                <CardHead
                  onBack={onBack}
                  name={b.name}
                  avatarUrl={b.avatarUrl}
                  label={`${b.name} options`}
                  sub={`@${b.user?.handle ?? ""}${b.maker ? ` · made by ${b.maker}` : ""}`}
                  status={down ? { tone: "bad", text: "Not answering" } : { tone: "good", text: "Working" }}
                  menu={[
                    { label: "Copy invite link", icon: "link", onSelect: () => void navigator.clipboard.writeText(b.inviteUrl).then(() => toast("Invite link copied", "success"), () => toast("Couldn't copy it.", "error")) },
                    { label: "Edit its role", icon: "shield", onSelect: () => router.push(`/communities/${slug}?settings=roles`) },
                    { type: "sep" },
                    { label: "Remove bot", icon: "trash", danger: true, onSelect: () => setRemoving({ id: b.id, name: b.name }) },
                  ]}
                />
              <article className="overflow-hidden rounded-card border border-line bg-surface [&>*:first-child]:border-t-0">
                {down && (
                  <p className="border-t border-danger/25 bg-danger/8 px-4 py-2.5 text-[12.5px] text-danger">
                    {b.disabled ? (
                      <><b>Klique stopped sending it anything</b> after many tries with no answer. Its maker can switch it back on by saving its address in their Developers settings.</>
                    ) : (
                      <><b>Its last {b.failures} {b.failures === 1 ? "try" : "tries"} got no answer.</b> Commands may not work until its maker fixes it.</>
                    )}
                  </p>
                )}
                {b.commands.length > 0 && (
                  <div className="border-t border-line px-4 py-3">
                    <p className="mb-1.5 flex items-center justify-between gap-2 text-xs text-ink-muted">
                      <span>
                        {b.commands.length} {b.commands.length === 1 ? "command" : "commands"}
                        {own.length ? ` · ${own.length} with their own limits` : ""}
                      </span>
                      <button type="button" onClick={() => setRuling({ id: b.id, focus: "commands" })} className="font-semibold text-accent-text hover:underline">
                        Limit who and where
                      </button>
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {b.commands.map((c) => (
                        <span key={c.name} title={c.description || undefined} className="rounded-full border border-line bg-raised px-2.5 py-0.5 font-mono text-[12px] font-medium">
                          /{c.name}
                          {c.options?.map((o) => <span key={o.name} className="ml-1 text-ink-muted">{o.name}</span>)}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                <CardRow title="Works in" hint="The rooms its commands work in" onClick={() => setRuling({ id: b.id, focus: "default" })}>
                  <span className="shrink-0 text-[13px] text-ink-muted">{whereText(def, channels)} ›</span>
                </CardRow>
                <CardRow title="Who can use it" onClick={() => setRuling({ id: b.id, focus: "default" })}>
                  <span className="shrink-0 text-[13px] text-ink-muted">{whoText(def, roles)} ›</span>
                </CardRow>
                <CardRow title="Read messages" hint={b.readMessages ? READ_MESSAGES.hint : "Off: it only hears its commands and button presses."}>
                  <Switch checked={b.readMessages} onChange={(v) => void setAccess(b.id, { readMessages: v })} status={saving === b.id ? "saving" : undefined} label="" aria-label="Read messages" />
                </CardRow>
                {(b.asksPostEvents || b.postEvents) && (
                  <CardRow title="Can post events" hint={POST_EVENTS.hint}>
                    <Switch checked={b.postEvents} onChange={(v) => void setAccess(b.id, { postEvents: v })} status={saving === b.id ? "saving" : undefined} label="" aria-label="Can post events" />
                  </CardRow>
                )}
                {b.role && (
                  <CardRow title="Role" hint="What the bot can see and do, like any member">
                    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-line bg-raised px-2.5 py-0.5 text-[12.5px] font-medium">
                      <span aria-hidden className="size-2 rounded-full" style={{ background: b.role.color ?? "var(--color-ink-muted)" }} />
                      {b.role.name}
                    </span>
                  </CardRow>
                )}
              </article>
              </Fragment>
            );
          })}
        </div>
      )}
      {ruled && <CommandRules slug={slug} bot={ruled} channels={channels} focus={ruling!.focus} onClose={() => setRuling(null)} onSaved={() => void reload()} />}
      <ConfirmModal
        open={!!removing}
        onClose={() => setRemoving(null)}
        title={`Remove ${removing?.name ?? "this bot"}?`}
        description="It leaves the community and its role goes. You can add it again with its invite link."
        confirmLabel="Remove bot"
        onConfirm={async () => {
          await api.delete(`/api/communities/${slug}/bots/${removing!.id}`);
          setRemoving(null);
          toast("Bot removed", "success");
          await reload();
          onRemoved?.();
        }}
      />
    </div>
  );
}

const COOLDOWN_CHOICES: [number, string][] = [[0, "No wait"], [10, "10 seconds"], [30, "30 seconds"], [60, "1 minute"], [300, "5 minutes"], [600, "10 minutes"], [3600, "1 hour"]];

type Where = "all" | "noGroups" | "chosen";
/** a rule being edited: `chosen` keeps "Chosen rooms or groups" picked while nothing is ticked yet */
type EditRule = BotCommandRuleDTO & { chosen?: boolean };
const whereOf = (r: EditRule): Where => (r.noGroups ? "noGroups" : r.chosen || r.channelIds.length || r.groupIds?.length ? "chosen" : "all");

/** who, where and how often for one rule: the bot's default, or one command's own */
function RuleFields({ r, set, roles, channels }: { r: EditRule; set: (patch: Partial<EditRule>) => void; roles: { id: string; name: string; color?: string | null }[]; channels: Hooks["channels"] }) {
  const where = whereOf(r);
  // rooms and groups in one list: the community's rooms, then each group (every room in it, or some of them)
  const groups = [...new Map(channels.filter((c) => c.groupId).map((c) => [c.groupId!, c.group!])).entries()];
  const lockedGroup = (gid: string) => channels.some((c) => c.groupId === gid && c.groupPrivate);
  const roomOptions: PickOption[] = [
    ...channels.filter((c) => !c.groupId).map((c) => ({ id: c.id, label: `#${c.name}`, section: "Rooms" })),
    ...groups.flatMap(([gid, gname]) => [
      { id: `g:${gid}`, label: `All of ${gname}`, section: gname, hint: "Every room in it, new ones too", locked: lockedGroup(gid) },
      ...(r.groupIds?.includes(gid) ? [] : channels.filter((c) => c.groupId === gid).map((c) => ({ id: c.id, label: `#${c.name}`, section: gname, indent: true, tag: gname, locked: !!c.groupPrivate }))),
    ]),
  ];
  const roomValue = [...r.channelIds, ...(r.groupIds ?? []).map((g) => `g:${g}`)];
  const setRooms = (next: string[]) => {
    const groupIds = next.filter((x) => x.startsWith("g:")).map((x) => x.slice(2));
    // a whole group picked: its single rooms aren't needed any more
    const inPicked = new Set(channels.filter((c) => c.groupId && groupIds.includes(c.groupId)).map((c) => c.id));
    set({ groupIds, channelIds: next.filter((x) => !x.startsWith("g:") && !inPicked.has(x)), chosen: true });
  };
  return (
    <>
      <SelectField label="Who can use it" value={r.who} onChange={(e) => set({ who: e.target.value as BotCommandRuleDTO["who"] })}>
        <option value="everyone">Everyone</option>
        <option value="mods">Owner, admins and moderators</option>
        <option value="roles">People with certain roles</option>
      </SelectField>
      {r.who === "roles" && (
        <PickList label="Roles" placeholder="Pick roles" startOpen={!r.roleIds.length} options={roles.map((ro) => ({ id: ro.id, label: ro.name, dot: ro.color ?? null }))} value={r.roleIds} onChange={(roleIds) => set({ roleIds })} empty="No roles yet. Make some in Roles." error={!r.roleIds.length ? "Pick at least one role." : undefined} />
      )}
      <SelectField label="Works in" value={where} onChange={(e) => { const w = e.target.value as Where; set(w === "all" ? { noGroups: false, channelIds: [], groupIds: [], chosen: false } : w === "noGroups" ? { noGroups: true, channelIds: [], groupIds: [], chosen: false } : { noGroups: false, chosen: true }); }}>
        <option value="all">All rooms</option>
        <option value="noGroups">All rooms except groups</option>
        <option value="chosen">Chosen rooms or groups</option>
      </SelectField>
      {where === "chosen" && (
        <PickList label="Rooms and groups" placeholder="Pick rooms or groups" startOpen={!roomValue.length} options={roomOptions} value={roomValue} onChange={setRooms} error={!r.channelIds.length && !r.groupIds?.length ? "Pick at least one room or group." : undefined} />
      )}
      <SelectField label="Each person can use it once every" value={r.cooldownSec} onChange={(e) => set({ cooldownSec: Number(e.target.value) })} hint="Stops one person filling a room with the bot's answers.">
        {COOLDOWN_CHOICES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </SelectField>
    </>
  );
}

/**
 * Who can use a bot and where (Dec 2026): its default for every command ("Works in", "Who can use it", how often),
 * then any command that needs its own. Everyone, every room, no wait unless set.
 */
function CommandRules({ slug, bot, channels, focus, onClose, onSaved }: { slug: string; bot: InstalledBot; channels: Hooks["channels"]; focus: "default" | "commands"; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const roles = useRoles(slug).data?.items ?? [];
  const [def, setDef] = useState<EditRule>(() => ({ ...plainRule(ALL), ...(bot.rules.find((r) => r.command === ALL) ?? {}) }));
  const [own, setOwn] = useState<Record<string, EditRule | null>>(() => Object.fromEntries(bot.commands.map((c) => { const r = bot.rules.find((x) => x.command === c.name && x.own); return [c.name, r ? { ...plainRule(c.name), ...r } : null]; })));
  const [busy, setBusy] = useState(false);
  const bad = (r: EditRule) => (r.who === "roles" && !r.roleIds.length ? "Pick at least one role, or choose Everyone." : whereOf(r) === "chosen" && !r.channelIds.length && !r.groupIds?.length ? "Pick at least one room or group." : null);
  async function save() {
    const all = [def, ...bot.commands.map((c) => own[c.name] ?? { ...def, command: c.name })];
    const problem = all.map(bad).find(Boolean);
    if (problem) return toast(problem, "error");
    setBusy(true);
    try {
      await api.patch(`/api/communities/${slug}/bots/${bot.id}`, { rules: all.map((r) => ({ command: r.command, who: r.who, roleIds: r.roleIds, channelIds: r.channelIds, groupIds: r.groupIds ?? [], noGroups: !!r.noGroups, cooldownSec: r.cooldownSec })) });
      toast("Saved", "success");
      onSaved();
      onClose();
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal open onClose={onClose} title={`Who can use ${bot.name}`} description="The owner, admins and moderators can always use it and never wait." size="lg">
      <div className="space-y-5">
        <section className="space-y-3 rounded-card border border-line p-4">
          <p className="text-sm font-semibold">Every command</p>
          <RuleFields r={def} set={(p) => setDef((r) => ({ ...r, ...p }))} roles={roles} channels={channels} />
        </section>
        {bot.commands.length > 0 && (
          <details open={focus === "commands"} className="rounded-card border border-line p-4">
            <summary className="cursor-pointer text-sm font-semibold">One command at a time</summary>
            <p className="mt-1 text-xs text-ink-muted">A command with its own limits ignores the ones above.</p>
            <div className="mt-3 space-y-3">
              {bot.commands.map((c) => {
                const r = own[c.name];
                return (
                  <section key={c.name} className="space-y-3 rounded-control border border-line p-3">
                    <label className="flex items-center gap-2">
                      <input type="checkbox" checked={!!r} onChange={(e) => setOwn((o) => ({ ...o, [c.name]: e.target.checked ? { ...def, command: c.name } : null }))} className="size-4 accent-[var(--accent-text)]" />
                      <span className="font-mono text-sm font-semibold">/{c.name}</span>
                      <span className="text-sm text-ink-muted">{r ? "its own limits" : "like every command"}</span>
                    </label>
                    {r && <RuleFields r={r} set={(p) => setOwn((o) => ({ ...o, [c.name]: { ...o[c.name]!, ...p } }))} roles={roles} channels={channels} />}
                  </section>
                );
              })}
            </div>
          </details>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={busy} onClick={() => void save()}>Save</Button>
        </div>
      </div>
    </Modal>
  );
}

export function BotTag() {
  return <span className="rounded bg-accent px-1 py-px font-mono text-[9.5px] leading-none font-bold tracking-wide text-accent-ink">BOT</span>;
}

/** Make a webhook, or (with `hook`) change its name, picture or room (Dec 2026: no more deleting and making it again). */
function NewWebhook({ slug, hook, channels, onClose, onMade }: { slug: string; hook?: Hook; channels: Hooks["channels"]; onClose: () => void; onMade: (name: string, url: string) => void }) {
  const toast = useToast();
  const [name, setName] = useState(hook?.name ?? "");
  const [channelId, setChannelId] = useState(hook?.channel?.id ?? channels[0]?.id ?? "");
  const [avatarUrl, setAvatarUrl] = useState(hook?.avatarUrl ?? "");
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <Modal open onClose={onClose} title={hook ? `Edit ${hook.name}` : "New webhook"} description={hook ? "Its link stays the same." : "Pick the channel it posts in and how its messages look."} size="sm">
      <form
        className="space-y-4"
        noValidate
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setErrors({});
          try {
            if (hook) {
              await api.patch(`/api/communities/${slug}/webhooks/${hook.id}`, { name: name.trim(), channelId, avatarUrl: avatarUrl || null });
              onMade(name.trim(), "");
            } else {
              const res = await api.post<Envelope<{ webhook: Hook; url: string }>>(`/api/communities/${slug}/webhooks`, { name: name.trim(), channelId, avatarUrl: avatarUrl || null });
              onMade(res.data.webhook.name, res.data.url);
            }
          } catch (err) {
            if (isApiError(err) && err.errors) setErrors(err.errors);
            toast(errorMessage(err), "error");
            setBusy(false);
          }
        }}
      >
        <TextField label="Name" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder="Event alerts" error={errors.name} />
        <RoomSelect label="Posts in" channels={channels} value={channelId} onChange={setChannelId} error={errors.channelId} />
        <ImageField kind="avatar" shape="round" light label="Picture (optional)" hint="PNG, JPG or WebP, under 1 MB." value={avatarUrl} onChange={setAvatarUrl} fallback={<Avatar name={name || "Bot"} size={64} />} />
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" loading={busy} disabled={!name.trim() || !channelId}>
            {hook ? "Save" : "Make webhook"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/** a room picker: the community's rooms, then each group's under its name (Dec 2026) */
function RoomSelect({ label, channels, value, onChange, error }: { label: string; channels: Hooks["channels"]; value: string; onChange: (id: string) => void; error?: string }) {
  const loose = channels.filter((c) => !c.group);
  const groups = [...new Set(channels.filter((c) => c.group).map((c) => c.group!))];
  return (
    <SelectField label={label} value={value} onChange={(e) => onChange(e.target.value)} error={error}>
      {loose.map((c) => (
        <option key={c.id} value={c.id}>#{c.name}</option>
      ))}
      {groups.map((g) => (
        <optgroup key={g} label={channels.some((c) => c.group === g && c.groupPrivate) ? `🔒 ${g} (private group)` : g}>
          {channels.filter((c) => c.group === g).map((c) => (
            <option key={c.id} value={c.id}>#{c.name}</option>
          ))}
        </optgroup>
      ))}
    </SelectField>
  );
}

/* ------------------------------ the cards (Dec 2026 redesign) ------------------------------ */

/** a card's top: picture, name with BOT, a line under it, how it's doing at the right, then ⋯ */
function CardHead({ name, avatarUrl, sub, status, menu, label, onBack }: { name: string; avatarUrl: string | null; sub: React.ReactNode; status: { tone: "good" | "bad" | "idle"; text: string }; menu: MenuEntry[]; label: string; /** its own page: the head is the page's top ("‹ Back", ⋯) and title */ onBack?: () => void }) {
  if (onBack) return <PageHead name={name} avatarUrl={avatarUrl} sub={sub} status={status} menu={menu} label={label} onBack={onBack} />;
  return (
    <div className="flex items-center gap-3 px-4 py-3.5">
      <Avatar name={name} src={avatarUrl} size={40} />
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5 text-[14px] font-semibold">
          <span className="truncate">{name}</span>
          <BotTag />
        </p>
        <p className="truncate text-xs text-ink-muted">{sub}</p>
      </div>
      <span className="hidden shrink-0 items-center gap-1.5 text-xs text-ink-muted sm:inline-flex">
        <span aria-hidden className={cx("size-[7px] rounded-full", status.tone === "good" ? "bg-[#5ee08a]" : status.tone === "bad" ? "bg-danger" : "bg-ink-muted/50")} />
        {status.text}
      </span>
      <Dropdown
        items={menu}
        align="right"
        width={200}
        label={label}
        trigger={({ props }) => (
          <button {...props} aria-label={label} className="inline-flex size-8 shrink-0 items-center justify-center rounded-control border border-line bg-raised text-ink-muted transition hover:text-ink">
            <Icon name="more" size={16} />
          </button>
        )}
      />
    </div>
  );
}

/** a bot's or webhook's own page, its top: "‹ Back" and ⋯, then its picture, name, BOT and how it's doing */
function PageHead({ name, avatarUrl, sub, status, menu, label, onBack }: { name: string; avatarUrl: string | null; sub: React.ReactNode; status: { tone: "good" | "bad" | "idle"; text: string }; menu: MenuEntry[]; label: string; onBack: () => void }) {
  useSubPageShown();
  return (
    <div>
      <div className="mb-4 flex min-h-9 items-center justify-between gap-2">
        <button type="button" onClick={onBack} className="-ml-2 inline-flex h-9 items-center gap-1 rounded-full px-2 text-[14px] font-semibold text-ink hover:bg-raised">
          <Icon name="arrow-left" size={15} /> Back
        </button>
        <Dropdown items={menu} align="right" width={200} label={label} trigger={({ props }) => <MoreButton label={label} {...props} />} />
      </div>
      <div className="mb-4 flex min-w-0 items-center gap-3">
        <Avatar name={name} src={avatarUrl} size={52} />
        <div className="min-w-0 flex-1">
          <p className="flex min-w-0 items-center gap-2">
            <span className="truncate text-xl font-semibold tracking-[-0.02em]">{name}</span>
            <BotTag />
          </p>
          <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[13px] text-ink-muted">
            <span aria-hidden className={cx("size-[7px] shrink-0 rounded-full", status.tone === "good" ? "bg-[#5ee08a]" : status.tone === "bad" ? "bg-danger" : "bg-ink-muted/50")} />
            <span className="shrink-0">{status.text}</span>
            <span className="truncate">· {sub}</span>
          </p>
        </div>
      </div>
    </div>
  );
}

/** one setting on a card: its name and a short line on the left, the switch (or value) at the right edge */
function CardRow({ title, hint, children, onClick }: { title: string; hint?: string; children: React.ReactNode; onClick?: () => void }) {
  const body = (
    <>
      <span className="min-w-0 flex-1">
        <span className="block text-[13.5px] font-semibold">{title}</span>
        {hint && <span className="block max-w-[52ch] text-xs text-ink-muted">{hint}</span>}
      </span>
      {children}
    </>
  );
  return onClick ? (
    <button type="button" onClick={onClick} className="flex w-full items-center gap-4 border-t border-line px-4 py-3 text-left transition hover:bg-raised/50">
      {body}
    </button>
  ) : (
    <div className="flex items-center gap-4 border-t border-line px-4 py-3">{body}</div>
  );
}

function WebhookCard({ h, now, busy, onRenew, onMass, onEdit, onDelete, onBack }: { h: Hook; now: Date | null; busy: "mass" | "renew" | null; onRenew: () => void; onMass: (on: boolean) => void; onEdit: () => void; onDelete: () => void; /** its own page: "‹ Back" at the top */ onBack?: () => void }) {
  const status = h.lastUsedAt && now ? { tone: "good" as const, text: `Last post ${relativeStamp(h.lastUsedAt, now)}` } : { tone: "idle" as const, text: "Not used yet" };
  return (
    <>
      <CardHead
        onBack={onBack}
        name={h.name}
        avatarUrl={h.avatarUrl}
        label={`${h.name} options`}
        sub={`Posts in ${h.channel ? roomLabel(h.channel) : "a deleted channel"} · made by ${h.createdBy?.displayName ?? "someone"}`}
        status={status}
        menu={[
          { label: "Edit", icon: "edit", onSelect: onEdit },
          { label: "Delete webhook", icon: "trash", danger: true, onSelect: onDelete },
        ]}
      />
    <article className="overflow-hidden rounded-card border border-line bg-surface [&>*:first-child]:border-t-0">
      <div className="border-t border-line px-4 py-3">
        <p className="mb-1.5 flex items-center justify-between gap-2 text-xs text-ink-muted">
          <span>Secret link (shown once when made)</span>
          <a href="#webhook-help" className="font-semibold text-accent-text hover:underline">How to use it</a>
        </p>
        <div className="flex items-center gap-2 rounded-control border border-line bg-raised py-1.5 pr-1.5 pl-3 font-mono text-[12px] text-ink-muted">
          <span className="min-w-0 flex-1 truncate">https://www.getklique.app/api/hooks/{h.id.slice(0, 8)}••••••••••••</span>
          <Button size="sm" onClick={onRenew} loading={busy === "renew"}>New link</Button>
        </div>
      </div>
      <CardRow title="Can ping @everyone and @here" hint="Off is safer if the link ever leaks.">
        <Switch checked={h.allowMassMention} onChange={onMass} status={busy === "mass" ? "saving" : undefined} label="" aria-label="Can ping @everyone and @here" />
      </CardRow>
    </article>
    </>
  );
}
