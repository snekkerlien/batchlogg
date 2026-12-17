import type { Metadata } from "next";
import HomeLandingContent from "./HomeLandingContent";

export const metadata: Metadata = {
  title: { absolute: "Batchlogg — Brewing workspace" },
  description:
    "Track every brew from recipe to first pour. Follow fermentation, keep inventory ready, and learn from every batch.",
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    url: "https://batchlogg.com/",
    siteName: "Batchlogg",
    title: "Batchlogg — Brewing workspace",
    description:
      "Track every brew from recipe to first pour. Follow fermentation, keep inventory ready, and learn from every batch.",
  },
  twitter: {
    card: "summary",
    title: "Batchlogg — Brewing workspace",
    description:
      "Track every brew from recipe to first pour. Follow fermentation, keep inventory ready, and learn from every batch.",
  },
};

export default function Home() {
  return <HomeLandingContent />;
}
