import type { Metadata } from "next";
import HomeLandingContent from "@/app/HomeLandingContent";

export const metadata: Metadata = {
  title: { absolute: "Batchlogg — Brewing workspace" },
  description:
    "Track every brew from recipe to first pour. Follow fermentation, keep inventory ready, and learn from every batch.",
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
  robots: {
    index: false,
    follow: false,
  },
};

export default function VisitCardPage() {
  return <HomeLandingContent signupSource="visit_card" />;
}
