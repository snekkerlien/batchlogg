import type { Metadata } from "next";
import { notFound } from "next/navigation";
import PageHeading from "@/app/components/PageHeading";
import PublicPageNavigation from "@/app/components/PublicPageNavigation";
import RecipePresentation from "@/app/components/RecipePresentation";
import TranslatedText from "@/app/components/TranslatedText";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

const SHARE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export default async function SharedRecipePage({
  params,
}: {
  params: { token: string };
}) {
  if (!SHARE_TOKEN_PATTERN.test(params.token)) notFound();

  const { serviceRole } = supabaseServer();
  const { data: link, error: linkError } = await serviceRole
    .from("recipe_share_links")
    .select("recipe_id, owner_id")
    .eq("token", params.token)
    .is("revoked_at", null)
    .maybeSingle();
  if (linkError) {
    console.error("Could not load private recipe share link", linkError);
    throw new Error("Could not load shared recipe");
  }
  if (!link) notFound();

  const { data: recipe, error: recipeError } = await serviceRole
    .from("recipes")
    .select("*")
    .eq("id", link.recipe_id)
    .eq("user_id", link.owner_id)
    .maybeSingle();
  if (recipeError) {
    console.error("Could not load recipe for private share link", recipeError);
    throw new Error("Could not load shared recipe");
  }
  if (!recipe) notFound();

  return (
    <main className="min-h-screen px-4 pb-10 pt-12 text-white sm:px-6">
      <div className="mx-auto w-full max-w-4xl rounded-xl border border-white/10 bg-black/60 p-5 pt-16 backdrop-blur-md sm:p-8">
        <PublicPageNavigation current="profiles" />
        <PageHeading
          title={recipe.name || "Recipe"}
          subtitle={<TranslatedText text="A private recipe shared by link." />}
        />
        <p className="mb-6 text-center text-sm text-white/60">
          <TranslatedText text="Anyone with this link can view the recipe." />
        </p>
        <RecipePresentation recipe={recipe} />
      </div>
    </main>
  );
}
