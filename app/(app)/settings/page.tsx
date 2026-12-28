"use client";

import { goBack } from "@/lib/nav";
import { guideForSettings } from "@/lib/help";
import { useInDesktopApp } from "@/lib/hooks/useInDesktopApp";
import { ProfileEffect } from "@/components/ui/ProfileEffect";
import { themeStyle } from "@/components/ui/profileTheme";
import { setAutoplay } from "@/lib/autoplay";
import { PointsService } from "@/app/services/PointsService";
import { setDataSaver, type DataSaverPref } from "@/lib/data-saver";
import { setMotion, type MotionPref } from "@/lib/motion";
import { useMotion } from "@/lib/hooks/useCalm";
import { useAutoplay } from "@/lib/hooks/useAutoplay";
import { useDataSaver } from "@/lib/hooks/useDataSaver";
import { useCategories } from "@/lib/hooks/useCategories";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { errorMessage } from "@/app/ApiCore";
import { useLoadOnScroll } from "@/lib/hooks/useLoadOnScroll";
import { askSignOut } from "@/components/domain/account/SignOutDialog";
import { ProfileService, type ProfileUpdate } from "@/app/services/ProfileService";
import { BLOCKED_PAGE, SafetyService } from "@/app/services/SafetyService";
import { PersonRow } from "@/components/domain/PersonRow";
import { useAuth } from "@/components/providers/AuthProvider";
import { useProfileCard } from "@/components/providers/ProfileCardProvider";
import { useMood } from "@/components/providers/ThemeProvider";
import { useConfirm } from "@/components/providers/ConfirmProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { ImageField } from "@/components/ui/ImageField";
import { Button, Spinner } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { SelectField, Switch, TextArea, TextField } from "@/components/ui/Field";
import { Skeleton } from "@/components/ui/Skeleton";
import { PlacePicker } from "@/components/domain/places/PlacePicker";
import { usePlace } from "@/components/providers/PlaceProvider";
import { SettingsShellSkeleton } from "@/components/ui/SettingsShell";
import { confirmLeave, useUnsavedGuard } from "@/lib/hooks/useUnsavedGuard";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { cx } from "@/components/ui/cx";
import { PlaceFields } from "@/components/domain/places/PlaceFields";
import { PasswordBlock } from "@/components/domain/account/PasswordBlock";
import { DeleteAccount } from "@/components/domain/account/DeleteAccount";
import { DeviceSettings } from "@/components/domain/account/DeviceSettings";
import { NotificationSettings } from "@/components/domain/account/NotificationSettings";
import { ResendButton } from "@/components/domain/account/EmailStatus";
import { StylePicker, themeOf, type StyleDraft } from "@/components/domain/account/StylePicker";
import { UnlockDialog, styleAccess, useHypeWallet } from "@/components/domain/account/Points";
import { PlanTab } from "@/components/domain/account/PlanTab";
import { HypeTab } from "@/components/domain/gifts/GiftSettings";
import { HYPE_ENABLED } from "@/lib/gifts";
import { ProfileMediaEditor } from "@/components/domain/account/ProfileMediaEditor";
import { SocialsEditor } from "@/components/domain/account/SocialsEditor";
import { AgeSettings } from "@/components/domain/account/AgeSettings";
import type { StyleKey } from "@/lib/wallet";
import { UserName } from "@/components/ui/UserName";
import { ProfileBanner, monthYear } from "@/components/domain/profile/ProfileParts";
import { Avatar } from "@/components/ui/Avatar";
import { placeLabel, type Place } from "@/lib/places";
import { DM_POLICIES, LIMITS, PROFILE_DESIGNS_ENABLED, PROFILE_VISIBILITY, type DmPolicy, type InterestId, type ProfileVisibility } from "@/lib/constants";
import { useApi } from "@/lib/hooks/useApi";
import { PayoutMethodTab } from "@/components/domain/money/PayoutMethod";
import { CommunityService } from "@/app/services/CommunityService";
import { SCHEME_PREFS, WEB_MOODS, webMood } from "@/lib/moods";
import type { UserMe } from "@/lib/types";
import { DevelopersTab } from "@/components/domain/account/DevelopersTab";
import { ConnectionsTab } from "@/components/domain/live/Live";
import { PerksTab } from "@/components/domain/account/PerksTab";
import { ChatBackgroundSettings } from "@/components/domain/account/ChatBackgroundSettings";

type Tab = "payout" | "account" | "profile" | "gallery" | "socials" | "style" | "perks" | "plan" | "hype" | "developers" | "connections" | "privacy" | "blocked" | "notifications" | "appearance" | "chat-background";
const GROUPS: { title: string; items: { id: Tab; label: string; icon: "user" | "edit" | "image" | "link" | "asterisk" | "coin" | "code" | "shield" | "ban" | "sliders" | "bell" | "gift" }[] }[] = [
  {
    title: "User settings",
    items: [
      { id: "account", label: "My Account", icon: "user" },
      { id: "profile", label: "Profile", icon: "edit" },
      { id: "gallery", label: "Gallery", icon: "image" },
      { id: "socials", label: "Socials", icon: "link" },
      // profile designs are off for now (PROFILE_DESIGNS_ENABLED)
      ...(PROFILE_DESIGNS_ENABLED ? [{ id: "style" as const, label: "Profile style", icon: "asterisk" as const }] : []),
      { id: "connections", label: "Connections", icon: "link" },
      { id: "developers", label: "Developers", icon: "code" },
      { id: "privacy", label: "Privacy & Safety", icon: "shield" },
      { id: "blocked", label: "Blocked people", icon: "ban" },
    ],
  },
  // as in the app: one place for your plan, Hype, points and money in, with the details a click away
  {
    title: "Your perks",
    items: [
      { id: "perks", label: "Your perks", icon: "asterisk" },
      { id: "plan", label: "Plan & points", icon: "coin" },
      // Hype is off for now (lib/gifts HYPE_ENABLED)
      ...(HYPE_ENABLED ? [{ id: "hype" as const, label: "Hype", icon: "gift" as const }] : []),
      // where your communities' money is paid (Dec 2026): shown only to people who own a community
      { id: "payout" as const, label: "Payout method", icon: "coin" as const },
    ],
  },
  { title: "App settings", items: [{ id: "notifications", label: "Notifications", icon: "bell" }, { id: "appearance", label: "Appearance", icon: "sliders" }, { id: "chat-background", label: "Chat background", icon: "image" }] },
];
const TITLES: Record<Tab, string> = { payout: "Payout method", "chat-background": "Chat background", account: "My Account", profile: "Profile", gallery: "Gallery", socials: "Socials", style: "Profile style", perks: "Your perks", plan: "Plan & points", hype: "Hype", developers: "Developers", connections: "Connections", privacy: "Privacy & Safety", blocked: "Blocked people", notifications: "Notifications", appearance: "Appearance" };
/** old anchors (#messages, #safety, #mood…) still land somewhere sensible */
const HASH: Record<string, Tab> = { payout: "payout", account: "account", profile: "profile", gallery: "gallery", socials: "socials", photos: "gallery", media: "gallery", ...(PROFILE_DESIGNS_ENABLED ? { style: "style" as const, design: "style" as const } : {}), perks: "perks", plan: "plan", developers: "developers", bots: "developers", connections: "connections", twitch: "connections", subscription: "plan", ...(HYPE_ENABLED ? { hype: "hype" as const, gifts: "hype" as const, wallet: "hype" as const } : {}), points: "plan", rank: "plan", privacy: "privacy", messages: "privacy", safety: "privacy", blocked: "blocked", blocks: "blocked", appearance: "appearance", mood: "appearance", notifications: "notifications", "chat-background": "chat-background", wallpaper: "chat-background" };

