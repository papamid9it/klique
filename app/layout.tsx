import type { Metadata, Viewport } from "next";
import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import { Archivo } from "next/font/google";
import { Suspense, type ReactNode } from "react";
import { BootSplash } from "@/components/layout/BootSplash";
import { Providers } from "@/components/providers/Providers";
import { MOOD_BOOT_SCRIPT } from "@/components/providers/ThemeProvider";
import "./globals.css";
import "./motion.css";
import { WEB_DEFAULT_MOOD } from "@/lib/moods";

/** The heavy poster headings (Communities home's "LAGOS THIS WEEK"): Archivo Black, wide. */
const archivo = Archivo({ subsets: ["latin"], weight: ["900"], variable: "--font-archivo", display: "swap" });

export const metadata: Metadata = {
  metadataBase: new URL((process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/$/, "")),
  title: { default: "klique. — find your klique", template: "%s · klique." },
  description: "Discover communities, meet people in your scene and find real-life events in your city",
  applicationName: "klique.",
  // the home picture for any page without its own (Dec 2026: lib/og)
  openGraph: { type: "website", siteName: "klique.", locale: "en_NG", images: [{ url: "/og/v2/home", width: 1200, height: 630, type: "image/jpeg", alt: "Klique, find your klique" }] },
  twitter: { card: "summary_large_image", images: [{ url: "/og/v2/home", width: 1200, height: 630, type: "image/jpeg", alt: "Klique, find your klique" }] },
};

// the browser bars match the website's mood (ThemeProvider sets them once it knows light or dark; Dec 2026)
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#0a0a0a", colorScheme: "dark light" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" data-theme={WEB_DEFAULT_MOOD} data-square="" suppressHydrationWarning className={`${GeistSans.variable} ${GeistMono.variable} ${archivo.variable} select-none` }>
      <head>
        <script dangerouslySetInnerHTML={{ __html: MOOD_BOOT_SCRIPT }} />
        {/* stickers come from GIPHY: the connection is made early, so the first one doesn't wait for it */}
        <link rel="preconnect" href="https://media.giphy.com" />
        <link rel="dns-prefetch" href="https://api.giphy.com" />
      </head>
      <body>
        <Providers>
          <Suspense fallback={<BootSplash />}>{children}</Suspense>
        </Providers>
      </body>
    </html>
  );
}
