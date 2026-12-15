"use client";

import { useState } from "react";
import { useMediaViewer } from "@/components/providers/MediaViewerProvider";
import { cx } from "@/components/ui/cx";
import { cdn } from "@/lib/cdn";
import { isGif } from "@/lib/data-saver";
import { useDataSaver } from "@/lib/hooks/useDataSaver";
import { GifPlaceholder } from "@/components/domain/topics/TopicMedia";
import { chatAspect, chatFileInfo, chatRows, chatVideoPoster, fileSizeLabel, isChatFile, isChatVideo, isChatVoice } from "@/lib/media-size";
import { VoiceNotePlayer } from "./VoiceNote";
import { Icon } from "@/components/ui/Icon";

/**
 * A file sent in a chat (a PDF, a sheet, a zip, a song): its name, size and kind on a row, like WhatsApp; clicking
 * it opens or downloads it.
 */
export function ChatFile({ url, className }: { url: string; className?: string }) {
  const f = chatFileInfo(url);
  const ext = (f.name.split(".").pop() ?? "").toUpperCase().slice(0, 5);
  return (
    <a href={f.url} download={f.name} target="_blank" rel="noopener noreferrer" aria-label={`Download ${f.name}`} className={cx("group/file mt-1 flex w-full max-w-[340px] items-center gap-3 rounded-[14px] border border-line bg-surface px-3 py-2.5 transition hover:bg-raised", className)}>
      <span className="flex size-10 shrink-0 items-center justify-center rounded-[10px] bg-raised text-ink-muted">
        <Icon name="file" size={20} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14px] font-semibold text-ink">{f.name}</span>
        <span className="block text-[12.5px] text-ink-muted">{[ext, fileSizeLabel(f.size)].filter(Boolean).join(" · ")}</span>
      </span>
      <Icon name="download" size={18} className="shrink-0 text-ink-muted transition group-hover/file:text-ink" />
    </a>
  );
}

/** A single picture's frame: its saved shape, at most 400px wide and 350px tall; without a saved size, 320×240. */
function frameOf(url: string): React.CSSProperties {
  const a = chatAspect(url);
  if (!a) return { width: 320, aspectRatio: "4 / 3" };
  return { width: Math.round(Math.min(400, 350 * a)), aspectRatio: String(a) };
}

