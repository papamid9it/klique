"use client";

import { EventLive } from "@/components/domain/live/Live";
import { useMediaViewer } from "@/components/providers/MediaViewerProvider";
import { usePaymentReturn } from "@/components/domain/money/usePaymentReturn";
import { ReviewBar } from "@/components/domain/events/ReviewBar";
import { useCategories } from "@/lib/hooks/useCategories";
import { WhoCame } from "@/components/domain/events/WhoCame";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { errorMessage, isApiError } from "@/app/ApiCore";
import { SpaceService } from "@/app/services/SpaceService";
import { EventService } from "@/app/services/EventService";
import { DateChip } from "@/components/domain/EventCard";
import { PersonRow } from "@/components/domain/PersonRow";
import { ReportDialog } from "@/components/domain/ReportDialog";
import { absoluteUrl, ShareButton } from "@/components/domain/ShareButton";
import { CommunityQrModal } from "@/components/domain/space/CommunityQr";
import { ReminderPrompt } from "@/components/domain/events/ReminderPrompt";
import { SponsoredBox, useAds } from "@/components/domain/ads/Sponsored";
import { useToast } from "@/components/providers/ToastProvider";
import { ImageField } from "@/components/ui/ImageField";
import { Button, buttonClass } from "@/components/ui/Button";
import { eventPhoto } from "@/lib/fake";
import { Cover } from "@/components/ui/Cover";
import { SelectField, TextArea, TextField } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { goBack } from "@/lib/nav";
import { InterestChip } from "@/components/ui/Chip";
import { Modal } from "@/components/ui/Modal";
import { EventPageSkeleton } from "@/components/ui/Skeleton";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { PlaceFields } from "@/components/domain/places/PlaceFields";
import { usePlaceZone, YourTime, ZoneField } from "@/components/domain/places/ZoneField";
import { isoToWall, wallToIso, zoneFitsCountry, zoneForPlace } from "@/lib/timezones";
import { LIMITS, isInterestId, type InterestId } from "@/lib/constants";
import { currencyOf, placeLabel, type Place } from "@/lib/places";
import { CURRENCIES, formatDateLong, formatDateShort, formatTime, eventPrice, hasTime, eventDate } from "@/lib/format";
import { useApi, useNow } from "@/lib/hooks/useApi";
import { useEventActions } from "@/lib/hooks/useEventActions";
import { domainOf, isHttpLink, normalizeLink } from "@/lib/links";
import type { EventDTO } from "@/lib/types";
import { EventCrewsRow } from "@/components/domain/crews/EventCrews";
import { EventPanel } from "@/components/domain/events/EventPanel";
import { crewsHref } from "@/components/domain/crews/parts";
import { promotionHref, useMyPromotion } from "@/components/domain/ads/promotion";
import { canPromoteEvent } from "@/lib/ads";
import { useAuth } from "@/components/providers/AuthProvider";
import { MoreText } from "@/components/ui/MoreText";

/** a date and time typed in the event's zone, as an instant */
const toIso = (date: string, time: string, zone: string) => wallToIso(date, time, zone) ?? new Date(`${date}T${time}:00+01:00`).toISOString();