/** A titled block inside a tab: small caps heading, optional intro, then the content. */
function Block({ title, intro, children }: { title: string; intro?: string; children: React.ReactNode }) {
  return (
    <section className="border-t border-line pt-6 first:border-t-0 first:pt-0">
      <h3 className="eyebrow">{title}</h3>
      {intro && <p className="mt-1.5 text-sm text-ink-muted">{intro}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function RadioCards<T extends string>({ name, value, options, onChange, disabled }: { name: string; value: T; options: { id: T; label: string; hint: string }[]; onChange: (v: T) => void; disabled?: boolean }) {
  return (
    <div role="radiogroup" aria-label={name} className="space-y-2">
      {options.map((o) => (
        <label key={o.id} className={cx("flex cursor-pointer items-start gap-3 rounded-control border bg-raised px-4 py-3 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent-text", value === o.id ? "border-accent-text" : "border-line", disabled && "opacity-60")}>
          <input type="radio" name={name} value={o.id} checked={value === o.id} disabled={disabled} onChange={() => onChange(o.id)} className="mt-1 accent-[var(--accent-text)]" />
          <span>
            <span className="block text-sm font-medium">{o.label}</span>
            <span className="block text-xs text-ink-muted">{o.hint}</span>
          </span>
        </label>
      ))}
    </div>
  );
}

type ProfileDraft = { displayName: string; bio: string; avatarUrl: string; place: Place; neighborhood: string };

/** A section of the profile form: a card with a small heading. */
function FormCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-card border border-line bg-surface p-5">
      <h3 className="eyebrow mb-4">{title}</h3>
      <div className="space-y-5">{children}</div>
    </section>
  );
}

function ProfileForm({ me, onDraft }: { me: UserMe; onDraft?: (d: ProfileDraft) => void }) {
  const confirm = useConfirm();
  const categories = useCategories();
  const card = useProfileCard();
  const { setUser } = useAuth();
  const toast = useToast();
  const [displayName, setDisplayName] = useState(me.displayName);
  const [bio, setBio] = useState(me.bio);
  const [pronouns, setPronouns] = useState(me.pronouns ?? "");
  const [gender, setGender] = useState<UserMe["gender"]>(me.gender ?? "unspecified");
  const [place, setPlace] = useState<Place>({ country: me.country, region: me.region, city: me.city });
  const [neighborhood, setNeighborhood] = useState(me.neighborhood);
  const [avatarUrl, setAvatarUrl] = useState(me.avatarUrl ?? "");
  // the banner lives in Profile style; while designs are off (PROFILE_DESIGNS_ENABLED) it's edited here
  const [bannerUrl, setBannerUrl] = useState(me.bannerUrl ?? "");
  const [interests, setInterests] = useState<InterestId[]>(me.interests);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    onDraft?.({ displayName, bio, avatarUrl, place, neighborhood });
  }, [onDraft, displayName, bio, avatarUrl, place, neighborhood]);

  // at least 3 (the server insists too); interests are only sent when changed, so someone with fewer from before
  // can still save the rest of their profile
  const interestsChanged = interests.length !== me.interests.length || interests.some((i) => !me.interests.includes(i));
  const tooFew = interests.length < LIMITS.minInterests;
  function toggle(id: InterestId) {
    setInterests((cur) => (cur.includes(id) ? (cur.length <= LIMITS.minInterests ? cur : cur.filter((x) => x !== id)) : cur.length >= LIMITS.maxInterests ? cur : [...cur, id]));
  }

  const genderLocked = me.gender === "woman" || me.gender === "man";
  // anything different from what's saved: leaving asks Keep editing / Discard first
  const dirty =
    displayName !== me.displayName ||
    bio !== me.bio ||
    pronouns !== (me.pronouns ?? "") ||
    gender !== (me.gender ?? "unspecified") ||
    place.country !== me.country ||
    place.region !== me.region ||
    place.city !== me.city ||
    neighborhood !== me.neighborhood ||
    avatarUrl !== (me.avatarUrl ?? "") ||
    bannerUrl !== (me.bannerUrl ?? "") ||
    interestsChanged;
  useUnsavedGuard(dirty);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!genderLocked && gender !== "unspecified" && !(await confirm({ title: `Set your gender to ${gender}?`, body: "You can't change it yourself after this.", confirmLabel: "Set it", danger: false }))) return;
    setBusy(true);
    setError(null);
    setFieldErrors({});
    try {
      const res = await ProfileService.updateMe({
        displayName: displayName.trim(),
        bio: bio.trim(),
        pronouns: pronouns.trim(),
        gender,
        ...place,
        neighborhood,
        avatarUrl: avatarUrl.trim() || null,
        ...(!PROFILE_DESIGNS_ENABLED && bannerUrl !== (me.bannerUrl ?? "") ? { bannerUrl: bannerUrl.trim() || null } : {}),
        ...(interestsChanged ? { interests } : {}),
      });
      setUser(res.data);
      toast("Profile saved", "success");
    } catch (err) {
      // a toast too, so it's seen wherever you've scrolled to (the message also stays by the Save button)
      toast(errorMessage(err), "error");
      setError(errorMessage(err));
      const fe = (err as { errors?: Record<string, string> }).errors;
      if (fe) setFieldErrors(fe);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="space-y-4">
      {/* the page's title, with View profile and Save at the top right (part of the page: it scrolls away with it) */}
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="mr-auto text-xl font-bold tracking-[-0.02em]">Profile</h2>
        <Button type="button" variant="secondary" onClick={() => card.openFull(me.handle)}>
          View profile
        </Button>
        <Button type="submit" variant="primary" loading={busy} disabled={!dirty || (interestsChanged && tooFew)}>
          {dirty ? "Save" : "Saved"}
        </Button>
      </div>
      <FormCard title="Pictures">
        <ImageField kind="avatar" shape="round" label="Profile picture" value={avatarUrl} onChange={setAvatarUrl} error={fieldErrors.avatarUrl} fallback={<Avatar name={displayName || me.displayName} size={80} />} reposition={{ aspect: 1, round: true }} hint="After uploading, drag it to choose what shows in the circle. Leave empty to use your initials." />
        {!PROFILE_DESIGNS_ENABLED && <ImageField kind="photo" label="Banner" value={bannerUrl} onChange={setBannerUrl} reposition={{ aspect: 4 }} hint="The wide picture across the top of your profile. Drag it to choose what shows." />}
        <p className="text-[13px] text-ink-muted">
          Photos and videos on your profile are in{" "}
          <a href="/settings#gallery" className="font-medium text-accent-text underline">
            Gallery
          </a>
          .
        </p>
      </FormCard>
      <FormCard title="About you">
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField label="Display name" value={displayName} onChange={(e) => setDisplayName(e.target.value)} maxLength={LIMITS.displayName} required error={fieldErrors.displayName} />
          <TextField label="Handle" value={`@${me.handle}`} readOnly hint="Your handle can't be changed." />
        </div>
        <TextArea label="Bio" value={bio} onChange={(e) => setBio(e.target.value)} maxLength={LIMITS.bio} counter={LIMITS.bio} error={fieldErrors.bio} hint="A line or two about what you're into." />
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField label="Pronouns (optional)" value={pronouns} onChange={(e) => setPronouns(e.target.value)} maxLength={LIMITS.pronouns} error={fieldErrors.pronouns} placeholder="e.g. she/her" hint="Shown after your name on your profile." />
          <SelectField label="Gender (optional)" value={gender} disabled={genderLocked} onChange={(e) => setGender(e.target.value as UserMe["gender"])} hint={genderLocked ? "Set, and can't be changed here. Contact Klique support if it needs correcting. Never shown on your profile." : "You can only set this once. Never shown on your profile. Only used for kliques and communities for women or men."}>
            <option value="unspecified">Prefer not to say</option>
            <option value="woman">Woman</option>
            <option value="man">Man</option>
          </SelectField>
        </div>
        <PlaceFields value={place} onChange={(p) => { setPlace(p); }} neighborhood={neighborhood} onNeighborhood={setNeighborhood} errors={fieldErrors} />
      </FormCard>

      <fieldset className="rounded-card border border-line bg-surface p-5">
        <legend className="sr-only">Interests</legend>
        <p className="eyebrow">
          Interests <span className="normal-case tracking-normal text-ink-muted">({interests.length}/{LIMITS.maxInterests}) · pick at least {LIMITS.minInterests}</span>
        </p>
        {tooFew && (
          <p className="mt-1 text-xs font-medium text-danger">
            Pick {LIMITS.minInterests - interests.length} more {LIMITS.minInterests - interests.length === 1 ? "interest" : "interests"}, so we can show you the right communities and events.
          </p>
        )}
        <div className="mt-2 flex flex-wrap gap-2">
          {categories.map((i) => {
            const on = interests.includes(i.id);
            const locked = !on && interests.length >= LIMITS.maxInterests;
            const keep = on && interests.length <= LIMITS.minInterests; // can't drop below the minimum
            return (
              <button
                key={i.id}
                type="button"
                aria-pressed={on}
                disabled={locked}
                title={keep ? `Keep at least ${LIMITS.minInterests}: pick another first` : undefined}
                onClick={() => toggle(i.id)}
                className={cx("inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium transition disabled:opacity-40", on ? "border-accent bg-accent text-accent-ink" : "border-line bg-raised text-ink hover:border-ink-muted")}
              >
                <span aria-hidden="true">{i.glyph}</span>
                {i.name}
              </button>
            );
          })}
        </div>
      </fieldset>

      {error && (
        <p role="alert" className="text-sm font-medium text-danger">
          {error}
        </p>
      )}
      <div className="flex items-center gap-3">
        <Button type="submit" variant="primary" loading={busy} disabled={!dirty || (interestsChanged && tooFew)}>
          {dirty ? "Save" : "Saved"}
        </Button>
      </div>
    </form>
  );
}

