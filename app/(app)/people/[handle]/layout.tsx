import type { Metadata } from "next";
import { cacheLife } from "next/cache";
import type { ReactNode } from "react";
import { ogMetadata } from "@/lib/share-metadata";
import { profileOg } from "@/server/services/og.service";

export async function generateMetadata({ params }: { params: Promise<{ handle: string }> }): Promise<Metadata> {
  // public data only (a hidden profile shows just the name), so it's cached like events and communities
  "use cache";
  cacheLife("minutes");
  const { handle } = await params;
  // a hidden, blocked or restricted profile: the plain private card
  return ogMetadata(await profileOg(handle), { type: "profile" });
}

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
