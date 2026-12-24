"use client";

import { AdultFields } from "./AdultFields";
import { useCategories } from "@/lib/hooks/useCategories";
import { useState } from "react";
import { isApiError } from "@/app/ApiCore";
import type { CommunityInput } from "@/app/services/CommunityService";
import { ReachFields, type ReachValue } from "@/components/domain/places/PlaceFields";
import { TextArea, TextField } from "@/components/ui/Field";
import { ImageField } from "@/components/ui/ImageField";
import { Icon, type IconName } from "@/components/ui/Icon";
import { cx } from "@/components/ui/cx";
import Link from "next/link";
import { COMMUNITY_AUDIENCES, LIMITS, audienceRefusal, type CommunityAudience, type InterestId } from "@/lib/constants";
import { useAuth } from "@/components/providers/AuthProvider";
import type { CommunityPrivacy } from "@/lib/types";
import { usePlanLimit } from "@/components/domain/account/PlanTab";
import { NEW_TABS, TabChecklist, type Tabs } from "./CommunityTabs";

/** What someone agrees to before making a community (the last intro slide's tick; recorded with it on the server). */
export const COMMUNITY_TERMS = [
  "Keep it legal and safe: no hate, harassment, scams or anything that puts people at risk.",
  "You look after it: you and your admins remove what breaks these rules.",
  "18+ things only in private 18+ communities, never involving anyone under 18.",
  "Klique can step in, hide or remove a community that breaks the rules.",
] as const;

const SLIDES: { icon: IconName; title: string; body: string }[] = [
  { icon: "users", title: "Bring your people together", body: "Chat rooms, groups and boards for everyone who shares what you love, in your city or anywhere." },
  { icon: "calendar", title: "Plan things and meet up", body: "Post events, start kliques for movies, matches and runs, and see who's going." },
  { icon: "shield", title: "You keep it safe", body: "You and your admins set the rules, approve who joins and remove what doesn't belong." },
];
const STEPS = ["About it", "Where and who", "What's in it"] as const;

/**
 * Making a community (Dec 2026, like the shop's setup): three full-screen intro slides (the last with the rules and a
 * tick to agree), then three short steps: the picture, name and about; the place, kind and who can join; and its tabs.
 * `onSubmit` should throw on failure; field errors from the API send you back to the step that has them.
 */
