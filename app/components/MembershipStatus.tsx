import { membershipLabel } from "@/lib/auth/membership";
import { hasPremiumEntitlement, hasProEntitlement } from "@/lib/auth/permissions";
import TranslatedText from "@/app/components/TranslatedText";

type MembershipStatusProps = {
  status?: string | null;
  tier?: string | null;
};

export default function MembershipStatus({
  status,
  tier,
}: MembershipStatusProps) {
  const label = membershipLabel(status);
  // Some roles include Premium or Pro without a paid plan.
  const planLabel = hasProEntitlement(tier, status)
    ? "Pro"
    : hasPremiumEntitlement(tier, status)
      ? "Premium"
      : "Free";

  return (
    <div className="mb-8 text-center">
      <p className="text-zinc-400 text-sm"><TranslatedText text="Membership status" /></p>
      <p className="font-semibold">{label}</p>
      <p className="mt-1 text-sm text-green-200">
        <TranslatedText text={planLabel} /> <TranslatedText text="tier" />
      </p>
    </div>
  );
}
