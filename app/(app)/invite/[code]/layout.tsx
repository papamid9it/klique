import type { Metadata } from "next";
import { cacheLife } from "next/cache";
import type { ReactNode } from "react";
import { ogMetadata } from "@/lib/share-metadata";
import { inviteOg } from "@/server/services/og.service";

export async function generateMetadata({ params }: { params: Promise<{ code: string }> }): Promise<Metadata> {
  // the same for everyone, so it's cached (refreshed within a minute) like a community's
  "use cache";
  cacheLife("minutes");
  const { code } = await params;
  // a working invite to a private community: its name, picture and members; anything else: the plain private card
  return ogMetadata(await inviteOg(code), { noindex: true });
}

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
