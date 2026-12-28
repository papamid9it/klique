import type { ReactNode } from "react";
import { Button } from "./Button";
import { Icon, type IconName } from "./Icon";

export function EmptyState({
  icon = "asterisk",
  title,
  children,
  action,
  compact,
}: {
  icon?: IconName;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  compact?: boolean;
}) {
  return (
    // Dec 2026 (Jonah's pick, as in the app): an outlined circle with the screen's icon, one bold line, one grey line,
    // and a button only where there's something to do; quiet, no box around it
    <div className={`flex flex-col items-center px-6 text-center ${compact ? "py-6" : "py-9"}`}>
      <span className="mb-3 inline-flex size-[60px] items-center justify-center rounded-full border-[1.5px] border-ink text-ink">
        <Icon name={icon} size={26} />
      </span>
      <h3 className="max-w-xs text-[16px] leading-snug font-extrabold text-balance text-ink">{title}</h3>
      {children && <p className="mt-1 max-w-xs text-[14px] leading-relaxed text-ink-muted">{children}</p>}
      {action && <div className="mt-4 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}

export function ErrorState({ message, onRetry, title = "That didn't load" }: { message?: string | null; onRetry?: () => void; title?: string }) {
  return (
    <div role="alert" className="flex flex-col items-center rounded-card border border-danger/30 bg-danger/5 px-6 py-10 text-center">
      <span className="mb-3 inline-flex size-11 items-center justify-center rounded-full bg-danger/10 text-danger">
        <Icon name="flag" size={20} />
      </span>
      <h3 className="text-base font-semibold text-ink">{title}</h3>
      <p className="mt-1.5 max-w-sm text-sm text-ink-muted">{message || "Something went wrong. Please try again."}</p>
      {onRetry && (
        <Button className="mt-4" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}
