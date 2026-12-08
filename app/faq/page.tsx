import type { Metadata } from "next";
import Link from "next/link";
import PublicPageNavigation from "@/app/components/PublicPageNavigation";
import TranslatedText from "@/app/components/TranslatedText";

export const metadata: Metadata = {
  title: "Batchlogg FAQ",
  description: "Answers to common questions about Batchlogg Premium subscriptions and refunds.",
  alternates: { canonical: "/faq" },
};

export default function FAQPage() {
  return (
    <main className="flex min-h-screen justify-center px-6 py-12 text-white">
      <article className="h-fit w-full max-w-3xl rounded-xl border border-white/10 bg-black/60 p-6 sm:p-8">
        <PublicPageNavigation current="faq" />
        <h1 className="text-center text-3xl font-bold text-green-300">
          <TranslatedText text="Frequently asked questions" />
        </h1>
        <div className="mt-8 space-y-6 text-sm leading-7 text-white/80">
          <section>
            <h2 className="text-lg font-semibold text-green-200"><TranslatedText text="How do I cancel Premium?" /></h2>
            <p className="mt-2">
              <TranslatedText text="Sign in and open the Premium page to cancel through Stripe. Cancellation timing depends on your subscription and Stripe settings. Cancellation does not automatically refund a payment." />
            </p>
          </section>
          <section>
            <h2 className="text-lg font-semibold text-green-200"><TranslatedText text="How do I request a refund?" /></h2>
            <p className="mt-2">
              <TranslatedText text="Sign in, open the Premium page, and select the payment and reason for your refund request. If your payment is missing, contact us through Settings." />
            </p>
            <p className="mt-2">
              <TranslatedText text="Refund requests are reviewed case by case. Applicable consumer rights are not affected." />
            </p>
            <p className="mt-2">
              <TranslatedText text="Requesting a refund does not cancel your subscription. Cancel separately to stop future renewals." />
            </p>
          </section>
          <section>
            <h2 className="text-lg font-semibold text-green-200"><TranslatedText text="How can I track a refund request?" /></h2>
            <p className="mt-2">
              <TranslatedText text="Your request status appears on the Premium page. We also send an in-app notification when it changes, and an email when email notifications are enabled." />
            </p>
          </section>
          <Link href="/premium" className="inline-block font-semibold text-green-200 underline">
            <TranslatedText text="View plans and billing" />
          </Link>
        </div>
      </article>
    </main>
  );
}
