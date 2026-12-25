export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

import { supabaseServer } from "../../lib/supabase/supabaseServerFinal";
import { loadAllRows } from "../../lib/supabase/loadAllRows";
import MenuOverlay from "./MenuOverlay";
import BackButton from "./BackButton";
import ProfilesList from "./ProfilesList"; // ← NY
import PageHeading from "@/app/components/PageHeading";
import TranslatedText from "@/app/components/TranslatedText";

export default async function ProfilesPage() {
  const { supabase } = await supabaseServer();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return (
      <main className="min-h-screen flex items-center justify-center text-white">
        <h1 className="text-2xl font-bold"><TranslatedText text="You must be logged in" /></h1>
      </main>
    );
  }

  let otherProfiles;
  let favorites;
  try {
    [otherProfiles, favorites] = await Promise.all([
      loadAllRows((from, to) =>
        supabase
          .from("profiles")
          .select("id, username, avatar_url, membership_status")
          .eq("is_public", true)
          .not("username", "is", null)
          .order("username", { ascending: true })
          .order("id")
          .range(from, to)
      ),
      loadAllRows((from, to) =>
        supabase
          .from("profile_favorites")
          .select("favorite_profile_id")
          .eq("user_id", user.id)
          .order("favorite_profile_id")
          .range(from, to)
      ),
    ]);
  } catch (error) {
    console.error("Could not load community members", error);
    return (
      <main className="min-h-screen flex items-center justify-center text-red-400">
        <h1 className="text-2xl font-bold">
          <TranslatedText text="Error fetching profiles:" /> {(error as { message?: string }).message}
        </h1>
      </main>
    );
  }

  return (
    <main className="min-h-screen flex flex-col items-center px-6 py-12 text-white">
      <div className="relative w-full max-w-3xl rounded-xl border border-white/10 bg-black/60 p-6 pt-16 backdrop-blur-md sm:p-8 sm:pt-16">

        {/* MENU BUTTON */}
        <div className="absolute right-4 top-4 z-40">
          <MenuOverlay />
        </div>

        {/* BACK BUTTON */}
        <div className="absolute left-4 top-4 z-40">
          <BackButton />
        </div>

        <PageHeading
          title={<TranslatedText text="Community members" />}
          subtitle={<TranslatedText text="Explore the community and follow other brewers’ journeys." />}
        />

        <ProfilesList profiles={otherProfiles} favorites={favorites} />

      </div>
    </main>
  );
}
