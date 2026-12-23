"use client";

import { useMoney } from "@/lib/hooks/useMoney";
import { Suspense, useEffect, useRef, useState } from "react";
import { UploadService } from "@/app/services/UploadService";
import { FreshEachVisit } from "@/components/ui/FreshEachVisit";
import { useRouter, useSearchParams } from "next/navigation";
import { errorMessage } from "@/app/ApiCore";
import { CampaignService } from "@/app/services/CampaignService";
import { CommunityService } from "@/app/services/CommunityService";
import { EventService } from "@/app/services/EventService";
import { CampaignPreview } from "@/components/domain/ads/CampaignParts";
import { PanelLayout } from "@/components/layout/PanelLayout";
import { AdsMobileBar, AdsPanel } from "@/components/domain/ads/AdsManager";
import { useAuth } from "@/components/providers/AuthProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { Button } from "@/components/ui/Button";
import { SelectField, TextArea, TextField } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { ImageField } from "@/components/ui/ImageField";
import { Skeleton } from "@/components/ui/Skeleton";
import { cx } from "@/components/ui/cx";
import { AD_REACHES, AD_VIDEO_MAX_MB, AD_VIDEO_MAX_SECONDS, AD_VIDEO_MIN_SECONDS, INTERESTS_COST_EXTRA, defaultPlacements, placementsFor, MAX_AD_INTERESTS, adInterestFactor, adPrice, canPromoteEvent, type AdPlacement, type AdReach } from "@/lib/ads";
import { getInterest, KLIQUE_SLUG, visibleCategories } from "@/lib/constants";
import { useApi } from "@/lib/hooks/useApi";
import { cityName, citiesIn, COUNTRIES, countryName, getCityEntry, parseScope, REGION_KIND, regionName, regionsOf } from "@/lib/places";
import type { AdCampaignInput } from "@/lib/types";

type Kind = "event" | "community" | "brand";
const KINDS: { id: Kind; title: string; hint: string; icon: "calendar" | "users" | "megaphone" }[] = [
  { id: "event", title: "An event", hint: "One you host in a public community. People who see it join the community to go.", icon: "calendar" },
  { id: "community", title: "A community", hint: "One you own or run, so more people join.", icon: "users" },
  { id: "brand", title: "Your own ad", hint: "A picture, a headline and a link: a business, a product, a shop.", icon: "megaphone" },
];

const toDateInput = (iso: string | null | undefined) => (iso ? new Date(iso).toISOString().slice(0, 10) : "");

/**
 * Create (or change) an ad: what to promote, where on Klique, how far it reaches, for how many days. The price
 * updates as you choose; the server works it out again from the admin's price list when you send it.
 * ?event=<id> or ?community=<slug> start with that picked; ?edit=<id> changes one you sent; ?again=<id> copies one.
 */
