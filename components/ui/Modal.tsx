"use client";

import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Icon, type IconName } from "./Icon";
import { cx } from "./cx";

/** where a page inside a modal can put its own buttons, beside ✕ in the header (ModalActions) */
const ActionsSlot = createContext<HTMLElement | null>(null);

/** Buttons for the modal's header, beside ✕ (the product page's ⋯, Dec 2026); in place when not in a modal. */
export function ModalActions({ children }: { children: ReactNode }) {
  const slot = useContext(ActionsSlot);
  return slot ? createPortal(children, slot) : <>{children}</>;
}

/**
 * Accessible modal on the native <dialog>: focus is trapped, Esc closes,
 * and focus returns to the trigger. Backdrop click closes.
 */
export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  size = "md",
  icon,
  stickyHead,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  size?: "sm" | "md" | "lg" | "xl";
  /** a short question or warning: a round picture on top, everything centred */
  icon?: { name: IconName; danger?: boolean };
  /** the title and ✕ stay at the top while the rest scrolls under them (the product page, Dec 2026) */
  stickyHead?: boolean;
}) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      className={cx(
        // the app's round sheets (Dec 2026): soft 24px corners (a variable, so the site's small-corner rules leave it alone)
        "rounded-[var(--sheet-r)] border border-line bg-surface p-0 text-ink shadow-2xl [--sheet-r:24px] backdrop:bg-black/60 backdrop:backdrop-blur-sm",
        // phones: a sheet up from the bottom, full width; bigger screens: a centred box
        "max-sm:mx-0 max-sm:mt-auto max-sm:mb-0 max-sm:w-full max-sm:max-w-none max-sm:rounded-b-none max-sm:border-x-0 max-sm:border-b-0 sm:m-auto sm:w-[calc(100%-2rem)]",
        size === "sm" ? "sm:max-w-sm" : size === "lg" ? "sm:max-w-2xl" : size === "xl" ? "sm:max-w-4xl" : "sm:max-w-md",
      )}
    >
      {open && (
        <div className="relative max-h-[90dvh] overflow-y-auto overscroll-contain p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] [scrollbar-width:none] sm:max-h-[85dvh] sm:p-6 [&::-webkit-scrollbar]:hidden">
          {/* phones: a grab bar at the top of the sheet, like the app's */}
          <span aria-hidden="true" className="mx-auto -mt-2 mb-3 block h-1 w-9 rounded-full bg-ink-muted/40 sm:hidden" />
          <div className={icon ? "mb-5 text-center" : cx("mb-4 flex items-start justify-between gap-4", stickyHead && "sticky top-0 z-30 -mx-5 border-b border-line bg-surface px-5 pt-2 pb-3 sm:-mx-6 sm:-mt-6 sm:px-6 sm:pt-5")}>
            <div className={stickyHead ? "min-w-0 self-center" : undefined}>
              {icon && (
                <span className={cx("mx-auto mb-3 inline-flex size-14 items-center justify-center rounded-full", icon.danger ? "bg-danger/12 text-danger" : "bg-raised text-accent-text")}>
                  <Icon name={icon.name} size={25} />
                </span>
              )}
              <h2 id={titleId} className={cx("font-extrabold tracking-tight", icon ? "text-xl" : "text-lg")}>
                {title}
              </h2>
              {description && <p className={cx("mt-1 text-ink-muted", icon ? "text-[15px] leading-relaxed" : "text-sm")}>{description}</p>}
            </div>
            {!icon ? <div ref={setSlot} className={cx("flex items-center gap-2", stickyHead ? "ml-auto" : "ml-auto -mt-1 empty:hidden")} /> : null}
            <button type="button" onClick={onClose} aria-label="Close" className={cx("inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-raised text-ink transition hover:bg-line sm:size-9", icon ? "absolute top-3 right-3" : "-mt-1 -mr-1")}>
              <Icon name="x" size={17} />
            </button>
          </div>
          <ActionsSlot.Provider value={slot}>{children}</ActionsSlot.Provider>
        </div>
      )}
    </dialog>
  );
}
