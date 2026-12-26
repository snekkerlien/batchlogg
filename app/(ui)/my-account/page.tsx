"use client";

import PageLoading from "@/app/components/PageLoading";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import BackButton from "@/app/components/BackButton";
import Link from "next/link";
import Image from "next/image";
import { supabaseBrowser } from "@/lib/supabase/supabaseBrowser";
import { deleteAvatar, saveAvatarUrl } from "./actions";
import MenuOverlay from "../../components/MenuOverlay";
import VisibilitySwitch from "../../components/VisibilitySwitch";
import ConfirmDialog from "../../components/ConfirmDialog";
import PageHeading from "../../components/PageHeading";
import MembershipStatus from "@/app/components/MembershipStatus";
import ProfileOverview, { ProfileAchievements } from "@/app/components/ProfileOverview";
import BrewMixChart from "@/app/components/BrewMixChart";
import BrewingInsights from "@/app/components/BrewingInsights";
import type { BrewMixEntry } from "@/lib/brewing/brewMix";
import type { BrewingInsights as BrewingInsightsData } from "@/lib/brewing/brewingInsights";
import ExpandArrowButton from "@/app/components/ExpandArrowButton";
import { saveBrewingPreferences } from "@/app/actions/userPreferences";
import { translateCommunityError } from "@/lib/i18n/apiErrors";
import { useTranslation } from "@/lib/i18n/useTranslation";
import { AVATAR_TYPES, MAX_AVATAR_SIZE } from "@/lib/profile/avatar";

