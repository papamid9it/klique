"use client";

import { useEffect, useState } from "react";
import ApiClient, { errorMessage } from "@/app/ApiCore";
import { ChannelService } from "@/app/services/ChannelService";
import { useToast } from "@/components/providers/ToastProvider";
import { Button } from "@/components/ui/Button";
import { SelectField, Switch, TextArea, TextField } from "@/components/ui/Field";
import { Row, Rows, SubPage } from "./SettingsList";
import { useSubPage } from "@/lib/hooks/useSubPage";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/States";
import { formatTime } from "@/lib/format";
import { useApi } from "@/lib/hooks/useApi";
import type { AutoModAction, AutoModConfig } from "@/lib/automod";
import type { Envelope } from "@/lib/types";
import { RoleChip, useRoles } from "./RolesPanel";
import { Icon } from "@/components/ui/Icon";
import { cx } from "@/components/ui/cx";

const api = new ApiClient();
type State = { config: AutoModConfig; raidUntil: string | null; raidMode: "pause" | "approval" | null };

const TIMEOUT_CHOICES = [
  [0, "No timeout"],
  [60, "60 seconds"],
  [300, "5 minutes"],
  [600, "10 minutes"],
  [3600, "1 hour"],
  [86_400, "1 day"],
  [604_800, "1 week"],
] as const;

/** What a rule does when it fires: block, alert, time out. */
function ActionPicker({ value, onChange, canAlert }: { value: AutoModAction; onChange: (a: AutoModAction) => void; canAlert: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-control bg-raised/60 px-3 py-2 text-[13px]">
      <label className="inline-flex items-center gap-2">
        <input type="checkbox" checked={value.block} onChange={(e) => onChange({ ...value, block: e.target.checked })} className="size-4 accent-[var(--accent-text)]" /> Block it
      </label>
      <label className="inline-flex items-center gap-2" title={canAlert ? undefined : "Pick an alert channel first"}>
        <input type="checkbox" checked={value.alert} disabled={!canAlert} onChange={(e) => onChange({ ...value, alert: e.target.checked })} className="size-4 accent-[var(--accent-text)]" /> Alert mods
      </label>
      <select value={value.timeoutSec} onChange={(e) => onChange({ ...value, timeoutSec: Number(e.target.value) })} aria-label="Time them out" className="h-8 rounded-control border border-line bg-surface px-2 text-[13px]">
        {TIMEOUT_CHOICES.map(([s, l]) => (
          <option key={s} value={s}>
            {l}
          </option>
        ))}
      </select>
    </div>
  );
}

type Level = "relaxed" | "balanced" | "strict";
const a = (block: boolean, alert: boolean, timeoutSec = 0) => ({ block, alert, timeoutSec });
/** The three ready-made strengths, the same as the app's: what each switches on (alerts, skipped roles and channels, and word lists stay yours) */
function preset(level: Level, cfg: AutoModConfig): AutoModConfig {
  const base = { ...cfg, enabled: true };
  if (level === "relaxed")
    return { ...base, links: { ...cfg.links, on: true, scamFilter: true, blockAll: false, newMemberMinutes: 0, action: a(true, true) }, mentions: { on: true, max: 15, action: a(true, true) }, flood: { on: false, repeats: 5, action: a(true, false) }, raid: { ...cfg.raid, on: false } };
  if (level === "balanced")
    return { ...base, links: { ...cfg.links, on: true, scamFilter: true, blockAll: false, newMemberMinutes: 10, action: a(true, true) }, mentions: { on: true, max: 8, action: a(true, true, 600) }, flood: { on: true, repeats: 4, action: a(true, false, 300) }, raid: { ...cfg.raid, on: true, joins: 15, minutes: 5, mode: "approval", lockMinutes: 30 } };
  return { ...base, links: { ...cfg.links, on: true, scamFilter: true, blockAll: true, newMemberMinutes: 60, action: a(true, true) }, words: { ...cfg.words, on: true }, mentions: { on: true, max: 5, action: a(true, true, 600) }, flood: { on: true, repeats: 3, action: a(true, false, 600) }, raid: { ...cfg.raid, on: true, joins: 10, minutes: 5, mode: "approval", lockMinutes: 60 } };
}
/** which strength these settings are, if they match one exactly */
function levelOf(cfg: AutoModConfig): Level | "custom" {
  const key = (c: AutoModConfig) => JSON.stringify([c.links.scamFilter, c.links.blockAll, c.links.newMemberMinutes, c.links.on, c.mentions, c.flood, c.raid.on, c.raid.on ? [c.raid.joins, c.raid.minutes, c.raid.mode, c.raid.lockMinutes] : null]);
  for (const l of ["relaxed", "balanced", "strict"] as Level[]) if (key(preset(l, cfg)) === key(cfg)) return l;
  return "custom";
}

