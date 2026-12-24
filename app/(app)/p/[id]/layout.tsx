import type { Metadata } from "next";
import { cacheLife } from "next/cache";
import type { ReactNode } from "react";
import { postOg } from "@/server/services/og.service";
import { ogMetadata } from "@/lib/share-metadata";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  // what a signed-out visitor could see (the plain private card for private, 18+ and explicit posts), cached like
  // communities; only the community shows, never who posted it
  "use cache";
  cacheLife("minutes");
  const { id } = await params;
  return ogMetadata(await postOg(id), { type: "article" });
}

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
