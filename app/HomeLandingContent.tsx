import Link from "next/link";
import type { ReactNode } from "react";
import HomeAuthActions from "./HomeAuthActions";
import HomeWorkflow from "./HomeWorkflow";
import TranslatedText from "./components/TranslatedText";

const homepageStructuredData = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: "Batchlogg",
  applicationCategory: "LifestyleApplication",
  operatingSystem: "Web browser",
  url: "https://batchlogg.com/",
  description:
    "A brewing workspace for recipes, fermentation tracking, inventory, and batch history.",
  offers: {
    "@type": "Offer",
    price: "0",
    priceCurrency: "USD",
  },
};

const icon = (path: ReactNode) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{path}</svg>
);

const exploreLinks = [
  {
    href: "/recipes",
    title: "Public brewing recipes",
    text: "Browse recipes their brewers have chosen to share publicly.",
    cta: "Browse recipes →",
    icon: icon(<><path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z" /><path d="M4 19V5" /></>),
  },
  {
    href: "/abv-tools",
    title: "Brewing calculators",
    text: "Calculate ABV, dilution, target strength, original gravity, and bottle counts.",
    cta: "Open ABV tools →",
    icon: icon(<><rect x="5" y="3" width="14" height="18" rx="2" /><path d="M8 7h8M8 12h2M14 12h2M8 16h2M14 16h2" /></>),
  },
  {
    href: "/community/forum",
    title: "Community forum",
    text: "Read brewing discussions without signing in. Create a free account to post or reply.",
    cta: "Explore discussions →",
    icon: icon(<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" />),
  },
  {
    href: "/connect",
    title: "Batchlogg Connect",
    text: "Connect your brewing equipment to Batchlogg.",
    cta: "Download Batchlogg Connect",
    icon: icon(<><rect x="3" y="6" width="18" height="13" rx="2" /><path d="m9 6 1.5-2h3L15 6" /><circle cx="12" cy="12.5" r="3" /></>),
  },
  {
    href: "/contact",
    title: "Questions and feedback",
    text: "Find the right way to get in touch, with or without a Batchlogg account.",
    cta: "Contact Batchlogg →",
    icon: icon(<><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></>),
  },
];

export default function HomeLandingContent({
  signupSource,
}: {
  signupSource?: "visit_card";
}) {
  return (
    <main className="relative flex min-h-screen flex-col items-center justify-center px-6 py-12 text-white">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(homepageStructuredData).replace(/</g, "\\u003c"),
        }}
      />
      <div className="pointer-events-none absolute inset-0" aria-hidden="true">
        {[...Array(25)].map((_, index) => (
          <span
            key={index}
            className="bubble"
            style={{
              left: `${(index * 37) % 100}%`,
              animationDuration: `${3 + (index % 5)}s`,
              animationDelay: `${(index % 4) * 0.6}s`,
              width: `${4 + (index % 3) * 3}px`,
              height: `${4 + (index % 3) * 3}px`,
            }}
          />
        ))}
      </div>

      <section className="relative z-10 w-full max-w-3xl space-y-6 rounded-2xl border border-white/10 bg-black/40 p-8 text-center backdrop-blur-md sm:p-10">
        <h1 className="text-5xl font-bold text-green-300">Batchlogg</h1>
        <p className="mx-auto max-w-2xl text-lg opacity-80">
          <TranslatedText text="Track every brew from recipe to first pour. Manage recipes, monitor fermentation, track inventory and improve every batch over time." />
        </p>
        <HomeAuthActions signupSource={signupSource} />
      </section>

      <section
        aria-labelledby="workflow-heading"
        className="relative z-10 mt-8 w-full max-w-4xl rounded-2xl border border-white/10 bg-black/40 px-4 py-6 text-center backdrop-blur-md sm:p-8"
      >
        <h2 id="workflow-heading" className="text-2xl font-bold text-green-300 sm:text-3xl">
          <TranslatedText text="Follow Your Batch" />
        </h2>
        <p className="mx-auto mt-3 max-w-2xl text-white/75">
          <TranslatedText text="Follow one Pale Ale from the first idea to a better second batch. Choose a step to see what Batchlogg does along the way." />
        </p>
        <HomeWorkflow signupSource={signupSource} />
        <p className="mx-auto mt-8 max-w-xl text-sm text-white/60">
          <TranslatedText text="Every batch tells a story. Batchlogg helps you track it, learn from it and brew better next time." />
        </p>
      </section>

      <section
        aria-labelledby="explore-heading"
        className="relative z-10 mt-8 w-full max-w-4xl rounded-2xl border border-white/10 bg-black/40 p-6 backdrop-blur-md sm:p-8"
      >
        <h2 id="explore-heading" className="mb-6 text-center text-2xl font-bold text-green-300 sm:text-3xl">
          <TranslatedText text="Explore Batchlogg — no account needed" />
        </h2>
        <ul className="public-explore-grid grid gap-4 sm:grid-cols-2">
          {exploreLinks.map((item) => (
            <li key={item.href}>
              <Link
                href={item.href}
                className="group flex h-full gap-4 rounded-xl border border-white/10 bg-white/5 p-5 transition hover:-translate-y-0.5 hover:border-green-300/40 hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-green-300"
              >
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-green-500/10 text-green-300 transition group-hover:bg-green-500/20">
                  {item.icon}
                </span>
                <span className="min-w-0">
                  <span className="block text-lg font-semibold"><TranslatedText text={item.title} /></span>
                  <span className="mt-1 block text-sm text-white/70"><TranslatedText text={item.text} /></span>
                  <span className="mt-3 inline-block text-sm font-semibold text-green-300 transition group-hover:translate-x-1">
                    <TranslatedText text={item.cta} />
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
