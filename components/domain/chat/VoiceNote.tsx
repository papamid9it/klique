"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { errorMessage } from "@/app/ApiCore";
import { SubscriptionService } from "@/app/services/SubscriptionService";
import { UploadService } from "@/app/services/UploadService";
import { Icon } from "@/components/ui/Icon";
import { cx } from "@/components/ui/cx";
import { voiceBars, voiceClock, voiceInfo } from "@/lib/media-size";
import { VOICE_MIN_SECONDS } from "@/lib/uploads";

/* ------------------------------------------------------------------------------------------------------------------ */
/*  Voice notes (Dec 2026): the player in a message, and the recorder in place of the message box.                     */
/* ------------------------------------------------------------------------------------------------------------------ */

/** Only one voice note plays at a time: starting one stops whichever was playing. */
let playing: HTMLAudioElement | null = null;
const SPEEDS = [1, 1.5, 2] as const;
/**
 * WhatsApp's run of voice notes: when one ends and the message right after it is a voice note too, a soft tone, then
 * that one plays, and so on. Each player on the page is listed by its link, so the one ending can start the next.
 * `chain` goes up whenever someone presses play or pause themselves, so a next one waiting to start doesn't.
 */
const players = new Map<string, () => void>();
let chain = 0;
/** the voice notes played since the page opened (others' unplayed ones have a dot by their time) */
const played = new Set<string>();

/** a short, soft two-note tone between voice notes */
function softTone() {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const t0 = ctx.currentTime;
    [660, 880].forEach((hz, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = hz;
      gain.gain.setValueAtTime(0, t0 + i * 0.09);
      gain.gain.linearRampToValueAtTime(0.06, t0 + i * 0.09 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + i * 0.09 + 0.12);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t0 + i * 0.09);
      osc.stop(t0 + i * 0.09 + 0.13);
    });
    window.setTimeout(() => void ctx.close().catch(() => undefined), 500);
  } catch {
    /* no tone: fine */
  }
}

/** The waveform: bars that fill in as it plays; clicking or dragging along it jumps there. */
function Wave({ bars, progress, onSeek, live = false }: { bars: number[]; progress: number; onSeek?: (fraction: number) => void; live?: boolean }) {
  const seek = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!onSeek) return;
    const r = e.currentTarget.getBoundingClientRect();
    onSeek(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)));
  };
  return (
    <div
      role={onSeek ? "slider" : undefined}
      aria-label={onSeek ? "Position" : undefined}
      aria-valuemin={onSeek ? 0 : undefined}
      aria-valuemax={onSeek ? 100 : undefined}
      aria-valuenow={onSeek ? Math.round(progress * 100) : undefined}
      tabIndex={onSeek ? 0 : undefined}
      onPointerDown={onSeek ? (e) => (e.currentTarget.setPointerCapture(e.pointerId), seek(e)) : undefined}
      onPointerMove={onSeek ? (e) => e.buttons && seek(e) : undefined}
      onKeyDown={onSeek ? (e) => (e.key === "ArrowRight" ? onSeek(Math.min(1, progress + 0.05)) : e.key === "ArrowLeft" ? onSeek(Math.max(0, progress - 0.05)) : undefined) : undefined}
      className={cx("flex h-8 min-w-0 flex-1 items-center gap-[2px]", onSeek && "cursor-pointer")}
    >
      {bars.map((b, i) => (
        <span key={i} className={cx("min-w-[2px] flex-1 rounded-full transition-colors", live || (i + 0.5) / bars.length <= progress ? "bg-current" : "bg-current opacity-30")} style={{ height: `${Math.round(12 + b * 88)}%` }} />
      ))}
    </div>
  );
}

/**
 * A voice note in a message: play / pause, its waveform filling in as it plays (drag to jump), how long it is (how much
 * is left while it plays) and the speed (1×, 1.5×, 2×). Nothing loads until play is pressed. Leaving the chat stops it.
 */
