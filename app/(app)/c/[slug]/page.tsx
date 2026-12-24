import type { Metadata } from "next";
import { Suspense } from "react";
import { ogMetadata } from "@/lib/share-metadata";
import { qrOg } from "@/server/services/og.service";
import { QrView } from "./QrView";

/**
 * A community's QR link (getklique.app/c/<slug>, a private one's with ?k=<key>). Its preview in other apps: a public
 * community's card; a private one's name and picture only with its current key; a wrong or old key looks exactly like
 * no community at all (the plain private card), so nobody can try names.
 */
export async function generateMetadata({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }): Promise<Metadata> {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  return ogMetadata(await qrOg(slug, typeof sp.k === "string" ? sp.k.slice(0, 40) : null), { noindex: true });
}

export default function CommunityQrPage() {
  return (
    <Suspense fallback={null}>
      <QrView />
    </Suspense>
  );
}