function MoodPicker() {
  const { mood, setMood, scheme, setScheme } = useMood();
  const toast = useToast();
  // the side the tiles show: the one chosen (Default follows the computer)
  const [deviceLight, setDeviceLight] = useState(false);
  useEffect(() => setDeviceLight(!!window.matchMedia?.("(prefers-color-scheme: light)").matches), []);
  const light = scheme === "default" ? deviceLight : scheme === "light";
  return (
    <div className="space-y-4">
    {/* light or dark (Dec 2026): which side of every mood shows; Default follows the computer or phone */}
    <div className="space-y-1.5">
      <div role="radiogroup" aria-label="Light or dark" className="grid grid-cols-3 gap-1 rounded-full bg-raised p-1">
        {SCHEME_PREFS.map((x) => (
          <button key={x.id} type="button" role="radio" aria-checked={scheme === x.id} onClick={() => setScheme(x.id)} className={cx("h-10 rounded-full text-[14px] font-extrabold transition", scheme === x.id ? "bg-ink text-canvas" : "text-ink hover:bg-line")}>{x.label}</button>
        ))}
      </div>
      <p className="text-[13px] text-ink-muted">{scheme === "default" ? "Follows your computer or phone: light or dark as it's set." : scheme === "light" ? "Every mood shows its light side." : "Every mood shows its dark side."}</p>
    </div>
    <div role="radiogroup" aria-label="Mood" className="grid gap-3 sm:grid-cols-2">
      {WEB_MOODS.map((m) => {
        // "system" is Black & White; each tile shows the side chosen above
        const on = webMood(mood) === m.id;
        const side = light ? m.light : m.dark;
        const swatches = [side.canvas, side.surface, side.accent, side.accent2];
        return (
          <label key={m.id} className={cx("relative flex cursor-pointer flex-col gap-3 rounded-card border bg-raised p-4 transition has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent-text", on ? "border-accent-text ring-1 ring-accent-text" : "border-line hover:border-ink-muted")}>
            <input
              type="radio"
              name="mood"
              value={m.id}
              checked={on}
              onChange={() => {
                setMood(m.id);
                toast(`Mood: ${m.name}`, "success");
              }}
              className="sr-only"
            />
            <span className="flex items-center gap-1.5" aria-hidden="true">
              {swatches.map((c, i) => (
                <span key={i} className="size-7 rounded-full border border-line" style={{ backgroundColor: c }} />
              ))}
              {on && <Icon name="check" size={16} className="ml-auto text-accent-text" />}
            </span>
            <span>
              <span className="block text-sm font-semibold">{m.name}</span>
              <span className="mt-0.5 block text-xs text-ink-muted">{m.description}</span>
            </span>
          </label>
        );
      })}
    </div>
    </div>
  );
}

