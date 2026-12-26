"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { cx } from "./cx";
import { Linkified } from "./Linkified";

/**
 * Long text, shortened first (like the app's): the first `lines` lines, then "Show more" to see it all and "Show less"
 * to fold it again. Short text shows as it is, with no button.
 */
export function MoreText({ text, lines = 6, className }: { text: string; lines?: number; className?: string }) {
  const box = useRef<HTMLParagraphElement>(null);
  const [long, setLong] = useState(false);
  const [open, setOpen] = useState(false);
  // longer than the cut: measured while it's folded (its full height is bigger than what shows)
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || open) return;
    const check = () => setLong(el.scrollHeight > el.clientHeight + 2);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [text, open]);
  return (
    <div>
      <p ref={box} className={cx("whitespace-pre-line", className)} style={open ? undefined : { display: "-webkit-box", WebkitBoxOrient: "vertical", WebkitLineClamp: lines, overflow: "hidden" }}>
        <Linkified text={text} />
      </p>
      {(long || open) && (
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="mt-1.5 text-[14px] font-extrabold text-ink hover:opacity-80">
          {open ? "Show less" : "Show more"}
        </button>
      )}
    </div>
  );
}
