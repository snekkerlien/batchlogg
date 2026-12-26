import type { Metadata } from "next";
import Link from "next/link";
import SiteGuide from "@/app/components/SiteGuide";
import PublicPageNavigation from "@/app/components/PublicPageNavigation";
import ProRequirement from "@/app/components/ProRequirement";
import TranslatedText from "@/app/components/TranslatedText";

export const metadata: Metadata = {
  title: "Batchlogg Connect",
  description:
    "Connect hydrometers, brewing systems and other brewing equipment to your batches with Batchlogg Connect.",
  alternates: { canonical: "/connect" },
};

const cardClassName =
  "rounded-2xl border border-white/10 bg-white/[0.04] p-5 text-left sm:p-6";
const installerUrl =
  "https://github.com/snekkerlien/batchlogg/releases/download/connect-updates/Batchlogg-Connect-Windows-x64.exe";

export default function ConnectPage() {
  return (
    <main className="flex min-h-screen justify-center px-4 py-8 text-white sm:px-6 sm:py-12">
      <article className="relative h-fit w-full max-w-4xl rounded-3xl border border-white/10 bg-zinc-950/85 p-4 pt-16 shadow-2xl backdrop-blur-md sm:p-8 sm:pt-16">
        <SiteGuide page="connect" />
        <div className="absolute left-4 right-4 top-4 sm:left-8 sm:right-8">
          <PublicPageNavigation current="connect" />
        </div>

        <section
          aria-labelledby="connect-heading"
          className="rounded-2xl border border-white/10 bg-gradient-to-br from-green-300/[0.10] via-zinc-950 to-black px-5 py-9 text-center sm:px-10 sm:py-12"
        >
          <p className="mb-3 inline-flex rounded-full border border-green-200/20 bg-black/25 px-3 py-1 text-xs font-semibold uppercase tracking-[0.18em] text-green-100/80">
            <TranslatedText text="Batchlogg Connect for Windows" />
          </p>
          <h1
            id="connect-heading"
            className="mx-auto max-w-2xl text-3xl font-bold tracking-tight text-green-300 sm:text-4xl"
          >
            <TranslatedText text="Connect your brewing equipment to Batchlogg." />
          </h1>
          <p className="mx-auto mt-4 max-w-2xl text-base leading-7 text-white/70">
            <TranslatedText text="Batchlogg Connect links the equipment in your brewery to your batches. Readings from hydrometers today, and from brewing systems, controllers and sensors as support grows, are logged to the right batch automatically." />
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-2 text-sm">
            <span className="rounded-full border border-white/15 bg-black/25 px-3 py-1.5 text-white/75">
              <TranslatedText text="Windows companion app" />
            </span>
            <span className="rounded-full border border-green-200/20 bg-green-300/[0.08] px-3 py-1.5 text-green-100">
              <ProRequirement />
            </span>
          </div>
        </section>

        <section
          aria-labelledby="connect-features-heading"
          className="mt-8"
        >
          <h2
            id="connect-features-heading"
            className="mb-4 text-center text-2xl font-bold text-white"
          >
            <TranslatedText text="What you can connect" />
          </h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className={cardClassName}>
              <h3 className="text-lg font-semibold text-green-200">
                <TranslatedText text="Supported devices" />
              </h3>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-6 text-white/85">
                <li><TranslatedText text="Tilt and Tilt Pro (Bluetooth)" /></li>
                <li><TranslatedText text="iSpindel and GravityMon (Wi-Fi)" /></li>
                <li><TranslatedText text="RAPT Pill and RAPT temperature controllers (RAPT Data Streams)" /></li>
                <li><TranslatedText text="BrewPiLess, Brewblox and Inkbird ITC-308 Wi-Fi temperature controllers (experimental)" /></li>
                <li><TranslatedText text="KegMaster KegScale KS-1 (Bluetooth)" /></li>
                <li><TranslatedText text="Kegtron Gen 1 keg flow meters (Bluetooth, experimental)" /></li>
                <li><TranslatedText text="Up to four USB or Wi-Fi cameras (BrewCam; Wi-Fi cameras are experimental)" /></li>
              </ul>
              <p className="mt-2 text-sm leading-6 text-white/70">
                <TranslatedText text="Connect also accepts gravity readings from devices that send Brewfather Custom Stream data over Wi-Fi." />
              </p>
              <p className="mt-2 text-sm leading-6 text-white/70">
                <TranslatedText text="Connect queues readings while offline and uploads them when it reconnects." />
              </p>
              <Link href="/connect/guides" className="mt-3 inline-block text-sm font-semibold text-green-300 underline underline-offset-2 hover:text-green-200">
                <TranslatedText text="Setup guides" />
              </Link>
            </div>
            <div className={cardClassName}>
              <h3 className="text-lg font-semibold text-green-200">
                <TranslatedText text="Live BrewCam video" />
              </h3>
              <p className="mt-2 text-sm leading-6 text-white/70">
                <TranslatedText text="Share live video from up to four USB or Wi-Fi cameras across your batches. Connect finds many Wi-Fi cameras by itself, but support for them is experimental. Video goes directly to your browser when possible, or through an encrypted relay when a network blocks direct connections. It is never stored or recorded." />
              </p>
            </div>
            <div className={cardClassName}>
              <h3 className="text-lg font-semibold text-green-200">
                <TranslatedText text="Brewing systems, planned" />
              </h3>
              <p className="mt-2 text-sm leading-6 text-white/70">
                <TranslatedText text="Follow mash and boil temperatures, steps and timers from all-in-one brewing systems, so brew day is logged as it happens." />
              </p>
            </div>
            <div className={cardClassName}>
              <h3 className="text-lg font-semibold text-green-200">
                <TranslatedText text="Fermentation control and sensors, planned" />
              </h3>
              <p className="mt-2 text-sm leading-6 text-white/70">
                <TranslatedText text="Connect more temperature controllers and other sensors, and log them next to your gravity readings." />
              </p>
            </div>
          </div>
        </section>

        <section
          aria-labelledby="connect-steps-heading"
          className="mt-8 rounded-2xl border border-white/10 bg-black/30 p-5 sm:p-7"
        >
          <h2
            id="connect-steps-heading"
            className="text-xl font-semibold text-green-200"
          >
            <TranslatedText text="How it works" />
          </h2>
          <ol className="mt-4 grid gap-3 text-sm leading-6 text-white/75 sm:grid-cols-3">
            <li className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
              <span className="mb-2 block font-semibold text-white">
                <TranslatedText text="1. Install Connect on your Windows computer." />
              </span>
            </li>
            <li className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
              <span className="mb-2 block font-semibold text-white">
                <TranslatedText text="2. Sign in with your Batchlogg Pro account." />
              </span>
            </li>
            <li className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
              <span className="mb-2 block font-semibold text-white">
                <TranslatedText text="3. Open a batch in Batchlogg and connect its devices." />
              </span>
            </li>
          </ol>
          <p className="mt-4 text-sm leading-6 text-white/60">
            <TranslatedText text="Connect sends the latest reading from every device it finds. Readings are added to a batch only after you connect the device to it in Batchlogg." />
          </p>
        </section>

        <section
          aria-labelledby="connect-release-heading"
          className="mt-8 rounded-2xl border border-amber-200/20 bg-amber-200/[0.05] p-5 text-center sm:p-7"
        >
          <h2
            id="connect-release-heading"
            className="text-xl font-semibold text-amber-100"
          >
            <TranslatedText text="Download Batchlogg Connect" />
          </h2>
          <p className="mx-auto mt-2 max-w-2xl text-sm leading-6 text-white/70">
            <TranslatedText text="The installer is unsigned, so Windows may show a SmartScreen warning." />
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            <a
              href={installerUrl}
              className="inline-flex min-h-11 items-center justify-center rounded-xl border border-green-200/30 bg-green-500 px-5 py-2.5 font-semibold text-zinc-950 transition hover:bg-green-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-200"
            >
              <TranslatedText text="Download for Windows (64-bit)" />
            </a>
            <Link
              href="/premium"
              className="inline-flex min-h-11 items-center justify-center rounded-xl border border-white/15 bg-white/[0.06] px-5 py-2.5 font-semibold text-white transition hover:bg-white/[0.12] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-200"
            >
              <TranslatedText text="Explore Pro access" />
            </Link>
            <Link
              href="/contact"
              className="inline-flex min-h-11 items-center justify-center rounded-xl border border-white/20 bg-white/[0.06] px-5 py-2.5 font-semibold text-white transition hover:bg-white/[0.12] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              <TranslatedText text="Contact us" />
            </Link>
          </div>
        </section>
      </article>
    </main>
  );
}
