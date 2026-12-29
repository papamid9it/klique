"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * A chat box's pop-up list (Dec 2026: @ tags, / commands): it rises in as it opens and drops out as it closes, still
 * showing what it held while it goes (the list itself is empty by then). The page-wide reduced-motion setting turns
 * both off (motion.css).
 */
export function PopGlide({ open, children }: { open: boolean; children: ReactNode }) {
  const last = useRef<ReactNode>(null);
  const [leaving, setLeaving] = useState(false);
  const was = useRef(open);
  if (open) last.current = children;
  useEffect(() => {
    if (was.current && !open) {
      setLeaving(true);
      const t = setTimeout(() => setLeaving(false), 140);
      was.current = open;
      return () => clearTimeout(t);
    }
    was.current = open;
  }, [open]);
  if (open) return <div className="kq-glide-in">{children}</div>;
  if (leaving) return <div className="kq-glide-out">{last.current}</div>;
  return null;
}
