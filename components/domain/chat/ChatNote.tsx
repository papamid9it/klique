import type { ReactNode } from "react";
import { Icon, type IconName } from "@/components/ui/Icon";
import { cx } from "@/components/ui/cx";

/**
 * A small note by the message box (Dec 2026): slow mode, who can ping everyone, someone typing, a message that didn't
 * send. One shape for all of them: a solid pill (the box's colours, a hairline edge), 13px, in light and dark, so it
 * reads over any chat background. Bigger "you can't write here" panels are ComposerNote; replying is ReplyingTo.
 */
export function ChatNote({ icon, children, tone, live = "polite", className }: { icon?: IconName; children: ReactNode; tone?: "danger"; live?: "polite" | "assertive"; className?: string }) {
  return (
    <p role={tone === "danger" ? "alert" : "status"} aria-live={live} className={cx("flex w-fit max-w-full items-center gap-1.5 rounded-full border-[0.5px] border-line bg-surface px-3 py-1 text-[13px]", tone === "danger" ? "font-medium text-danger" : "text-ink", className)}>
      {icon && <Icon name={icon} size={13} className={cx("shrink-0", tone === "danger" ? "" : "text-ink-muted")} />}
      <span className="min-w-0">{children}</span>
    </p>
  );
}
