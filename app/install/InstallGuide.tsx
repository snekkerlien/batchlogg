"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { useTranslation } from "@/lib/i18n/useTranslation";

type MobilePlatform = "ios" | "android";

export default function InstallGuide() {
  const { t } = useTranslation();
  const [platform, setPlatform] = useState<MobilePlatform | null>(null);

  return (
    <main className="min-h-screen px-4 pb-10 pt-12 text-white sm:px-6 sm:pb-16">
      <article className="mx-auto max-w-2xl rounded-3xl border border-white/10 bg-zinc-950/90 p-6 shadow-2xl backdrop-blur-md sm:p-10">
        <header className="text-center">
          <Image
            src="/batchlogg-logo.png"
            alt=""
            width={72}
            height={72}
            className="mx-auto rounded-2xl bg-white p-2"
            priority
          />
          <p className="mt-5 text-xs font-semibold uppercase tracking-[0.2em] text-green-300">
            Batchlogg
          </p>
          <h1 className="mt-2 text-3xl font-bold text-green-300 sm:text-4xl">
            {t("Keep Batchlogg on your home screen")}
          </h1>
          <p className="mx-auto mt-4 max-w-lg text-sm leading-6 text-white/75 sm:text-base">
            {t("Add a shortcut to Batchlogg so your brewing workspace is easy to find. No app store needed.")}
          </p>
        </header>

        <div className="mt-8 text-center">
          <h2 className="text-lg font-semibold">{t("Choose your device")}</h2>
          <div className="mt-3 flex flex-wrap justify-center gap-3">
            {(["ios", "android"] as const).map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={platform === option}
                onClick={() => setPlatform(option)}
                className={`min-h-11 rounded-lg border px-5 py-2 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${
                  platform === option
                    ? "border-green-300 bg-green-500/20 text-green-200"
                    : "border-white/20 bg-white/5 text-white hover:bg-white/10"
                }`}
              >
                {option === "ios" ? "iPhone / iPad" : "Android"}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-6 space-y-6">
          {platform === "ios" && (
            <section aria-labelledby="ios-heading" className="rounded-2xl border border-white/10 bg-white/5 p-5 sm:p-6">
              <h2 id="ios-heading" className="text-xl font-semibold text-green-200">iPhone / iPad</h2>
              <ol className="mt-4 list-decimal space-y-3 pl-5 text-sm leading-6 text-white/85">
                <li>{t("Open Batchlogg in Safari, then tap the Share button.")}</li>
                <li>{t("Scroll down and tap Add to Home Screen. You may need to tap Edit Actions to add it to the menu.")}</li>
                <li>{t("If Open as Web App is available, turn it on, then tap Add.")}</li>
              </ol>
            </section>
          )}
          {platform === "android" && (
            <section aria-labelledby="android-heading" className="rounded-2xl border border-white/10 bg-white/5 p-5 sm:p-6">
              <h2 id="android-heading" className="text-xl font-semibold text-green-200">Android</h2>
              <ol className="mt-4 list-decimal space-y-3 pl-5 text-sm leading-6 text-white/85">
                <li>{t("Open Batchlogg in Chrome, then tap the three-dot menu.")}</li>
                <li>{t("Tap Add to Home screen or Install app, then follow the prompts.")}</li>
                <li>{t("Confirm the name and add Batchlogg to your home screen.")}</li>
              </ol>
            </section>
          )}
        </div>
        {platform && (
          <p className="mt-6 text-xs leading-5 text-white/60">
            {t("Menu names can vary by device and browser version. A home-screen shortcut may open in your browser.")}
          </p>
        )}
        <div className="mt-8 text-center">
          <Link
            href="/"
            className="inline-flex min-h-11 items-center justify-center rounded-lg bg-green-500 px-5 py-2 font-semibold text-black hover:bg-green-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            {t("Go to main site")}
          </Link>
        </div>
      </article>
    </main>
  );
}
