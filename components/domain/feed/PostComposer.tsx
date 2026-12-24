"use client";

import { autoModPopup } from "@/components/domain/chat/AutoModNotice";
import { PostTagPicker } from "./PostTag";
import { FormatButton } from "@/components/ui/FormatButton";
import { useRef, useState } from "react";
import { errorMessage } from "@/app/ApiCore";
import { FeedService, newClientKey } from "@/app/services/FeedService";
import { UploadService } from "@/app/services/UploadService";
import { MOCK_IMAGES, MOCK_VIDEOS } from "@/components/domain/topics/TopicMedia";
import { useToast } from "@/components/providers/ToastProvider";
import { SwitchButton } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { cx } from "@/components/ui/cx";
import { cdn, videoPoster } from "@/lib/cdn";
import { LIMITS, POST_FRAMES, postFrame } from "@/lib/constants";
import { useUploadStatus } from "@/lib/hooks/useUploads";
import { checkFile } from "@/lib/uploads";
import type { FeedPostDTO, PostTagDTO, TopicMediaDTO } from "@/lib/types";
import { useTagSuggest } from "./TagSuggest";

/**
 * Share a post, in two pages: first choose pictures (up to ten) or one video, then see how it looks in reels and on
 * Home and add a caption. Posts are pictures and videos only, with a caption and no title (Dec 2026, as in the app).
 */