export default function AccountPage() {
  const router = useRouter();
  const { t, language } = useTranslation();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [user, setUser] = useState<any>(null);
  const [profile, setProfile] = useState<any>(null);
  const [savingVisibility, setSavingVisibility] = useState(false);
  const [visibilityError, setVisibilityError] = useState("");

  const [showAvatarModal, setShowAvatarModal] = useState(false);
  const [confirmRemoveAvatar, setConfirmRemoveAvatar] = useState(false);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarError, setAvatarError] = useState("");
  const [savingAvatar, setSavingAvatar] = useState(false);

  const [pendingAvatar, setPendingAvatar] = useState<string | null>(null);
  const [showcaseBanner, setShowcaseBanner] = useState("");
  const [featuredRecipeId, setFeaturedRecipeId] = useState("");
  const [showcaseRecipes, setShowcaseRecipes] = useState<{ id: string; name: string }[]>([]);
  const [savingShowcase, setSavingShowcase] = useState(false);
  const [showcaseMessage, setShowcaseMessage] = useState("");
  const [showcaseOpen, setShowcaseOpen] = useState(false);
  const [profileStats, setProfileStats] = useState<any>(null);
  const [brewMix, setBrewMix] = useState<BrewMixEntry[]>([]);
  const [recipeMix, setRecipeMix] = useState<BrewMixEntry[]>([]);
  const [brewingInsights, setBrewingInsights] = useState<BrewingInsightsData | null>(null);
  const [brewingInsightsLoading, setBrewingInsightsLoading] = useState(true);
  const [brewingInsightsError, setBrewingInsightsError] = useState("");
  const [ratingsAvailable, setRatingsAvailable] = useState(false);
  const [categoryPercentiles, setCategoryPercentiles] = useState<Record<
    string,
    number | null
  > | null>(null);


  async function uploadAvatarClient(file: File) {
  const supabase = supabaseBrowser;

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return null;

  // Unikt filnavn hver gang
  const fileName = `${user.id}-${Date.now()}`;

  // Last opp filen
  const { data, error } = await supabase.storage
    .from("avatars")
    .upload(fileName, file, {
      contentType: file.type,
      upsert: false, // viktig: ikke overskriv
    });

  if (error) {
    console.error("Could not upload profile picture", error);
    return null;
  }

  // Lag public URL
  const { data: urlData } = supabase.storage
    .from("avatars")
    .getPublicUrl(fileName);

  return urlData.publicUrl;
}


  const load = useCallback(async (showLoading = false) => {
    if (showLoading) setLoading(true);
    setBrewingInsightsLoading(true);
    setBrewingInsightsError("");
    setLoadError("");
    try {
    const {
      data: { session },
      error: sessionError,
    } = await supabaseBrowser.auth.getSession();
    if (sessionError) throw sessionError;

    if (!session) {
      router.replace("/auth/login");
      return;
    }

    const user = session.user;
    setUser(user);

    const res = await fetch("/api/profile", {
      headers: {
        Authorization: `Bearer ${session.access_token}`,
      },
    });

    if (!res.ok) {
      throw new Error(`Profile request failed (${res.status})`);
    }
    const data = await res.json();
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      throw new Error("Profile response was empty or invalid");
    }

    // ⭐ VIKTIG: dette var feilen
    setProfile(data);
    setShowcaseBanner(data.profile_banner ?? "");
    setFeaturedRecipeId(data.featured_recipe_id ?? "");
    const { data: publicRecipes, error: recipesError } = await supabaseBrowser
      .from("recipes")
      .select("id, name")
      .eq("user_id", user.id)
      .eq("is_public", true)
      .order("name");
    if (recipesError) {
      console.error("Could not load public recipes for profile showcase", recipesError);
      setShowcaseMessage(t("Public recipes could not be loaded."));
    } else {
      setShowcaseRecipes(publicRecipes ?? []);
    }

    const insightsRequest = fetch("/api/account/brewing-insights", {
      cache: "no-store",
      credentials: "include",
    }).catch((requestError) => {
      console.error("Could not request account brewing insights", requestError);
      return null;
    });

    if (data.username) {
      const [statsRes, rankingsRes] = await Promise.all([
        fetch(`/api/community/profile?username=${encodeURIComponent(data.username)}`, {
          cache: "no-store",
          credentials: "include",
        }),
        fetch("/api/community/achievement-rankings", {
          cache: "no-store",
          credentials: "include",
        }),
      ]);
      if (statsRes.ok) {
        const statsBody = await statsRes.json();
        setProfileStats(statsBody.stats ?? null);
        setBrewMix(statsBody.brewMix ?? []);
        setRecipeMix(statsBody.recipeMix ?? []);
      } else {
        console.error("Could not load account profile statistics", statsRes.status);
      }
      if (rankingsRes.ok) {
        setCategoryPercentiles((await rankingsRes.json()).categoryPercentiles ?? null);
      } else {
        console.error("Could not load account achievement rankings", rankingsRes.status);
      }
    }

    void insightsRequest
      .then(async (insightsRes) => {
        if (!insightsRes || !insightsRes.ok) {
          throw new Error(`Request failed (${insightsRes?.status ?? "network error"})`);
        }
        const insightsBody = await insightsRes.json();
        setBrewingInsights(insightsBody.insights ?? null);
        setRatingsAvailable(insightsBody.ratingsAvailable === true);
      })
      .catch((insightsError) => {
        console.error("Could not load account brewing insights", insightsError);
        setBrewingInsightsError(t("Brewing insights could not be loaded."));
      })
      .finally(() => setBrewingInsightsLoading(false));

    } catch (error) {
      console.error("Could not load account", error);
      setLoadError(t("Your account could not be loaded. Please try again."));
      setBrewingInsightsLoading(false);
    } finally {
      setLoading(false);
    }
  }, [router, t]);

  useEffect(() => {
    void load(true);
  }, [load, loadAttempt]);

  useEffect(() => {
  const onFocus = () => {
    if (!showAvatarModal) {
      void load();
    }
  };

  window.addEventListener("focus", onFocus);
  return () => window.removeEventListener("focus", onFocus);
}, [showAvatarModal, load]);

  async function toggleVisibility() {
    if (savingVisibility) return;
    const newValue = !profile.is_public;
    setSavingVisibility(true);
    setVisibilityError("");
    try {
      const result = await saveBrewingPreferences({ is_public: newValue });
      if (result?.saved !== true) throw new Error("Profile visibility save was not confirmed");
      setProfile((prev: any) => ({ ...prev, is_public: newValue }));
    } catch (error) {
      console.error("Could not save profile visibility", error);
      setVisibilityError(t("Could not save profile visibility. Your previous setting is unchanged. Please try again."));
    } finally {
      setSavingVisibility(false);
    }
  }

  async function saveShowcase(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSavingShowcase(true);
    setShowcaseMessage("");
    try {
      const response = await fetch("/api/community/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          profileBanner: showcaseBanner,
          featuredRecipeId: featuredRecipeId || null,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || t("Could not save profile showcase."));
      setShowcaseMessage(t("Profile showcase saved."));
      setProfile((current: any) => ({
        ...current,
        profile_banner: showcaseBanner.trim() || null,
        featured_recipe_id: featuredRecipeId || null,
      }));
    } catch (saveError) {
      console.error("Could not save profile showcase", saveError);
      setShowcaseMessage(
        saveError instanceof Error ? saveError.message : t("Could not save profile showcase.")
      );
    } finally {
      setSavingShowcase(false);
    }
  }
  if (loading || (!profile && !loadError)) {
  return (
    <PageLoading as="main" className="min-h-screen flex items-center justify-center text-white">
      <div className="bg-black/60 backdrop-blur-md px-6 py-4 rounded-xl border border-white/10">
        <p role="status">{t("Loading account…")}</p>
      </div>
    </PageLoading>
  );
}

  if (loadError && !profile) {
    return (
      <main className="flex min-h-screen items-center justify-center px-6 py-12 text-white">
        <div role="alert" className="w-full max-w-md rounded-xl border border-red-500/40 bg-black/60 p-6 text-center">
          <p>{loadError}</p>
          <button
            type="button"
            onClick={() => setLoadAttempt((attempt) => attempt + 1)}
            className="mt-4 rounded-lg border border-white/20 bg-white/10 px-4 py-2 font-semibold hover:bg-white/20"
          >
            {t("Try again")}
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen flex flex-col items-center px-6 py-12 text-white">
      <div className="bg-black/60 backdrop-blur-md p-8 rounded-xl w-full max-w-3xl border border-white/10 relative pt-16 sm:pt-16">
        {/* MENU BUTTON */}
        <div className="absolute top-2 sm:top-4 right-4 z-40">
          <MenuOverlay current="account" />
        </div>

        {/* BACK BUTTON */}
        <div className="absolute top-2 sm:top-4 left-4 z-40">
          <BackButton />
        </div>

        <PageHeading
          title={t("My Account")}
          subtitle={t("Manage your profile and visibility.")}
        />
        <div className="mb-6 flex justify-center">
          <Link
            href="/my-account/moderation"
            className="rounded-lg border border-white/15 bg-white/5 px-4 py-2 text-sm font-semibold text-white/75 transition hover:bg-white/10"
          >
            {t("Moderation history & appeals")}
          </Link>
        </div>
        {loadError && (
          <div role="alert" className="mb-6 rounded-lg border border-amber-400/30 bg-amber-950/30 p-4 text-center text-sm text-amber-200">
            <p>{loadError}</p>
            <button
              type="button"
              onClick={() => setLoadAttempt((attempt) => attempt + 1)}
              className="mt-3 rounded-lg border border-white/20 bg-white/10 px-4 py-2 font-semibold text-white hover:bg-white/20"
            >
              {t("Try again")}
            </button>
          </div>
        )}

        {/* AVATAR SECTION */}
        <div className="flex flex-col items-center mb-6">
          <p className="text-3xl font-bold text-center mb-4">
            {profile.username
              ? profile.username.charAt(0).toUpperCase() + profile.username.slice(1)
              : ""}
          </p>
          <Image
            src={profile.avatar_url || "/default-avatar.webp"}
            alt=""
            width={384}
            height={384}
            sizes="384px"
            unoptimized
            className="w-[384px] h-[384px] rounded-full object-cover border border-white/20"
          />
          <button
            onClick={() => setShowAvatarModal(true)}
            className="px-3 py-2 bg-white/10 hover:bg-white/20 border border-white/20 rounded-lg font-semibold text-sm mt-6"
          >
            {t("Change profile picture")}
          </button>
        </div>

        <MembershipStatus
          status={profile.membership_status}
          tier={profile.account_tier}
        />
        <div className="mb-8 text-center">
          <Link
            href="/premium"
            className="inline-flex rounded-lg border border-green-500/40 bg-green-800/60 px-4 py-2 text-sm font-semibold text-white transition hover:bg-green-700"
          >
            {t("Manage tier")}
          </Link>
        </div>

        <div className="text-center mb-8">
          <p className="text-zinc-400 text-sm">{t("Registered since")}</p>
          <p className="font-semibold">
            {new Date(user.created_at).toLocaleDateString(language === "nb" ? "nb-NO" : "en-GB")}
          </p>
        </div>

        {profileStats && <ProfileOverview stats={profileStats} />}
        <BrewMixChart mix={brewMix} recipeMix={recipeMix} />
        <BrewingInsights
          insights={brewingInsights}
          ratingsAvailable={ratingsAvailable}
          loading={brewingInsightsLoading}
          error={brewingInsightsError}
          onRetry={() => setLoadAttempt((attempt) => attempt + 1)}
        />

        <form onSubmit={saveShowcase} className="mb-10 rounded-xl border border-white/10 bg-white/5 p-4">
          <div className="flex w-full items-center justify-between gap-3 text-left">
            <span>
              <span className="block font-semibold text-green-200">{t("Profile showcase")}</span>
              <span className="mt-1 block text-xs text-white/55">
                {t("A short banner is free. Featuring one public recipe is a Premium feature.")}
              </span>
            </span>
            <ExpandArrowButton
              expanded={showcaseOpen}
              label={t("profile showcase")}
              expandedAriaLabel={t("Collapse profile showcase")}
              collapsedAriaLabel={t("Expand profile showcase")}
              controls="profile-showcase-fields"
              onClick={() => setShowcaseOpen((open) => !open)}
            />
          </div>
          <div
            id="profile-showcase-fields"
            aria-hidden={!showcaseOpen}
            className={`grid transition-[grid-template-rows] duration-300 ease-in-out ${
              showcaseOpen ? "[grid-template-rows:1fr]" : "[grid-template-rows:0fr]"
            }`}
          >
            <div className="mt-4 space-y-3 overflow-hidden">
              <label className="block text-sm">{t("Banner message")}
                <textarea
                  value={showcaseBanner}
                  onChange={(event) => setShowcaseBanner(event.target.value)}
                  disabled={!showcaseOpen}
                  maxLength={280}
                  rows={2}
                  placeholder={t("A little about what you are brewing…")}
                  className="mt-1 w-full rounded-lg border border-white/20 bg-black/40 p-3"
                />
                <span className="mt-1 block text-right text-xs text-white/40">{showcaseBanner.length}/280</span>
              </label>
              <label className="block text-sm">{t("Featured public recipe")}
                <select
                  value={featuredRecipeId}
                  onChange={(event) => setFeaturedRecipeId(event.target.value)}
                  disabled={!showcaseOpen || !profile.has_premium_access}
                  className="mt-1 w-full rounded-lg border border-white/20 bg-black/40 p-3"
                >
                  <option value="">{t("No featured recipe")}</option>
                  {showcaseRecipes.map((recipe) => (
                    <option key={recipe.id} value={recipe.id}>{recipe.name}</option>
                  ))}
                </select>
              </label>
              {!profile.has_premium_access && (
                <p className="text-sm text-amber-200">
                  {t("Upgrade to Premium to feature a public recipe on your profile.")}{" "}
                  <a
                    href="/premium"
                    tabIndex={showcaseOpen ? 0 : -1}
                    className="underline"
                  >
                    {t("See Premium")}
                  </a>
                </p>
              )}
              {showcaseMessage && <p role="status" className="text-sm text-white/70">{translateCommunityError(showcaseMessage, t)}</p>}
              <button
                type="submit"
                disabled={!showcaseOpen || savingShowcase}
                className="rounded-lg border border-green-500/40 bg-green-800/60 px-4 py-2 text-sm font-semibold disabled:opacity-50"
              >
                {savingShowcase ? t("Saving…") : t("Save showcase")}
              </button>
            </div>
          </div>
        </form>

        {profileStats && (
          <ProfileAchievements
            stats={profileStats}
            accentColor={profile?.theme_accent_color}
            categoryPercentiles={categoryPercentiles}
          />
        )}

        {/* PUBLIC / PRIVATE SLIDER */}
        <div className="mt-10 flex items-center justify-center gap-4">
          <VisibilitySwitch
            label={t("Public profile")}
            checked={profile.is_public}
            onChange={toggleVisibility}
            publicText={t("Public")}
            privateText={t("Private")}
            ariaLabel={t("Profile visibility")}
          />
        </div>
        <div className="mt-3 text-center text-sm">
          {savingVisibility && <p role="status" className="text-white/60">{t("Saving visibility...")}</p>}
          {visibilityError && <p role="alert" className="text-amber-200">{visibilityError}</p>}
          <div className="flex flex-wrap justify-center gap-x-4">
            <Link href="/settings#sharing-privacy" className="inline-flex min-h-11 items-center text-green-200 underline">{t("Sharing and privacy")}</Link>
            <a href={`/members/${encodeURIComponent(profile.username)}?preview=public`} className="inline-flex min-h-11 items-center text-green-200 underline">{t("Preview my community profile")}</a>
          </div>
        </div>

      </div>

      {/* AVATAR MODAL */}
{showAvatarModal && (
  <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50">
    <div className="bg-zinc-900 p-6 rounded-xl w-full max-w-md border border-white/10">

      <h2 className="text-xl font-bold mb-4 text-center">{t("Change profile picture")}</h2>

      {/* Current avatar */}
      <div className="flex justify-center mb-4">
        <img
  src={
    pendingAvatar
      ? pendingAvatar
      : profile.avatar_url || "/default-avatar.webp"
  }
  className="w-44 h-44 rounded-full object-cover border border-white/20"
/>

      </div>

      {/* Hidden file input */}
      <input
  type="file"
  accept={AVATAR_TYPES.join(",")}
  id="avatarInput"
  className="hidden"
  onChange={(e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file && (!AVATAR_TYPES.includes(file.type) || file.size > MAX_AVATAR_SIZE)) {
      setAvatarError(t("Choose a JPEG, PNG, WebP, or GIF picture of up to 5 MB."));
      return;
    }
    if (file) {
      setAvatarError("");
      setAvatarFile(file);
      setPendingAvatar(URL.createObjectURL(file)); // ⭐ midlertidig preview
    }
  }}
/>

      <div className="flex flex-col gap-3">

  {/* Upload + Remove (conditional layout) */}
  {profile.avatar_url ? (
    /* === Når brukeren HAR et avatar-bilde === */
    <div className="flex gap-3 w-full">

      {/* Upload new */}
      <button
        onClick={() => document.getElementById("avatarInput")?.click()}
        className="w-1/2 px-3 py-2 bg-white/10 hover:bg-white/20 border border-white/20 rounded-lg font-semibold text-sm"
      >
        {t("Upload new picture")}
      </button>

      {/* Remove current */}
      <button
        onClick={() => setConfirmRemoveAvatar(true)}
        className="w-1/2 px-3 py-2 bg-white/10 hover:bg-white/20 border border-white/20 rounded-lg font-semibold text-sm"
      >
        {t("Remove current picture")}
      </button>
    </div>
  ) : (
    /* === Når brukeren IKKE har avatar (default-avatar) === */
    <button
      onClick={() => document.getElementById("avatarInput")?.click()}
      className="w-full px-3 py-2 bg-white/10 hover:bg-white/20 border border-white/20 rounded-lg font-semibold text-sm"
    >
      {t("Upload new picture")}
    </button>
  )}

  <ConfirmDialog
    open={confirmRemoveAvatar}
    title={t("Remove profile picture?")}
    message={t("Your profile will show the default picture instead.")}
    confirmLabel={t("Remove picture")}
    onConfirm={async () => {
      try {
        await deleteAvatar();
        setProfile((prev: any) => ({ ...prev, avatar_url: null }));
        window.dispatchEvent(new Event("batchlogg-preferences-saved"));
        setAvatarFile(null);
        setShowAvatarModal(false);
        return true;
      } catch (error) {
        console.error("Could not remove profile picture", error);
        return false;
      }
    }}
    onCancel={() => setConfirmRemoveAvatar(false)}
  />

  {/* Save new */}
  {avatarFile && (
    <button
  onClick={async () => {
    if (!avatarFile || savingAvatar) return;
    setSavingAvatar(true);
    setAvatarError("");

    // 1. Last opp filen på klienten (unikt filnavn)
    let url: string | null = null;
    try {
      const uploadedUrl = await uploadAvatarClient(avatarFile);
      const saved = uploadedUrl ? await saveAvatarUrl(uploadedUrl) : null;
      if (saved && "error" in saved) {
        setAvatarError(t(saved.error));
        return;
      }
      url = saved?.url ?? null;
    } catch (error) {
      console.error("Could not save profile picture", error);
    } finally {
      setSavingAvatar(false);
    }
    if (!url) {
      setAvatarError(t("Could not save your profile picture. Please try again."));
      return;
    }

    // 3. Tving browseren til å hente ny versjon
    const bustedUrl = `${url}?t=${Date.now()}`;

    // 4. Oppdater UI
    setProfile((prev: any) => ({ ...prev, avatar_url: bustedUrl }));
    window.dispatchEvent(new Event("batchlogg-preferences-saved"));
    setAvatarFile(null);
    setPendingAvatar(null);
    setShowAvatarModal(false);
  }}
  disabled={savingAvatar}
  className="px-3 py-2 bg-green-600 hover:bg-green-700 border border-green-700 rounded-lg font-semibold text-sm disabled:opacity-60"
>
  {savingAvatar ? t("Saving…") : t("Save new picture")}
</button>

  )}

  <p className="text-center text-sm text-white/60">{t("JPEG, PNG or WebP up to 5 MB. Animated GIFs are part of Premium and Pro.")}</p>
  {avatarError && <p role="alert" className="text-center text-sm text-red-300">{avatarError}</p>}

  {/* Cancel */}
  <button
  onClick={() => {
    setAvatarError("");
    setAvatarFile(null);
    setPendingAvatar(null); // ⭐ nullstill
    setShowAvatarModal(false);
  }}
  className="px-3 py-2 bg-zinc-700 hover:bg-zinc-600 rounded-lg font-semibold text-sm"
>
  {t("Cancel")}
</button>

</div>


    </div>
  </div>

      )}

    </main>
  );
}