export function VoiceNotePlayer({ url, onAccent, className, next }: { url: string; /** in your own lime bubble */ onAccent?: boolean; className?: string; /** the message right after this one, when it's a voice note too: it plays when this one ends */ next?: string | null }) {
  const info = voiceInfo(url);
  const nextRef = useRef<string | null>(null);
  useEffect(() => {
    nextRef.current = next ? voiceInfo(next).url : null;
  }, [next]);
  const [heard, setHeard] = useState(false);
  useEffect(() => {
    if (played.has(info.url)) setHeard(true);
  }, [info.url]);
  const audio = useRef<HTMLAudioElement | null>(null);
  const [on, setOn] = useState(false);
  const [loading, setLoading] = useState(false);
  const [at, setAt] = useState(0);
  const [length, setLength] = useState<number | null>(info.seconds);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1);
  const [failed, setFailed] = useState(false);

  // leaving the chat (or this message going away) stops it
  useEffect(
    () => () => {
      const a = audio.current;
      if (!a) return;
      a.pause();
      if (playing === a) playing = null;
      a.removeAttribute("src");
      a.load();
    },
    [],
  );

  const get = useCallback(() => {
    if (audio.current) return audio.current;
    const a = new Audio();
    a.preload = "none";
    a.src = info.url;
    // played once, then it stops (like WhatsApp)
    a.loop = false;
    a.onplay = () => setOn(true);
    a.onpause = () => setOn(false);
    a.onwaiting = () => setLoading(true);
    a.onplaying = () => setLoading(false);
    a.oncanplay = () => setLoading(false);
    a.ontimeupdate = () => setAt(a.currentTime);
    a.onloadedmetadata = () => Number.isFinite(a.duration) && a.duration > 0 && setLength(a.duration);
    a.onended = () => {
      // back to the start, played
      setOn(false);
      setAt(0);
      a.currentTime = 0;
      if (playing === a) playing = null;
      // the next one, if the message after this is a voice note too (unless they've pressed something meanwhile)
      const nextUrl = nextRef.current;
      const token = chain;
      // never itself again: the one after it, and after the last voice note in a row it just stops
      if (nextUrl && nextUrl !== info.url && players.has(nextUrl)) {
        softTone();
        window.setTimeout(() => token === chain && players.get(nextUrl)?.(), 350);
      }
    };
    a.onerror = () => {
      setFailed(true);
      setLoading(false);
      setOn(false);
    };
    audio.current = a;
    return a;
  }, [info.url]);

  const toggle = (auto = false) => {
    if (!auto) chain++;
    const a = get();
    if (!a.paused) return a.pause();
    setFailed(false);
    played.add(info.url);
    setHeard(true);
    if (playing && playing !== a) playing.pause();
    playing = a;
    a.playbackRate = speed;
    setLoading(a.readyState < 3);
    void a.play().catch(() => {
      setLoading(false);
      setOn(false);
    });
  };
  const seek = (f: number) => {
    const a = get();
    const total = length ?? a.duration;
    if (!total || !Number.isFinite(total)) return;
    a.currentTime = f * total;
    setAt(a.currentTime);
  };
  const nextSpeed = () => {
    const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
    setSpeed(next);
    if (audio.current) audio.current.playbackRate = next;
  };
  // listed, so the voice note before this one can start it when it ends
  const startRef = useRef(() => toggle(true));
  useEffect(() => {
    startRef.current = () => toggle(true);
  });
  useEffect(() => {
    const u = info.url;
    const start = () => startRef.current();
    players.set(u, start);
    return () => {
      if (players.get(u) === start) players.delete(u);
    };
  }, [info.url]);

  const progress = length ? Math.min(1, at / length) : 0;

  return (
    <div className={cx("flex w-[280px] max-w-full items-center gap-2.5 py-1", onAccent ? "text-black" : "text-ink", className)}>
      <button type="button" onClick={() => toggle()} aria-label={on ? "Pause voice note" : "Play voice note"} className={cx("inline-flex size-10 shrink-0 items-center justify-center rounded-full transition active:scale-95", onAccent ? "bg-black text-accent" : "bg-accent text-accent-ink")}>
        {loading && on ? <span className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent" /> : <Icon name={on ? "pause" : "play"} size={18} />}
      </button>
      <div className="min-w-0 flex-1">
        <Wave bars={info.bars} progress={progress} onSeek={seek} />
        <div className={cx("mt-0.5 flex items-center justify-between font-mono text-[11.5px]", onAccent ? "text-black/60" : "text-ink-muted")}>
          <span className="flex items-center gap-1.5">
            {/* someone else's, not played yet: a small dot (like WhatsApp's) */}
            {!heard && !onAccent && <span aria-label="Not played yet" className="size-1.5 rounded-full bg-accent-text" />}
            {failed ? "Couldn’t play. Tap to try again." : voiceClock(on || at > 0 ? at : length)}
          </span>
        </div>
      </div>
      <button type="button" onClick={nextSpeed} aria-label={`Speed ${speed}×`} className={cx("inline-flex h-7 min-w-10 shrink-0 items-center justify-center rounded-full px-2 font-mono text-[12px] font-bold transition", onAccent ? "bg-black/10 text-black hover:bg-black/20" : "bg-raised text-ink hover:bg-line")}>
        {speed}×
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------------------------------------------------------ */

type Phase = "idle" | "starting" | "recording" | "paused" | "sending" | "failed";

/**
 * The format this browser records. AAC in MP4 first (Safari, and Chrome and Edge on most computers), because iPhones
 * can't play WebM; else Opus in WebM (Firefox, Chrome on Linux), which Android and browsers play.
 */
function recordType(): { mime: string; type: string } | null {
  if (typeof MediaRecorder === "undefined") return null;
  for (const [mime, type] of [
    ["audio/mp4;codecs=mp4a.40.2", "audio/mp4"],
    ["audio/webm;codecs=opus", "audio/webm"],
    ["audio/mp4", "audio/mp4"],
    ["audio/ogg;codecs=opus", "audio/ogg"],
    ["audio/webm", "audio/webm"],
  ] as const) {
    if (MediaRecorder.isTypeSupported(mime)) return { mime, type };
  }
  return null;
}

/** How long a voice note can be on your plan, in seconds (Admin → Plans; 5 minutes until it's known). */
function useVoiceLimit(): number {
  const [secs, setSecs] = useState(5 * 60);
  useEffect(() => {
    let live = true;
    SubscriptionService.mine().then(
      (r) => {
        const s = r.data;
        const plan = s?.siteAdmin ? "pro" : (s?.plan ?? "free");
        const mins = s?.config?.voiceMinutes?.[plan];
        if (live && typeof mins === "number" && mins > 0) setSecs(mins * 60);
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, []);
  return secs;
}

export type VoiceRecorder = ReturnType<typeof useVoiceRecorder>;

/**
 * Recording a voice note in the browser (MediaRecorder): about 32 kbps, as long as the plan allows (it stops and sends
 * by itself at the limit, saying so). Shorter than a second is thrown away. Hiding the tab pauses it. The microphone is
 * let go as soon as it stops. `send` posts the uploaded note and says whether it went; if the upload or the send fails,
 * the recording is kept for Retry.
 */
export function useVoiceRecorder({ send, notify }: { send: (url: string) => Promise<boolean>; notify: (message: string, tone?: "success" | "error") => void }) {
  const limit = useVoiceLimit();
  // the latest send (it changes with what's being replied to)
  const sendRef = useRef(send);
  useEffect(() => {
    sendRef.current = send;
  }, [send]);
  const [phase, setPhase] = useState<Phase>("idle");
  const [seconds, setSeconds] = useState(0);
  const [live, setLive] = useState<number[]>([]);
  const [error, setError] = useState<string | null>(null);
  const r = useRef<{
    rec: MediaRecorder | null;
    stream: MediaStream | null;
    ctx: AudioContext | null;
    timer: number | null;
    chunks: Blob[];
    levels: number[];
    since: number;
    before: number;
    type: string;
    blob: Blob | null;
    url: string | null;
    took: number;
    stopped: ((b: Blob) => void) | null;
  }>({ rec: null, stream: null, ctx: null, timer: null, chunks: [], levels: [], since: 0, before: 0, type: "audio/webm", blob: null, url: null, took: 0, stopped: null });

  const elapsed = () => r.current.before + (r.current.since ? (performance.now() - r.current.since) / 1000 : 0);

  /** the microphone and the meter let go */
  const release = useCallback(() => {
    const x = r.current;
    if (x.timer) window.clearInterval(x.timer);
    x.timer = null;
    x.stream?.getTracks().forEach((t) => t.stop());
    x.stream = null;
    void x.ctx?.close().catch(() => undefined);
    x.ctx = null;
  }, []);

  /** stops the recorder and gives the whole recording */
  const finish = useCallback(
    () =>
      new Promise<Blob | null>((resolve) => {
        const x = r.current;
        x.took = elapsed();
        x.before = x.took;
        x.since = 0;
        if (!x.rec || x.rec.state === "inactive") {
          release();
          return resolve(x.chunks.length ? new Blob(x.chunks, { type: x.type }) : null);
        }
        x.stopped = (b) => resolve(b);
        try {
          x.rec.stop();
        } catch {
          release();
          resolve(null);
        }
      }),
    [release],
  );

  const reset = useCallback(() => {
    const x = r.current;
    x.rec = null;
    x.chunks = [];
    x.levels = [];
    x.since = 0;
    x.before = 0;
    x.blob = null;
    x.url = null;
    x.took = 0;
    x.stopped = null;
    setSeconds(0);
    setLive([]);
    setError(null);
    setPhase("idle");
  }, []);

  /** upload (once) and send; on failure the bar offers Retry */
  const deliver = useCallback(async () => {
    const x = r.current;
    if (!x.blob) return reset();
    setPhase("sending");
    setError(null);
    try {
      if (!x.url) x.url = await UploadService.uploadVoice(x.blob, x.took, x.levels);
      const ok = await sendRef.current(x.url);
      if (!ok) throw new Error("Couldn’t send it.");
      reset();
    } catch (e) {
      setError(errorMessage(e));
      setPhase("failed");
    }
  }, [reset]);

  const stopAndSend = useCallback(
    async (atLimit = false) => {
      // once: a second click (or the limit's next tick) while it's stopping does nothing
      if (!r.current.rec || r.current.rec.state === "inactive") return;
      const blob = await finish();
      const x = r.current;
      if (!blob || x.took < VOICE_MIN_SECONDS) {
        notify("Too short to send. Record at least a second.");
        return reset();
      }
      x.blob = blob;
      if (atLimit) notify(`Voice notes can be up to ${voiceClock(limit)} on your plan, so it was sent at the limit.`);
      await deliver();
    },
    [deliver, finish, limit, notify, reset],
  );

  const start = useCallback(async () => {
    if (phase !== "idle") return;
    const kind = recordType();
    if (!kind || !navigator.mediaDevices?.getUserMedia) {
      notify("This browser can’t record voice notes. Try Chrome, Safari or Firefox.", "error");
      return;
    }
    setPhase("starting");
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch (e) {
      setPhase("idle");
      const denied = (e as DOMException)?.name === "NotAllowedError" || (e as DOMException)?.name === "SecurityError";
      notify(denied ? "Klique can’t use your microphone. Allow it in your browser’s site settings (the icon by the address), then try again." : "No microphone was found.", "error");
      return;
    }
    const x = r.current;
    x.stream = stream;
    x.type = kind.type;
    x.chunks = [];
    x.levels = [];
    let rec: MediaRecorder;
    try {
      rec = new MediaRecorder(stream, { mimeType: kind.mime, audioBitsPerSecond: 32_000 });
    } catch {
      release();
      setPhase("idle");
      notify("This browser can’t record voice notes.", "error");
      return;
    }
    rec.ondataavailable = (e) => {
      if (e.data.size) x.chunks.push(e.data);
    };
    rec.onstop = () => {
      release();
      const b = new Blob(x.chunks, { type: x.type });
      const done = x.stopped;
      x.stopped = null;
      done?.(b);
    };
    x.rec = rec;
    // the meter: how loud it is, ten times a second, for the bars as you speak and the waveform it's sent with
    try {
      const ctx = new AudioContext();
      const node = ctx.createAnalyser();
      node.fftSize = 512;
      ctx.createMediaStreamSource(stream).connect(node);
      x.ctx = ctx;
      const buf = new Uint8Array(node.fftSize);
      x.timer = window.setInterval(() => {
        if (x.rec?.state !== "recording") return;
        node.getByteTimeDomainData(buf);
        let sum = 0;
        for (const v of buf) sum += ((v - 128) / 128) ** 2;
        const level = Math.min(1, Math.sqrt(sum / buf.length) * 4);
        x.levels.push(level);
        setLive((l) => [...l.slice(-39), level]);
        const s = elapsed();
        setSeconds(s);
        if (s >= limit) void stopAndSend(true);
      }, 100);
    } catch {
      // no meter (an old browser): a plain clock instead
      x.timer = window.setInterval(() => {
        if (x.rec?.state !== "recording") return;
        x.levels.push(0.3);
        const s = elapsed();
        setSeconds(s);
        if (s >= limit) void stopAndSend(true);
      }, 100);
    }
    rec.start(1000);
    x.before = 0;
    x.since = performance.now();
    setSeconds(0);
    setPhase("recording");
  }, [phase, limit, notify, release, stopAndSend]);

  const pause = useCallback(() => {
    const x = r.current;
    if (x.rec?.state !== "recording") return;
    x.rec.pause();
    x.before = elapsed();
    x.since = 0;
    setSeconds(x.before);
    setPhase("paused");
  }, []);
  const resume = useCallback(() => {
    const x = r.current;
    if (x.rec?.state !== "paused") return;
    x.rec.resume();
    x.since = performance.now();
    setPhase("recording");
  }, []);

  const cancel = useCallback(async () => {
    if (r.current.rec && r.current.rec.state !== "inactive") await finish();
    release();
    reset();
  }, [finish, release, reset]);

  // the tab hidden (another app, a call): paused, never sent by itself
  useEffect(() => {
    const onHide = () => document.visibilityState === "hidden" && pause();
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, [pause]);
  // leaving the chat: the microphone goes
  useEffect(
    () => () => {
      const x = r.current;
      x.stopped = null;
      try {
        if (x.rec && x.rec.state !== "inactive") x.rec.stop();
      } catch {
        /* already stopped */
      }
      release();
    },
    [release],
  );

  return { phase, active: phase !== "idle", seconds, live, limit, error, start, pause, resume, cancel, send: () => (phase === "failed" ? deliver() : stopAndSend(false)) };
}

/** The mic button that takes the send button's place while the box is empty (a quick cross-fade between them). */
export function MicOrSend({ showMic, onMic, send, disabled }: { showMic: boolean; onMic: () => void; send: React.ReactNode; disabled?: boolean }) {
  return (
    <span className="relative inline-flex size-10 shrink-0">
      <span className={cx("absolute inset-0 transition-[opacity,transform] duration-150", showMic ? "pointer-events-none scale-75 opacity-0" : "scale-100 opacity-100")}>{send}</span>
      <button
        type="button"
        onClick={onMic}
        disabled={disabled}
        tabIndex={showMic ? 0 : -1}
        aria-hidden={!showMic}
        aria-label="Record a voice note"
        title="Record a voice note"
        className={cx("absolute inset-0 inline-flex items-center justify-center rounded-full bg-accent text-accent-ink transition-[opacity,transform] duration-150 active:scale-95 disabled:opacity-40", showMic ? "scale-100 opacity-100" : "pointer-events-none scale-75 opacity-0")}
      >
        <Icon name="mic" size={18} />
      </button>
    </span>
  );
}

/**
 * The bar that takes the message box's place while recording: delete, the red dot and clock, the sound as you speak,
 * how long it can be, pause / resume, and send. While it uploads: "Sending…"; if that fails: Retry.
 */
export function VoiceRecordBar({ rec }: { rec: VoiceRecorder }) {
  const bars = voiceBars(rec.live.length ? [...Array(Math.max(0, 40 - rec.live.length)).fill(0), ...rec.live] : []);
  const busy = rec.phase === "sending" || rec.phase === "starting";
  return (
    <div className="flex items-center gap-2 rounded-card border border-line bg-surface p-2" role="group" aria-label="Recording a voice note">
      <button type="button" onClick={() => void rec.cancel()} disabled={rec.phase === "sending"} aria-label="Delete recording" title="Delete" className="inline-flex size-10 shrink-0 items-center justify-center rounded-full text-danger transition hover:bg-raised disabled:opacity-40">
        <Icon name="trash" size={19} />
      </button>
      {rec.phase === "failed" ? (
        <p role="alert" className="min-w-0 flex-1 truncate px-1 text-[13px] text-danger">
          {rec.error ?? "Couldn’t send it."}
        </p>
      ) : (
        <>
          <span className="flex shrink-0 items-center gap-1.5 font-mono text-[13px] font-semibold text-ink" role="timer" aria-live="off">
            <span className={cx("size-2.5 rounded-full bg-danger", rec.phase === "recording" && "animate-pulse")} />
            {voiceClock(rec.seconds)}
          </span>
          <span className="min-w-0 flex-1 text-danger/80">
            <Wave bars={bars} progress={1} live />
          </span>
          <span className="hidden shrink-0 text-[12px] text-ink-muted sm:inline">{rec.phase === "sending" ? "Sending…" : `Up to ${voiceClock(rec.limit)}`}</span>
          {rec.phase === "recording" || rec.phase === "paused" ? (
            <button type="button" onClick={rec.phase === "paused" ? rec.resume : rec.pause} aria-label={rec.phase === "paused" ? "Resume recording" : "Pause recording"} className="inline-flex size-10 shrink-0 items-center justify-center rounded-full text-ink-muted transition hover:bg-raised hover:text-ink">
              <Icon name={rec.phase === "paused" ? "mic" : "pause"} size={18} />
            </button>
          ) : null}
        </>
      )}
      <button type="button" onClick={() => void rec.send()} disabled={busy} aria-label={rec.phase === "failed" ? "Try sending again" : "Send voice note"} className="inline-flex h-10 min-w-10 shrink-0 items-center justify-center gap-1 rounded-full bg-accent px-2.5 text-accent-ink transition active:scale-95 disabled:opacity-50">
        {rec.phase === "sending" ? <span className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent" /> : rec.phase === "failed" ? <span className="text-[13px] font-semibold">Retry</span> : <Icon name="send" size={17} />}
      </button>
    </div>
  );
}
