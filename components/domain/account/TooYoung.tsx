"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { useAuth } from "@/components/providers/AuthProvider";
import { MIN_AGE } from "@/lib/constants";
import { DeleteAccount } from "./DeleteAccount";

/**
 * An account whose date of birth says under 18 (made before sign-up checked it): Klique is for adults (the Terms), so
 * this is all it sees. It can sign out, or delete the account (always reachable, as the stores require).
 */
export function TooYoung() {
  const { user, signOut } = useAuth();
  const [deleting, setDeleting] = useState(false);
  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 px-6 py-10">
      <h1 className="text-[26px] font-extrabold leading-tight">Klique is for people {MIN_AGE} or older</h1>
      <p className="text-[15px] leading-relaxed text-ink-muted">The date of birth on this account says you’re under {MIN_AGE}, so it can’t be used. If that’s a mistake, contact Klique support.</p>
      {!deleting ? (
        <div className="flex flex-col gap-2">
          <Button onClick={() => void signOut()}>Sign out</Button>
          <Button variant="ghost" onClick={() => setDeleting(true)}>Delete this account</Button>
        </div>
      ) : user ? (
        <DeleteAccount me={user} />
      ) : null}
    </div>
  );
}