function EditModal({ event, open, onClose, onSaved }: { event: EventDTO; open: boolean; onClose: () => void; onSaved: (e: EventDTO) => void }) {
  const categories = useCategories();
  const toast = useToast();
  // its times as they read in its own zone (an older event outside Nigeria: its place's, which is what it's saved in from now on)
  const startZone = zoneFitsCountry(event.timeZone, event.country) ? event.timeZone : zoneForPlace(event);
  const s = isoToWall(event.startsAt, startZone);
  const en = event.endsAt ? isoToWall(event.endsAt, startZone) : null;
  const [title, setTitle] = useState(event.title);
  const [description, setDescription] = useState(event.description);
  const [interest, setInterest] = useState<InterestId>(event.interest);
  const [place, setPlace] = useState<Place>({ country: event.country, region: event.region, city: event.city });
  const { zone, choices: zoneChoices, setZone } = usePlaceZone(place, startZone);
  const [online, setOnline] = useState(event.online);
  const [streamed, setStreamed] = useState(!!event.streamed);
  const [currency, setCurrency] = useState(event.currency);
  const [neighborhood, setNeighborhood] = useState(event.neighborhood);
  const [venue, setVenue] = useState(event.venue);
  const [ticketUrl, setTicketUrl] = useState(event.ticketUrl ?? "");
  const [ticketLabel, setTicketLabel] = useState(event.ticketLabel ?? "");
  const [onlineUrl, setOnlineUrl] = useState(event.onlineUrl ?? "");
  const [date, setDate] = useState(s.date);
  // no time set: the field starts empty (clear it again for an event with no set time)
  const [start, setStart] = useState(event.timeSet === false ? "" : s.time);
  const [end, setEnd] = useState(en?.time ?? "");
  // over several days: the day it ends (empty: the same day it starts)
  const [endDate, setEndDate] = useState(en && en.date !== s.date ? en.date : "");
  const [price, setPrice] = useState(event.priceNaira === null ? "" : String(event.priceNaira));
  const [capacity, setCapacity] = useState(event.capacity ? String(event.capacity) : "");
  const [cover, setCover] = useState(event.coverImage ?? "");
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || (!venue.trim() && !(online && streamed)) || !date) {
      setErrors({
        ...(title.trim() ? {} : { title: "Title is required." }),
        ...(venue.trim() ? {} : { venue: "Venue is required." }),
        ...(date ? {} : { date: "Pick a date." }),
      });
      return;
    }
    const cap = capacity.trim() ? Math.round(Number(capacity)) : null;
    if (cap !== null && (!Number.isFinite(cap) || cap < 1)) {
      setErrors({ capacity: "Capacity must be 1 or more." });
      return;
    }
    const tickets = normalizeLink(ticketUrl);
    const joinLink = online && !streamed ? normalizeLink(onlineUrl) : "";
    if ((tickets && !isHttpLink(tickets)) || (joinLink && !isHttpLink(joinLink))) {
      setErrors({ ...(tickets && !isHttpLink(tickets) ? { ticketUrl: "Enter a valid link, like https://tix.africa/your-event" } : {}), ...(joinLink && !isHttpLink(joinLink) ? { onlineUrl: "Enter a valid link" } : {}) });
      return;
    }
    setBusy(true);
    setErrors({});
    setFormError(null);
    try {
      const res = await EventService.update(event.id, {
        title: title.trim(),
        description: description.trim(),
        interest,
        ...place,
        neighborhood,
        online,
        ticketUrl: tickets,
        ticketLabel: ticketLabel.trim(),
        onlineUrl: joinLink,
        streamed: online && streamed,
        currency,
        venue: online && streamed ? "Live on Klique" : venue.trim(),
        startsAt: toIso(date, start || "09:00", zone),
        timeSet: !!start,
        endsAt: end ? toIso(endDate || date, end, zone) : endDate && endDate !== date ? toIso(endDate, "23:59", zone) : null,
        timeZone: zone,
        // empty: not known yet; 0: free
        priceNaira: online ? 0 : price.trim() === "" ? null : Math.max(0, Math.round(Number(price) || 0)),
        capacity: cap,
        coverImage: cover.trim() || null,
      });
      onSaved(res.data);
      toast("Event updated", "success");
      onClose();
    } catch (err) {
      if (isApiError(err) && err.errors) setErrors(err.errors);
      setFormError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Edit event" size="lg">
      <form onSubmit={submit} className="space-y-4" noValidate>
        <TextField label="Title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={LIMITS.eventTitle} error={errors.title} />
        <TextArea label="Description" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={LIMITS.eventDescription} error={errors.description} />
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField label="Interest" value={interest} onChange={(e) => isInterestId(e.target.value) && setInterest(e.target.value)} error={errors.interest}>
            {categories.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name}
              </option>
            ))}
          </SelectField>
        </div>
        <label className="flex cursor-pointer items-center gap-3 text-sm">
          <input type="checkbox" checked={online} onChange={(e) => setOnline(e.target.checked)} className="accent-[var(--accent-text)]" /> Online event
        </label>
        {/* streamed live on Klique: only for an event in a community (not a group) */}
        {online && event.community && (
          <label className="flex cursor-pointer items-center gap-3 text-sm">
            <input type="checkbox" checked={streamed} onChange={(e) => setStreamed(e.target.checked)} className="accent-[var(--accent-text)]" /> Stream it live on Klique
          </label>
        )}
        <PlaceFields value={place} onChange={setPlace} neighborhood={neighborhood} onNeighborhood={setNeighborhood} errors={errors} />
        {!(online && streamed) && <TextField label={online ? "Where to join" : "Venue"} value={venue} onChange={(e) => setVenue(e.target.value)} maxLength={LIMITS.venue} error={errors.venue} />}
        {online && !streamed && <TextField label="Join link (optional)" type="url" inputMode="url" value={onlineUrl} onChange={(e) => setOnlineUrl(e.target.value)} onBlur={() => setOnlineUrl((v) => normalizeLink(v))} error={errors.onlineUrl} placeholder="https://meet.google.com/…" hint="Shows as a Join online button." />}
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label="Starts on" type="date" value={date} onChange={(e) => setDate(e.target.value)} error={errors.date} />
          <TextField label="Starts at (optional)" type="time" value={start} onChange={(e) => setStart(e.target.value)} error={errors.startsAt} hint="Clear it if there's no set time." />
          <TextField label="Ends on (optional)" type="date" min={date || undefined} value={endDate} onChange={(e) => setEndDate(e.target.value)} hint="Only for an event over more than one day." />
          <TextField label="Ends at" type="time" value={end} onChange={(e) => setEnd(e.target.value)} error={errors.endsAt} />
        </div>
        <ZoneField zone={zone} choices={zoneChoices} onChange={setZone} />
        <div className="grid gap-4 sm:grid-cols-2">
          {/* online is free (Dec 2026, Jonah): no price when it's online */}
          {online ? <p className="self-end rounded-control bg-raised px-3.5 py-3 text-sm"><b>Free.</b> Online events are free to join.</p> : <div className="grid grid-cols-[6.5rem_1fr] gap-3">
            <SelectField label="Currency" value={currency} onChange={(e) => setCurrency(e.target.value)}>
              {[...new Set([currency, currencyOf(place.country), ...CURRENCIES])].map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </SelectField>
            <TextField label="Price" type="number" min={0} value={price} onChange={(e) => setPrice(e.target.value)} error={errors.priceNaira} placeholder="Not sure yet? Leave it empty" hint={`Shown as: ${eventPrice(price.trim() === "" ? null : Number(price) || 0, currency)}. Empty: not known yet; 0: free.`} />
          </div>}
          <TextField label="Capacity" type="number" min={1} value={capacity} onChange={(e) => setCapacity(e.target.value)} error={errors.capacity} hint="Empty = unlimited" />
        </div>
        <TextField label="Ticket link (optional)" type="url" inputMode="url" value={ticketUrl} onChange={(e) => setTicketUrl(e.target.value)} onBlur={() => setTicketUrl((v) => normalizeLink(v))} error={errors.ticketUrl} placeholder="https://tix.africa/…" hint="Shows as a button on the event. People see where it goes before they leave Klique." />
        <TextField label="Button name (optional)" value={ticketLabel} onChange={(e) => setTicketLabel(e.target.value)} maxLength={LIMITS.ticketLabel} error={errors.ticketLabel} placeholder="Get tickets" hint="Like See more, Buy tickets or Main site. Empty shows Get tickets." />
        <ImageField kind="photo" label="Flyer or cover picture" value={cover} onChange={setCover} error={errors.coverImage} reposition={{ aspect: 16 / 9, title: "Choose what shows on event cards", description: "The event page shows your whole flyer. Lists and Home show a wide strip of it: drag to pick which part, and pinch, scroll or use the slider to zoom." }} hint="The event page shows all of it. Use Reposition to pick what event cards show." />
        {formError && (
          <p role="alert" className="text-sm font-medium text-danger">
            {formError}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" loading={busy}>
            Save changes
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function HostMenu({ event, onEdit, onCancel, onDelete }: { event: EventDTO; onEdit: () => void; onCancel: () => void; onDelete: () => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
  const item = "flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-raised";
  return (
    <div ref={ref} className="relative">
      <Button onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open}>
        <Icon name="more" /> Manage
      </Button>
      {open && (
        <div role="menu" className="absolute right-0 z-20 mt-2 w-52 overflow-hidden rounded-control border border-line bg-surface py-1 shadow-xl">
          <button role="menuitem" type="button" className={item} onClick={() => { setOpen(false); onEdit(); }}>
            <Icon name="edit" size={15} /> Edit event
          </button>
          {!event.isPast && (
            <button role="menuitem" type="button" className={item} onClick={() => { setOpen(false); onCancel(); }}>
              <Icon name="ban" size={15} /> Cancel event
            </button>
          )}
          <button role="menuitem" type="button" className={`${item} text-danger`} onClick={() => { setOpen(false); onDelete(); }}>
            <Icon name="trash" size={15} /> Delete event
          </button>
        </div>
      )}
    </div>
  );
}

function EventView({ event, onChange }: { event: EventDTO; onChange: (e: EventDTO) => void }) {
  const router = useRouter();
  const [qrOpen, setQrOpen] = useState(false);
  const toast = useToast();
  const viewMedia = useMediaViewer();
  const { busy, rsvp, cancelRsvp, toggleSave } = useEventActions(event, onChange);
  const { requireAuth: requireJoinAuth } = useAuth();
  const [joining, setJoining] = useState(false);
  const attendees = useApi(() => EventService.attendees(event.id), [event.id, event.goingCount, event.interestedCount], { key: `attendees:${event.id}` });
  const [editing, setEditing] = useState(false);
  // "Edit" from your list of events you're hosting
  useEffect(() => {
    const url = new URL(window.location.href);
    if (!url.searchParams.has("edit")) return;
    url.searchParams.delete("edit");
    window.history.replaceState(window.history.state, "", url);
    if (event.viewer.canEdit) setEditing(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [deleting, setDeleting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  // site admins may delete anything (logged in the admin audit log)
  const siteAdmin = !!useAuth().user?.isAdmin;
  const [reporting, setReporting] = useState(false);
  const [working, setWorking] = useState(false);
  const [checkingIn, setCheckingIn] = useState(false);
  const now = useNow();
  // "Who came?" from the start until a week after the end (the server has the final say)
  const end = event.endsAt ? +new Date(event.endsAt) : +new Date(event.startsAt) + 3 * 3600_000;
  const canCheckIn = !!now && (event.viewer.isHost || event.viewer.canEdit) && +now >= +new Date(event.startsAt) && +now <= end + 7 * 86_400_000;

  const going = event.viewer.rsvp === "going";
  // one tap: join the community, then go. Entry questions have to be answered on the community's page.
  async function joinAndGo(slug: string) {
    if (!requireJoinAuth()) return;
    setJoining(true);
    try {
      const res = await SpaceService.join(slug);
      if (res.data.status !== "joined" && res.data.status !== "already_member") {
        toast(res.data.message, "success");
        router.push(`/communities/${slug}`);
        return;
      }
      await rsvp("going", "You're already going. Cancel below if your plans change.");
    } catch (e) {
      // the community asks entry questions: answered on its own page, where they open at once
      if (isApiError(e) && e.code === "screening") return void router.push(`/communities/${slug}?join=1`);
      toast(errorMessage(e), "error");
      if (isApiError(e) && e.status === 400) router.push(`/communities/${slug}`);
    } finally {
      setJoining(false);
    }
  }
  const [partnerAd] = useAds("event-page", { interest: event.interest, exclude: event.id });
  const isHost = event.viewer.isHost;
  // back from paying on Paystack: confirm, then show the new total
  usePaymentReturn(() => void EventService.get(event.id).then((r) => onChange(r.data)).catch(() => {}));
  const cancelled = (event as EventDTO & { cancelled?: boolean }).cancelled === true;
  // hosts who could promote it: their ad for it if one is still going, then "See promotion" (Dec 2026)
  const mayPromote = canPromoteEvent(event) && (event.viewer.isHost || event.viewer.canEdit) && !cancelled;
  const promotion = useMyPromotion({ event: event.id }, mayPromote);

  async function setCancelled() {
    setWorking(true);
    try {
      const res = await EventService.update(event.id, { cancelled: true });
      onChange(res.data);
      toast("Event cancelled", "success");
      setCancelling(false);
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setWorking(false);
    }
  }
  async function remove() {
    setWorking(true);
    try {
      await EventService.remove(event.id);
      toast("Event deleted", "success");
      router.push("/events");
    } catch (e) {
      toast(errorMessage(e), "error");
      setWorking(false);
    }
  }

  const people = attendees.data?.people ?? [];

  return (
    <article>
      <EventPanel event={event} people={people} nextCursor={attendees.data?.nextCursor ?? null} friends={attendees.data?.friends} friendCount={attendees.data?.friendCount} limited={!!attendees.data?.limited} />
      {/* back to where you came from (a community, Home, a post), or All events when the event was opened from a link */}
      <button
        type="button"
        onClick={() => goBack(router, "/events")}
        className="mb-4 inline-flex h-9 items-center gap-1.5 rounded-full border border-line px-3.5 text-sm font-semibold text-ink hover:bg-raised"
      >
        <Icon name="arrow-left" size={15} /> Back
      </button>
      {/* design A: the flyer at its own shape on the left (never stretched or cropped), everything else on the right */}
      <div className="grid gap-8 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] lg:items-start">
        <div className="lg:sticky lg:top-6">
          {event.coverImage ? (
            <button type="button" aria-label="View the picture full screen" onClick={() => viewMedia([event.coverImage!.split("#")[0]])} className="relative block w-full cursor-zoom-in overflow-hidden rounded-card border border-line bg-raised">
              {/* where the flyer doesn't fill the box: a soft blur of itself behind it, not grey bars */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={eventPhoto(event.id, event.coverImage).split("#")[0]} alt="" aria-hidden="true" className="absolute inset-0 h-full w-full scale-110 object-cover opacity-60 blur-2xl" />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={eventPhoto(event.id, event.coverImage).split("#")[0]} alt={`Flyer for ${event.title}`} className="relative mx-auto block h-auto max-h-[36rem] w-full object-contain" />
            </button>
          ) : (
            <Cover src={eventPhoto(event.id, event.coverImage)} seed={event.id} interest={event.interest} className="aspect-[4/5] w-full rounded-card border border-line">
              <div className="absolute top-4 left-4">
                <DateChip iso={event.startsAt} zone={event.timeZone} />
              </div>
            </Cover>
          )}
        </div>

        <div className="min-w-0 space-y-6">
          <ReviewBar event={event} onChange={onChange} onEdit={() => setEditing(true)} />
          <header>
            <div className="mb-3 flex flex-wrap gap-2">
              <InterestChip id={event.interest} />
              {cancelled && <span className="chip chip-ink text-danger">Cancelled</span>}
              {event.isPast && <span className="chip chip-ink">Past event</span>}
            </div>
            <h1 className="display text-[clamp(1.75rem,4vw,2.5rem)] text-balance">{event.title}</h1>
              {event.viewer.canPin && (
                <button type="button" onClick={() => {
                  // shows at once; put back if the server says no (three pinned already)
                  onChange({ ...event, pinned: !event.pinned });
                  void EventService.pin(event.id, !event.pinned).catch((e) => {
                    onChange(event);
                    toast(errorMessage(e), "error");
                  });
                }} className="mt-2 inline-flex items-center gap-1.5 text-[13px] font-semibold text-accent-text hover:underline">
                  <Icon name="pin" size={13} /> {event.pinned ? "Unpin from community" : "Pin to community"}
                </button>
              )}
          </header>

          <dl className="space-y-3 text-[15px]">
            <div className="flex gap-3">
              <dt className="mt-0.5 text-ink-muted"><Icon name="clock" /><span className="sr-only">When</span></dt>
              <dd>
                {event.endsAt && isoToWall(event.endsAt, event.timeZone).date !== isoToWall(event.startsAt, event.timeZone).date ? (
                  // over several days: both days, and when it starts and ends
                  <>
                    <span className="font-medium">{formatDateLong(event.startsAt, event.timeZone)} – {formatDateLong(event.endsAt, event.timeZone)}</span>
                    {hasTime(event) ? <span className="block text-ink-muted">Starts {formatTime(event.startsAt, event.timeZone)}{isoToWall(event.endsAt, event.timeZone).time === "23:59" ? "" : ` · ends ${formatTime(event.endsAt, event.timeZone)}`}</span> : null}
                  </>
                ) : (
                  <>
                    <span className="font-medium">{formatDateLong(event.startsAt, event.timeZone)}</span>
                    {/* no time set: the day alone */}
                    {hasTime(event) ? (
                      <span className="block text-ink-muted">
                        {formatTime(event.startsAt, event.timeZone)}
                        {event.endsAt ? ` – ${formatTime(event.endsAt, event.timeZone)}` : ""}
                      </span>
                    ) : event.endsAt && isoToWall(event.endsAt, event.timeZone).time !== "23:59" ? (
                      // no start time, but an end time: that much is known
                      <span className="block text-ink-muted">Ends {formatTime(event.endsAt, event.timeZone)}</span>
                    ) : null}
                  </>
                )}
                {hasTime(event) ? <YourTime iso={event.startsAt} zone={event.timeZone} /> : null}
              </dd>
            </div>
            <div className="flex gap-3">
              <dt className="mt-0.5 text-ink-muted"><Icon name="pin" /><span className="sr-only">Where</span></dt>
              <dd>
                <span className="font-medium">{event.venue}</span>
                <span className="block text-ink-muted">
                  {[event.neighborhood, placeLabel(event)].filter(Boolean).join(", ")}
                </span>
              </dd>
            </div>
            <div className="flex gap-3">
              <dt className="mt-0.5 text-ink-muted"><Icon name="ticket" /><span className="sr-only">Price</span></dt>
              <dd className="font-medium">{eventPrice(event.priceNaira, event.currency)}</dd>
            </div>
          </dl>

        <aside aria-label="Going and tickets" className="max-w-md space-y-3">
          <div className="space-y-3 rounded-card border border-line bg-surface p-4">
            {isHost ? (
              <>
                <p className="flex items-center gap-2 text-sm font-semibold">
                  <Icon name="check" className="text-accent-text" /> You&apos;re hosting
                </p>
                {canCheckIn && !cancelled && (
                  <Button variant="primary" className="w-full" onClick={() => setCheckingIn(true)}>
                    <Icon name="users" size={15} /> Who came?
                  </Button>
                )}
                {mayPromote && (
                  promotion ? (
                    // already promoted (Dec 2026): to that ad instead of a second one
                    <Button href={promotionHref(promotion)} variant="secondary" className="w-full">
                      <Icon name="megaphone" size={15} /> See promotion
                    </Button>
                  ) : (
                    <Button href={`/ads/new?event=${event.id}`} variant="secondary" className="w-full">
                      <Icon name="megaphone" size={15} /> Promote this event
                    </Button>
                  )
                )}
              </>
            ) : event.review ? (
              <p className="text-sm text-ink-muted">{event.review.status === "pending" ? "Going opens once it's approved." : "This event wasn't approved."}</p>
            ) : cancelled ? (
              <p className="text-sm font-medium text-danger">This event was cancelled.</p>
            ) : event.isPast ? (
              <p className="text-sm text-ink-muted">This event has ended.</p>
            ) : event.viewer.mustJoin && !event.viewer.rsvp && event.community ? (
              // community events are for members: join first, then go
              <>
                <p className="text-sm text-ink-muted">This event is for members of {event.community.name}. Joining lets you go, join its kliques and see its other events.</p>
                {event.community.privacy === "public" ? (
                  <Button variant="primary" size="lg" className="w-full" loading={joining} disabled={event.isFull} onClick={() => void joinAndGo(event.community!.slug)}>
                    <Icon name="users" size={16} /> Join {event.community.name} &amp; go
                  </Button>
                ) : (
                  <Button variant="primary" size="lg" className="w-full" href={`/communities/${event.community.slug}`}>
                    <Icon name="users" size={16} /> Join {event.community.name}
                  </Button>
                )}
              </>
            ) : (
              <>
                {event.isFull && !going && <p className="text-sm font-medium text-ink-muted">This event is full.</p>}
                <Button
                  variant={going ? "primary" : "secondary"}
                  size="lg"
                  className="w-full"
                  onClick={() => rsvp("going", "You're already going. Cancel below if your plans change.")}
                  loading={busy === "rsvp"}
                  disabled={event.isFull && !going}
                  aria-pressed={going}
                >
                  {going ? (
                    <>
                      <Icon name="check" /> You&apos;re going
                    </>
                  ) : (
                    "I'm going"
                  )}
                </Button>
                {going && <ReminderPrompt />}
                {event.viewer.rsvp && (
                  <button type="button" onClick={() => void cancelRsvp()} className="h-11 w-full rounded-control border border-danger/60 text-sm font-semibold text-danger transition-colors hover:bg-danger/10 disabled:opacity-50" disabled={busy === "rsvp"}>
                    Cancel my RSVP
                  </button>
                )}
              </>
            )}
            {/* community admins can tick people off too */}
            {canCheckIn && !isHost && !cancelled && (
              <Button className="w-full" onClick={() => setCheckingIn(true)}>
                <Icon name="users" size={15} /> Who came?
              </Button>
            )}
            {/* waiting for approval (or turned down): not out yet, so nothing to save, share or go together to */}
            {!event.review && (!event.viewer.mustJoin || event.viewer.saved) && (
              <Button className="w-full" onClick={toggleSave} loading={busy === "save"} aria-pressed={event.viewer.saved}>
                <Icon name="bookmark" /> {event.viewer.saved ? "Saved" : "Save for later"}
              </Button>
            )}
          </div>
          {/* streamed on Klique: Watch live, or Go live for its host */}
          <EventLive event={event} onChanged={() => void EventService.get(event.id).then((r) => onChange(r.data), () => {})} />
          {/* the host's own links: tickets, and where to join an online event (both go through "You're leaving Klique") */}
          {!cancelled && !event.isPast && (event.ticketUrl || event.onlineUrl) && (
            <div className="space-y-2 rounded-card border border-line bg-surface p-4">
              {event.ticketUrl && (
                <a href={event.ticketUrl} target="_blank" rel="noopener noreferrer nofollow" className={buttonClass("primary", "md", "w-full")}>
                  <Icon name="ticket" size={16} /> {event.ticketLabel || "Get tickets"}
                </a>
              )}
              {event.onlineUrl && (
                <a href={event.onlineUrl} target="_blank" rel="noopener noreferrer nofollow" className={buttonClass(event.ticketUrl ? "secondary" : "primary", "md", "w-full")}>
                  <Icon name="video" size={16} /> Join online
                </a>
              )}
              <p className="truncate text-center font-mono text-[12px] text-ink-muted">{[...new Set([event.ticketUrl, event.onlineUrl].map((u) => (u ? domainOf(u) : null)).filter(Boolean))].join(" · ")}</p>
            </div>
          )}
          {!event.online && event.kliquesOn && !event.isPast && !cancelled && !event.review && (
            <div className="space-y-2 rounded-card border border-line bg-surface p-4">
              <p className="flex items-center gap-2 text-sm font-semibold">
                <Icon name="pin" size={16} className="text-accent-text" />
                {event.crewCount ? `${event.crewCount} ${event.crewCount === 1 ? "klique" : "kliques"} going together` : "Going alone?"}
              </p>
              <p className="text-xs text-ink-muted">{event.crewCount ? "Join people heading there from near you." : "Start a klique from your area and meet up first."}</p>
              <Button href={crewsHref(event)} variant="secondary" className="w-full">
                <Icon name="users" size={15} /> {event.crewCount ? "Find kliques" : "Find or start a klique"}
              </Button>
            </div>
          )}
          {/* no ads inside an 18+ community */}
          {!event.isPast && !event.viewer.isHost && !event.community?.adult && partnerAd && <SponsoredBox ad={partnerAd} image={false} />}
          {/* found on another site: its own page has the full details and the tickets */}
          {event.organizer?.url && (
            <div className="space-y-2 rounded-card border border-line bg-surface p-4">
              {event.organizer.name && <p className="text-xs text-ink-muted">Organised by <span className="font-semibold text-ink">{event.organizer.name}</span></p>}
              <a href={event.organizer.url} target="_blank" rel="noopener noreferrer" className={buttonClass("secondary", "md", "w-full")}>
                <Icon name="arrow-up-right" size={15} /> More info / tickets
              </a>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            {!event.review && <ShareButton path={`/events/${event.id}`} text={`${event.title} — ${eventDate(event)}`} />}
            {/* its QR code (Dec 2026): for posters and flyers; a private event's link still asks for access */}
            {!event.review && (
              <button type="button" onClick={() => setQrOpen(true)} aria-label="QR code" title="QR code" className="inline-flex h-10 items-center gap-1.5 rounded-full bg-raised px-4 text-[14px] font-semibold hover:bg-line">
                <Icon name="link" size={15} /> QR code
              </button>
            )}
            {qrOpen && <CommunityQrModal open onClose={() => setQrOpen(false)} community={{ slug: event.id, name: event.title, coverImage: event.coverImage ?? null }} link={absoluteUrl(`/events/${event.id}`)} />}
            {event.viewer.canEdit || isHost ? (
              <HostMenu event={event} onEdit={() => setEditing(true)} onCancel={() => setCancelling(true)} onDelete={() => setDeleting(true)} />
            ) : (
              <>
                <Button variant="ghost" onClick={() => setReporting(true)}>
                  <Icon name="flag" /> Report
                </Button>
                {siteAdmin && (
                  <Button variant="danger" onClick={() => setDeleting(true)}>
                    <Icon name="trash" size={15} /> Delete (admin)
                  </Button>
                )}
              </>
            )}
          </div>
        </aside>

          {(event.community || event.subcommunity) && (
            <p className="flex flex-wrap items-center gap-x-2 text-sm text-ink-muted">
              <Icon name={event.community?.privacy === "private" ? "lock" : "users"} size={15} />
              {event.community && (
                <Link href={`/communities/${event.community.slug}`} className="font-medium text-accent-text hover:underline">
                  {event.community.name}
                </Link>
              )}
              {event.community && event.subcommunity && <span aria-hidden="true">/</span>}
              {event.subcommunity && event.community && (
                <Link href={`/communities/${event.community.slug}/groups/${event.subcommunity.slug}`} className="font-medium text-accent-text hover:underline">
                  {event.subcommunity.name}
                </Link>
              )}
              {event.audience !== "public" && <span>· Members only</span>}
            </p>
          )}

          {event.description && (
            <section id="about" aria-label="About this event" className="scroll-mt-6">
              <h2 className="mb-2 text-base font-semibold">About</h2>
              {/* the first 6 lines, then Show more (up to 4,000 characters in all) */}
              <MoreText text={event.description} lines={4} className="text-[15px] leading-relaxed text-ink" />
            </section>
          )}

          <section className="kq-calm" aria-label="Hosted by">
            <h2 className="mb-2 text-base font-semibold">Hosted by</h2>
            <PersonRow user={event.host} />
          </section>


          {/* events outside any community have a crews page; the rest keep theirs in their community's Crews view */}
          {!event.isPast && !cancelled && !event.community && <EventCrewsRow event={event} />}
        </div>

      </div>

      {checkingIn && <WhoCame eventId={event.id} onClose={() => setCheckingIn(false)} />}
      {editing && <EditModal event={event} open={editing} onClose={() => setEditing(false)} onSaved={onChange} />}
      <Modal open={cancelling} onClose={() => setCancelling(false)} title="Cancel this event?" description="Attendees will see it as cancelled. You can't undo this." size="sm">
        <div className="flex justify-end gap-2">
          <Button onClick={() => setCancelling(false)}>Keep event</Button>
          <Button variant="danger" loading={working} onClick={setCancelled}>
            Cancel event
          </Button>
        </div>
      </Modal>
      <Modal open={deleting} onClose={() => setDeleting(false)} title="Delete this event?" description="This permanently removes the event and all RSVPs." size="sm">
        <div className="flex justify-end gap-2">
          <Button onClick={() => setDeleting(false)}>Keep event</Button>
          <Button variant="danger" loading={working} onClick={remove}>
            Delete
          </Button>
        </div>
      </Modal>
      <ReportDialog open={reporting} onClose={() => setReporting(false)} targetType="event" targetId={event.id} subject="this event" />
    </article>
  );
}

export function EventPageView() {
  const { id } = useParams<{ id: string }>();
  const { data, loading, error, status, reload, setData } = useApi(() => EventService.get(id), [id], { key: `event:${id}` });

  if (loading) return <EventPageSkeleton />;
  if (status === 404 || status === 403 || status === 400) {
    return (
      <EmptyState icon="lock" title="Event not found" action={<Button href="/events">Browse events</Button>}>
        This event doesn&apos;t exist, or it&apos;s members-only.
      </EmptyState>
    );
  }
  if (error || !data) return <ErrorState message={error} onRetry={reload} />;
  return <EventView event={data} onChange={(e) => setData(e)} />;
}