function PrefsSections({ me }: { me: UserMe }) {
  const { setUser } = useAuth();
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  // what you just picked shows at once (Dec 2026: the switch jumped back until the save came back, then over again,
  // and every other switch locked meanwhile); a failed save puts it back
  const [picked, setPicked] = useState<ProfileUpdate>({});
  const pv = <K extends keyof ProfileUpdate>(k: K, fallback: NonNullable<ProfileUpdate[K]>) => (picked[k] ?? fallback) as NonNullable<ProfileUpdate[K]>;

  async function patch(p: ProfileUpdate, ok: string) {
    setError(null);
    setPicked((x) => ({ ...x, ...p }));
    try {
      const res = await ProfileService.updateMe(p);
      setUser(res.data);
      toast(ok, "success");
    } catch (e) {
      setError(errorMessage(e));
      toast(errorMessage(e), "error");
    } finally {
      setPicked((x) => {
        const next = { ...x };
        for (const k of Object.keys(p) as (keyof ProfileUpdate)[]) if (next[k] === p[k]) delete next[k];
        return next;
      });
    }
  }

  return (
    <>
      <Block title="Who can see you" intro="Choose who can see your profile.">
        <div className="space-y-5">
          <RadioCards<ProfileVisibility> name="Profile visibility" value={pv("profileVisibility", me.privacy.profileVisibility)} options={PROFILE_VISIBILITY} onChange={(v) => void patch({ profileVisibility: v }, "Privacy updated")} />
          <Switch label="Show my RSVPs" hint="Let people see events you're going to: on your profile, and your friends see you among &quot;friends going&quot; on events." checked={pv("attendancePublic", me.privacy.attendancePublic)} onChange={(v) => void patch({ attendancePublic: v }, v ? "RSVPs are visible" : "RSVPs are private")} />
          <Switch label="Show the list of communities I created" hint="Let people who can see your profile see the list of communities you started." checked={pv("createdCommunitiesPublic", me.privacy.createdCommunitiesPublic)} onChange={(v) => void patch({ createdCommunitiesPublic: v }, v ? "Your communities are visible" : "Your communities are hidden")} />
          <Switch label="Show my regulars count" hint="The total number of members across the communities you created, on your profile. It works even if you hide the list." checked={pv("communityReachPublic", me.privacy.communityReachPublic)} onChange={(v) => void patch({ communityReachPublic: v }, v ? "Your community size is visible" : "Your community size is hidden")} />
          {error && (
            <p role="alert" className="text-sm font-medium text-danger">
              {error}
            </p>
          )}
        </div>
      </Block>
      <Block title="Direct messages" intro="Who can start a conversation with you. People you've already chatted with can still reply.">
        <RadioCards<DmPolicy> name="Who can message me" value={pv("dmPolicy", me.dmPolicy)} options={DM_POLICIES} onChange={(v) => void patch({ dmPolicy: v }, "Message settings updated")} />
      </Block>
    </>
  );
}

function BlockedList() {
  const toast = useToast();
  const { data, loading, error, reload, setData } = useApi(() => SafetyService.blocked(), []);
  const [busy, setBusy] = useState<string | null>(null);
  // more as you scroll down, a page at a time; a short page means that's everyone
  // null until the first page is in; unblocking someone never stops the rest loading
  const [end, setEnd] = useState<boolean | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  useEffect(() => {
    if (data && end === null) setEnd(data.length < BLOCKED_PAGE);
  }, [data, end]);
  const full = !!data && end === false;
  async function more() {
    const last = data?.[data.length - 1];
    if (!last || loadingMore) return;
    setLoadingMore(true);
    try {
      const page = (await SafetyService.blocked(last.blockedAt)).data;
      if (page.length < BLOCKED_PAGE) setEnd(true);
      setData((d) => (d ? [...d, ...page.filter((b) => !d.some((x) => x.user.id === b.user.id))] : d));
    } catch (e) {
      toast(errorMessage(e), "error");
      setEnd(true);
    } finally {
      setLoadingMore(false);
    }
  }
  const endOfList = useLoadOnScroll<HTMLDivElement>(() => void more(), full && !loadingMore);

  async function unblock(handle: string) {
    setBusy(handle);
    try {
      await SafetyService.unblock(handle);
      setData((d) => (d ? d.filter((b) => b.user.handle !== handle) : d));
      toast(`Unblocked @${handle}`, "success");
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setBusy(null);
    }
  }

  if (loading) return <Skeleton className="h-16 w-full rounded-card" />;
  if (error) return <ErrorState message={error} onRetry={() => void reload()} title="Couldn't load blocked people" />;
  if (!data?.length) return <p className="text-sm text-ink-muted">You haven&apos;t blocked anyone.</p>;
  return (
    <ul className="space-y-2">
      {data.map((b) => (
        <li key={b.user.id}>
          <PersonRow
            user={b.user}
            action={
              <Button size="sm" onClick={() => void unblock(b.user.handle)} loading={busy === b.user.handle}>
                Unblock
              </Button>
            }
          />
        </li>
      ))}
      {full && (
        <li aria-hidden="true">
          <div ref={endOfList} className="flex justify-center py-3 text-ink-muted">
            <Spinner />
          </div>
        </li>
      )}
    </ul>
  );
}

