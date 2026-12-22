"use client";

import { CommunitiesHome } from "@/components/domain/home/CommunitiesHome";
import { useAuth } from "@/components/providers/AuthProvider";

/**
 * Home: the same for everyone, signed in or out (Dec 2026: the For you / Popular feed home is gone): events coming up
 * where you are, communities for you, your communities and kliques. Signed out, the things that need an account
 * (Going, Join, Start a klique) ask to sign in first.
 */
export default function HomePage() {
  const { status } = useAuth();
  if (status === "loading") return <div className="min-h-dvh" aria-busy="true" />;
  return <CommunitiesHome />;
}
