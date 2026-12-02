"use client";

import { useId, useState, type InputHTMLAttributes, type ReactNode } from "react";
import { cx } from "@/components/ui/cx";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "className"> & {
  label: string;
  error?: string;
  hint?: string;
  /** shown under the input, e.g. a "Forgot your password?" link */
  below?: ReactNode;
};

/** The sign-in pages' input: small caps label with a required mark, roomy field, optional show/hide for passwords. */
export function AuthField({ label, error, hint, below, type, required, ...rest }: Props) {
  const id = useId();
  const [shown, setShown] = useState(false);
  const isPassword = type === "password";
  const note = error ?? hint;
  return (
    <div>
      <label htmlFor={id} className={cx("mb-2 block text-[14px] font-extrabold", error ? "text-danger" : "text-ink")}>
        {label}
        {required && <span aria-hidden="true" className="ml-1 text-danger">*</span>}
        {error && <span className="ml-1.5 font-medium tracking-normal normal-case">- {error}</span>}
      </label>
      <div className="relative">
        <input
          id={id}
          type={isPassword && shown ? "text" : type}
          required={required}
          aria-invalid={!!error}
          aria-describedby={note && !error ? `${id}-note` : undefined}
          className={cx(
            // the app's round style (Dec 2026): a grey pill, no line until it's focused or wrong
            "h-[52px] w-full rounded-full border-[1.5px] bg-raised px-5 text-[15px] text-ink transition placeholder:text-ink-muted/60 focus:border-accent-text focus:outline-none disabled:opacity-60",
            error ? "border-danger" : "border-transparent",
            isPassword && "pr-16",
          )}
          {...rest}
        />
        {isPassword && (
          <button
            type="button"
            onClick={() => setShown((s) => !s)}
            aria-pressed={shown}
            className="absolute inset-y-0 right-2 my-auto h-9 rounded-full px-3.5 text-xs font-extrabold text-ink-muted hover:bg-line/80 hover:text-ink"
          >
            {shown ? "Hide" : "Show"}
          </button>
        )}
      </div>
      {hint && !error && (
        <p id={`${id}-note`} className="mt-1.5 text-xs text-ink-muted">
          {hint}
        </p>
      )}
      {below}
    </div>
  );
}