function Row({ label, value, action }: { label: string; value: string; action?: React.ReactNode }) {
  return (
    <div className="flex items-center gap-4">
      <div className="min-w-0 flex-1">
        <p className="eyebrow">{label}</p>
        <p className="mt-1 truncate text-[15px]">{value}</p>
      </div>
      {action}
    </div>
  );
}

/** Where Home, Events and Communities look: the same choice as the switcher in the side menu. */
function LocationBlock() {
  const { scope, label, setScope, home } = usePlace();
  const [open, setOpen] = useState(false);
  return (
    <Block title="Location" intro="The events, kliques and communities you see first come from here. It's only what you're browsing: your profile's city doesn't change.">
      <Button onClick={() => setOpen(true)}>
        <Icon name="globe" size={15} /> {label}
      </Button>
      <PlacePicker open={open} onClose={() => setOpen(false)} value={scope} onChange={setScope} home={home} />
    </Block>
  );
}

function AccountTab({ me, go, onSignOut, onEverywhere }: { me: UserMe; go: (t: Tab) => void; onSignOut: () => void; onEverywhere: () => void }) {
  return (
    <div className="space-y-8">
      {/* your card: your name style, frame and moving pictures keep playing here (globals.css kq-live) */}
      <div className="kq-live overflow-hidden rounded-card border border-line bg-surface">
        <ProfileBanner handle={me.handle} bannerUrl={me.bannerUrl} bannerColor={me.bannerColor} className="h-24" />
        <div className="px-5 pb-5">
          <div className="-mt-10 flex items-end gap-4">
            <span className="relative z-10 rounded-full bg-surface p-1.5">
              <Avatar name={me.displayName} src={me.avatarUrl} frame={me.avatarFrame} size={80} />
            </span>
            <div className="min-w-0 flex-1 pb-1">
              <p className="truncate text-xl font-semibold tracking-[-0.02em]"><UserName name={me.displayName} effect={me.nameEffect} /></p>
              <p className="font-mono text-xs text-ink-muted">@{me.handle}</p>
            </div>
            <Button variant="primary" onClick={() => go("profile")} className="mb-1 shrink-0">
              Edit profile
            </Button>
          </div>
          <div className="mt-5 space-y-5 rounded-control bg-canvas p-4">
            <Row label="Display name" value={me.displayName} action={<Button size="sm" onClick={() => go("profile")}>Edit</Button>} />
            <Row label="Username" value={`@${me.handle}`} />
            <Row
              label="Email"
              value={me.email}
              action={
                me.emailVerified ? (
                  <span className="chip chip-accent">Verified</span>
                ) : (
                  <span className="flex items-center gap-2">
                    <span className="chip chip-ink">Not verified</span>
                    <ResendButton />
                  </span>
                )
              }
            />
            <Row label="Location" value={[me.neighborhood, placeLabel(me)].filter(Boolean).join(", ")} action={<Button size="sm" onClick={() => go("profile")}>Edit</Button>} />
            <Row label="Member since" value={monthYear(me.joinedAt)} />
          </div>
        </div>
      </div>

      <Block title="Password" intro={me.hasPassword ? "Changing it signs you out on every other device." : "You signed up with Google. Add a password if you also want to sign in with your email."}>
        <PasswordBlock me={me} />
      </Block>

      <LocationBlock />

      <Block title="Sessions" intro="Sign out here, or end every session if you think someone else has access.">
        <div className="flex flex-wrap gap-2">
          <Button onClick={onSignOut}>
            <Icon name="logout" size={15} /> Sign out
          </Button>
          <Button variant="danger" onClick={onEverywhere}>
            Sign out everywhere
          </Button>
        </div>
      </Block>

      <Block title="Delete account" intro="Permanently remove your account and personal data from klique.">
        <DeleteAccount me={me} />
      </Block>

      <p className="text-xs text-ink-muted">
        Read our <Link href="/terms" className="underline hover:text-ink">Terms</Link> and <Link href="/privacy" className="underline hover:text-ink">Privacy Policy</Link>.
      </p>
    </div>
  );
}

type PreviewDraft = ProfileDraft & StyleDraft;

const styleOf = (me: UserMe): StyleDraft => ({ bannerUrl: me.bannerUrl ?? "", bannerColor: me.bannerColor ?? "", avatarFrame: me.avatarFrame ?? "", nameEffect: me.nameEffect ?? "", profileTheme: me.profileTheme ? `${me.profileTheme.primary},${me.profileTheme.accent}` : "", profileEffect: me.profileEffect ?? "" });
const aboutOf = (me: UserMe): ProfileDraft => ({ displayName: me.displayName, bio: me.bio, avatarUrl: me.avatarUrl ?? "", place: { country: me.country, region: me.region, city: me.city } as Place, neighborhood: me.neighborhood });

