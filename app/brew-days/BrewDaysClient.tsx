"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { FormEvent } from "react";
import DatePickerInput from "@/app/components/DatePickerInput";
import PageHeading from "@/app/components/PageHeading";
import PremiumFeaturePrompt from "@/app/components/PremiumFeaturePrompt";
import { FREE_MAX_BREW_DAY_INVITEES, isBrewDayOpen, MAX_BREW_DAY_INVITEES } from "@/lib/brewDays";
import { useTranslation } from "@/lib/i18n/useTranslation";

type Recipe = { id: string; name: string };
type Friend = { id: string; username: string };
type Batch = { id: string; name: string | null; status: string };
type BrewDayEvent = {
  id: string;
  host_id: string;
  host_name: string;
  title: string;
  starts_at: string;
  ends_at: string | null;
  recipe_snapshot: { name?: string } | null;
  batch_name: string | null;
  my_status: "host" | "invited" | "accepted";
  participant_count: number;
};

function localDateTimeValue(value: Date) {
  const local = new Date(value.getTime() - value.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

function defaultStart() {
  const start = new Date();
  start.setDate(start.getDate() + 1);
  start.setHours(10, 0, 0, 0);
  return localDateTimeValue(start);
}

export default function BrewDaysClient() {
  const { t, language } = useTranslation();
  const router = useRouter();
  const [events, setEvents] = useState<BrewDayEvent[]>([]);
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [friends, setFriends] = useState<Friend[]>([]);
  const [recipeId, setRecipeId] = useState("");
  const [batchId, setBatchId] = useState("");
  const [title, setTitle] = useState("");
  const [startsAt, setStartsAt] = useState(defaultStart);
  const [inviteeIds, setInviteeIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [hasPremium, setHasPremium] = useState<boolean | null>(null);
  const maxInvitees = hasPremium ? MAX_BREW_DAY_INVITEES : FREE_MAX_BREW_DAY_INVITEES;
  const hostsOpenBrewDay = events.some((event) => event.my_status === "host" && isBrewDayOpen(event.ends_at));

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [eventsResponse, recipesResponse, friendsResponse] = await Promise.all([
        fetch("/api/brew-days", { cache: "no-store", credentials: "include" }),
        fetch("/api/recipes", { cache: "no-store", credentials: "include" }),
        fetch("/api/community/friends", { cache: "no-store", credentials: "include" }),
      ]);
      const [eventsResult, recipesResult, friendsResult] = await Promise.all([
        eventsResponse.json(),
        recipesResponse.json(),
        friendsResponse.json(),
      ]);
      if (!eventsResponse.ok) throw new Error(eventsResult.error || "Could not load Brew Days.");
      if (!recipesResponse.ok) throw new Error(recipesResult.error || "Could not load recipes.");
      if (!friendsResponse.ok) throw new Error(friendsResult.error || "Could not load friends.");
      const loadedRecipes: Recipe[] = recipesResult.recipes ?? [];
      const loadedBatches: Batch[] = eventsResult.batches ?? [];
      setEvents(eventsResult.events ?? []);
      setHasPremium(eventsResult.hasPremium === true);
      setRecipes(loadedRecipes);
      setBatches(loadedBatches);
      setFriends(friendsResult.friends ?? []);
      setRecipeId((current) =>
        loadedRecipes.some((recipe) => recipe.id === current)
          ? current
          : loadedRecipes[0]?.id ?? ""
      );
    } catch (loadError) {
      console.error("Could not load Shared Brew Days", loadError);
      setError(loadError instanceof Error ? t(loadError.message) : t("Could not load Brew Days."));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function createBrewDay(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/brew-days", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          recipeId,
          batchId: batchId || null,
          title,
          startsAt: new Date(startsAt).toISOString(),
          inviteeIds,
        }),
      });
      const result: { id?: string; error?: string; notificationWarning?: boolean } =
        await response.json();
      if (!response.ok || !result.id) {
        throw new Error(result.error || "Could not create Brew Day.");
      }
      if (result.notificationWarning) {
        router.push(`/brew-days/${encodeURIComponent(result.id)}?notificationWarning=true`);
        return;
      }
      router.push(`/brew-days/${encodeURIComponent(result.id)}`);
    } catch (createError) {
      console.error("Could not create Brew Day", createError);
      setError(createError instanceof Error ? t(createError.message) : t("Could not create Brew Day."));
    } finally {
      setSaving(false);
    }
  }

  function toggleInvitee(userId: string) {
    setInviteeIds((current) =>
      current.includes(userId)
        ? current.filter((id) => id !== userId)
        : [...current, userId]
    );
  }

  function eventStatus(event: BrewDayEvent) {
    const now = Date.now();
    if (event.ends_at && now >= Date.parse(event.ends_at)) return t("Ended");
    if (now >= Date.parse(event.starts_at)) return t("Live now");
    return event.my_status === "invited" ? t("Invitation") : t("Upcoming");
  }

  return (
    <div>
      <PageHeading title={t("Shared Brew Days")} />
      <p className="mx-auto mb-8 max-w-3xl text-center text-sm text-white/70">
        {t("Plan a Brew Day around one of your recipes, invite friends, and collaborate in the same live workspace.")}
      </p>

      {hasPremium === null ? null : !hasPremium && hostsOpenBrewDay ? (
        <div className="mb-8">
          <PremiumFeaturePrompt
            feature={t("Hosting several Brew Days")}
            description={t("The free plan includes one Brew Day at a time. End or delete yours to plan a new one, or upgrade to plan more.")}
            benefits={[
              t("Plan as many Brew Days as you like"),
              t("Invite up to 20 friends to each Brew Day"),
              t("Share your vessel with the crew afterwards"),
            ]}
          />
        </div>
      ) : (
      <section className="mb-8 rounded-xl border border-white/10 bg-white/[0.04] p-5">
        <h2 className="mb-4 text-xl font-semibold text-green-200">{t("Create a Brew Day")}</h2>
        {!hasPremium && (
          <p className="-mt-2 mb-4 text-sm text-white/70">
            {t("The free plan includes one Brew Day at a time, with up to 3 friends.")}{" "}
            <Link href="/premium" className="text-green-200 underline">{t("See Premium plan")}</Link>
          </p>
        )}
        <form onSubmit={createBrewDay} className="space-y-4">
          <div>
            <label htmlFor="brew-day-recipe" className="mb-1 block text-sm font-medium">
              {t("Choose a recipe")}
            </label>
            <select
              id="brew-day-recipe"
              required
              value={recipeId}
              onChange={(event) => {
                setRecipeId(event.target.value);
                setTitle("");
              }}
              disabled={!recipes.length}
              className="min-h-11 w-full rounded-lg border border-white/20 bg-black/40 px-3 py-2"
            >
              {recipes.length ? (
                recipes.map((recipe) => (
                  <option key={recipe.id} value={recipe.id}>{recipe.name}</option>
                ))
              ) : (
                <option value="">{t("Create a recipe before scheduling a Brew Day.")}</option>
              )}
            </select>
            {!recipes.length && (
              <Link href="/my-recipes" className="mt-2 inline-block text-sm text-green-200 underline">
                {t("Go to My recipes")}
              </Link>
            )}
          </div>

          <div>
            <label htmlFor="brew-day-title" className="mb-1 block text-sm font-medium">
              {t("Event name (optional)")}
            </label>
            <input
              id="brew-day-title"
              maxLength={120}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder={t("Defaults to the recipe name")}
              className="min-h-11 w-full rounded-lg border border-white/20 bg-black/40 px-3 py-2"
            />
          </div>

          <div>
            <label htmlFor="brew-day-batch" className="mb-1 block text-sm font-medium">
              {t("Link an existing batch (optional)")}
            </label>
            <select
              id="brew-day-batch"
              value={batchId}
              onChange={(event) => setBatchId(event.target.value)}
              className="min-h-11 w-full rounded-lg border border-white/20 bg-black/40 px-3 py-2"
            >
              <option value="">{t("No batch linked yet")}</option>
              {batches.map((batch) => (
                <option key={batch.id} value={batch.id}>
                  {batch.name || t("Untitled batch")}
                </option>
              ))}
            </select>
            <p className="mt-1 text-xs text-white/55">
              {t("You can also link a batch later from the Brew Day workspace.")}
            </p>
          </div>

          <div className="sm:max-w-sm">
            <label htmlFor="brew-day-start" className="mb-1 block text-sm font-medium">
              {t("Starts")}
            </label>
            <DatePickerInput
              id="brew-day-start"
              type="datetime-local"
              required
              min={localDateTimeValue(new Date())}
              value={startsAt}
              onValueChange={setStartsAt}
              className="min-h-11 w-full rounded-lg border border-white/20 bg-black/40 px-3 py-2"
            />
          </div>
          <p className="text-xs text-white/55">{t("The shared workspace opens at the start time and stays open until you end the Brew Day.")}</p>

          <fieldset>
            <legend className="mb-2 text-sm font-medium">
              {t("Invite friends")} ({inviteeIds.length}/{maxInvitees})
            </legend>
            {friends.length ? (
              <div className="grid max-h-52 gap-2 overflow-y-auto rounded-lg border border-white/10 p-3 sm:grid-cols-2">
                {friends.map((friend) => (
                  <label key={friend.id} className="flex items-center gap-2 rounded px-2 py-1 hover:bg-white/5">
                    <input
                      type="checkbox"
                      checked={inviteeIds.includes(friend.id)}
                      disabled={!inviteeIds.includes(friend.id) && inviteeIds.length >= maxInvitees}
                      onChange={() => toggleInvitee(friend.id)}
                      className="size-4 accent-green-500"
                    />
                    <span className="text-sm">{friend.username}</span>
                  </label>
                ))}
              </div>
            ) : (
              <p className="rounded-lg border border-white/10 p-3 text-sm text-white/60">
                {t("Add friends in the community to invite them to a Brew Day.")}
              </p>
            )}
          </fieldset>

          {error && <p role="alert" className="text-sm text-red-200">{error}</p>}
          <button
            type="submit"
            disabled={saving || !recipeId}
            className="min-h-11 rounded-lg border border-green-400/40 bg-green-700 px-5 py-2 font-semibold hover:bg-green-600 disabled:cursor-wait disabled:opacity-60"
          >
            {saving ? t("Creating…") : t("Create Brew Day")}
          </button>
        </form>
      </section>
      )}

      <section>
        <h2 className="mb-4 text-xl font-semibold text-green-200">{t("Your Brew Days")}</h2>
        {loading ? (
          <p className="text-sm text-white/60">{t("Loading Brew Days…")}</p>
        ) : error && events.length === 0 ? (
          <p role="alert" className="text-sm text-red-200">{error}</p>
        ) : events.length === 0 ? (
          <p className="rounded-xl border border-white/10 bg-white/5 p-4 text-sm text-white/60">
            {t("No Brew Days yet. Create one to invite friends to a shared brewing session.")}
          </p>
        ) : (
          <ul className="grid gap-3 md:grid-cols-2">
            {events.map((event) => (
              <li key={event.id} className="rounded-xl border border-white/10 bg-white/5 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-semibold text-white">{event.title}</h3>
                    <p className="mt-1 text-sm text-white/70">
                      {event.recipe_snapshot?.name ?? t("Recipe unavailable")}
                    </p>
                    {event.batch_name && (
                      <p className="mt-1 text-sm text-white/60">
                        {t("Linked batch")}: {event.batch_name}
                      </p>
                    )}
                    <p className="mt-2 text-sm text-white/60">
                      {new Date(event.starts_at).toLocaleString(language === "nb" ? "nb-NO" : "en-GB")}
                    </p>
                    <p className="mt-1 text-xs text-white/50">
                      {t("Hosted by {name}").replace("{name}", event.host_name)}
                      {" · "}
                      {t("{count} participants").replace("{count}", String(event.participant_count))}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-full border border-green-300/25 bg-green-300/10 px-2 py-1 text-xs text-green-100">
                    {eventStatus(event)}
                  </span>
                </div>
                <Link
                  href={`/brew-days/${encodeURIComponent(event.id)}`}
                  className="mt-4 inline-flex min-h-10 items-center rounded-lg border border-white/20 px-3 py-2 text-sm hover:bg-white/10"
                >
                  {event.my_status === "invited" ? t("View invitation") : t("Open shared workspace")}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