export function CommunityWizard({ onSubmit, onCancel }: { onSubmit: (input: CommunityInput) => Promise<void>; /** Close on the first slide (default: go to /communities) */ onCancel?: () => void }) {
  const categories = useCategories();
  const limit = usePlanLimit();
  const { user } = useAuth();
  // the intro slides (0–2), then the form's steps (0–2)
  const [slide, setSlide] = useState(0);
  const [agreed, setAgreed] = useState(false);
  const [step, setStep] = useState<number | null>(null);
  const [audience, setAudience] = useState<CommunityAudience>("everyone");
  const [privacy, setPrivacy] = useState<CommunityPrivacy>("public");
  const [age, setAge] = useState({ adult: false, explicit: false });
  const [tabs, setTabs] = useState<Tabs>(NEW_TABS);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [interest, setInterest] = useState<InterestId>(categories[0].id);
  const [coverImage, setCoverImage] = useState("");
  const [place, setPlace] = useState<ReachValue>({ country: "NG", region: "lagos", city: "lagos", continent: "", reach: "city" });
  const [neighborhood, setNeighborhood] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function create() {
    setBusy(true);
    setErrors({});
    setGeneral(null);
    try {
      await onSubmit({ name: name.trim(), description: description.trim(), interest, ...place, neighborhood: neighborhood.trim(), privacy, audience, feedPolicy: tabs.posts ? "members" : "off", chatOn: tabs.chat, eventsOn: tabs.events, kliquesOn: tabs.kliques, coverImage: coverImage.trim() || null, agreeTerms: agreed, ...(privacy === "private" ? age : {}) });
    } catch (err) {
      if (isApiError(err) && err.errors) {
        setErrors(err.errors);
        if (err.errors.name || err.errors.description || err.errors.coverImage) setStep(0);
        else if (err.errors.interest || err.errors.adult || err.errors.explicit || err.errors.city || err.errors.country || err.errors.region) setStep(1);
      }
      // a plan limit (communities you can own) opens the upgrade prompt
      if (!limit.handled(err)) setGeneral(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  const intro = step === null;
  const lime = intro && slide < 2;
  const anyTab = tabs.chat || tabs.events || tabs.kliques || tabs.posts;
  const back = () => (intro ? (slide ? setSlide(slide - 1) : onCancel?.()) : step ? setStep(step - 1) : setStep(null));
  const dots = intro ? 3 : STEPS.length;
  const at = intro ? slide : (step ?? 0);
  const initial = (name.trim() || "k").slice(0, 2).toUpperCase();

  return (
    <div role="dialog" aria-modal="true" aria-label="Create a community" className="fixed inset-0 z-[70] grid place-items-center bg-black/50 p-0 sm:p-6">
      {limit.prompt}
      <div className={cx("flex h-full w-full max-w-[480px] flex-col overflow-hidden p-5 sm:h-auto sm:max-h-[92dvh] sm:rounded-[32px]", lime ? "bg-accent text-accent-ink" : "bg-canvas text-ink")}>
        <div className="flex h-11 shrink-0 items-center justify-between">
          {intro && !slide && !onCancel ? (
            <Link href="/communities" aria-label="Close" className="grid size-11 place-items-center rounded-full bg-black/10"><Icon name="x" size={18} /></Link>
          ) : (
            <button type="button" aria-label={intro && !slide ? "Close" : "Back"} onClick={back} className={cx("grid size-11 place-items-center rounded-full", lime ? "bg-black/10" : "bg-raised")}>
              <Icon name={intro && !slide ? "x" : "chevron-left"} size={18} />
            </button>
          )}
          <div aria-label={`${intro ? "Slide" : "Step"} ${at + 1} of ${dots}`} className="flex gap-1">
            {Array.from({ length: dots }, (_, i) => <span key={i} className={cx("h-1 w-7 rounded-full", i <= at ? (lime ? "bg-black" : "bg-ink") : lime ? "bg-black/20" : "bg-line")} />)}
          </div>
          {/* seen it before: straight to the rules */}
          {intro && slide < 2 ? <button type="button" onClick={() => setSlide(2)} className="text-[14px] font-bold">Skip</button> : <span className="w-11" />}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto py-5">
          {intro ? (
            slide < 2 ? (
              <div className="space-y-5">
                <span className="grid size-24 place-items-center rounded-[30px] bg-black text-accent"><Icon name={SLIDES[slide].icon} size={44} /></span>
                <h2 className="text-[38px] leading-[1.05] font-black tracking-tight">{SLIDES[slide].title}</h2>
                <p className="text-[17px] leading-snug font-medium">{SLIDES[slide].body}</p>
              </div>
            ) : (
              <div className="space-y-4">
                <span className="grid size-16 place-items-center rounded-[22px] bg-accent text-accent-ink"><Icon name={SLIDES[2].icon} size={30} /></span>
                <h2 className="text-[32px] leading-tight font-black">{SLIDES[2].title}</h2>
                <p className="text-[15px] text-ink-muted">{SLIDES[2].body} Please read the rules first.</p>
                <ol className="rounded-[20px] bg-surface px-4 py-1">
                  {COMMUNITY_TERMS.map((rule, i) => (
                    <li key={rule} className={cx("flex gap-3 py-3 text-[14px] leading-snug", i > 0 && "border-t border-line")}>
                      <span className="grid size-6 shrink-0 place-items-center rounded-full bg-ink text-[12px] font-bold text-canvas">{i + 1}</span>
                      {rule}
                    </li>
                  ))}
                </ol>
                <a href="/terms" target="_blank" className="inline-block text-[14px] font-bold underline">Read the full terms</a>
                <label className={cx("flex cursor-pointer gap-3 rounded-[18px] border-[1.5px] p-3.5 text-[15px] leading-snug", agreed ? "border-ink" : "border-line")}>
                  <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-0.5 size-5 shrink-0 accent-black" />
                  I agree to the community rules and Klique&apos;s terms.
                </label>
              </div>
            )
          ) : step === 0 ? (
            <div className="space-y-5">
              <h2 className="text-[28px] leading-tight font-black">Tell us about it</h2>
              <ImageField kind="photo" label="Picture" required value={coverImage} onChange={setCoverImage} error={errors.coverImage} hint={coverImage ? undefined : "Every community needs one: it's how people spot yours."} reposition={{ aspect: 16 / 9 }} fallback={<span className="text-lg font-bold text-ink-muted">{initial}</span>} />
              <TextField label="Name" value={name} onChange={(e) => setName(e.target.value)} maxLength={LIMITS.communityName} required autoFocus error={errors.name} placeholder="Lekki Skate Crew" />
              <TextArea label="About (optional)" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={LIMITS.communityDescription} counter={LIMITS.communityDescription} error={errors.description} placeholder="Who is this for and what do you do together?" />
            </div>
          ) : step === 1 ? (
            <div className="space-y-5">
              <h2 className="text-[28px] leading-tight font-black">Where and who</h2>
              <ReachFields value={place} onChange={setPlace} neighborhood={neighborhood} onNeighborhood={setNeighborhood} errors={errors} />
              <div>
                <p className="mb-2 text-[15px] font-semibold">What&apos;s it about?</p>
                <div className="flex flex-wrap gap-2">
                  {categories.map((c) => (
                    <button key={c.id} type="button" aria-pressed={interest === c.id} onClick={() => setInterest(c.id as InterestId)} className={cx("inline-flex h-10 items-center gap-1.5 rounded-full px-4 text-[14px] font-semibold transition", interest === c.id ? "bg-accent text-accent-ink" : "bg-raised text-ink hover:bg-line")}>
                      <span aria-hidden>{c.glyph}</span> {c.name}
                    </button>
                  ))}
                </div>
                {errors.interest && <p role="alert" className="mt-1.5 text-xs font-medium text-danger">{errors.interest}</p>}
              </div>
              <div>
                <p className="mb-2 text-[15px] font-semibold">Who is it for?</p>
                <div className="grid grid-cols-3 gap-2">
                  {COMMUNITY_AUDIENCES.map((a) => (
                    <button key={a.id} type="button" aria-pressed={audience === a.id} disabled={!!audienceRefusal(a.id, user?.gender)} onClick={() => (setAudience(a.id), a.id !== "everyone" && setPrivacy("private"))} className={cx("h-11 rounded-full text-[14px] font-semibold transition disabled:opacity-40", audience === a.id ? "bg-ink text-canvas" : "bg-raised hover:bg-line")}>
                      {a.label}
                    </button>
                  ))}
                </div>
                <p className="mt-1.5 text-[13px] text-ink-muted">You can&apos;t change this later.{user?.gender === "unspecified" ? <> To start a women-only or men-only one, <Link href="/settings#profile" className="font-medium text-accent-text underline">set your gender first</Link>.</> : null}</p>
              </div>
              <div className="space-y-2">
                <p className="text-[15px] font-semibold">How do people get in?</p>
                {([
                  ["public", "globe", "Public", "Anyone can find it, read it and join straight away."],
                  ["private", "lock", "Private", "Anyone can find it; you approve who joins or share invite links and its QR code."],
                ] as const).filter(([id]) => audience === "everyone" || id === "private").map(([id, icon, title, hint]) => (
                  <button key={id} type="button" aria-pressed={privacy === id} onClick={() => setPrivacy(id)} className={cx("flex w-full items-center gap-3.5 rounded-[18px] border-[1.5px] p-3.5 text-left transition", privacy === id ? "border-ink" : "border-line hover:bg-raised")}>
                    <span className="grid size-10 shrink-0 place-items-center rounded-full bg-raised"><Icon name={icon} size={18} /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[15px] font-semibold">{title}</span>
                      <span className="block text-[13px] text-ink-muted">{hint}</span>
                    </span>
                  </button>
                ))}
              </div>
              {privacy === "private" && <AdultFields adult={age.adult} explicit={age.explicit} onChange={setAge} />}
              {(errors.adult || errors.explicit) && <p role="alert" className="text-xs font-medium text-danger">{errors.adult ?? errors.explicit}</p>}
            </div>
          ) : (
            <div className="space-y-5">
              <h2 className="text-[28px] leading-tight font-black">What&apos;s in it?</h2>
              <p className="text-[15px] text-ink-muted">Pick at least one. You can change these later.</p>
              <TabChecklist value={tabs} onChange={(id, on) => setTabs((t) => ({ ...t, [id]: on }))} />
              {general && <p role="alert" className="text-sm font-medium text-danger">{general}</p>}
            </div>
          )}
        </div>

        {intro ? (
          slide < 2 ? (
            <button type="button" onClick={() => setSlide(slide + 1)} className="h-14 w-full shrink-0 rounded-full bg-black text-[17px] font-extrabold text-white">Next</button>
          ) : (
            <button type="button" disabled={!agreed} onClick={() => setStep(0)} className="h-14 w-full shrink-0 rounded-full bg-accent text-[17px] font-extrabold text-accent-ink disabled:bg-raised disabled:text-ink-muted">Create my community</button>
          )
        ) : step === 0 ? (
          <button type="button" disabled={name.trim().length < 3 || !coverImage.trim()} onClick={() => setStep(1)} className="h-14 w-full shrink-0 rounded-full bg-ink text-[17px] font-extrabold text-canvas disabled:bg-raised disabled:text-ink-muted">Next</button>
        ) : step === 1 ? (
          <button type="button" onClick={() => setStep(2)} className="h-14 w-full shrink-0 rounded-full bg-ink text-[17px] font-extrabold text-canvas">Next</button>
        ) : (
          <button type="button" disabled={busy || !anyTab} onClick={() => void create()} className="h-14 w-full shrink-0 rounded-full bg-accent text-[17px] font-extrabold text-accent-ink disabled:opacity-50">{busy ? "Creating…" : "Create community"}</button>
        )}
      </div>
    </div>
  );
}
