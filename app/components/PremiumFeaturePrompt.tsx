import Link from "next/link";
import TranslatedText from "@/app/components/TranslatedText";

export default function PremiumFeaturePrompt({
  feature,
  description,
  benefits,
}: {
  feature: string;
  description: string;
  benefits: string[];
}) {
  return (
    <aside className="rounded-xl border border-green-400/25 bg-[color-mix(in_srgb,var(--user-accent)_14%,#0a0a0a)] p-5 text-left shadow-lg shadow-black/40">
      <p className="text-xs font-semibold uppercase tracking-wide text-green-200/70">
        <TranslatedText text="Premium feature" />
      </p>
      <h2 className="mt-1 text-lg font-semibold text-green-100">
        {feature} <TranslatedText text="is included with Premium" />
      </h2>
      <p className="mt-2 text-sm leading-6 text-white/75">{description}</p>
      <ul className="mt-3 space-y-1 text-sm text-white/70">
        {benefits.map((benefit) => (
          <li key={benefit}>• {benefit}</li>
        ))}
      </ul>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Link
          href="/premium"
          className="rounded-lg border border-green-300/30 bg-green-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-green-600"
        >
          <TranslatedText text="See Premium plan" />
        </Link>
        <span className="text-sm text-white/70">
          <TranslatedText text="$4.99 USD/month, before applicable VAT" />
        </span>
      </div>
      <p className="mt-2 text-xs text-white/50">
        <TranslatedText text="Applicable VAT is calculated at checkout; you’ll see the final total before payment." />
      </p>
    </aside>
  );
}