/** Pictures attached to a chat message (up to 10): one large, or a mosaic like Discord's. Tapping one opens them fullscreen. */
export function ChatImages({ images, className, mine, onAccent, nextVoice }: { /** the next message's voice note, played after this one's */ nextVoice?: string | null; images: string[]; className?: string; /** you sent them (you can download them) */ mine?: boolean; /** in your own lime bubble (a voice note's colours) */ onAccent?: boolean }) {
  const view = useMediaViewer();
  const [broken, setBroken] = useState<Set<string>>(new Set());
  // data saver: GIFs wait for a tap
  const saver = useDataSaver().on;
  const [playing, setPlaying] = useState<Set<string>>(new Set());
  const shown = images.filter((u) => !broken.has(u));
  if (!shown.length) return null;
  // a voice note: its player (nothing loads until play)
  if (isChatVoice(shown[0])) return <VoiceNotePlayer url={shown[0]} onAccent={onAccent} className={className} next={nextVoice} />;
  // a file (a PDF, a zip…): a row to open or download it
  if (isChatFile(shown[0])) return <ChatFile url={shown[0]} className={className} />;
  // a video on its own (Dec 2026, sent from the app): it plays right here, nothing loads until you press play. With
  // other photos and videos (an album) it's a tile that opens in the viewer.
  if (shown.length === 1 && isChatVideo(shown[0])) {
    return (
      <video controls preload="none" playsInline poster={cdn(chatVideoPoster(shown[0]))} className={cx("mt-1 max-h-[420px] w-full max-w-[320px] rounded-[14px] border border-line bg-black", className)}>
        <source src={shown[0]} />
      </video>
    );
  }
  const single = shown.length === 1;
  // the viewer gets each as what it is (a video plays there), and swipes through all of them
  // anyone in the chat can save its photos and videos (Dec 2026, like WhatsApp; Jonah's call)
  const open = (i: number) => view(shown.map((u) => (isChatVideo(u) ? { kind: "video" as const, url: u, poster: cdn(chatVideoPoster(u)), canDownload: true } : { kind: "image" as const, url: u, canDownload: true })), i, { mine });
  // five or more (an album, Dec 2026): the first four two by two, "+N" on the last of them, like WhatsApp
  const extra = shown.length > 4 ? shown.length - 4 : 0;

  // one picture, or a tile of a mosaic: the space is held before it loads (like Discord)
  const item = (u: string, i: number, tileClass: string, style?: React.CSSProperties) =>
    saver && isGif(u) && !playing.has(u) ? (
      <GifPlaceholder key={u} onPlay={() => setPlaying((p) => new Set(p).add(u))} className={single ? "aspect-[4/3] w-80 max-w-full" : tileClass} />
    ) : (
      <button key={u} type="button" onClick={() => open(i)} aria-label={extra && i === 3 ? `${extra} more. Open all ${shown.length} full screen` : `Open ${isChatVideo(u) ? "video" : "picture"} ${i + 1} of ${shown.length} full screen`} className={cx("group/img relative block max-w-full cursor-zoom-in overflow-hidden bg-[#0d0d0d]", tileClass)} style={style}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={isChatVideo(u) ? cdn(chatVideoPoster(u), { w: 360, h: 360, fit: "fill" }) : cdn(u, { w: single ? 720 : 360, h: single ? undefined : 360, fit: single ? undefined : "fill" })} alt="" loading="lazy" decoding="async" onError={() => (isChatVideo(u) ? undefined : setBroken((b) => new Set(b).add(u)))} className={cx("size-full transition group-hover/img:brightness-110", single && !chatAspect(u) ? "object-contain" : "object-cover")} />
        {isChatVideo(u) && !(extra && i === 3) && (
          <span className="pointer-events-none absolute inset-0 flex items-center justify-center" aria-hidden="true">
            <span className="inline-flex size-9 items-center justify-center rounded-full bg-black/50 text-white"><Icon name="play" size={16} /></span>
          </span>
        )}
        {extra > 0 && i === 3 && <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/45 text-[26px] font-extrabold text-white">+{extra}</span>}
      </button>
    );

  // one: its own shape (or a fixed 4:3 frame for older pictures)
  if (single) return <div className={cx("mt-1 overflow-hidden rounded-control border border-line", className)}>{item(shown[0], 0, "", frameOf(shown[0]))}</div>;
  // three: one big on the left, two stacked on the right
  if (shown.length === 3)
    return (
      <div className={cx("mt-1 grid aspect-[3/2] max-w-md grid-cols-3 grid-rows-2 gap-1 overflow-hidden rounded-control border border-line", className)}>
        {item(shown[0], 0, "col-span-2 row-span-2 size-full")}
        {item(shown[1], 1, "size-full")}
        {item(shown[2], 2, "size-full")}
      </div>
    );
  // four: two by two; five to ten: the first four two by two with "+N" (all of them in the viewer)
  let at = 0;
  return (
    <div className={cx("mt-1 flex max-w-md flex-col gap-1 overflow-hidden rounded-control border border-line", className)}>
      {(extra ? [2, 2] : chatRows(shown.length)).map((k, r) => {
        const row = shown.slice(at, at + k).map((u, j) => item(u, at + j, k === 1 ? "aspect-[2/1] w-full" : "aspect-square w-full"));
        at += k;
        return (
          <div key={r} className="grid gap-1" style={{ gridTemplateColumns: `repeat(${k}, minmax(0, 1fr))` }}>
            {row}
          </div>
        );
      })}
    </div>
  );
}
