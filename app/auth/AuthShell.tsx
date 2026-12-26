import Link from "next/link";
import Image from "next/image";
import type { ReactNode } from "react";
import TranslatedText from "@/app/components/TranslatedText";

const benefits = [
  "Follow every vessel and fermentation stage",
  "Get reminders for the steps that matter",
  "Look back on your full batch history",
];

export const authInputClass =
  "w-full rounded-xl border border-white/20 bg-black/40 px-4 py-3 transition focus:border-green-400 focus:outline-none focus:ring-2 focus:ring-green-400/30 disabled:opacity-60";

export const authPrimaryButtonClass =
  "w-full rounded-xl bg-green-600 px-4 py-3 font-semibold text-white transition hover:bg-green-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-300 disabled:cursor-wait disabled:opacity-60";

export const authSecondaryButtonClass =
  "w-full rounded-xl border border-white/20 bg-white/5 px-4 py-3 font-semibold text-white transition hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-300 disabled:opacity-60";

export const authLinkClass =
  "text-sm font-medium text-green-300 underline-offset-4 transition hover:text-green-200 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-green-300";

export function AuthError({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={id} role="alert" className="rounded-lg border border-red-400/30 bg-red-500/10 px-3 py-2 text-center text-sm font-medium text-red-200">
      {children}
    </p>
  );
}

export default function AuthShell({
  title,
  subtitle,
  children,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  children: ReactNode;
}) {
  return (
    <main className="flex min-h-screen items-center justify-center px-6 py-10 text-white">
      <div className="grid w-full max-w-4xl overflow-hidden rounded-2xl border border-white/10 bg-black/60 shadow-2xl shadow-black/40 backdrop-blur-md lg:grid-cols-[1fr_1.05fr]">
        <aside className="hidden flex-col justify-between border-r border-white/10 bg-gradient-to-br from-green-900/40 to-transparent p-10 lg:flex">
          <div>
            <p className="text-3xl font-bold">Batchlogg</p>
            <p className="mt-4 text-xl font-semibold text-green-300">
              <TranslatedText text="Your brewing companion" />
            </p>
          </div>
          <div className="flex flex-1 items-center justify-center py-8">
            <Image
              src="/batchlogg-logo.png"
              alt=""
              width={160}
              height={160}
              priority
              className="h-40 w-40 object-contain drop-shadow-[0_18px_22px_rgba(0,0,0,0.85)]"
            />
          </div>
          <ul className="space-y-3 text-sm text-white/80">
            {benefits.map((benefit) => (
              <li key={benefit} className="flex gap-2">
                <span aria-hidden="true" className="text-green-300">✓</span>
                <span><TranslatedText text={benefit} /></span>
              </li>
            ))}
          </ul>
        </aside>

        <section className="p-6 sm:p-10">
          <Link href="/" prefetch={false} className="mb-6 inline-flex items-center gap-1.5 text-sm text-white/65 transition hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-green-300">
            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m15 18-6-6 6-6" />
            </svg>
            <TranslatedText text="Back to homepage" />
          </Link>
          <div className="mb-4 flex items-center gap-2 lg:hidden">
            <Image
              src="/batchlogg-logo.png"
              alt=""
              width={36}
              height={36}
              priority
              className="h-9 w-9 object-contain brightness-0 invert"
            />
            <p className="text-2xl font-bold">Batchlogg</p>
          </div>
          <h1 className="mt-1 text-3xl font-bold text-green-300 lg:mt-0">{title}</h1>
          {subtitle && <p className="mt-2 text-white/70">{subtitle}</p>}
          <div className="mt-6">{children}</div>
        </section>
      </div>
    </main>
  );
}