/** The little profile card beside the Profile and Profile style forms, updating as you edit. */
function ProfilePreview({ me, draft }: { me: UserMe; draft: PreviewDraft }) {
  return (
    // on a phone or a narrow window it comes first, above the form (beside it on a wide screen)
    <aside aria-label="Preview" className="order-first lg:sticky lg:top-14 lg:order-none lg:self-start">
      <p className="eyebrow mb-2">Preview</p>
      {/* always moving, like your profile popout (globals.css kq-live; still for Animations off / data saver) */}
      <div className="kq-live relative overflow-hidden rounded-card border border-line bg-surface shadow-lg" style={themeStyle(themeOf(draft.profileTheme))}>
        <ProfileEffect id={draft.profileEffect} />
        <ProfileBanner handle={me.handle} bannerUrl={draft.bannerUrl} bannerColor={draft.bannerColor} className="relative h-16" />
        <div className="relative px-4 pb-4">
          <span className="-mt-9 inline-block rounded-full bg-surface p-1">
            <Avatar name={draft.displayName || me.displayName} src={draft.avatarUrl || null} frame={draft.avatarFrame} size={72} />
          </span>
          <p className="mt-2 truncate text-lg font-semibold tracking-[-0.02em]"><UserName name={draft.displayName || me.displayName} effect={draft.nameEffect} /></p>
          <p className="font-mono text-xs text-ink-muted">@{me.handle}</p>
          {/* (your gallery shows in your full profile, not on this card) */}
          <div className="mt-3 space-y-2.5 rounded-control border border-line bg-raised/50 p-3 text-[13px]">
            {draft.bio && <p className="whitespace-pre-wrap">{draft.bio}</p>}
            <p className="inline-flex items-center gap-1 text-ink-muted"><Icon name="pin" size={12} /> {[draft.neighborhood, placeLabel(draft.place)].filter(Boolean).join(", ")}</p>
            <div>
              <p className="eyebrow">Klique member since</p>
              <p className="mt-0.5">{monthYear(me.joinedAt)}</p>
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
}

function ProfileTab({ me }: { me: UserMe }) {
  const [draft, setDraft] = useState<ProfileDraft>(() => aboutOf(me));
  const onDraft = useCallback((d: ProfileDraft) => setDraft(d), []);
  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_17rem]">
      <ProfileForm me={me} onDraft={onDraft} />
      <ProfilePreview me={me} draft={{ ...draft, ...styleOf(me) }} />
    </div>
  );
}

/** Banner, picture frame and name style, saved on their own. */
function StyleTab({ me, go }: { me: UserMe; go: (t: Tab) => void }) {
  const { setUser } = useAuth();
  const { data: wallet, setData: setWallet } = useHypeWallet();
  const [unlocking, setUnlocking] = useState<StyleKey | null>(null);
  const toast = useToast();
  const [style, setStyle] = useState<StyleDraft>(() => styleOf(me));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const saved = styleOf(me);
  const dirty = (Object.keys(style) as (keyof StyleDraft)[]).some((k) => style[k] !== saved[k]);
  useUnsavedGuard(dirty);

  /** Saving in one of the pickers: just that design, straight away (the server checks it's theirs). */
  async function saveDesign(patch: Partial<StyleDraft>) {
    const res = await ProfileService.updateMe({
      ...(patch.avatarFrame !== undefined ? { avatarFrame: patch.avatarFrame || null } : {}),
      ...(patch.nameEffect !== undefined ? { nameEffect: patch.nameEffect || null } : {}),
      ...(patch.profileTheme !== undefined ? { profileTheme: themeOf(patch.profileTheme) } : {}),
      ...(patch.profileEffect !== undefined ? { profileEffect: patch.profileEffect || null } : {}),
    });
    setUser(res.data);
    toast("Saved", "success");
  }

  /** Try-on → "Unlock all": each locked design in turn (the server checks the Hype); stops at the first that fails. */
  async function unlockAll(keys: StyleKey[]) {
    for (const k of keys) setWallet((await PointsService.unlock(k)).data);
    toast(keys.length === 1 ? "Unlocked" : `${keys.length} designs unlocked`, "success");
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await ProfileService.updateMe({
        bannerUrl: style.bannerUrl.trim() || null,
        bannerColor: style.bannerColor || null,
        avatarFrame: style.avatarFrame || null,
        nameEffect: style.nameEffect || null,
        profileTheme: themeOf(style.profileTheme),
        profileEffect: style.profileEffect || null,
      });
      setUser(res.data);
      toast("Banner saved", "success");
    } catch (err) {
      setError(errorMessage(err));
      toast(errorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_17rem]">
      <form onSubmit={save} className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="max-w-md text-sm text-ink-muted">How you show up around klique. Your banner is free. {wallet?.allFree ? "As a site admin, every design is free for you." : <>Name effects, frames, themes, effects and animated pictures cost Hype{wallet ? ` and last ${wallet.config.unlockDays} days` : ""}.</>}</p>
          <button type="button" onClick={() => go("plan")} className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line bg-surface px-3.5 text-[13px] font-semibold hover:bg-raised">
            <Icon name="coin" size={15} /> <span className="font-mono">{(wallet?.balance ?? me.hype ?? 0).toLocaleString("en-NG")}</span> Hype
          </button>
        </div>
        <StylePicker
          value={style}
          onChange={setStyle}
          name={me.displayName}
          handle={me.handle}
          avatarUrl={me.avatarUrl ?? null}
          access={wallet ? (k) => styleAccess(wallet, k) : undefined}
          onLocked={setUnlocking}
          onSave={saveDesign}
          onUnlockAll={unlockAll}
          balance={wallet?.allFree ? undefined : wallet?.balance}
          onGetHype={() => go("plan")}
        />
        {unlocking && (
          <UnlockDialog
            key={unlocking}
            k={unlocking}
            wallet={wallet}
            me={me}
            onClose={() => setUnlocking(null)}
            onGetHype={() => go("plan")}
            onDone={(w) => {
              setWallet(w);
              // back in the picker they came from, which saves it
              setUnlocking(null);
            }}
          />
        )}
        {error && (
          <p role="alert" className="text-sm font-medium text-danger">
            {error}
          </p>
        )}
        <div className="flex items-center gap-3 pt-1">
          <Button type="submit" variant="primary" loading={busy} disabled={!dirty}>
            Save banner
          </Button>
          {dirty && (
            <Button type="button" variant="ghost" onClick={() => setStyle(saved)}>
              Undo changes
            </Button>
          )}
        </div>
      </form>
      <ProfilePreview me={me} draft={{ ...aboutOf(me), ...style }} />
    </div>
  );
}

