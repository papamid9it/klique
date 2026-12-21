"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import ApiClient, { errorMessage } from "@/app/ApiCore";
import { OnboardingService } from "@/app/services/OnboardingService";
import { CommunityCard } from "@/components/domain/CommunityCard";
import { Logo } from "@/components/layout/Logo";
import { useAuth } from "@/components/providers/AuthProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/States";
import { cx } from "@/components/ui/cx";
import { LIMITS } from "@/lib/constants";
import { useApi } from "@/lib/hooks/useApi";
import { useCategories } from "@/lib/hooks/useCategories";

/**
 * Joining Klique: (1) pick at least 3 categories, (2) see communities suggested from them, joining any is up to them (your
 * city first). Klique itself is automatic. The app sends anyone who hasn't finished back here; the server checks.
 */
export default function WelcomePage() {
  const router = useRouter();
  const toast = useToast();
  const { user, status, refresh, signOut } = useAuth();
  const categories = useCategories();
  const { data, loading, error, reload, setData } = useApi(status === "authed" ? () => OnboardingService.state() : null, [status]);
  const [step, setStep] = useState<1 | 2>(1);
  const [picked, setPicked] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  // the "join at least N" note, drawn to the eye when someone tries to go on too early
  const [nudge, setNudge] = useState(0);

  // where finishing takes them (home, or the community they clicked): the "already done" redirect goes there too
  const goingTo = useRef("/");
  // sent back here from another page before finishing: say so, once
  const [sentBack, setSentBack] = useState(false);
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("why") !== "finish") return;
    setSentBack(true);
    window.history.replaceState(null, "", "/welcome");
  }, []);

  useEffect(() => {
    if (status === "anon") router.replace("/login");
    else if (user?.onboarded) router.replace(goingTo.current);
  }, [status, user?.onboarded, router]);

  // step 1 needs only the categories and what they picked before (on their account): it shows without waiting for
  // the suggestions, which load alongside (Dec 2026, speed)
  if (status !== "authed" || (step === 2 && loading && !data)) {
    return (
      <Frame>
        <Skeleton className="h-10 w-2/3" />
        <Skeleton className="mt-6 h-64 rounded-card" />
      </Frame>
    );
  }
  if (step === 2 && (error || !data)) return <Frame><ErrorState message={error} onRetry={() => void reload()} /></Frame>;

  const min = data?.minInterests ?? LIMITS.minInterests;
  const chosen = picked ?? (data?.interests ?? user?.interests ?? []).filter((i) => categories.some((c) => c.id === i));
  const toggle = (id: string) => setPicked(chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id]);

  async function next() {
    setBusy(true);
    try {
      setData((await OnboardingService.interests(chosen)).data);
      // no "join communities" step any more (Dec 2026): Home shows how, with the + button, the first time
      await finish("/");
      return;
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setBusy(false);
    }
  }

  /** Done: into Klique (or straight to the community they clicked). */
  async function finish(to = "/") {
    setBusy(true);
    goingTo.current = to;
    try {
      await OnboardingService.complete();
      ApiClient.clearCache(); // the homepage asks fresh: their new communities' events are there straight away
      await refresh();
      router.replace(to);
    } catch (e) {
      toast(errorMessage(e), "error");
      setBusy(false);
    }
  }

  const tooEarly = (msg: string) => {
    toast(msg);
    setNudge((n) => n + 1);
  };
  // a community card links to the community: finish, and take them there
  const onLink = (e: React.MouseEvent) => {
    const a = (e.target as HTMLElement).closest("a");
    if (!a || a.target === "_blank" || e.metaKey || e.ctrlKey) return;
    e.preventDefault();
    void finish(a.getAttribute("href") || "/");
  };

  return (
    <Frame onSignOut={() => void signOut()}>
      {sentBack && step === 1 && (
        <p role="status" className="mb-5 flex items-start gap-2 rounded-card border border-accent-text/40 bg-accent/10 px-4 py-3 text-sm">
          <Icon name="info" size={16} className="mt-0.5 shrink-0" />
          <span>
            <span className="font-semibold">Almost there.</span> Pick at least {min} interests first. Then everything opens up.
          </span>
        </p>
      )}
      {/* one step now (Dec 2026): joining communities is shown on Home the first time */}
      {step === 1 ? (
        <>
          <h1 className="display mt-2 text-[clamp(2rem,6vw,3rem)]">What are you into?</h1>
          <p className="mt-2 max-w-xl text-[15px] text-ink-muted">Pick at least {min}. We&apos;ll show you communities for them next, starting with ones in your city.</p>
          <ul className="mt-7 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            {categories.map((c) => {
              const on = chosen.includes(c.id);
              return (
                <li key={c.id}>
                  <button
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggle(c.id)}
                    className={cx("flex h-16 w-full items-center gap-3 rounded-card border px-4 text-left text-[15px] font-semibold transition", on ? "border-transparent bg-accent text-accent-ink" : "border-line bg-surface text-ink hover:bg-raised")}
                  >
                    <span aria-hidden="true" className="text-xl">{c.glyph}</span>
                    <span className="min-w-0 flex-1 leading-tight">{c.name}</span>
                    {on && <Icon name="check" size={16} />}
                  </button>
                </li>
              );
            })}
          </ul>
          <Bar>
            <p className="mr-auto text-sm text-ink-muted">{chosen.length < min ? `${min - chosen.length} more to go` : `${chosen.length} picked`}</p>
            <Button variant="primary" size="lg" onClick={() => (chosen.length < min ? tooEarly(`Pick at least ${min} to continue (${min - chosen.length} more).`) : void next())} loading={busy} className={cx(chosen.length < min && "opacity-60")}>
              Continue <Icon name="arrow-left" size={16} className="rotate-180" />
            </Button>
          </Bar>
        </>
      ) : (
        <>
          <h1 className="display mt-2 text-[clamp(2rem,6vw,3rem)]">Find your communities</h1>
          <p className="mt-2 max-w-xl text-[15px] text-ink-muted">
            Optional. Join any you like, or skip for now. Their events and chats fill your homepage, along with Klique&apos;s own events.
            {data!.widened && " There aren't many in your categories yet, so here are some others too."}
          </p>
          {data!.suggestions.length ? (
            <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3" onClickCapture={onLink}>
              {data!.suggestions.map((c) => (
                <CommunityCard key={c.id} community={c} onChange={() => void reload()} />
              ))}
            </div>
          ) : (
            <p className="mt-7 rounded-card border border-dashed border-line p-6 text-center text-sm text-ink-muted">No communities to suggest yet.</p>
          )}
          <Bar>
            <Button onClick={() => setStep(1)}>
              <Icon name="arrow-left" size={16} /> Back
            </Button>
            <p className="mr-auto ml-1 text-sm text-ink-muted">{data!.joined ? `${data!.joined} joined` : ""}</p>
            <Button size="lg" onClick={() => void finish("/communities/new")} disabled={busy}>Build your community</Button>
            <Button variant="primary" size="lg" onClick={() => void finish()} loading={busy}>
              {data!.joined ? "Go to Klique" : "Skip for now"} <Icon name="arrow-left" size={16} className="rotate-180" />
            </Button>
          </Bar>
        </>
      )}
    </Frame>
  );
}

function Frame({ children, onSignOut }: { children: React.ReactNode; onSignOut?: () => void }) {
  return (
    <div className="min-h-dvh bg-canvas">
      <header className="mx-auto flex max-w-5xl items-center justify-between px-4 py-5 sm:px-8">
        <Logo tagline />
        {onSignOut && (
          <button type="button" onClick={onSignOut} className="text-sm font-medium text-ink-muted hover:text-ink">
            Sign out
          </button>
        )}
      </header>
      <main className="mx-auto max-w-5xl px-4 pb-36 sm:px-8">{children}</main>
    </div>
  );
}

function Bar({ children }: { children: React.ReactNode }) {
  return (
    <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-canvas/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-3 px-4 py-3.5 sm:px-8">{children}</div>
    </div>
  );
}
