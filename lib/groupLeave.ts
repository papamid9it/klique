/*
 * What leaving a group costs, in plain words (Dec 2026, the approved leave pop-ups): the website and the app (copied to
 * the app's shared/ by `npm run sync`) say the same. A free group is invite-only, so coming back needs a new link or its
 * owner; a paid one says what happens to what they paid.
 */

type GroupLike = {
  name: string;
  price?: number | null;
  billing?: "once" | "monthly" | null;
  pass?: { until: string; autoRenew: boolean; short: boolean } | null;
  parent?: { name: string } | null;
};

const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

/** The pop-up's lines, one point each. `communityName`: when the group's own DTO doesn't carry it. */
export function groupLeaveLines(g: GroupLike, communityName?: string): string[] {
  const price = g.price ?? 0;
  const parent = g.parent?.name ?? communityName ?? "the community";
  if (price > 0 && g.billing === "monthly" && g.pass && +new Date(g.pass.until) > Date.now()) {
    const until = day(g.pass.until);
    return [`You lose access now, even though it's paid up to ${until}.`, "It won't renew. Nothing is refunded.", `Rejoin before ${until} for free. After that, it's ${price.toLocaleString("en-NG")} Hype a month again.`];
  }
  if (price > 0 && g.billing === "monthly") return ["You lose access now. Nothing is refunded.", `Coming back costs ${price.toLocaleString("en-NG")} Hype a month.`];
  if (price > 0) return [`You paid ${price.toLocaleString("en-NG")} Hype once. It stays yours: rejoin any time without paying again.`, `You stay in ${parent}.`];
  return [`Its rooms leave your list. You stay in ${parent}.`, "To come back you'll need a new invite link, or the group's owner to add you."];
}

/** "You're paid up to 12 Jan. Pay every month after that?": a monthly group joined again while auto-pay is off */
export const renewQuestion = (g: GroupLike) => (g.billing === "monthly" && g.pass && !g.pass.autoRenew && +new Date(g.pass.until) > Date.now() ? `You're paid up to ${day(g.pass.until)}. Pay every month after that?` : null);
