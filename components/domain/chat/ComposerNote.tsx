import type { ReactNode } from "react";
import { Icon, type IconName } from "@/components/ui/Icon";
import { cx } from "@/components/ui/cx";

/**
 * What's in the message box's place when you can't write (Dec 2026): joining, timed out, rules to accept, admins-only,
 * locked, blocked, a closed shop. One shape for all of them, the message box's own (the same border, corners, padding
 * and height: a 40-high row inside 8 of padding), on a solid panel so it reads on any chat background, light or dark,
 * and the bottom of the screen never changes height between rooms. The words are a chat message's size (15): centred
 * on their own; beside an action (Join, Wave, Read the rules) they sit left and the button right. Same as the app's.
 */
export function ComposerNote({ icon, text, action, className }: { icon?: IconName; text: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div role="status" className={cx("flex min-h-[58px] items-center gap-2 rounded-card border border-line bg-surface p-2", className)}>
      <div className={cx("flex min-h-10 min-w-0 flex-1 items-center gap-2 px-2.5", action ? "justify-start text-left" : "justify-center text-center")}>
        {icon && <Icon name={icon} size={16} className="shrink-0 text-ink-muted" />}
        <p className="min-w-0 text-[15px] leading-5 font-medium text-ink">{text}</p>
      </div>
      {action && <div className="flex shrink-0 items-center [&_button]:h-10 [&_a]:h-10">{action}</div>}
    </div>
  );
}