export default function SettingsPage() {
  const inDesktop = useInDesktopApp();
  const router = useRouter();
  const { user, status, requireAuth } = useAuth();
  const [tab, setTab] = useState<Tab>("account");
  // phones show the list of categories first, then one category at a time
  const [menu, setMenu] = useState(true);
  // Payout method: only for people who own a community
  const myCommunities = useApi(user ? () => CommunityService.mine() : null, [user?.id], { key: "my-communities" });
  const ownsOne = (myCommunities.data ?? []).some((c) => c.role === "owner");

  // another section: unsaved changes in this one ask first (Keep editing / Discard)
  const select = useCallback(async (t: Tab) => {
    if (!(await confirmLeave())) return;
    setTab(t);
    setMenu(false);
    try {
      history.replaceState(null, "", `#${t}`);
    } catch {
      /* ignore */
    }
    window.scrollTo({ top: 0 });
  }, []);

  // Deep links (/settings#profile, #privacy, the old #safety…) open that category.
  useEffect(() => {
    // ?tab=hype (where Paystack and notifications send people) or #hype; the old #points and #rank too
    const t = HASH[window.location.hash.slice(1)] ?? HASH[new URLSearchParams(window.location.search).get("tab") ?? ""];
    if (t) {
      setTab(t);
      setMenu(false);
    }
    // a link to another category while already here (/settings#hype from the account menu)
    const onHash = () => {
      const h = HASH[window.location.hash.slice(1)];
      if (h) {
        setTab(h);
        setMenu(false);
      }
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const close = useCallback(() => {
    goBack(router, "/");
  }, [router]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector("dialog[open]")) close();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [close]);

  if (status === "loading") return <SettingsShellSkeleton />;
  if (status === "anon" || !user) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16">
        <EmptyState icon="user" title="Sign in to manage your settings" action={<Button variant="primary" onClick={() => requireAuth()}>Sign in</Button>}>
          Your profile, appearance and privacy settings live with your account.
        </EmptyState>
      </div>
    );
  }

  const everywhere = () => askSignOut(true);
  const out = () => askSignOut();

  const list = (
    <nav aria-label="Settings" className="space-y-5">
      {GROUPS.map((g) => ({ ...g, items: g.items.filter((it) => it.id !== "payout" || ownsOne) })).map((g) => (
        <div key={g.title}>
          <p className="eyebrow mb-1.5 px-2.5">{g.title}</p>
          <ul className="space-y-0.5">
            {g.items.map((it) => (
              <li key={it.id}>
                <button
                  type="button"
                  onClick={() => select(it.id)}
                  aria-current={tab === it.id && !menu ? "page" : undefined}
                  className={cx("flex h-10 w-full items-center gap-3 rounded-control px-2.5 text-left text-[15px] font-medium transition md:h-9", tab === it.id ? "bg-raised text-ink" : "text-ink-muted hover:bg-raised/60 hover:text-ink")}
                >
                  <Icon name={it.icon} size={17} /> {it.label}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {/* how everything works (Dec 2026) */}
      <div className="border-t border-line pt-3">
        <Link href="/help" className="flex h-10 w-full items-center gap-3 rounded-control px-2.5 text-left text-[15px] font-medium text-ink-muted transition hover:bg-raised/60 hover:text-ink md:h-9">
          <Icon name="info" size={17} /> Help guides
        </Link>
        <button type="button" onClick={out} className="flex h-10 w-full items-center gap-3 rounded-control px-2.5 text-left text-[15px] font-medium text-danger transition hover:bg-danger/10 md:h-9">
          <Icon name="logout" size={17} /> Log out
        </button>
      </div>
      <p className="px-2.5 font-mono text-[12px] text-ink-muted">klique · @{user.handle}</p>
    </nav>
  );

  return (
    <div className="min-h-dvh bg-canvas md:flex">
      {/* ------------------------------ categories ------------------------------ */}
      <div className={cx("bg-surface max-md:min-h-dvh md:flex md:flex-1 md:justify-end", menu ? "block" : "hidden md:flex")}>
        <div className="w-full px-4 pt-5 pb-10 md:sticky md:top-0 md:h-dvh md:w-[17.5rem] md:overflow-y-auto md:px-3 md:pt-14 md:pb-8">
          <div className="mb-5 flex items-center justify-between md:hidden">
            <h1 className="text-xl font-semibold tracking-[-0.02em]">Settings</h1>
            <button type="button" onClick={close} aria-label="Close settings" className="inline-flex size-9 items-center justify-center rounded-full border border-line text-ink-muted">
              <Icon name="x" size={17} />
            </button>
          </div>
          {list}
        </div>
      </div>

      {/* ------------------------------ page ------------------------------ */}
      <div className={cx("min-w-0 md:flex-[2.1]", menu ? "hidden md:block" : "block")}>
        <div className="flex gap-10 px-4 pt-5 pb-24 md:px-10 md:pt-14">
          <main id="main" className="min-w-0 flex-1 md:max-w-[46rem]">
            <div className="mb-6 flex items-center gap-2">
              <button type="button" onClick={() => setMenu(true)} aria-label="Back to settings menu" className="-ml-1 inline-flex size-9 items-center justify-center rounded-full text-ink-muted hover:bg-raised md:hidden">
                <Icon name="arrow-left" size={18} />
              </button>
              <h1 className="text-xl font-semibold tracking-[-0.02em]">{TITLES[tab]}</h1>
              {/* this page's help guide */}
              {guideForSettings(tab) && (
                <Link href={`/help/${guideForSettings(tab)!.slug}`} aria-label={`Help: ${TITLES[tab]}`} title="How this works" className="ml-auto inline-flex size-9 items-center justify-center rounded-full bg-raised text-[15px] font-extrabold text-ink-muted hover:text-ink">
                  ?
                </Link>
              )}
            </div>
            {tab === "account" && (
              <AccountTab me={user} go={select} onSignOut={out} onEverywhere={everywhere} />
            )}
            {tab === "profile" && <ProfileTab me={user} />}
            {tab === "gallery" && <ProfileMediaEditor me={user} />}
            {tab === "socials" && <SocialsEditor me={user} />}
            {/* designs are the point here: they keep moving (globals.css kq-live) */}
            {tab === "style" && PROFILE_DESIGNS_ENABLED && (
              <div className="kq-live">
                <StyleTab me={user} go={select} />
              </div>
            )}
            {tab === "perks" && <PerksTab go={(t) => void select(t)} />}
            {tab === "plan" && <PlanTab />}
            {tab === "hype" && HYPE_ENABLED && <HypeTab />}
            {tab === "payout" && ownsOne && <PayoutMethodTab />}
            {tab === "developers" && <DevelopersTab />}
            {tab === "connections" && <ConnectionsTab />}
            {tab === "privacy" && (
              <div className="space-y-6">
                <PrefsSections me={user} />
                <Block title="Age & content" intro="Your date of birth keeps 18+ communities to adults. Explicit content is off unless you switch it on.">
                  <AgeSettings me={user} />
                </Block>
              </div>
            )}
            {tab === "blocked" && (
              <Block title="People you've blocked" intro="People you've blocked can't message you. Unblock someone to let them back in.">
                <BlockedList />
              </Block>
            )}
            {tab === "notifications" && (
              <div className="space-y-6">
                <Block title="What you hear about" intro="Only things addressed to you or waiting on you. Several of the same kind bundle into one line. Ordinary chat never notifies; it shows as unread dots and counts.">
                  <NotificationSettings />
                </Block>
                <Block title={inDesktop ? "This computer" : "This browser"} intro={inDesktop ? "Notifications in the Klique desktop app. The app on your phone asks separately." : "Push to this computer or phone browser. The app on your phone asks separately."}>
                  <DeviceSettings />
                </Block>
              </div>
            )}
            {tab === "chat-background" && (
              <Block title="Chat background" intro="A picture from this computer behind your chats, like WhatsApp. It stays in this browser.">
                <ChatBackgroundSettings />
              </Block>
            )}
            {tab === "appearance" && (
              <div>
                <Block title="Mood" intro="Pick the look of klique. It applies instantly and follows you across devices.">
                  <MoodPicker />
                </Block>
                <Block title="Animations" intro="Name effects, picture frames, profile effects, stickers and other motion. Saved on this device.">
                  <MotionPicker />
                </Block>
                <Block title="Data saver" intro="Use less mobile data: lighter pictures, GIFs and videos wait for a tap, and nothing loads in the background. Saved on this device.">
                  <DataSaverPicker />
                </Block>
                <Block title="Videos" intro="How videos in the feed behave. Saved on this device.">
                  <AutoplaySwitch />
                </Block>
              </div>
            )}
          </main>
          <div className="hidden shrink-0 md:block">
            <button type="button" onClick={close} aria-label="Close settings (Esc)" className="group sticky top-14 flex flex-col items-center gap-1.5">
              <span className="inline-flex size-9 items-center justify-center rounded-full border-2 border-ink-muted/60 text-ink-muted transition group-hover:border-ink group-hover:text-ink">
                <Icon name="x" size={17} />
              </span>
              <span className="font-mono text-[12px] font-semibold text-ink-muted">ESC</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Feed videos playing by themselves (muted) as they come into view. Data saver on overrides it. */
function AutoplaySwitch() {
  const auto = useAutoplay();
  const { on: saver } = useDataSaver();
  return <Switch label="Autoplay videos" hint={saver ? "Data saver is on, so videos wait for a tap anyway." : "Videos in the feed play muted as you scroll to them. Off: tap one to play it."} checked={auto} onChange={setAutoplay} />;
}

/** Animations for this device: follow the device's reduce-motion setting (the default), always on, or off. */
function MotionPicker() {
  const { reduce, pref, deviceReduce } = useMotion();
  const options: { id: MotionPref; title: string; hint: string }[] = [
    { id: "device", title: "Follow my device", hint: deviceReduce ? "Your device asks for less motion, so animations are off now." : "Animations play unless your device asks for less motion." },
    { id: "on", title: "Always on", hint: "Animations play even if your device asks for less motion." },
    { id: "off", title: "Off", hint: "Everything stays still." },
  ];
  return (
    <div className="space-y-2" role="radiogroup" aria-label="Animations">
      {options.map((o) => (
        <label key={o.id} className="flex cursor-pointer items-center gap-3 rounded-control border border-line bg-raised p-3 transition has-[:checked]:border-accent-text has-[:checked]:bg-surface">
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">{o.title}</span>
            <span className="block text-xs text-ink-muted">{o.hint}</span>
          </span>
          <input type="radio" name="motion" checked={pref === o.id} onChange={() => setMotion(o.id)} className="size-4 accent-[var(--accent-text)]" />
        </label>
      ))}
      <p className="pt-1 text-xs text-ink-muted" aria-live="polite">
        Animations are <span className="font-semibold text-ink">{reduce ? "off" : "on"}</span> right now.
      </p>
    </div>
  );
}

/** Data saver for this device: off unless switched on. */
function DataSaverPicker() {
  const { pref } = useDataSaver();
  const options: { id: DataSaverPref; title: string; hint: string }[] = [
    { id: "off", title: "Off", hint: "Full-size pictures, GIFs and videos play, things load ahead of time." },
    { id: "on", title: "On", hint: "Lighter pictures everywhere. Tap a GIF or video to load it. Profile effects hold still." },
  ];
  return (
    <div className="space-y-2" role="radiogroup" aria-label="Data saver">
      {options.map((o) => (
        <label key={o.id} className="flex cursor-pointer items-center gap-3 rounded-control border border-line bg-raised p-3 transition has-[:checked]:border-accent-text has-[:checked]:bg-surface">
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">{o.title}</span>
            <span className="block text-xs text-ink-muted">{o.hint}</span>
          </span>
          <input type="radio" name="data-saver" checked={pref === o.id} onChange={() => setDataSaver(o.id)} className="size-4 accent-[var(--accent-text)]" />
        </label>
      ))}
    </div>
  );
}