const lines = (s: string) => s.split(/[\n,]/).map((x) => x.trim()).filter(Boolean);
/** the selected strength, in one short line */
const LEVEL_LINE: Record<Level | "custom", string> = {
  relaxed: "Blocks scam links and mass pings.",
  balanced: "Also: new members wait to post links, spam gets muted, big join waves need approval.",
  strict: "Also: no links at all, and your banned words are on.",
  custom: "Your own mix. Pick one to use it instead.",
};
const short = (sec: number) => (sec >= 604_800 ? `${sec / 604_800} week` : sec >= 86_400 ? `${sec / 86_400} day` : sec >= 3600 ? `${sec / 3600} h` : sec >= 60 ? `${sec / 60} min` : `${sec} s`);
const shortMin = (m: number) => short(m * 60);
/** what a rule does, in a few words */
const actionText = (x: AutoModAction) => (x.timeoutSec ? `time out ${short(x.timeoutSec)}` : x.block ? "block" : x.alert ? "alert mods" : "nothing");

/**
 * Community settings → Auto-filters (Dec 2026, like Groups): the switch and how strict (both save at once), where alerts
 * go, then one row per rule with what it's set to; a row opens its own page (‹ Back; switches save at once, the rest
 * with Save at the top). Rules are checked on every chat message, board post and comment, and feed post and comment.
 */
