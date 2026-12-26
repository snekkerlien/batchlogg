import "./globals.css";
import type { ReactNode } from "react";
import type { Metadata } from "next";
import ClientLayout from "./(ui)/ClientLayout";
import Background from "./Background";
import { ACCENT_STARTUP_SCRIPT } from "@/lib/theme/accentColor";

export const metadata: Metadata = {
  metadataBase: new URL("https://batchlogg.com"),
  verification: process.env.GOOGLE_SITE_VERIFICATION?.trim()
    ? { google: process.env.GOOGLE_SITE_VERIFICATION.trim() }
    : undefined,
  applicationName: "Batchlogg",
  title: {
    default: "Batchlogg",
    template: "%s | Batchlogg",
  },
  icons: {
    icon: "/favicon.ico?v=20261025",
  },
  description:
    "Track brewing batches, refine recipes, manage inventory, calculate ABV, and connect with other brewers using Batchlogg.",
  openGraph: {
    type: "website",
    siteName: "Batchlogg",
  },
  twitter: {
    card: "summary",
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // The script below sets the color on this element before React starts.
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* BLOCK MICROSOFT COPILOT */}
        <meta name="copilot" content="no-assist" />
        <script dangerouslySetInnerHTML={{ __html: ACCENT_STARTUP_SCRIPT }} />
      </head>

      <body className="min-h-screen bg-black text-white antialiased relative overflow-x-hidden">
        <Background>
          <ClientLayout>
            {children}
          </ClientLayout>
        </Background>
      </body>
    </html>
  );
}
