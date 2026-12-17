export const runtime = "nodejs";

import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";
import { isFeatureEnabled } from "@/lib/features/toggles";
import { getMembershipRole } from "@/lib/auth/permissions";

export async function GET() {
  const { supabase } = await supabaseServer();

  try {
    const { data: { user } } = await supabase.auth.getUser();
    const role = await getMembershipRole(supabase, user);
    const [businessEnabled, breweryReviewsEnabled, academyEnabled, taproomEnabled] =
      await Promise.all([
        isFeatureEnabled(supabase, "business-accounts"),
        isFeatureEnabled(supabase, "brewery-reviews"),
        isFeatureEnabled(supabase, "brewing-academy"),
        isFeatureEnabled(supabase, "taproom"),
      ]);

    return NextResponse.json({
      "business-accounts": businessEnabled || role === "developer",
      "brewery-reviews": breweryReviewsEnabled || role === "developer",
      "brewing-academy": academyEnabled || role === "developer",
      taproom: taproomEnabled || role === "developer",
    });
  } catch (error) {
    console.error("Error fetching feature toggles:", error);
    return NextResponse.json(
      {
        error: "Failed to fetch feature toggles",
        "business-accounts": false,
        "brewery-reviews": false,
        "brewing-academy": false,
        taproom: false,
      },
      { status: 500 }
    );
  }
}
