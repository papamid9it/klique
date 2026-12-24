"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import ApiClient, { errorMessage } from "@/app/ApiCore";
import { ChannelService } from "@/app/services/ChannelService";
import { useToast } from "@/components/providers/ToastProvider";
import { Button } from "@/components/ui/Button";
import { SelectField, Switch, TextArea, TextField } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { Row, Rows, SubPage } from "./SettingsList";
import { useSubPage } from "@/lib/hooks/useSubPage";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/States";
import { cx } from "@/components/ui/cx";
import { useApi } from "@/lib/hooks/useApi";
import type { Envelope } from "@/lib/types";

const api = new ApiClient();

interface Welcome {
  enabled: boolean;
  message: string;
  rules: string[];
  requireAccept: boolean;
  channels: { id: string; name: string; slug: string; note: string }[];
  greetChannelId: string | null;
  greetText: string;
  roles: { id: string; name: string; color: string | null; icon: string | null }[];
  me: { roleIds: string[]; needsRules: boolean; pending: boolean };
}

/** "1. Be kind\n2. …": the rules with their numbers, numbered as you type (Dec 2026) so nobody types their own */
const numbered = (rules: string[]) => (rules.length ? rules.map((r, i) => `${i + 1}. ${r}`).join("\n") : "1. ");
const stripNumber = (line: string) => line.replace(/^\s*\d+\s*[.)]\s?/, "");
const ruleLines = (text: string) => text.split("\n").map((l) => stripNumber(l).trim()).filter(Boolean);
function renumber(next: string, prev: string) {
  let rows = next.split("\n");
  // deleting into a number (its space gone) takes that line away, so a line can still be removed
  if (next.length < prev.length) rows = rows.filter((l, i) => !(/^\s*\d+[.)]$/.test(l) && i > 0));
  return rows.map((l, i) => `${i + 1}. ${stripNumber(l)}`).join("\n");
}

/**
 * What a new member sees once: the owner's message, the rules (tick to accept, when required before posting), roles
 * to give yourself, and channels to start in. Closing it without accepting is fine; posting just waits.
 */
/** a community's welcome screen, fetched (also ahead of time, on joining: CommunityView) */
export const fetchWelcome = (slug: string) => api.get<Envelope<Welcome>>(`/api/communities/${slug}/welcome`);

