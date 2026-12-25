"use client";

import PageHeading from "./PageHeading";
import PublicPageNavigation from "./PublicPageNavigation";
import type { LegalText } from "@/lib/legal/document";
import { useTranslation } from "@/lib/i18n/useTranslation";

/** Shows the privacy policy or the terms in the visitor's language. */
export default function LegalPage({ title, subtitle, text }: {
  title: string;
  subtitle: string;
  text: Record<"en" | "nb", LegalText>;
}) {
  const { t, language } = useTranslation();
  const { updated, sections } = text[language];
  return (
    <main className="flex min-h-screen flex-col items-center px-3 py-12 text-white sm:px-6">
      <div className="w-full max-w-3xl rounded-xl border border-white/10 bg-black/60 p-5 backdrop-blur-md sm:p-8">
        <PublicPageNavigation />
        <PageHeading title={title} subtitle={subtitle} />
        <p className="mb-8 text-center text-sm text-white/60">{t("Last updated:")} {updated}</p>
        {sections.map((section) => (
          <section key={section.title} className="mb-8 border-b border-white/10 pb-6 last:mb-0 last:border-0">
            <h2 className="mb-3 text-lg font-semibold text-green-300">{section.title}</h2>
            <div className="space-y-3 text-sm leading-relaxed text-zinc-300">
              {section.blocks.map((block, index) => {
                if (typeof block === "string") return <p key={index} className="[overflow-wrap:anywhere]">{block}</p>;
                if ("list" in block) {
                  return (
                    <ul key={index} className="list-disc space-y-2 pl-5">
                      {block.list.map((item) => <li key={item}>{item}</li>)}
                    </ul>
                  );
                }
                const [heading, ...rows] = block.table;
                return (
                  <table key={index} className="w-full border-collapse text-left">
                    <thead>
                      <tr>{heading.map((cell) => <th key={cell} scope="col" className="border-b border-white/20 py-2 pr-3 align-top font-semibold text-white">{cell}</th>)}</tr>
                    </thead>
                    <tbody>
                      {rows.map((row) => (
                        <tr key={row[0]}>{row.map((cell, column) => <td key={column} className="border-b border-white/10 py-2 pr-3 align-top">{cell}</td>)}</tr>
                      ))}
                    </tbody>
                  </table>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </main>
  );
}
