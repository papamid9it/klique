"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { errorMessage } from "@/app/ApiCore";
import { CommunityService } from "@/app/services/CommunityService";
import { useToast } from "@/components/providers/ToastProvider";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { Skeleton } from "@/components/ui/Skeleton";
import { cdn } from "@/lib/cdn";
import { qrMatrix } from "@/lib/qr";

/**
 * A community's QR code (Dec 2026): a big code with its picture in the middle, its name and link, Save image and Share.
 * A private community's code holds a key (people who scan it ask to join); its owner and admins can make a new one.
 */
export function CommunityQrModal({ open, onClose, community, link }: { open: boolean; onClose: () => void; community: { slug: string; name: string; coverImage: string | null }; /** any other page's own link (an event, Dec 2026): its code as it is, nothing asked of the server */ link?: string }) {
  const toast = useToast();
  const [info, setInfo] = useState<{ url: string; private: boolean; canRenew: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const svg = useRef<SVGSVGElement>(null);
  useEffect(() => {
    if (!open) return;
    if (link) return void setInfo({ url: link, private: false, canRenew: false });
    void CommunityService.qr(community.slug).then((r) => setInfo(r.data), (e) => toast(errorMessage(e), "error"));
  }, [open, community.slug, toast, link]);
  const cells = useMemo(() => (info ? qrMatrix(info.url) : null), [info]);

  /** The code as a PNG (white, with a margin), drawn from the squares. */
  const save = async () => {
    if (!cells) return;
    const scale = 16;
    const pad = 4 * scale;
    const size = cells.length * scale + pad * 2;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = "#0a0a0a";
    cells.forEach((row, r) => row.forEach((on, c) => on && ctx.fillRect(pad + c * scale, pad + r * scale, scale, scale)));
    // the community's picture in the middle (it still scans: the code is made to survive that)
    if (community.coverImage) {
      try {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.src = cdn(community.coverImage, { w: 240 });
        await img.decode();
        const box = size * 0.22;
        const x = (size - box) / 2;
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(size / 2, size / 2, box / 2 + 10, 0, Math.PI * 2);
        ctx.fill();
        ctx.save();
        ctx.beginPath();
        ctx.arc(size / 2, size / 2, box / 2, 0, Math.PI * 2);
        ctx.clip();
        ctx.drawImage(img, x, x, box, box);
        ctx.restore();
      } catch {
        /* the code alone is fine */
      }
    }
    const a = document.createElement("a");
    a.href = canvas.toDataURL("image/png");
    a.download = `${community.slug}-qr.png`;
    a.click();
  };
  const share = async () => {
    if (!info) return;
    try {
      if (navigator.share) await navigator.share({ title: community.name, url: info.url });
      else {
        await navigator.clipboard.writeText(info.url);
        toast("Link copied", "success");
      }
    } catch {
      /* cancelled */
    }
  };
  const renew = async () => {
    if (!window.confirm("Make a new code? Old QR codes and links for this community stop working.")) return;
    setBusy(true);
    try {
      setInfo((await CommunityService.renewQr(community.slug)).data);
      toast("New code made", "success");
    } catch (e) {
      toast(errorMessage(e), "error");
    }
    setBusy(false);
  };

  const n = cells?.length ?? 0;
  return (
    <Modal open={open} onClose={onClose} title="QR code" description={info?.private ? "People who scan it can ask to join." : "Scan to open it on Klique."}>
      <div className="flex flex-col items-center gap-4">
        <div className="relative rounded-[28px] bg-white p-5">
          {cells ? (
            <svg ref={svg} viewBox={`0 0 ${n} ${n}`} width={240} height={240} shapeRendering="crispEdges" aria-label={`QR code for ${community.name}`}>
              {cells.map((row, r) => row.map((on, c) => (on ? <rect key={`${r}-${c}`} x={c} y={r} width={1.02} height={1.02} fill="#0a0a0a" /> : null)))}
            </svg>
          ) : (
            <Skeleton className="size-60 rounded-[12px]" />
          )}
          {cells && community.coverImage ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={cdn(community.coverImage, { w: 120 })} alt="" className="absolute top-1/2 left-1/2 size-14 -translate-x-1/2 -translate-y-1/2 rounded-full border-4 border-white object-cover" />
          ) : null}
        </div>
        <div className="text-center">
          <p className="text-[17px] font-semibold">{community.name}</p>
          {info && <p className="mt-0.5 max-w-xs truncate text-[13px] text-ink-muted">{info.url.replace(/^https:\/\//, "").replace(/\?k=.*/, "")}</p>}
        </div>
        <div className="flex w-full gap-2">
          <Button className="flex-1" onClick={() => void save()} disabled={!cells}>Save image</Button>
          <Button variant="primary" className="flex-1" onClick={() => void share()} disabled={!info}>Share</Button>
        </div>
        {info?.canRenew && (
          <button type="button" disabled={busy} onClick={() => void renew()} className="text-[13px] font-semibold text-ink-muted hover:text-ink disabled:opacity-50">
            New code
          </button>
        )}
      </div>
    </Modal>
  );
}
