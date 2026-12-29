"use client";

import { useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { cx } from "./cx";
import type { SaveStatus } from "@/lib/hooks/useAutoSave";

/** A field that saves by itself: a spinner while it saves, then a check for a moment (lib/hooks/useAutoSave). */
export function SaveMark({ status, className }: { status?: SaveStatus; className?: string }) {
  if (status === "saving")
    return (
      <span role="status" aria-label="Saving" className={cx("inline-flex text-ink-muted", className)}>
        <svg width={15} height={15} viewBox="0 0 24 24" className="animate-spin" aria-hidden="true">
          <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
          <path d="M21 12a9 9 0 0 0-9-9" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
        </svg>
      </span>
    );
  if (status === "saved")
    return (
      <span role="status" className={cx("inline-flex items-center gap-1 text-[12px] font-semibold text-success", className)}>
        <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m5 12.5 4.5 4.5L19 7.5" />
        </svg>
        Saved
      </span>
    );
  if (status === "error") return <span role="status" className={cx("text-[12px] font-semibold text-danger", className)}>Not saved</span>;
  return null;
}

/* the app's round style (Dec 2026): grey and filled, no line until it's focused or wrong; one line is a pill */
const CONTROL =
  "w-full rounded-full border-[1.5px] border-transparent bg-raised px-4 text-[15px] text-ink placeholder:text-ink-muted/70 transition focus:border-accent-text focus:outline-none disabled:opacity-60 aria-[invalid=true]:border-danger";

export function Field({
  label,
  hint,
  error,
  children,
  htmlFor,
}: {
  label: string;
  hint?: string;
  error?: string;
  children: (a: { id: string; describedBy?: string; invalid: boolean }) => ReactNode;
  htmlFor?: string;
}) {
  const auto = useId();
  const id = htmlFor ?? auto;
  const hintId = `${id}-hint`;
  const errId = `${id}-err`;
  const describedBy = [hint ? hintId : "", error ? errId : ""].filter(Boolean).join(" ") || undefined;
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-[13.5px] font-extrabold text-ink">
        {label}
      </label>
      {children({ id, describedBy, invalid: !!error })}
      {hint && !error && (
        <p id={hintId} className="text-xs text-ink-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={errId} role="alert" className="text-xs font-medium text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

type InputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "className"> & { label: string; hint?: string; error?: string; className?: string };

export function TextField({ label, hint, error, className, ...rest }: InputProps) {
  return (
    <Field label={label} hint={hint} error={error} htmlFor={rest.id}>
      {({ id, describedBy, invalid }) => <input id={id} aria-describedby={describedBy} aria-invalid={invalid} className={cx(CONTROL, "h-11", className)} {...rest} />}
    </Field>
  );
}

type AreaProps = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "className"> & { label: string; hint?: string; error?: string; counter?: number; ref?: React.Ref<HTMLTextAreaElement> };

export function TextArea({ label, hint, error, counter, value, ...rest }: AreaProps) {
  const len = typeof value === "string" ? value.length : 0;
  return (
    <Field label={label} hint={hint} error={error} htmlFor={rest.id}>
      {({ id, describedBy, invalid }) => (
        <div className="relative">
          <textarea id={id} value={value} aria-describedby={describedBy} aria-invalid={invalid} className={cx(CONTROL, "min-h-24 resize-y py-3 leading-relaxed")} style={{ borderRadius: 20 }} {...rest} />
          {counter !== undefined && (
            <span className={cx("pointer-events-none absolute right-3 bottom-2 text-[12px]", len > counter ? "text-danger" : "text-ink-muted")}>
              {len}/{counter}
            </span>
          )}
        </div>
      )}
    </Field>
  );
}

type SelectProps = Omit<SelectHTMLAttributes<HTMLSelectElement>, "className"> & { label: string; hint?: string; error?: string; children: ReactNode; compact?: boolean; /** saves by itself: spinner, then "Saved" */ status?: SaveStatus };

export function SelectField({ label, hint, error, children, compact, status, ...rest }: SelectProps) {
  return (
    <Field label={label} hint={hint} error={error} htmlFor={rest.id}>
      {({ id, describedBy, invalid }) => (
        <div className="relative">
          <select id={id} aria-describedby={describedBy} aria-invalid={invalid} aria-busy={status === "saving" || undefined} className={cx(CONTROL, "appearance-none pr-9", compact ? "h-9 text-sm" : "h-11", status && status !== "idle" && "pr-24")} {...rest} disabled={rest.disabled || status === "saving"}>
            {children}
          </select>
          <SaveMark status={status} className="pointer-events-none absolute top-1/2 right-9 -translate-y-1/2" />
          <svg aria-hidden="true" viewBox="0 0 24 24" className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-ink-muted" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="m6 9.5 6 6 6-6" />
          </svg>
        </div>
      )}
    </Field>
  );
}

/** Accessible switch (role="switch"). */
/** The on/off control itself, outlined: grey when off, the accent colour when on. */
export function SwitchButton({ on, onChange, label, id, disabled, busy }: { on: boolean; onChange: (v: boolean) => void; label?: string; id?: string; disabled?: boolean; busy?: boolean }) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      aria-busy={busy || undefined}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={cx("relative h-7 w-12 shrink-0 rounded-full transition-colors disabled:opacity-50", on ? "bg-[#C8F560]" : "bg-line")}
    >
      <span className={cx("absolute top-1 left-1 size-5 rounded-full shadow-sm transition-[transform,background-color]", on ? "translate-x-5 bg-[#0A0A0A]" : "bg-white")} />
    </button>
  );
}

export function Switch({ checked, onChange, label, hint, disabled, status, roomy }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string; disabled?: boolean; /** saves by itself: spinner, then "Saved" */ status?: SaveStatus; /** the settings menu's size (15, its line 13): long lists people read, like a role's permissions */ roomy?: boolean }) {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-4">
      <div>
        <label htmlFor={id} className={cx("font-medium text-ink", roomy ? "text-[15px]" : "text-sm")}>
          {label}
        </label>
        {hint && <p className={cx("mt-0.5 text-ink-muted", roomy ? "text-[13px]" : "text-xs")}>{hint}</p>}
      </div>
      <span className="mt-0.5 flex shrink-0 items-center gap-2">
      <SaveMark status={status} />
      <SwitchButton id={id} on={checked} onChange={onChange} disabled={disabled || status === "saving"} busy={status === "saving"} />
      </span>
    </div>
  );
}

/**
 * After a form fails its checks: bring the first problem into view (a long form or a scrolled modal would otherwise
 * seem to do nothing on submit). Runs after React has painted the errors.
 */
export function revealFirstError(form: HTMLElement | null) {
  requestAnimationFrame(() => {
    const first = form?.querySelector<HTMLElement>('[aria-invalid="true"], [role="alert"]');
    first?.scrollIntoView({ block: "center", behavior: "smooth" });
  });
}