export function AutoModPanel({ slug }: { slug: string }) {
  const toast = useToast();
  const { data, loading, error, reload, setData } = useApi(() => api.get<Envelope<State>>(`/api/communities/${slug}/automod`), [slug], { key: `automod:${slug}` });
  const channels = useApi(() => ChannelService.list({ slug }), [slug], { key: `channels:${slug}` });
  const roles = useRoles(slug);
  const [cfg, setCfg] = useState<AutoModConfig | null>(null);
  const [words, setWords] = useState("");
  const [blockList, setBlockList] = useState("");
  const [busy, setBusy] = useState(false);
  // which rule's page is open (?page=links|words|mentions|flood|raid|skip)
  const sub = useSubPage();
  useEffect(() => {
    if (!data) return;
    setCfg(data.config);
    setWords(data.config.words.list.join("\n"));
    setBlockList(data.config.links.blockList.join("\n"));
  }, [data]);
  if ((loading && !data) || (data && !cfg)) return <Skeleton className="h-80 w-full rounded-card" />;
  if (error || !data || !cfg) return <ErrorState message={error} onRetry={reload} />;

  const withLists = (c: AutoModConfig): AutoModConfig => ({ ...c, words: { ...c.words, list: lines(words) }, links: { ...c.links, blockList: lines(blockList) } });
  const textChannels = (channels.data?.channels ?? []).filter((c) => c.type !== "voice" && !c.thread);
  const canAlert = !!cfg.alertChannelId;
  const roleList = (roles.data?.items ?? []).filter((r) => r.builtin !== "admin");
  const toggleIn = (list: string[], id: string, on: boolean) => (on ? [...new Set([...list, id])] : list.filter((x) => x !== id));
  const reset = () => {
    setCfg(data.config);
    setWords(data.config.words.list.join("\n"));
    setBlockList(data.config.links.blockList.join("\n"));
  };

  /** saves the settings (`next`: a switch or choice, saved the moment it changes; back to how it was if it fails) */
  async function save(next: AutoModConfig = cfg!, then?: () => void) {
    const was = cfg;
    const body = withLists(next);
    setCfg(next);
    setBusy(true);
    try {
      await api.put(`/api/communities/${slug}/automod`, body);
      setData((d) => (d ? { ...d, config: body } : d));
      toast(body.enabled ? "Saved" : "Auto-filters are off", "success");
      then?.();
      void reload();
    } catch (e) {
      setCfg(was);
      toast(errorMessage(e), "error");
    } finally {
      setBusy(false);
    }
  }
  const put = <K extends keyof AutoModConfig>(k: K, v: AutoModConfig[K]) => setCfg({ ...cfg, [k]: v });
  /** a switch: saved now */
  const flip = <K extends keyof AutoModConfig>(k: K, v: AutoModConfig[K]) => void save({ ...cfg, [k]: v });
  async function endLock() {
    try {
      await api.delete(`/api/communities/${slug}/automod/raid`);
      toast("Joining is back to normal", "success");
      await reload();
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  }
  const back = () => {
    reset();
    sub.back();
  };
  const saveTop = (
    <button type="button" onClick={() => void save(cfg, sub.back)} disabled={busy} className="inline-flex h-9 items-center gap-1.5 rounded-full bg-accent px-4 text-[13px] font-extrabold text-accent-ink transition hover:opacity-90 disabled:opacity-40">
      {busy ? <span aria-hidden className="size-3.5 animate-spin rounded-full border-2 border-accent-ink/30 border-t-accent-ink" /> : null}
      Save
    </button>
  );
  const what = (value: AutoModAction, onChange: (x: AutoModAction) => void) => (
    <div>
      <p className="mb-1.5 text-[13px] font-semibold">What happens</p>
      <ActionPicker value={value} onChange={onChange} canAlert={canAlert} />
    </div>
  );
  const banner = data.raidUntil && (
    <div role="status" className="mb-4 flex flex-wrap items-center gap-3 rounded-card border border-danger/40 bg-danger/10 p-4 text-sm">
      <span className="flex-1">
        <strong>Joining is locked</strong> until {formatTime(data.raidUntil)}: {data.raidMode === "pause" ? "nobody can join." : "new people have to ask."}
      </span>
      <Button size="sm" onClick={() => void endLock()}>
        End it now
      </Button>
    </div>
  );

  if (sub.page === "links")
    return (
      <SubPage title="Links" onBack={back} action={saveTop}>
        <Switch checked={cfg.links.on} onChange={(v) => flip("links", { ...cfg.links, on: v })} label="Check links" />
        <Switch checked={cfg.links.scamFilter} onChange={(v) => flip("links", { ...cfg.links, scamFilter: v })} label="Catch common scams" hint="Fake giveaways, “double your money”, fake logins." />
        <Switch checked={cfg.links.blockAll} onChange={(v) => flip("links", { ...cfg.links, blockAll: v })} label="Block all links" hint="Admins and the roles you skip still can." />
        <SelectField label="Links from new members" value={cfg.links.newMemberMinutes} onChange={(e) => put("links", { ...cfg.links, newMemberMinutes: Number(e.target.value) })}>
          {[[0, "Allowed"], [10, "Not in their first 10 minutes"], [60, "Not in their first hour"], [1440, "Not in their first day"], [10_080, "Not in their first week"]].map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </SelectField>
        <TextArea maxLength={20000} label="Blocked sites" value={blockList} onChange={(e) => setBlockList(e.target.value)} rows={3} placeholder={"example.com\nbit.ly"} hint="One per line." />
        {what(cfg.links.action, (x) => put("links", { ...cfg.links, action: x }))}
      </SubPage>
    );
  if (sub.page === "words")
    return (
      <SubPage title="Banned words" onBack={back} action={saveTop}>
        <Switch checked={cfg.words.on} onChange={(v) => flip("words", { ...cfg.words, on: v })} label="Check for banned words" />
        <TextArea maxLength={30000} label="Words" value={words} onChange={(e) => setWords(e.target.value)} rows={6} placeholder={"one per line\nscam*"} hint="Any case. scam* also catches scammer." />
        {what(cfg.words.action, (x) => put("words", { ...cfg.words, action: x }))}
      </SubPage>
    );
  if (sub.page === "mentions")
    return (
      <SubPage title="Mass mentions" onBack={back} action={saveTop}>
        <Switch checked={cfg.mentions.on} onChange={(v) => flip("mentions", { ...cfg.mentions, on: v })} label="Stop pinging lots of people" />
        <div className="max-w-[12rem]">
          <TextField label="More than this many @people" type="number" min={2} max={50} value={cfg.mentions.max} onChange={(e) => put("mentions", { ...cfg.mentions, max: Number(e.target.value) || 8 })} />
        </div>
        {what(cfg.mentions.action, (x) => put("mentions", { ...cfg.mentions, action: x }))}
      </SubPage>
    );
  if (sub.page === "flood")
    return (
      <SubPage title="Repeated messages" onBack={back} action={saveTop}>
        <Switch checked={cfg.flood.on} onChange={(v) => flip("flood", { ...cfg.flood, on: v })} label="Stop the same message again and again" hint="Within 2 minutes." />
        <div className="max-w-[12rem]">
          <TextField label="Times" type="number" min={2} max={20} value={cfg.flood.repeats} onChange={(e) => put("flood", { ...cfg.flood, repeats: Number(e.target.value) || 4 })} />
        </div>
        {what(cfg.flood.action, (x) => put("flood", { ...cfg.flood, action: x }))}
      </SubPage>
    );
  if (sub.page === "raid")
    return (
      <SubPage title="Raids" line="Lots of people joining at once." onBack={back} action={saveTop}>
        {banner}
        <Switch checked={cfg.raid.on} onChange={(v) => flip("raid", { ...cfg.raid, on: v })} label="Watch for raids" />
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label="Joins" type="number" min={3} max={500} value={cfg.raid.joins} onChange={(e) => put("raid", { ...cfg.raid, joins: Number(e.target.value) || 15 })} />
          <TextField label="Within (minutes)" type="number" min={1} max={120} value={cfg.raid.minutes} onChange={(e) => put("raid", { ...cfg.raid, minutes: Number(e.target.value) || 5 })} />
          <SelectField label="Then" value={cfg.raid.mode} onChange={(e) => put("raid", { ...cfg.raid, mode: e.target.value as "pause" | "approval" })}>
            <option value="approval">New people have to ask to join</option>
            <option value="pause">Pause joining</option>
          </SelectField>
          <SelectField label="For" value={cfg.raid.lockMinutes} onChange={(e) => put("raid", { ...cfg.raid, lockMinutes: Number(e.target.value) })}>
            {[[15, "15 minutes"], [30, "30 minutes"], [60, "1 hour"], [180, "3 hours"], [720, "12 hours"], [1440, "1 day"]].map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </SelectField>
        </div>
      </SubPage>
    );
  if (sub.page === "skip")
    return (
      <SubPage title="Skip these" line="People with these roles, and these rooms, aren't checked." onBack={back} action={saveTop}>
        {roleList.length > 0 && (
          <div>
            <p className="mb-1.5 text-[13px] font-semibold">Roles</p>
            <div className="flex flex-wrap gap-2">
              {roleList.map((r) => (
                <label key={r.id} className="inline-flex cursor-pointer items-center gap-2">
                  <input type="checkbox" checked={cfg.exemptRoleIds.includes(r.id)} onChange={(e) => put("exemptRoleIds", toggleIn(cfg.exemptRoleIds, r.id, e.target.checked))} className="size-4 accent-[var(--accent-text)]" />
                  <RoleChip role={r} />
                </label>
              ))}
            </div>
          </div>
        )}
        <div>
          <p className="mb-1.5 text-[13px] font-semibold">Rooms</p>
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            {textChannels.map((c) => (
              <label key={c.id} className="inline-flex cursor-pointer items-center gap-2 text-sm">
                <input type="checkbox" checked={cfg.exemptChannelIds.includes(c.id)} onChange={(e) => put("exemptChannelIds", toggleIn(cfg.exemptChannelIds, c.id, e.target.checked))} className="size-4 accent-[var(--accent-text)]" />#{c.name}
              </label>
            ))}
          </div>
        </div>
      </SubPage>
    );

  // the list: what's saved
  const saved = data.config;
  const level = levelOf(saved);
  const L = saved.links;
  const linksLine = !L.on ? "Off" : [L.blockAll ? "All links blocked" : L.scamFilter ? "Scam links blocked" : "On", L.newMemberMinutes ? `new members wait ${shortMin(L.newMemberMinutes)}` : null, L.blockList.length ? `${L.blockList.length} ${L.blockList.length === 1 ? "site" : "sites"} blocked` : null].filter(Boolean).join(" · ");
  const skipped = [...roleList.filter((r) => saved.exemptRoleIds.includes(r.id)).map((r) => r.name), ...textChannels.filter((c) => saved.exemptChannelIds.includes(c.id)).map((c) => `#${c.name}`)];
  return (
    <div className="space-y-4">
      {banner}
      <Rows>
        <li className="px-4 py-3">
          <Switch checked={cfg.enabled} onChange={(v) => void save(v && levelOf(cfg) === "custom" && !saved.enabled ? preset("balanced", cfg) : { ...cfg, enabled: v })} label="Auto-filters on" />
        </li>
      </Rows>
      <div className={cx("space-y-4", !saved.enabled && "pointer-events-none opacity-50")}>
        <div>
          <p className="mb-1.5 px-1 text-[12px] font-bold tracking-wide text-ink-muted uppercase">How strict?</p>
          <div role="radiogroup" aria-label="How strict?" className="grid grid-cols-3 gap-1 rounded-full border border-line bg-surface p-1">
            {(["relaxed", "balanced", "strict"] as Level[]).map((l) => (
              <button key={l} type="button" role="radio" aria-checked={level === l} onClick={() => level !== l && void save(preset(l, cfg))} className={cx("h-9 rounded-full px-2 text-[13px] font-bold transition", level === l ? "bg-ink text-canvas" : "text-ink-muted hover:text-ink")}>
                {l === "relaxed" ? "Relaxed" : l === "balanced" ? "Balanced" : "Strict"}
              </button>
            ))}
          </div>
          <p className="mt-1.5 px-1 text-[13px] text-ink-muted">
            {level === "balanced" && <span className="mr-1.5 rounded-[5px] bg-accent px-1.5 text-[12px] font-bold text-accent-ink">Recommended</span>}
            {level === "custom" && <span className="mr-1.5 font-semibold text-ink">Custom.</span>}
            {LEVEL_LINE[level]}
          </p>
        </div>
        <Rows>
          <li className="flex items-center gap-3 px-4 py-2.5">
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-raised text-ink-muted">
              <Icon name="bell" size={17} />
            </span>
            <span className="min-w-0 flex-1 text-[15px] font-semibold">Alerts go to</span>
            <select value={cfg.alertChannelId ?? ""} onChange={(e) => void save({ ...cfg, alertChannelId: e.target.value || null })} aria-label="Alerts go to" className="h-9 max-w-[45%] rounded-control border border-line bg-raised px-2 text-[14px]">
              <option value="">No alerts</option>
              {textChannels.map((c) => (
                <option key={c.id} value={c.id}>
                  #{c.name}
                </option>
              ))}
            </select>
          </li>
        </Rows>
        <Rows>
          <Row icon="link" title="Links" sub={linksLine} onClick={() => sub.open("links")} />
          <Row icon="ban" title="Banned words" sub={saved.words.on ? `${saved.words.list.length} ${saved.words.list.length === 1 ? "word" : "words"} · ${actionText(saved.words.action)}` : "Off"} onClick={() => sub.open("words")} />
          <Row icon="megaphone" title="Mass mentions" sub={saved.mentions.on ? `More than ${saved.mentions.max} · ${actionText(saved.mentions.action)}` : "Off"} onClick={() => sub.open("mentions")} />
          <Row icon="copy" title="Repeated messages" sub={saved.flood.on ? `${saved.flood.repeats} times · ${actionText(saved.flood.action)}` : "Off"} onClick={() => sub.open("flood")} />
          <Row icon="users" title="Raids" sub={saved.raid.on ? `${saved.raid.joins} joins in ${saved.raid.minutes} min → ${saved.raid.mode === "pause" ? "pause joining" : "ask to join"}` : "Off"} onClick={() => sub.open("raid")} />
          <Row icon="shield" title="Skip these" sub={skipped.length ? skipped.join(", ") : "Nobody"} onClick={() => sub.open("skip")} />
        </Rows>
      </div>
    </div>
  );
}
