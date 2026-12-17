import Link from "next/link";
import TranslatedText from "./TranslatedText";
import { useFeatureVisibility } from "@/lib/features/useFeatureVisibility";

export default function PublicNavigationLinks({
  className = "flex flex-wrap items-center gap-x-4 gap-y-2 text-white/75",
  showAuthLinks = true,
}: {
  className?: string;
  showAuthLinks?: boolean;
}) {
  const features = useFeatureVisibility();
  return (
    <div className={className}>
      <Link href="/" className="hover:text-white hover:underline">
        <TranslatedText text="Back to homepage" />
      </Link>
      <Link href="/about" className="hover:text-white hover:underline">
        <TranslatedText text="About" />
      </Link>
      <Link href="/connect" className="hover:text-white hover:underline">
        <TranslatedText text="Batchlogg Connect" />
      </Link>
      <Link href="/contact" className="hover:text-white hover:underline">
        <TranslatedText text="Contact" />
      </Link>
      <Link href="/recipes" className="hover:text-white hover:underline">
        <TranslatedText text="Public recipes" />
      </Link>
      {features["brewery-reviews"] && (
        <Link href="/business" className="hover:text-white hover:underline">
          <TranslatedText text="Beer & Brewing Reviews" />
        </Link>
      )}
      <Link href="/abv-tools" className="hover:text-white hover:underline">
        <TranslatedText text="ABV tools" />
      </Link>
      {showAuthLinks && (
        <>
          <Link href="/auth/login" className="hover:text-white hover:underline">
            <TranslatedText text="Log in" />
          </Link>
          <Link href="/auth/signup" className="hover:text-white hover:underline">
            <TranslatedText text="Sign up" />
          </Link>
        </>
      )}
    </div>
  );
}
