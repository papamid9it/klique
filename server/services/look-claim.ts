/**
 * Buying shop look parts (Dec 2026): claim first, then charge, undo if the charge fails. The claim is one conditional
 * write ("only if none of these parts is owned yet"), so of two buys at the same moment (a double tap, two devices)
 * only one claims and only that one is charged; the other changes nothing and pays nothing.
 *
 * If the server stops after the claim and before the charge, the shop keeps the parts without paying: the buyer is
 * never charged for something they didn't get (the other order could take Hype and give nothing).
 */
export type ClaimResult = "bought" | "already" | "unpaid";
export async function claimThenCharge(o: { claim: () => Promise<boolean>; charge: () => Promise<boolean>; undo: () => Promise<void> }): Promise<ClaimResult> {
  if (!(await o.claim())) return "already";
  if (await o.charge()) return "bought";
  await o.undo();
  return "unpaid";
}