export function PostComposer({ slug, communityName, explicitAllowed, postTags = [], onClose, onPosted }: { slug: string; communityName: string; explicitAllowed?: boolean; /** the community's tags (lib/postTags), to pick one */ postTags?: PostTagDTO[]; onClose: () => void; onPosted: (p: FeedPostDTO) => void }) {
  const [tagId, setTagId] = useState<string | null>(null);
  const toast = useToast();
  const status = useUploadStatus();
  const [caption, setCaption] = useState("");
  // @people and @communities as you type the caption
  const captionRef = useRef<HTMLTextAreaElement | null>(null);
  const suggest = useTagSuggest(captionRef, caption, setCaption);
  const [explicit, setExplicit] = useState(false);
  const [spoiler, setSpoiler] = useState(false);
  // others may save it (like TikTok's "Allow downloads"): on unless switched off
  const [allowDownload, setAllowDownload] = useState(true);
  const [media, setMedia] = useState<TopicMediaDTO[]>([]);
  // pictures or a video: first choose them, then a second page to see how it looks and finish it
  const [step, setStep] = useState<1 | 2>(1);
  const [previewAt, setPreviewAt] = useState(0);
  // the frame they pick for the post; Original follows its first picture
  const [frame, setFrame] = useState<number | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  // one id for this "New post" box: sending it twice (double click, slow network) still makes one post
  const [clientKey] = useState(newClientKey);
  const sending = useRef(false);
  const photos = useRef<HTMLInputElement>(null);
  const video = useRef<HTMLInputElement>(null);
  const hasVideo = media.some((m) => m.kind === "video");
  const uploading = progress !== null;
  const full = hasVideo || media.length >= LIMITS.feedMedia;

  async function upload(kind: "photo" | "video", files: FileList | null) {
    const list = Array.from(files ?? []).slice(0, kind === "video" ? 1 : LIMITS.feedMedia - media.length);
    for (const f of list) {
      const problem = checkFile(kind, f);
      if (problem) return toast(`${f.name}: ${problem}`, "error");
    }
    try {
      for (const f of list) {
        setProgress(0);
        const up = await UploadService.upload(kind, f, { onProgress: setProgress });
        setMedia((x) => [...x, { kind: kind === "video" ? "video" : "image", url: up.url, poster: up.poster, aspect: up.width && up.height ? up.width / up.height : null }]);
      }
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setProgress(null);
      if (photos.current) photos.current.value = "";
      if (video.current) video.current.value = "";
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    // only the second page shares
    if (step === 1) return;
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    try {
      // no title: the caption is what shows (the server takes its first line where a title is needed)
      const res = await FeedService.create(slug, { caption: caption.trim(), media: media.map((m, i) => (i === 0 && frame ? { ...m, frame } : m)), plainBackdrop: false, mediaFit: "cover", ...(explicitAllowed ? { explicit } : {}), spoiler, allowDownload, clientKey, ...(tagId ? { tagId } : {}) });
      toast("Posted", "success");
      onPosted(res.data);
    } catch (err) {
      // the community's auto-filter: a pop-up with why
      if (!autoModPopup(err, caption.trim())) toast(errorMessage(err), "error");
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  const at = Math.min(previewAt, Math.max(0, media.length - 1));
  const current = media[at];
  const pickPhotos = () => (status?.photo ? photos.current?.click() : setMedia((x) => [...x, { kind: "image", url: MOCK_IMAGES[x.length % MOCK_IMAGES.length], poster: null }]));
  const pickVideo = () => (status?.video ? video.current?.click() : setMedia([{ kind: "video", ...MOCK_VIDEOS[Math.floor(Math.random() * MOCK_VIDEOS.length)] }]));
  const removeAt = (i: number) => {
    setMedia((x) => x.filter((_, k) => k !== i));
    setPreviewAt((p) => Math.max(0, p >= i ? p - 1 : p));
  };
  const near = caption.length > LIMITS.feedCaption * 0.85;

  // the same look as the app's (Dec 2026): first the picture big on black with the caption bar under it, like a chat;
  // then "Post to" with the tag and the options as rounded cards, and a lime Post
  return (
    <Modal open onClose={onClose} size="lg" title={step === 2 ? `Post to ${communityName}` : "New post"} description={step === 1 ? `Posting to ${communityName}` : undefined}>
      <form onSubmit={submit} onKeyDown={(e) => { if (e.key === "Enter" && step === 1 && (e.target as HTMLElement).tagName === "INPUT") e.preventDefault(); }} className="space-y-4">
        <input ref={photos} type="file" hidden multiple accept=".jpg,.jpeg,.png,.webp,.gif,.avif,.heic,.heif" onChange={(e) => void upload("photo", e.target.files)} aria-label="Choose pictures" />
        <input ref={video} type="file" hidden accept=".mp4,.mov,.webm,.m4v" onChange={(e) => void upload("video", e.target.files)} aria-label="Choose a video" />
        {step === 1 ? (
          <div className="space-y-3">
            <div className="overflow-hidden rounded-[20px] bg-black">
              {current ? (
                <div className="relative flex h-[min(56vh,480px)] items-center justify-center">
                  {current.kind === "video" ? (
                    <video key={current.url} src={current.url} poster={current.poster ?? undefined} muted loop autoPlay playsInline className="size-full object-contain" />
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={current.url} alt="" className="size-full object-contain" />
                  )}
                  {/* the top, like the app's: remove on the left, the count, and adding more on the right */}
                  <div className="absolute inset-x-0 top-0 flex items-center gap-2 p-3">
                    <button type="button" onClick={() => removeAt(at)} aria-label={current.kind === "video" ? "Remove the video" : `Remove picture ${at + 1}`} className={TOOL}>
                      <Icon name="trash" size={20} />
                    </button>
                    {media.length > 1 && <span className="rounded-full bg-black/60 px-2.5 py-1 text-[13px] font-extrabold text-white">{at + 1}/{media.length}</span>}
                    <span className="flex-1" />
                    {!full && (
                      <button type="button" disabled={uploading} onClick={pickPhotos} aria-label="Add pictures" title="Add pictures" className={TOOL}>
                        <Icon name="plus" size={22} />
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="flex h-[min(56vh,420px)] flex-col items-center justify-center gap-5 p-6 text-center text-white">
                  <div className="flex gap-5">
                    <button type="button" disabled={uploading} onClick={pickPhotos} className="flex flex-col items-center gap-2 text-[13px] font-bold">
                      <span className="inline-flex size-16 items-center justify-center rounded-full bg-[#C8F560] text-[#0A0A0A] transition hover:scale-105"><Icon name="image" size={26} /></span>
                      Pictures
                    </button>
                    <button type="button" disabled={uploading} onClick={pickVideo} className="flex flex-col items-center gap-2 text-[13px] font-bold">
                      <span className="inline-flex size-16 items-center justify-center rounded-full bg-white/15 transition hover:scale-105 hover:bg-white/25"><Icon name="video" size={26} /></span>
                      Video
                    </button>
                  </div>
                  <p className="text-[13px] text-white/60">Up to {LIMITS.feedMedia} pictures, or one video</p>
                </div>
              )}
              {uploading && (
                <div role="status" className="border-t border-white/10 px-4 py-2 text-center font-mono text-xs text-white/70">
                  Uploading {Math.round((progress ?? 0) * 100)}%
                </div>
              )}
              {media.length > 1 && (
                <div className="flex gap-1.5 overflow-x-auto px-3 pb-3">
                  {media.map((m, i) => (
                    <button key={`${m.url}${i}`} type="button" aria-label={`See picture ${i + 1}`} aria-current={i === at} onClick={() => setPreviewAt(i)} className={cx("size-12 shrink-0 overflow-hidden rounded-[10px] border-2", i === at ? "border-[#C8F560]" : "border-transparent opacity-60 hover:opacity-100")}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={m.kind === "video" ? (m.poster ?? "") : cdn(m.url, { w: 100 })} alt="" className="size-full object-cover" />
                    </button>
                  ))}
                </div>
              )}
            </div>
            {/* the caption, a big bar like a chat's, with Next beside it */}
            <div className="flex items-end gap-2">
              <div className="min-w-0 flex-1 rounded-[26px] bg-raised px-4 py-2.5">
                <textarea ref={captionRef} rows={1} value={caption} onChange={(e) => { setCaption(e.target.value); e.currentTarget.style.height = "auto"; e.currentTarget.style.height = `${Math.min(e.currentTarget.scrollHeight, 130)}px`; }} onKeyDown={(e) => suggest.onKeyDown(e)} maxLength={LIMITS.feedCaption} placeholder="Add a caption… @someone" aria-label="Caption" className="block max-h-[130px] min-h-[30px] w-full resize-none bg-transparent text-[15px] leading-[22px] text-ink outline-none placeholder:text-ink-muted" />
                <div className="flex items-center justify-between">
                  <FormatButton area={captionRef} value={caption} onChange={setCaption} />
                  {near && <span className="font-mono text-[11px] text-ink-muted">{caption.length}/{LIMITS.feedCaption}</span>}
                </div>
              </div>
              {/* its own key: Post takes its place, and reusing this button would send the post on this same click */}
              <button key="next" type="button" disabled={!media.length || uploading} onClick={() => setStep(2)} className={cx(LIME, "h-[50px] px-5")}>
                Next <Icon name="chevron-right" size={17} />
              </button>
            </div>
            {suggest.panel}
          </div>
        ) : (
          <div className="grid gap-5 sm:grid-cols-[minmax(0,15rem)_minmax(0,1fr)]">
            <PostPreview media={media} at={at} onAt={setPreviewAt} caption={caption} frame={frame} onFrame={setFrame} />
            <div className="min-w-0 space-y-5">
              {/* the community's tags (tag shapes): pick one, or none */}
              {postTags.length > 0 && (
                <section>
                  <h3 className="mb-2 text-[15px] font-bold">Tag</h3>
                  <div className="rounded-[20px] bg-surface p-3">
                    <PostTagPicker tags={postTags} value={tagId} onChange={setTagId} />
                  </div>
                </section>
              )}
              <section>
                <h3 className="mb-2 text-[15px] font-bold">More</h3>
                <div className="divide-y divide-line overflow-hidden rounded-[20px] bg-surface">
                  <OptionRow icon="download" title="Allow downloads" hint="People can save its pictures and video. You always can." on={allowDownload} onChange={setAllowDownload} />
                  {/* a spoiler (a film, a match): blurred until someone taps, like Reddit's */}
                  <OptionRow icon="eye" title="Spoiler" hint="Its picture or video shows blurred until someone taps it." on={spoiler} onChange={setSpoiler} />
                  {/* a community that allows explicit content: the poster says whether this post is (it's blurred until tapped) */}
                  {explicitAllowed && <OptionRow icon="shield" title="Mark as explicit" hint="It shows blurred until someone taps to view it." on={explicit} onChange={setExplicit} />}
                </div>
              </section>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => setStep(1)} aria-label="Back" className="inline-flex size-[50px] shrink-0 items-center justify-center rounded-full bg-raised text-ink hover:bg-line">
                  <Icon name="chevron-left" size={20} />
                </button>
                <button key="share" type="submit" disabled={busy || !media.length || uploading} className={cx(LIME, "h-[50px] flex-1")}>
                  {busy ? "Posting…" : <>Post <Icon name="send" size={16} /></>}
                </button>
              </div>
            </div>
          </div>
        )}
      </form>
    </Modal>
  );
}

const TOOL = "inline-flex size-11 items-center justify-center rounded-full border border-white/35 bg-black/60 text-white transition hover:bg-black/80 disabled:opacity-50";
const LIME = "inline-flex items-center justify-center gap-1.5 rounded-full bg-[#C8F560] text-[15px] font-bold text-[#0A0A0A] transition hover:brightness-95 disabled:opacity-40";

/** One option in "More", as in the app: a round icon, its name and a line about it, and a switch. */
function OptionRow({ icon, title, hint, on, onChange }: { icon: "download" | "eye" | "shield"; title: string; hint: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center gap-3 px-3 py-3">
      <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-raised text-ink"><Icon name={icon} size={17} /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-[14px] font-bold">{title}</span>
        <span className="block text-[12px] text-ink-muted">{hint}</span>
      </span>
      <SwitchButton on={on} onChange={onChange} label={title} />
    </div>
  );
}

/** How it will look on Home, with its shape (Original, Square, Tall) under it, like Instagram's. */
function PostPreview({ media, at, onAt, caption, frame, onFrame }: { frame: number | null; onFrame: (f: number | null) => void; media: TopicMediaDTO[]; at: number; onAt: (i: number) => void; caption: string }) {
  const item = media[at];
  // the post's height comes from its first picture, as it will on Home; a GIF's shape is known once it's loaded
  const [measured, setMeasured] = useState<number | null>(null);
  const first = media[0];
  const shape = postFrame({ aspect: first.aspect ?? measured, frame });
  const measure = (w: number, h: number) => {
    if (item === first && w && h) setMeasured(w / h);
  };
  const still = item.kind === "video" ? (item.poster ?? videoPoster(item.url)) : item.url;
  const shown = item.kind === "video" ? (
    <video key={item.url} src={item.url} poster={still ?? undefined} muted loop autoPlay playsInline onLoadedMetadata={(e) => measure(e.currentTarget.videoWidth, e.currentTarget.videoHeight)} className={cx("relative", "size-full object-contain")} />
  ) : (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={item.url} alt="" onLoad={(e) => measure(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight)} className={cx("relative", "size-full object-contain")} />
  );
  return (
    <div className="space-y-2">
        <div className="overflow-hidden rounded-card border border-line bg-surface">
          <div style={{ aspectRatio: String(shape) }} className="relative max-h-[540px] w-full overflow-hidden bg-black">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {still && <img src={still} alt="" aria-hidden="true" className="absolute inset-0 size-full scale-125 object-cover opacity-70 blur-3xl" />}
            {shown}
          </div>
          {caption.trim() && <p className="line-clamp-2 p-2.5 text-[13px]">{caption}</p>}
        </div>
      <div role="radiogroup" aria-label="Post shape" className="flex justify-center gap-2">
        {POST_FRAMES.map((f) => (
          <button key={f.label} type="button" role="radio" aria-checked={frame === f.ratio} onClick={() => onFrame(f.ratio)} className={cx("h-9 rounded-full px-4 text-[13px] font-bold transition", frame === f.ratio ? "bg-ink text-canvas" : "bg-raised text-ink hover:bg-line")}>
            {f.label}
          </button>
        ))}
      </div>
      {media.length > 1 && (
        <div className="flex flex-wrap justify-center gap-1.5">
          {media.map((m, i) => (
            <button key={`${m.url}${i}`} type="button" aria-label={`See picture ${i + 1}`} aria-current={i === at} onClick={() => onAt(i)} className={cx("size-9 overflow-hidden rounded-control border-2", i === at ? "border-ink" : "border-transparent opacity-70")}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={cdn(m.url, { w: 100 })} alt="" className="size-full object-cover" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
