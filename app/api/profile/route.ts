export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { canUsePremium, canUsePro } from "@/lib/auth/plan";

export async function GET(request: NextRequest) {
  const authHeader = request.headers.get("Authorization") ?? "";
  const token = authHeader.startsWith("Bearer ")
    ? authHeader.slice("Bearer ".length)
    : "";

  if (!token) {
    return NextResponse.json(
      { error: "Missing token", username: null },
      { status: 401 }
    );
  }

  // ✔ anon-key (ikke service role)
  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    }
  );

  const {
    data: { user },
  } = await supabase.auth.getUser(token);

  if (!user) {
    return NextResponse.json(
      { error: "Invalid token", username: null },
      { status: 401 }
    );
  }

  const serviceRole = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    }
  );

  const { data: profile, error: profileError } = await serviceRole
    .from("profiles")
    .select("username, is_public, avatar_url, snus_is_true, can_manage_kegs, theme_accent_color, membership_status, account_tier, premium_grant_source, stripe_subscription_status, created_at, profile_banner, featured_recipe_id, preferred_unit_system, preferred_language, use_inventory_for_batches, batch_reminders_enabled, games_enabled, guides_enabled, onboarding_completed")
    .eq("id", user.id)
    .single();

  if (profileError) {
    console.error("Could not load authenticated user's profile", profileError);
    return NextResponse.json(
      { error: "Could not load profile" },
      { status: profileError.code === "PGRST116" ? 404 : 500 }
    );
  }

  return NextResponse.json({
    username: profile.username,
    is_public: profile.is_public,
    avatar_url: profile.avatar_url,
    snus_is_true: profile.snus_is_true,
    can_manage_kegs: profile.can_manage_kegs === true,
    theme_accent_color: profile.theme_accent_color,
    preferred_unit_system: profile.preferred_unit_system,
    preferred_language: profile.preferred_language,
    use_inventory_for_batches: profile.use_inventory_for_batches,
    batch_reminders_enabled: profile.batch_reminders_enabled,
    games_enabled: profile.games_enabled === true,
    guides_enabled: profile.guides_enabled !== false,
    onboarding_completed: profile.onboarding_completed,
    membership_status: profile.membership_status,
    account_tier: profile.account_tier,
    has_premium_access: await canUsePremium(
      serviceRole,
      profile.account_tier,
      profile.membership_status
    ),
    has_pro_access: await canUsePro(
      serviceRole,
      profile.account_tier,
      profile.membership_status
    ),
    premium_grant_source: profile.premium_grant_source,
    stripe_subscription_status: profile.stripe_subscription_status,
    profile_banner: profile.profile_banner,
    featured_recipe_id: profile.featured_recipe_id,
  });
}
