/** "Ada is typing…", "Ada and Tobi are typing…", "Ada and 3 others are typing…" with three bobbing dots; empty: nothing. */
export function TypingLine({ names, className }: { names: string[]; className?: string }) {
  const first = (n: string) => n.split(" ")[0] || n;
  // past two (Dec 2026): the first who started, and how many more ("Ada and 3 others"), not just "Several people"
  const text = !names.length ? "" : names.length === 1 ? `${first(names[0])} is typing` : names.length === 2 ? `${first(names[0])} and ${first(names[1])} are typing` : `${first(names[0])} and ${names.length - 1} others are typing`;
  return (
    // the line keeps its height either way, so the chat above doesn't jump when someone starts or stops
    <div aria-live="polite" className={`flex h-5 items-center gap-1.5 text-[12px] text-ink-muted ${className ?? ""}`}>
      {text && (
        // on a small solid pill, so it reads over a chat background (Dec 2026)
        <span className="inline-flex min-w-0 items-center gap-1.5 rounded-full border-[0.5px] border-line bg-surface px-3 py-px text-[13px] text-ink">
          <span aria-hidden="true" className="inline-flex items-end gap-[3px]">
            {[0, 1, 2].map((i) => (
              <span key={i} className="size-[5px] animate-bounce rounded-full bg-ink-muted" style={{ animationDelay: `${i * 140}ms`, animationDuration: "1s" }} />
            ))}
          </span>
          <span className="truncate">
            <span className="font-medium text-ink">{text.replace(/ (is|are) typing$/, "")}</span>
            {text.match(/ (is|are) typing$/)?.[0] ?? ""}…
          </span>
        </span>
      )}
    </div>
  );
}
