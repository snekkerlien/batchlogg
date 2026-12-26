import Image from "next/image";
import Link from "next/link";
import BackToTop from "./BackToTop";
import TranslatedText from "./TranslatedText";

const GROUPS = [
  {
    title: "Explore",
    links: [
      ["/connect", "Batchlogg Connect"],
      ["/recipes", "Public recipes"],
      ["/abv-tools", "ABV tools"],
      ["/download-app", "Download desktop app"],
    ],
  },
  {
    title: "Help",
    links: [
      ["/faq", "FAQ"],
      ["/contact", "Contact"],
      ["/changelog", "Changelogs"],
    ],
  },
  {
    title: "Information",
    links: [
      ["/about", "About"],
      ["/privacy", "Privacy Policy"],
      ["/terms", "Terms of Service"],
    ],
  },
] as const;

const linkClass =
  "inline-flex min-h-7 items-center rounded transition hover:text-green-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-300";

// The guide button floats over the bottom right corner of the page. Phones have space for it below
// the footer's text, and on wider screens only the centered copyright line is that far down.
export default function SiteFooter() {
  return (
    <footer className="relative z-10 mt-12 w-full bg-black/30 text-center text-sm text-white/80 [text-shadow:0_1px_3px_rgb(0_0_0/80%)] md:text-left">
      <div aria-hidden="true" className="h-px bg-gradient-to-r from-transparent via-green-400/50 to-transparent" />
      <div className="mx-auto max-w-5xl px-6 pb-16 pt-7 md:pb-5">
        <BackToTop />
        <div className="grid grid-cols-2 gap-x-4 gap-y-5 md:flex md:justify-between md:gap-x-8">
          <div className="col-span-2 md:max-w-52">
            <Link href="/" className="inline-flex items-center gap-2.5 text-lg font-bold text-white transition hover:text-green-200">
              <Image src="/batchlogg-logo.png" alt="" width={32} height={32} className="h-8 w-8 object-contain" />
              Batchlogg
            </Link>
            <p className="mt-2 leading-6">
              <TranslatedText text="Track every brew from recipe to first pour." />
            </p>
          </div>
          {GROUPS.map((group) => {
            // On phones the last group is a row across both columns.
            const isRow = group.title === "Information";
            return (
              <nav key={group.title} aria-labelledby={`footer-${group.title}`} className={isRow ? "col-span-2" : ""}>
                <h2
                  id={`footer-${group.title}`}
                  className={`text-xs font-semibold uppercase tracking-[0.18em] text-green-300 ${isRow ? "sr-only md:not-sr-only" : ""}`}
                >
                  <TranslatedText text={group.title} />
                </h2>
                <ul className={isRow ? "flex flex-wrap justify-center gap-x-5 md:mt-1.5 md:block" : "mt-1.5"}>
                  {group.links.map(([href, text]) => (
                    <li key={href}>
                      <Link href={href} className={linkClass}>
                        <TranslatedText text={text} />
                      </Link>
                    </li>
                  ))}
                </ul>
              </nav>
            );
          })}
        </div>
        <p className="mt-4 border-t border-white/15 pt-4 text-center text-xs text-white/70">
          © {new Date().getFullYear()} Batchlogg
        </p>
      </div>
    </footer>
  );
}