function NewAdForm() {
  const money = useMoney();
  const router = useRouter();
  const sp = useSearchParams();
  const toast = useToast();
  const { status, user, requireAuth } = useAuth();
  const authed = status === "authed";
  const editId = sp.get("edit");
  const copyId = editId ?? sp.get("again");

  const pricing = useApi(() => CampaignService.pricing(), [], { key: "ad-pricing" });
  const hosted = useApi(authed ? () => EventService.list({ scope: "hosted", page: 1 }) : null, [authed]);
  const mine = useApi(authed ? () => CommunityService.mine() : null, [authed], { key: "my-communities" });
  const original = useApi(authed && copyId ? () => CampaignService.get(copyId) : null, [authed, copyId]);

  const [kind, setKind] = useState<Kind>(sp.get("community") ? "community" : sp.get("event") ? "event" : "community");
  const [eventId, setEventId] = useState(sp.get("event") ?? "");
  const [communitySlug, setCommunitySlug] = useState(sp.get("community") ?? "");
  const [advertiser, setAdvertiser] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  // your own ad can be a video instead (Dec 2026, as in the app): it plays full screen in the Feed (Feed only); its
  // first frame is the picture everywhere else
  const [videoUrl, setVideoUrl] = useState("");
  const [videoBusy, setVideoBusy] = useState<number | null>(null);
  const videoInput = useRef<HTMLInputElement>(null);
  async function pickVideo(file: File | undefined) {
    if (!file) return;
    setVideoBusy(0);
    setFormError(null);
    try {
      const up = await UploadService.upload("video", file, { ad: true, onProgress: (f) => setVideoBusy(Math.round(f * 100)) });
      setVideoUrl(up.url);
      if (up.poster) setImageUrl(up.poster);
      setPlacements(["home-feed"]);
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setVideoBusy(null);
    }
  }
  const [ctaLabel, setCtaLabel] = useState("Learn more");
  const [url, setUrl] = useState("");
  // who it's for: "Anyone" (everyone in the place) or people into these; null: the kind's default (below)
  const [who, setWho] = useState<{ anyone: boolean; ids: string[] } | null>(null);
  const [placements, setPlacements] = useState<AdPlacement[]>(() => defaultPlacements(sp.get("event") ? "event" : "community"));
  const [reach, setReach] = useState<AdReach>("city");
  // the place picked for it (Dec 2026: it used to be fixed to the promoted thing's own city and country); unset: that
  const [pick, setPick] = useState<{ country?: string; region?: string; city?: string }>({});
  const [days, setDays] = useState("7");
  const [startOn, setStartOn] = useState("");
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (status === "anon") requireAuth({ redirect: true });
  }, [status, requireAuth]);

  // editing or running again: start from that ad
  const o = original.data;
  // changing a paid ad that's running (or about to): its words, picture, link and who it's for, with no new payment;
  // what was paid for (what it promotes, where, how wide, how long) is locked (Dec 2026)
  const running = !!editId && o?.status === "paid";
  useEffect(() => {
    if (!o) return;
    // a change already waiting: start from that
    const v = editId && o.revision ? { ...o, ...o.revision } : o;
    setKind(o.kind);
    setEventId(o.event?.id ?? "");
    setCommunitySlug(o.community?.slug ?? "");
    setAdvertiser(o.kind === "brand" ? v.advertiser : "");
    setTitle(o.kind === "event" ? "" : v.title);
    setBody(o.kind === "event" ? "" : v.body);
    setImageUrl(o.kind === "brand" ? (v.imageUrl ?? "") : "");
    setVideoUrl(o.kind === "brand" ? (v.videoUrl ?? "") : "");
    setCtaLabel(v.ctaLabel);
    setUrl(o.kind === "brand" ? v.url : "");
    setPlacements(o.placements as AdPlacement[]);
    setWho({ anyone: !(v.interests ?? []).length, ids: v.interests ?? [] });
    setReach(o.reach);
    const s = parseScope(o.place);
    setPick(s && s.level !== "world" && s.level !== "continent" ? { country: s.country, ...(s.level === "region" ? { region: s.region } : {}), ...(s.level === "city" ? { city: s.city, region: getCityEntry(s.country, s.city)?.region } : {}) } : {});
    setDays(String(o.days));
    setStartOn(editId ? toDateInput(o.startOn) : "");
  }, [o, editId]);

  // what can be promoted
  const events = (hosted.data?.items ?? []).filter(canPromoteEvent);
  const extraEvent = useApi(eventId && !events.some((e) => e.id === eventId) ? () => EventService.get(eventId) : null, [eventId, events.length]);
  const eventChoices = extraEvent.data && !events.some((e) => e.id === extraEvent.data!.id) ? [extraEvent.data, ...events] : events;
  const communities = (mine.data ?? []).filter((c) => (c.role === "owner" || c.role === "admin") && c.privacy === "public" && c.slug !== KLIQUE_SLUG); // everyone is already in Klique
  const pickedEvent = eventChoices.find((e) => e.id === eventId) ?? null;
  const pickedCommunity = useApi(kind === "community" && communitySlug ? () => CommunityService.get(communitySlug) : null, [kind, communitySlug]);

  // where it shows: the place of what's promoted, or where you live for your own ad
  const home = kind === "event" && pickedEvent ? { country: pickedEvent.country, city: pickedEvent.city } : kind === "community" && pickedCommunity.data ? { country: pickedCommunity.data.country, city: pickedCommunity.data.city } : { country: user?.country ?? "NG", city: user?.city ?? "lagos" };
  const tCountry = pick.country ?? home.country;
  const sameCountry = tCountry === home.country;
  const states = regionsOf(tCountry);
  const tRegion = pick.region ?? (sameCountry ? (getCityEntry(home.country, home.city)?.region ?? "") : "");
  const cities = citiesIn(tCountry, tRegion || undefined);
  const tCity = pick.city ?? (sameCountry && (!tRegion || getCityEntry(home.country, home.city)?.region === tRegion) ? home.city : (cities[0]?.slug ?? ""));
  const place = reach === "city" ? (tCity ? `city:${tCountry}:${tCity}` : null) : reach === "region" ? (tRegion ? `region:${tCountry}:${tRegion}` : null) : reach === "country" ? `country:${tCountry}` : null;
  const placeName = reach === "city" ? cityName(tCountry, tCity) : reach === "region" ? regionName(tCountry, tRegion) : reach === "country" ? countryName(tCountry) : "everywhere";
  const stateWord = REGION_KIND[tCountry] ?? "State";

  const p = pricing.data;
  const nDays = Math.max(0, Math.round(Number(days) || 0));
  // who it's for (Dec 2026, every kind of ad): Anyone, or people into up to 5 things. Starts on the event's interest, the
  // community's, or Anyone for your own ad; Anyone costs the same as one interest
  const startInterest = kind === "event" ? (pickedEvent?.interest ?? "") : kind === "community" ? (pickedCommunity.data?.interest ?? "") : "";
  const whoNow = who ?? (startInterest ? { anyone: false, ids: [startInterest] } : { anyone: true, ids: [] });
  const interestsChosen = whoNow.anyone ? [] : whoNow.ids;
  // a running ad: up to as many interests as were paid for
  const maxInterests = running && o && INTERESTS_COST_EXTRA ? Math.max(1, o.interests.length) : MAX_AD_INTERESTS;
  const nInterests = Math.max(1, interestsChosen.length);
  const toggleInterest = (id: string) => {
    const ids = interestsChosen.includes(id) ? interestsChosen.filter((x) => x !== id) : interestsChosen.length < maxInterests ? [...interestsChosen, id] : interestsChosen;
    setWho(ids.length ? { anyone: false, ids } : { anyone: true, ids: [] });
  };
  const whoName = whoNow.anyone ? "Anyone" : interestsChosen.map((id) => getInterest(id).name).join(", ");
  // the Klique team promoting Klique's own event would only be paying itself: free, and it starts straight away
  const ownKlique = kind === "event" && !!user?.isAdmin && !!pickedEvent?.community?.official;
  const total = p && !ownKlique ? adPrice(p, placements, reach, nDays, nInterests) : 0;
  const perDay = p && !ownKlique ? adPrice(p, placements, reach, 1, nInterests) : 0;

  const pc = pickedCommunity.data;
  const preview =
    kind === "event"
      ? { kind, advertiser: "", title: pickedEvent?.title ?? "", body: "", imageUrl: pickedEvent?.coverImage ?? null, ctaLabel: "See event" }
      : kind === "community"
        ? { kind, advertiser: pc?.name ?? "", title: title || (pc ? `Join ${pc.name}` : ""), body: body || (pc?.description ?? "").slice(0, 200), imageUrl: pc?.coverImage ?? null, ctaLabel: "Join" }
        : { kind, advertiser, title, body, imageUrl: imageUrl || null, ctaLabel };

  const isVideoAd = kind === "brand" && !!videoUrl;
  const toggle = (id: AdPlacement) => setPlacements((ps) => (ps.includes(id) ? ps.filter((x) => x !== id) : [...ps, id]));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!requireAuth()) return;
    setFormError(null);
    const input: AdCampaignInput = {
      kind,
      eventId: kind === "event" ? eventId : undefined,
      communitySlug: kind === "community" ? communitySlug : undefined,
      advertiser: kind === "brand" ? advertiser : undefined,
      title: kind === "event" ? undefined : title,
      body: kind === "event" ? undefined : body,
      imageUrl: kind === "brand" ? imageUrl || null : undefined,
      videoUrl: kind === "brand" ? videoUrl || null : undefined,
      ctaLabel: kind === "brand" ? ctaLabel : undefined,
      url: kind === "brand" ? url : undefined,
      placements,
      interests: interestsChosen,
      anyone: whoNow.anyone,
      reach,
      place,
      days: nDays,
      startOn: startOn ? new Date(`${startOn}T09:00:00+01:00`).toISOString() : null,
    };
    setBusy(true);
    try {
      if (editId) await CampaignService.update(editId, input);
      else await CampaignService.submit(input);
      toast(ownKlique ? "Your ad is running" : editId ? "Changes sent for review" : "Sent for review. We'll notify you.", "success");
      router.push("/ads");
    } catch (err) {
      setFormError(errorMessage(err));
      setBusy(false);
    }
  }

  if (status === "loading" || pricing.loading || (copyId && original.loading)) return <Skeleton className="h-96" />;

  return (
    <form onSubmit={submit} className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]" noValidate>
      <div className="min-w-0 space-y-7">
        {running && (
          <p className="rounded-card border border-line bg-surface p-4 text-sm text-ink-muted">
            Your ad is running. You can change its words, picture, link and who it&apos;s for, at no extra cost. Where it shows, how wide and how long were paid for and stay as they are. It keeps running as it is until the Klique team approves the change.
          </p>
        )}
        <fieldset className="space-y-2 disabled:opacity-60" disabled={running}>
          <legend className="mb-2 text-base font-semibold">What do you want to promote?</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {KINDS.map((k) => (
              <label key={k.id} className={cx("flex cursor-pointer flex-col gap-1.5 rounded-card border bg-surface p-3.5 transition", kind === k.id ? "border-accent-text" : "border-line hover:border-ink-muted/50")}>
                <input type="radio" name="kind" className="sr-only" checked={kind === k.id} onChange={() => { setKind(k.id); setPlacements(defaultPlacements(k.id)); setWho(null); }} />
                <Icon name={k.icon} size={18} className="text-accent-text" />
                <span className="text-sm font-semibold">{k.title}</span>
                <span className="text-xs text-ink-muted">{k.hint}</span>
              </label>
            ))}
          </div>
        </fieldset>

        {kind === "event" && (
          <SelectField label="Event" disabled={running} value={eventId} onChange={(e) => { setEventId(e.target.value); setWho(null); }} hint={eventChoices.length ? "Upcoming events you host." : "Events you host in a public community show up here. A private community's, a group's and an 18+ community's events can't be advertised."}>
            <option value="">Pick an event</option>
            {eventChoices.map((e) => (
              <option key={e.id} value={e.id}>
                {e.title}
              </option>
            ))}
          </SelectField>
        )}
        {kind === "community" && (
          <div className="space-y-4">
            <SelectField label="Community" disabled={running} value={communitySlug} onChange={(e) => { setCommunitySlug(e.target.value); setWho(null); }} hint={communities.length ? "Public communities you own or run." : "You don't run a public community yet."}>
              <option value="">Pick a community</option>
              {communities.map((c) => (
                <option key={c.slug} value={c.slug}>
                  {c.name}
                </option>
              ))}
            </SelectField>
            <TextField label="Headline (optional)" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder={pickedCommunity.data ? `Join ${pickedCommunity.data.name}` : "Join us"} />
            <TextArea label="Text (optional)" value={body} onChange={(e) => setBody(e.target.value)} maxLength={200} counter={200} placeholder="Uses the community's description if you leave it empty." />
          </div>
        )}
        {kind === "brand" && (
          <div className="space-y-4">
            <TextField label="Who it's from" value={advertiser} onChange={(e) => setAdvertiser(e.target.value)} maxLength={80} placeholder="Your business or brand" hint='Shown next to "Sponsored".' />
            <TextField label="Headline" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder="What you want people to know" />
            <TextArea label="Text (optional)" value={body} onChange={(e) => setBody(e.target.value)} maxLength={200} counter={200} />
            {videoUrl ? (
              <div className="space-y-2">
                <p className="text-sm font-medium">Video</p>
                <video src={videoUrl} poster={imageUrl || undefined} controls muted playsInline className="max-h-72 w-full rounded-card bg-black object-contain" />
                <Button size="sm" variant="ghost" onClick={() => setVideoUrl("")}>Remove video</Button>
              </div>
            ) : (
              <ImageField kind="photo" label="Picture (optional)" value={imageUrl} onChange={setImageUrl} hint="A wide picture works best." noLinks />
            )}
            {!videoUrl && (
              <div className="flex flex-wrap items-center gap-3">
                <input ref={videoInput} type="file" hidden accept="video/mp4,video/webm,video/quicktime" onChange={(e) => { void pickVideo(e.target.files?.[0]); e.target.value = ""; }} />
                <Button size="sm" onClick={() => videoInput.current?.click()} loading={videoBusy !== null} disabled={videoBusy !== null}>
                  <Icon name="video" size={14} /> {videoBusy !== null ? `Uploading ${videoBusy}%` : "Use a video instead"}
                </Button>
                <span className="text-xs text-ink-muted">{AD_VIDEO_MIN_SECONDS}–{AD_VIDEO_MAX_SECONDS} seconds, up to {AD_VIDEO_MAX_MB} MB. Plays full screen in the Feed only.</span>
              </div>
            )}
            <div className="grid gap-4 sm:grid-cols-[10rem_minmax(0,1fr)]">
              <TextField label="Button" value={ctaLabel} onChange={(e) => setCtaLabel(e.target.value)} maxLength={24} />
              <TextField label="Link" type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" />
            </div>
          </div>
        )}

        <fieldset className="disabled:opacity-60" disabled={running}>
          <legend className="mb-1 text-base font-semibold">Where on Klique</legend>
          <p className="mb-3 text-sm text-ink-muted">Pick one or more. Prices are per day.</p>
          <div className="space-y-2">
            {isVideoAd && <p className="text-xs font-medium text-ink-muted">Video ads show in the Feed only.</p>}
            {placementsFor(kind).map((pl) => (
              <label key={pl.id} className={cx("flex cursor-pointer items-center gap-3 rounded-control border bg-surface p-3 transition", placements.includes(pl.id) ? "border-accent-text" : "border-line", isVideoAd && pl.id !== "home-feed" && "pointer-events-none opacity-40")}>
                <input type="checkbox" checked={placements.includes(pl.id)} disabled={isVideoAd && pl.id !== "home-feed"} onChange={() => toggle(pl.id)} className="size-4 accent-[var(--accent-text)]" />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5 text-sm font-semibold">
                    {pl.label}
                    {pl.on !== "both" ? <span className="rounded-full bg-raised px-2 py-0.5 text-[11px] font-extrabold text-ink-muted">{pl.on === "web" ? "Website only" : "App only"}</span> : null}
                  </span>
                  <span className="block text-xs text-ink-muted">{pl.hint}</span>
                </span>
                <span className="shrink-0 font-mono text-sm">{p ? money.checkout(p.perDay[pl.id]) : ""}</span>
              </label>
            ))}
          </div>
        </fieldset>

        {(kind !== "event" || pickedEvent) && (
          <fieldset>
            <legend className="mb-1 text-base font-semibold">Who it&apos;s for</legend>
            <p className="mb-2 text-xs text-ink-muted">Anyone in the place you choose below, or people into up to {maxInterests} {maxInterests === 1 ? "thing" : "things"}.{p && p.interestExtra > 0 ? ` Each interest after the first adds ${Math.round(p.interestExtra * 100)}%.` : ""}</p>
            <div className="flex flex-wrap gap-1.5">
              <button type="button" aria-pressed={whoNow.anyone} onClick={() => setWho({ anyone: true, ids: [] })} className={cx("rounded-full border px-3 py-1.5 text-[13px] font-medium transition", whoNow.anyone ? "border-transparent bg-accent text-accent-ink" : "border-line hover:bg-raised")}>
                Anyone
              </button>
              {[...interestsChosen.filter((id) => !visibleCategories().some((c) => c.id === id)).map((id) => getInterest(id)), ...visibleCategories()].map((c) => {
                const on = interestsChosen.includes(c.id);
                return (
                  <button key={c.id} type="button" aria-pressed={on} disabled={!on && interestsChosen.length >= maxInterests} onClick={() => toggleInterest(c.id)} className={cx("rounded-full border px-3 py-1.5 text-[13px] font-medium transition disabled:opacity-40", on ? "border-transparent bg-accent text-accent-ink" : "border-line hover:bg-raised")}>
                    {c.name}
                  </button>
                );
              })}
            </div>
          </fieldset>
        )}
        <fieldset className="disabled:opacity-60" disabled={running}>
          <legend className="mb-1 text-base font-semibold">Who sees it</legend>
          <p className="mb-3 text-sm text-ink-muted">Based on {kind === "brand" ? "where you live" : "where it is"}. Wider reach costs more.</p>
          <div className="grid gap-2 sm:grid-cols-3">
            {AD_REACHES.filter((r) => r.id !== "region" || states.length > 0).map((r) => (
              <label key={r.id} className={cx("flex cursor-pointer flex-col gap-1 rounded-control border bg-surface p-3 transition", reach === r.id ? "border-accent-text" : "border-line")}>
                <input type="radio" name="reach" className="sr-only" checked={reach === r.id} onChange={() => setReach(r.id)} />
                <span className="text-sm font-semibold">{r.id === "region" ? `One ${stateWord.toLowerCase()}` : r.label}</span>
                <span className="text-xs text-ink-muted">{r.hint}</span>
                {p && p.reach[r.id] !== 1 && <span className="font-mono text-[12px] text-ink-muted">×{p.reach[r.id]}</span>}
              </label>
            ))}
          </div>
          {reach !== "world" && (
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              <SelectField label="Country" value={tCountry} onChange={(e) => setPick({ country: e.target.value })}>
                {COUNTRIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name}
                  </option>
                ))}
              </SelectField>
              {(reach === "region" || reach === "city") && states.length > 0 && (
                <SelectField label={stateWord} value={tRegion} onChange={(e) => setPick({ country: tCountry, region: e.target.value })}>
                  {reach === "city" && <option value="">Any</option>}
                  {reach === "region" && !tRegion && <option value="">Pick one</option>}
                  {states.map((x) => (
                    <option key={x.slug} value={x.slug}>
                      {x.name}
                    </option>
                  ))}
                </SelectField>
              )}
              {reach === "city" && (
                <SelectField label="City" value={tCity} onChange={(e) => setPick({ country: tCountry, region: pick.region ?? tRegion, city: e.target.value })}>
                  {!cities.some((x) => x.slug === tCity) && tCity && <option value={tCity}>{cityName(tCountry, tCity)}</option>}
                  {!tCity && <option value="">Pick one</option>}
                  {cities.map((x) => (
                    <option key={x.slug} value={x.slug}>
                      {x.name}
                    </option>
                  ))}
                </SelectField>
              )}
            </div>
          )}
        </fieldset>

        <fieldset className="m-0 grid gap-4 border-0 p-0 disabled:opacity-60 sm:grid-cols-2" disabled={running}>
          <TextField label="How many days" type="number" inputMode="numeric" min={p?.minDays ?? 1} max={p?.maxDays ?? 30} value={days} onChange={(e) => setDays(e.target.value)} hint={p ? `${p.minDays} to ${p.maxDays} days.` : undefined} />
          <TextField label="Start on (optional)" type="date" value={startOn} onChange={(e) => setStartOn(e.target.value)} hint="Leave empty to start as soon as it's paid." />
        </fieldset>
      </div>

      <aside className="space-y-4 lg:sticky lg:top-6 lg:self-start">
        <CampaignPreview c={preview} />
        <div className="space-y-2 rounded-card border border-line bg-surface p-4">
          {!running && (<>
          <p className="flex justify-between text-sm">
            <span className="text-ink-muted">Per day</span>
            <span className="font-mono">{money.checkout(perDay)}</span>
          </p>
          <p className="flex justify-between text-sm">
            <span className="text-ink-muted">Days</span>
            <span className="font-mono">× {nDays}</span>
          </p>
          {kind === "event" && nInterests > 1 && p && p.interestExtra > 0 && (
            <p className="text-xs text-ink-muted">Includes {nInterests} interests (× {adInterestFactor(p, nInterests).toFixed(1)}).</p>
          )}
          <p className="flex justify-between border-t border-line pt-2 text-base font-semibold">
            <span>Total</span>
            <span className="font-mono">{money.checkout(total)}</span>
          </p>
          {/* dollars come from today's rate: the rate's source asks to be named */}
          {money.credit && <p className="text-right text-[11px] text-ink-muted">US dollars at today&apos;s rate. {money.credit}</p>}
          </>)}
          <p className="text-xs text-ink-muted">
            Shown {placeName === "everywhere" ? "everywhere" : `in ${placeName}`} · {whoName}. {running ? "Already paid: no extra cost for this change." : ownKlique ? "Klique's own events are free and start straight away." : "You only pay after an admin approves it."}
          </p>
          {formError && (
            <p role="alert" className="text-sm font-medium text-danger">
              {formError}
            </p>
          )}
          <Button type="submit" variant="primary" className="w-full" loading={busy} disabled={!placements.length || !nDays}>
            {ownKlique ? "Start ad" : running ? "Send change for review" : editId ? "Send changes for review" : "Send for review"}
          </Button>
          <Button href="/ads" variant="ghost" className="w-full">
            Cancel
          </Button>
        </div>
      </aside>
    </form>
  );
}

/** a clean form each time Create ad is opened (and for each ad being changed or copied) */
function FreshAdForm() {
  const sp = useSearchParams();
  return (
    <FreshEachVisit id={sp.toString()}>
      <NewAdForm />
    </FreshEachVisit>
  );
}

export default function NewAdPage() {
  return (
    <PanelLayout panel={<AdsPanel tab="create" />} mobile={<AdsMobileBar tab="create" />}>
      <header className="mb-6">
        <p className="eyebrow mb-1.5">Ads Manager</p>
        <h1 className="text-[clamp(1.6rem,3vw,2.1rem)] font-bold tracking-[-0.03em]">Create ad</h1>
        <p className="mt-1 max-w-2xl text-sm text-ink-muted">Tell people about your event, community or business. The Klique team checks every ad before it runs, and you only pay once it&apos;s approved.</p>
      </header>
      <Suspense fallback={null}>
        <FreshAdForm />
      </Suspense>
    </PanelLayout>
  );
}