export function WelcomeModal({ slug, name, onClose, onDone }: { slug: string; name: string; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const { data, loading, error, reload } = useApi(() => fetchWelcome(slug), [slug], { key: `welcome:${slug}` });
  const [agree, setAgree] = useState(false);
  const [roles, setRoles] = useState<Set<string> | null>(null);
  const [busy, setBusy] = useState(false);
  const picked = roles ?? new Set(data?.me.roleIds ?? []);
  const mustAccept = !!data && data.requireAccept && data.rules.length > 0 && data.me.needsRules;
  async function finish() {
    setBusy(true);
    try {
      await api.post(`/api/communities/${slug}/welcome/accept`, { acceptRules: agree || !mustAccept, roleIds: [...picked].filter((id) => data?.roles.some((r) => r.id === id)) });
      onDone();
    } catch (e) {
      toast(errorMessage(e), "error");
      setBusy(false);
    }
  }
  return (
    <Modal open onClose={onClose} title={`Welcome to ${name}`} size="lg">
      {loading && !data ? (
        <Skeleton className="h-60 w-full" />
      ) : error || !data ? (
        <ErrorState message={error} onRetry={reload} />
      ) : (
        <div className="space-y-6">
          {data.message && <p className="text-[15px] leading-relaxed whitespace-pre-wrap">{data.message}</p>}
          {data.rules.length > 0 && (
            <section>
              <h3 className="eyebrow mb-2">The rules</h3>
              <ol className="space-y-2">
                {data.rules.map((r, i) => (
                  <li key={i} className="flex gap-3 rounded-control bg-raised p-3 text-sm">
                    <span className="font-mono text-xs text-ink-muted">{i + 1}</span>
                    <span className="whitespace-pre-wrap">{r}</span>
                  </li>
                ))}
              </ol>
              {mustAccept && (
                <label className="mt-3 flex cursor-pointer items-center gap-2 text-sm font-medium">
                  <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="size-4 accent-[var(--accent-text)]" /> I&apos;ve read the rules and I&apos;ll follow them
                </label>
              )}
            </section>
          )}
          {data.roles.length > 0 && (
            <section>
              <h3 className="eyebrow mb-2">Pick your roles</h3>
              <div className="flex flex-wrap gap-2">
                {data.roles.map((r) => {
                  const on = picked.has(r.id);
                  return (
                    <button
                      key={r.id}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setRoles(() => { const n = new Set(picked); if (on) n.delete(r.id); else n.add(r.id); return n; })}
                      className={cx("inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-medium transition", on ? "border-accent-text bg-accent/15" : "border-line text-ink-muted hover:text-ink")}
                    >
                      <span aria-hidden="true" className="size-2.5 rounded-full" style={{ background: r.color ?? "var(--ink-muted)" }} />
                      {r.icon && <span aria-hidden="true">{r.icon}</span>}
                      {r.name}
                      {on && <Icon name="check" size={13} />}
                    </button>
                  );
                })}
              </div>
            </section>
          )}
          {data.channels.length > 0 && (
            <section>
              <h3 className="eyebrow mb-2">Start here</h3>
              <ul className="grid gap-2 sm:grid-cols-2">
                {data.channels.map((c) => (
                  <li key={c.id}>
                    <Link href={`/communities/${slug}?c=${c.slug}`} onClick={() => !mustAccept && void finish()} className="block rounded-control border border-line p-3 transition hover:border-ink-muted/60">
                      <span className="block text-sm font-semibold"># {c.name}</span>
                      {c.note && <span className="block text-xs text-ink-muted">{c.note}</span>}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <div className="flex justify-end gap-2">
            {!mustAccept && <Button onClick={onClose}>Later</Button>}
            <Button variant="primary" loading={busy} disabled={mustAccept && !agree} onClick={() => void finish()}>
              {mustAccept ? "Accept and join in" : "Let's go"}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}


/**
 * Community settings → Welcome message (Dec 2026, like Groups): the switch, then a short list (Message, Rules, Roles
 * to pick, Start here, Greeting in chat), each with what it's set to; a row opens its own page ("‹ Back", Save).
 * Switches save the moment they change.
 */
export function WelcomePanel({ slug, name }: { slug: string; name: string }) {
  const toast = useToast();
  const { data, loading, error, reload, setData } = useApi(() => api.get<Envelope<Welcome>>(`/api/communities/${slug}/welcome`), [slug], { key: `welcome-edit:${slug}` });
  const channels = useApi(() => ChannelService.list({ slug }), [slug], { key: `channels:${slug}` });
  const [w, setW] = useState<Omit<Welcome, "roles" | "me"> | null>(null);
  const [rulesText, setRulesText] = useState("");
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(false);
  // which part's page is open (?page=message|rules|roles|start|greet)
  const sub = useSubPage();
  useEffect(() => {
    if (!data) return;
    setW({ enabled: data.enabled, message: data.message, rules: data.rules, requireAccept: data.requireAccept, channels: data.channels, greetChannelId: data.greetChannelId, greetText: data.greetText });
    setRulesText(numbered(data.rules));
  }, [data]);
  if ((loading && !data) || (data && !w)) return <Skeleton className="h-80 w-full rounded-card" />;
  if (error || !data || !w) return <ErrorState message={error} onRetry={reload} />;
  const list = (channels.data?.channels ?? []).filter((c) => c.type !== "voice" && !c.thread);
  const bodyOf = (x: typeof w, rules: string) => ({ ...x, rules: ruleLines(rules).slice(0, 20), channels: x.channels.map((c) => ({ channelId: c.id, note: c.note })) });
  const set = (patch: Partial<typeof w>) => setW({ ...w, ...patch });
  const reset = () => {
    setW({ enabled: data.enabled, message: data.message, rules: data.rules, requireAccept: data.requireAccept, channels: data.channels, greetChannelId: data.greetChannelId, greetText: data.greetText });
    setRulesText(numbered(data.rules));
  };

  /** saves everything as it is now (with `patch`: a switch, saved the moment it's flipped) */
  async function save(patch?: Partial<typeof w>, done?: () => void) {
    const next = { ...w!, ...patch };
    if (patch) setW(next);
    setBusy(true);
    try {
      await api.put(`/api/communities/${slug}/welcome`, bodyOf(next, rulesText));
      // the list shows it straight away; the server's copy follows
      setData((d) => (d ? { ...d, ...next, rules: ruleLines(rulesText).slice(0, 20) } : d));
      toast("Saved", "success");
      done?.();
      void reload();
    } catch (e) {
      if (patch) setW(w);
      toast(errorMessage(e), "error");
    } finally {
      setBusy(false);
    }
  }
  const back = () => {
    reset();
    sub.back();
  };
  const saveTop = (
    <button type="button" onClick={() => void save(undefined, sub.back)} disabled={busy} className="inline-flex h-9 items-center gap-1.5 rounded-full bg-accent px-4 text-[13px] font-extrabold text-accent-ink transition hover:opacity-90 disabled:opacity-40">
      {busy ? <span aria-hidden className="size-3.5 animate-spin rounded-full border-2 border-accent-ink/30 border-t-accent-ink" /> : null}
      Save
    </button>
  );
  const greetRoom = list.find((x) => x.id === w.greetChannelId);
  const firstLine = (t: string) => t.trim().split("\n")[0] ?? "";

  if (sub.page === "message")
    return (
      <SubPage title="Message" line="The first thing new members read." onBack={back} action={saveTop}>
        <TextArea label="Welcome message" value={w.message} onChange={(e) => set({ message: e.target.value })} rows={6} maxLength={1000} counter={1000} placeholder={`Welcome to ${name}! We skate Freedom Park every Sunday…`} />
      </SubPage>
    );
  if (sub.page === "rules")
    return (
      <SubPage title="Rules" line="Numbered for you. Up to 20." onBack={back} action={saveTop}>
        <TextArea maxLength={6000} label="One rule per line" value={rulesText} onChange={(e) => setRulesText(renumber(e.target.value, rulesText))} rows={8} placeholder={"1. Be kind.\n2. No selling without asking an admin.\n3. No spam."} />
        <Switch checked={w.requireAccept} onChange={(v) => void save({ requireAccept: v })} label="Must accept before posting" hint="Until then they can read, not post. Owners and admins never need to." />
      </SubPage>
    );
  if (sub.page === "roles")
    return (
      <SubPage title="Roles to pick" line="Roles with “Members can give it to themselves” switched on, in Roles." onBack={back}>
        {data.roles.length ? (
          <Rows>
            {data.roles.map((r) => (
              <Row key={r.id} dot={r.color} title={`${r.icon ? `${r.icon} ` : ""}${r.name}`} />
            ))}
          </Rows>
        ) : (
          <p className="rounded-card border border-dashed border-line px-4 py-6 text-center text-[14px] text-ink-muted">None yet. In Roles, open a role and switch on “Members can give it to themselves”.</p>
        )}
      </SubPage>
    );
  if (sub.page === "start")
    return (
      <SubPage title="Start here" line="Up to 5 rooms to point new members to." onBack={back} action={saveTop}>
        {w.channels.length > 0 && (
          <Rows>
            {w.channels.map((c, i) => (
              <li key={c.id} className="flex items-center gap-2 px-4 py-2.5">
                <span className="w-28 shrink-0 truncate text-[15px] font-semibold">#{c.name}</span>
                <input value={c.note} maxLength={120} onChange={(e) => set({ channels: w.channels.map((x, j) => (j === i ? { ...x, note: e.target.value } : x)) })} placeholder="What it's for (optional)" aria-label={`Note for #${c.name}`} className="h-9 min-w-0 flex-1 rounded-control border border-line bg-raised px-3 text-sm" />
                <button type="button" onClick={() => set({ channels: w.channels.filter((_, j) => j !== i) })} aria-label={`Remove #${c.name}`} className="inline-flex size-8 shrink-0 items-center justify-center rounded-full text-ink-muted hover:bg-raised hover:text-ink">
                  <Icon name="x" size={15} />
                </button>
              </li>
            ))}
          </Rows>
        )}
        {w.channels.length < 5 && (
          <SelectField
            label="Add a room"
            value=""
            onChange={(e) => {
              const ch = list.find((x) => x.id === e.target.value);
              if (ch) set({ channels: [...w.channels, { id: ch.id, name: ch.name, slug: ch.slug, note: "" }] });
            }}
          >
            <option value="">Pick a room</option>
            {list.filter((x) => !w.channels.some((c) => c.id === x.id)).map((x) => (
              <option key={x.id} value={x.id}>
                #{x.name}
              </option>
            ))}
          </SelectField>
        )}
      </SubPage>
    );
  if (sub.page === "greet")
    return (
      <SubPage title="Greeting in chat" line="A hello posted for each new member. Works with or without the welcome screen." onBack={back} action={saveTop}>
        <SelectField label="Post it in" value={w.greetChannelId ?? ""} onChange={(e) => set({ greetChannelId: e.target.value || null })}>
          <option value="">Off: no greeting</option>
          {list.map((x) => (
            <option key={x.id} value={x.id}>
              #{x.name}
            </option>
          ))}
        </SelectField>
        {w.greetChannelId && (
          <>
            <TextField label="Message" value={w.greetText} onChange={(e) => set({ greetText: e.target.value })} maxLength={300} placeholder="Welcome {user}! 👋" hint="{user} becomes their @username, {name} their name." />
            <div className="rounded-card border border-line bg-raised/50 p-3">
              <p className="eyebrow mb-1.5">How it looks in #{greetRoom?.name ?? "the room"}</p>
              <p className="text-[15px] break-words">
                {greetPreview(w.greetText, name).map((part, i) =>
                  part.mention ? (
                    <span key={i} className="rounded bg-accent/15 px-1 font-semibold text-accent-text">
                      {part.text}
                    </span>
                  ) : (
                    <span key={i}>{part.text}</span>
                  ),
                )}
              </p>
            </div>
          </>
        )}
      </SubPage>
    );

  const n = data.rules.length;
  return (
    <div className="space-y-4">
      <Rows>
        <li className="flex items-center gap-3 px-4 py-3">
          <div className="min-w-0 flex-1">
            <Switch checked={w.enabled} onChange={(v) => void save({ enabled: v })} label="Welcome screen" hint="Shown once to each new member." />
          </div>
          {w.enabled && (
            <Button size="sm" onClick={() => setPreview(true)}>
              <Icon name="eye" size={14} /> Preview
            </Button>
          )}
        </li>
      </Rows>
      {w.enabled && (
        <Rows>
          <Row icon="message" title="Message" sub={firstLine(data.message) || "Not written yet"} onClick={() => sub.open("message")} />
          <Row icon="check" title="Rules" sub={n ? `${n} ${n === 1 ? "rule" : "rules"}${data.requireAccept ? " · must accept" : ""}` : "None"} onClick={() => sub.open("rules")} />
          <Row icon="shield" title="Roles to pick" sub={data.roles.length ? data.roles.map((r) => r.name).join(", ") : "None"} onClick={() => sub.open("roles")} />
          <Row icon="hash" title="Start here" sub={data.channels.length ? data.channels.map((c) => `#${c.name}`).join(", ") : "No rooms picked"} onClick={() => sub.open("start")} />
        </Rows>
      )}
      <Rows>
        <Row icon="heart" title="Greeting in chat" sub={data.greetChannelId ? `On · #${list.find((x) => x.id === data.greetChannelId)?.name ?? "a room"}` : "Off"} onClick={() => sub.open("greet")} />
      </Rows>
      {preview && <WelcomeModal slug={slug} name={name} onClose={() => setPreview(false)} onDone={() => setPreview(false)} />}
    </div>
  );
}

/** The greeting as it will read, with a sample person: {user} becomes a highlighted @username. */
function greetPreview(text: string, community: string): { text: string; mention?: boolean }[] {
  const filled = (text.trim() || "Welcome {user}! 👋").replace(/\{name\}/g, "Ada").replace(/\{community\}/g, community);
  return filled.split(/(\{user\})/g).filter(Boolean).map((p) => (p === "{user}" ? { text: "@username", mention: true } : { text: p }));
}
