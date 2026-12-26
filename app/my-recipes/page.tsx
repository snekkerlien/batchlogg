"use client";

import PageLoading from "@/app/components/PageLoading";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { supabaseBrowser } from "../../lib/supabase/supabaseBrowser";
import { availableStock } from "@/lib/inventory/dryHopStock";
import { withReservations } from "@/lib/inventory/loadReservations";
import { inParts, loadAllRows } from "@/lib/supabase/loadAllRows";
import { loadProfile } from "@/lib/auth/ownProfile";
import { recallPage, rememberPage } from "@/lib/pageMemory";
import { useAuthContext } from "@/app/providers/AuthProvider";
import MenuOverlay from "./MenuOverlay";
import BackButton from "./BackButton";
import PageHeading from "@/app/components/PageHeading";
import { Qty, UnitAwareText, UnitInput, UnitSymbol, useUnits } from "@/app/components/Units";
import Link from "next/link";
import { useRouter } from "next/navigation";
import VisibilitySwitch from "../components/VisibilitySwitch";
import RecipeFilters, { type RecipeSort } from "./RecipeFilters";
import RecipesGuide from "./RecipesGuide";
import RecipeImport from "./RecipeImport";
import PlanBrewDialog from "./PlanBrewDialog";
import PlannedBrews from "./PlannedBrews";
import VesselOptions from "./VesselOptions";
import { usePlannedBrews } from "./usePlannedBrews";
import RecipeLabelPreview from "./RecipeLabelPreview";
import RecipeAdditiveFields from "./new/RecipeAdditiveFields";
import RecipeSecondaryFields from "./new/RecipeSecondaryFields";
import RecipePresentation, { RecipeBadges } from "@/app/components/RecipePresentation";
import BrewProcessFields from "@/app/components/BrewProcessFields";
import GravityField, { useRecipeGravity } from "@/app/components/GravityField";
import { GuessedExtractNote, MaltExtractInput } from "@/app/components/MaltExtract";
import { renameMalt } from "@/lib/brewing/rememberedExtract";
import { useRememberedExtracts } from "@/lib/brewing/useRememberedExtracts";
import YeastFields from "@/app/components/YeastFields";
import VegetableFields from "@/app/components/VegetableFields";
import { readVegetableProcess, VEGETABLES } from "@/lib/recipes/vegetables";
import BeerColorGlass from "@/app/components/BeerColorGlass";
import BeerStyleSelect from "@/app/components/BeerStyleSelect";
import ExpandArrowButton from "@/app/components/ExpandArrowButton";
import ConfirmDialog from "@/app/components/ConfirmDialog";
import PublicMentionTextarea from "@/app/components/PublicMentionTextarea";
import PublicMentionText from "@/app/components/PublicMentionText";
import { useTranslation } from "@/lib/i18n/useTranslation";
import { formatQuantity } from "@/lib/units";
import { translateRecipeError } from "@/lib/i18n/apiErrors";
import {
  getOtherRecipeIngredients,
  getOtherRecipeStyle,
} from "@/lib/recipes/otherRecipe";
import {
  getSavedRecipeInventoryIssues,
  type InventoryItem,
} from "@/lib/inventory/recipeInventory";
import { FREE_RECIPE_LIMIT } from "@/lib/recipes/constants";
import { parseBatchVolume, scaleRecipe } from "@/lib/recipes/scaleRecipe";
import type { PlannedBrew } from "@/lib/brewing/plannedBrews";



type Fruit = {
  name: string;
  amount: string;
  unit: string;
};

type Malt = {
  name: string;
  amount: string;
  unit: string;
  ebc: string;
  extract: string;
};

type Hop = {
  name: string;
  alpha: string;
  year: string;
  amount: string;
  time: string;
  addition_type: "boil" | "whirlpool";
  temperature: string;
};

type DryHop = {
  name: string;
  amount: string;
  contact: string;
  alpha: string;
  year: string;
};

const RECIPE_COLUMNS =
  "id, user_id, batch_id, name, og, fg, abv, volume, notes, is_public, copyright_free, created_at, notes_log, had_secondary, secondary_additions, secondary_notes, type, honey_type, honey_amount, fruits, juice_type, sugar_amount, malts, hops, boil_time, steps, additives, full_process, yeast, yeast_package_count, yeasts, brew_process, ingredients, ibu, ebc, boil_volume, malt_warnings, dry_hops, source_recipe_id";

const batchFormRoutes: Record<string, string> = {
  beer: "beer",
  braggot: "braggot",
  cider: "cider",
  mead: "mead",
  other: "other",
  seltzer: "hard%20seltzer",
  "hard seltzer": "hard%20seltzer",
  vegetables: "vegetables",
  wine: "wine",
};

function vegetableStats(value: unknown, t: (key: string) => string): [string, string][] {
  const { salt_percent, days, target_ph } = readVegetableProcess(value);
  return [
    [t("Salt"), salt_percent === null ? "—" : `${salt_percent}%`],
    [t("Days"), String(days ?? "—")],
    ["pH", String(target_ph ?? "—")],
  ];
}

export default function RecipesPage() {
  const router = useRouter();
  const { t, language } = useTranslation();
  const { label, system } = useUnits();
  const { user: account } = useAuthContext();
  const [remembered] = useState(() =>
    recallPage<{ recipes: any[]; isPremium: boolean; emptyVessels: { id: string; nummer: number }[]; vessels: { id: string; nummer: number }[] }>(account?.id, "my-recipes")
  );
  const [loading, setLoading] = useState(!remembered);
  const [loadError, setLoadError] = useState("");
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [recipes, setRecipes] = useState<any[]>(remembered?.recipes ?? []);
  const [isPremium, setIsPremium] = useState(remembered?.isPremium ?? false);
  const [planLoaded, setPlanLoaded] = useState(Boolean(remembered));
  const [limitNotice, setLimitNotice] = useState(false);
  const [emptyVessels, setEmptyVessels] = useState<{ id: string; nummer: number }[]>(remembered?.emptyVessels ?? []);
  const [vessels, setVessels] = useState<{ id: string; nummer: number }[]>(remembered?.vessels ?? []);
  const planned = usePlannedBrews(account?.id);
  const [planDialog, setPlanDialog] = useState<{ recipe: NonNullable<PlannedBrew["recipe"]>; plan: PlannedBrew | null } | null>(null);
  const [vesselsLoaded, setVesselsLoaded] = useState(Boolean(remembered));
  const [startRecipeId, setStartRecipeId] = useState<string | null>(null);
  const [selectedVesselId, setSelectedVesselId] = useState("");
  // Null until the brewer changes it. Until then it is the volume in the recipe.
  const [startVolume, setStartVolume] = useState<string | null>(null);
  const [startingRecipeId, setStartingRecipeId] = useState<string | null>(null);
  const [batchInventoryDialog, setBatchInventoryDialog] = useState<{
    recipe: Record<string, unknown>;
    vesselId: string;
    planId?: string;
    volume?: number;
    issues?: string[];
    error?: string;
  } | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [openStyleSelect, setOpenStyleSelect] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [savingCopyrightRecipeId, setSavingCopyrightRecipeId] = useState<
    string | null
  >(null);
  const [recipeActionErrors, setRecipeActionErrors] = useState<Record<string, string>>({});
  const [recipeStartErrors, setRecipeStartErrors] = useState<Record<string, string>>({});
  const [recipeManageOpen, setRecipeManageOpen] = useState<string | null>(null);
  const [filterType, setFilterType] = useState<string>("All");
  const [recipeSearch, setRecipeSearch] = useState("");
  const [recipeSort, setRecipeSort] = useState<RecipeSort>("newest");
  const [openEdit, setOpenEdit] = useState<string | null>(null);
  const [editRecipe, setEditRecipe] = useState<any>(null);
  const [editBeerSubtype, setEditBeerSubtype] = useState("all_grain");
  const [editBeerStyle, setEditBeerStyle] = useState("");
  const [editOtherStyle, setEditOtherStyle] = useState("");
  const [editError, setEditError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editFruits, setEditFruits] = useState<Fruit[]>([]);
  const [editMalts, setEditMalts] = useState<Malt[]>([]);
  const [editVolume, setEditVolume] = useState("");
  const rememberedExtracts = useRememberedExtracts();
  const editGravity = useRecipeGravity(editRecipe?.type === "Beer" && editBeerSubtype === "all_grain" ? editMalts : null, editVolume);
  const [editHops, setEditHops] = useState<Hop[]>([]);
  const [editDryHops, setEditDryHops] = useState<DryHop[]>([]);
  const editDialogRef = useRef<HTMLDivElement>(null);





  useEffect(() => {
  // Remembered recipes stay on the screen while the newest version is loaded.
  const keepShown = remembered && loadAttempt === 0;
  if (!keepShown) {
    setLoading(true);
    setPlanLoaded(false);
  }
  setLoadError("");
  async function load() {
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

      const [profile, notesRaw, recipesRaw, vesselsResult] = await Promise.all([
        loadProfile(session),
        loadAllRows((from, to) =>
          supabaseBrowser
            .from("batch_notes")
            .select("batch_id")
            .eq("user_id", session.user.id)
            .order("id")
            .range(from, to)
        ),
        loadAllRows((from, to) =>
          supabaseBrowser
            .from("recipes")
            .select(RECIPE_COLUMNS)
            .eq("user_id", session.user.id)
            .order("created_at", { ascending: false })
            .order("id")
            .range(from, to)
        ),
        supabaseBrowser
          .from("kar")
          .select("id, nummer")
          .eq("user_id", session.user.id)
          .order("created_at", { ascending: true }),
      ]);
      if (!profile) throw new Error(t("Could not load your account plan."));
      setIsPremium(profile.has_premium_access === true);
      setPlanLoaded(true);
      setLimitNotice(new URLSearchParams(window.location.search).get("limit") === "reached");

      // ⭐ HENT BATCH NOTES
      // ⭐ TYPE: Map batch_id → boolean
      const notesMap: Record<string, boolean> =
        Object.fromEntries(notesRaw.map((note) => [note.batch_id, true]));

      const sourceIds = [
        ...new Set(recipesRaw.flatMap((recipe) => recipe.source_recipe_id ?? [])),
      ];
      const sourceCopyrightStatus = new Map<string, boolean>();
      for (const { data: sourceRecipes, error: sourceRecipesError } of await Promise.all(
        inParts(sourceIds).map((ids) =>
          supabaseBrowser.from("recipes").select("id, copyright_free").in("id", ids)
        )
      )) {
        if (sourceRecipesError) throw sourceRecipesError;
        for (const recipe of sourceRecipes ?? []) {
          sourceCopyrightStatus.set(recipe.id, recipe.copyright_free === true);
        }
      }

      // ⭐ LEGG has_notes INN I RECIPES
      const recipesWithNotes = recipesRaw.map((r) => ({
        ...r,
        source_copyright_free: r.source_recipe_id
          ? sourceCopyrightStatus.get(r.source_recipe_id) ?? null
          : null,
        has_notes: notesMap[r.batch_id] || false,
      }));

      const { data: vessels, error: vesselsError } = vesselsResult;
      if (vesselsError) throw vesselsError;

      const vesselIds = (vessels ?? []).map((vessel) => vessel.id);
      let occupiedVesselIds = new Set<string>();
      if (vesselIds.length > 0) {
        const { data: activeBatches, error: batchesError } = await supabaseBrowser
          .from("batches")
          .select("aktivt_kar")
          .in("aktivt_kar", vesselIds)
          .in("status", ["Aktiv", "Sekundær", "secondary", "Conditioning"]);
        if (batchesError) throw batchesError;
        occupiedVesselIds = new Set(
          (activeBatches ?? []).map((batch) => batch.aktivt_kar).filter(Boolean)
        );
      }

      const numberedVessels = (vessels ?? []).map((vessel, index) => ({
        ...vessel,
        nummer: index + 1,
      }));
      const availableVessels = numberedVessels.filter(
        (vessel) => !occupiedVesselIds.has(vessel.id)
      );
      setEmptyVessels(availableVessels);
      setVessels(numberedVessels);
      setVesselsLoaded(true);
      setRecipes(recipesWithNotes);
      const searchParams = new URLSearchParams(window.location.search);
      const requestedStartRecipe = searchParams.get("start");
      const requestedVesselId = searchParams.get("vessel");
      if (
        requestedVesselId &&
        availableVessels.some((vessel) => vessel.id === requestedVesselId)
      ) {
        setSelectedVesselId(requestedVesselId);
      }
      if (
        requestedStartRecipe &&
        recipesWithNotes.some((recipe) => String(recipe.id) === requestedStartRecipe)
      ) {
        setExpanded(requestedStartRecipe);
        setStartRecipeId(requestedStartRecipe);
      }
    } catch (error) {
      console.error("Could not load recipes", error);
      setLoadError(t("Your recipes could not be loaded. Please try again."));
    } finally {
      setLoading(false);
    }
  }

  load();
}, [loadAttempt, router, t, remembered]);

  useEffect(() => {
    if (loading || loadError || !planLoaded || !vesselsLoaded) return;
    rememberPage(account?.id, "my-recipes", { recipes, isPremium, emptyVessels, vessels });
  }, [loading, loadError, planLoaded, vesselsLoaded, account?.id, recipes, isPremium, emptyVessels, vessels]);

  const recipeLimitReached =
    planLoaded && !isPremium && recipes.length >= FREE_RECIPE_LIMIT;

  useEffect(() => {
    if (openEdit) {
      const frame = window.requestAnimationFrame(() => {
        const dialog = editDialogRef.current;
        if (!dialog) return;

        const top = dialog.getBoundingClientRect().top + window.scrollY - 16;
        window.scrollTo({ top, behavior: "smooth" });
      });
      return () => window.cancelAnimationFrame(frame);
    }
  }, [openEdit]);

  function openRecipeBatch(
    recipe: Record<string, unknown>,
    vesselId: string,
    planId?: string,
    skipInventory = false,
    volume?: number
  ) {
    const routeType = batchFormRoutes[String(recipe.type ?? "").toLowerCase()];
    if (!routeType) return;

    const searchParams = new URLSearchParams({
      recipe: String(recipe.id),
    });
    if (planId) searchParams.set("plan", planId);
    else if (volume) searchParams.set("volume", String(volume));
    if (skipInventory) searchParams.set("skip_inventory", "true");
    router.push(
      `/kar/${vesselId}/new/${routeType}?${searchParams.toString()}`
    );
  }

  async function continueWithRecipe(savedRecipe: Record<string, unknown>, vesselId: string, plan?: PlannedBrew, volume?: number) {
    if (!vesselId || startingRecipeId) return;
    const batchVolume = plan ? Number(plan.volume_l) : volume;
    const recipe = batchVolume ? scaleRecipe(savedRecipe, batchVolume) : savedRecipe;
    setStartingRecipeId(String(recipe.id));
    setRecipeStartErrors((previous) => ({ ...previous, [String(recipe.id)]: "" }));

    try {
      const {
        data: { user },
        error: userError,
      } = await supabaseBrowser.auth.getUser();
      if (userError) throw userError;
      if (!user) throw new Error(t("Your session has expired. Sign in and try again."));

      const { data: profile, error: profileError } = await supabaseBrowser
        .from("profiles")
        .select("use_inventory_for_batches")
        .eq("id", user.id)
        .maybeSingle();
      if (profileError) throw profileError;

      if (profile?.use_inventory_for_batches !== true) {
        openRecipeBatch(recipe, vesselId, plan?.id, false, volume);
        return;
      }

      const inventory = await loadAllRows((from, to) =>
        supabaseBrowser
          .from("inventory_items")
          .select("id, name, amount, unit, minimum_amount, category, subcategory, alpha_acid, ebc, hop_year")
          .eq("user_id", user.id)
          .order("name")
          .order("id")
          .range(from, to)
      );

      const items: InventoryItem[] = (await withReservations(supabaseBrowser, user.id, inventory, {
        planId: plan?.id,
        recipeId: String(recipe.id),
      }))
        .filter((item) => !/\bwater\b/i.test(item.name))
        .map((item) => ({
          ...item,
          amount: availableStock(item),
          minimum_amount: Number(item.minimum_amount ?? 0),
        }));
      const issues = getSavedRecipeInventoryIssues(recipe, items, false, true);
      if (issues.length > 0) {
        setBatchInventoryDialog({ recipe, vesselId, planId: plan?.id, volume, issues });
        return;
      }

      openRecipeBatch(recipe, vesselId, plan?.id, false, volume);
    } catch (error) {
      console.error("Could not check recipe ingredients against inventory", error);
      setRecipeStartErrors((previous) => ({
        ...previous,
        [String(recipe.id)]:
          t("Inventory could not be checked. Please try again before starting this batch."),
      }));
    } finally {
      setStartingRecipeId(null);
    }
  }



  


  



  async function togglePublic(id: string, current: boolean) {
    setRecipeActionErrors((previous) => ({ ...previous, [id]: "" }));
    try {
      const response = await fetch(`/api/recipes/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ is_public: !current }),
      });
      const result: { error?: string } = await response.json();
      if (!response.ok) throw new Error(result.error || t("Could not update recipe visibility."));

      setRecipes((prev) =>
        prev.map((r) => (r.id === id ? { ...r, is_public: !current } : r))
      );
    } catch (updateError) {
      console.error("Could not update recipe visibility", updateError);
      setRecipeActionErrors((previous) => ({
        ...previous,
        [id]:
          updateError instanceof Error
            ? updateError.message
            : t("Could not update recipe visibility."),
      }));
    }
  }

  async function updateRecipeCopyright(id: string, copyrightFree: boolean) {
    if (savingCopyrightRecipeId) return;
    setSavingCopyrightRecipeId(id);
    setRecipeActionErrors((previous) => ({ ...previous, [id]: "" }));
    try {
      const response = await fetch(`/api/recipes/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ copyright_free: copyrightFree }),
      });
      const result: {
        error?: string;
        updated?: { copyright_free?: boolean };
      } = await response.json();
      if (!response.ok) {
        throw new Error(
          result.error || t("Could not update the recipe's copyright setting.")
        );
      }
      setRecipes((previous) =>
        previous.map((recipe) =>
          recipe.id === id
            ? { ...recipe, copyright_free: result.updated?.copyright_free === true }
            : recipe
        )
      );
    } catch (updateError) {
      console.error("Could not update recipe copyright setting", updateError);
      setRecipeActionErrors((previous) => ({
        ...previous,
        [id]:
          updateError instanceof Error
            ? updateError.message
            : t("Could not update the recipe's copyright setting."),
      }));
    } finally {
      setSavingCopyrightRecipeId(null);
    }
  }

  


  async function deleteRecipe(id: string) {
    setRecipeActionErrors((previous) => ({ ...previous, [id]: "" }));
    try {
      const response = await fetch("/api/recipes/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ id }),
      });
      const result: { error?: string } = await response.json();
      if (!response.ok) {
        throw new Error(result.error || t("Could not delete this recipe."));
      }
      setRecipes((prev) => prev.filter((r) => r.id !== id));
      setLimitNotice(false);
      return true;
    } catch (deleteError) {
      console.error("Could not delete recipe", deleteError);
      setExpanded(id);
      setRecipeActionErrors((previous) => ({
        ...previous,
        [id]:
          deleteError instanceof Error
            ? deleteError.message
            : t("Could not delete this recipe."),
      }));
      return false;
    }
  }

  function openRecipeEditor(recipe: any) {
    setEditRecipe(recipe);
    setEditError(null);
    setEditVolume(String(recipe.volume ?? ""));
    editGravity.load(recipe.type === "Beer" && (recipe.ingredients?.beer_subtype ?? "all_grain") === "all_grain" ? recipe : { ...recipe, malts: null });
    setEditBeerSubtype(
      recipe.type === "Beer"
        ? recipe.ingredients?.beer_subtype ?? "all_grain"
        : "all_grain"
    );
    setEditBeerStyle(
      recipe.type === "Beer" ? recipe.ingredients?.beer_style ?? "" : ""
    );
    setEditOtherStyle(recipe.type === "Other" ? getOtherRecipeStyle(recipe.ingredients) : "");
    setEditFruits(recipe.fruits || []);
    setOpenEdit(recipe.id);
    setEditMalts(
      (recipe.malts || []).map((malt: Partial<Malt>) => ({
        name: malt.name ?? "",
        amount: malt.amount ?? "",
        unit: malt.unit ?? "kg",
        ebc: malt.ebc == null ? "" : String(malt.ebc),
        extract: malt.extract == null ? "" : String(malt.extract),
      }))
    );
    setEditHops(
      (recipe.hops || []).map((hop: Partial<Hop>) => ({
        name: hop.name ?? "",
        alpha: hop.alpha ?? "",
        year: hop.year ?? "",
        amount: hop.amount ?? "",
        time: hop.time ?? "",
        addition_type: hop.addition_type === "whirlpool" ? "whirlpool" : "boil",
        temperature: hop.temperature ?? "",
      }))
    );
    setEditDryHops(
      recipe.dry_hops?.length
        ? recipe.dry_hops.map((hop: Partial<DryHop>) => ({
            name: hop.name ?? "",
            amount: hop.amount ?? "",
            contact: hop.contact ?? "",
            alpha: hop.alpha == null ? "" : String(hop.alpha),
            year: hop.year == null ? "" : String(hop.year),
          }))
        : recipe.type === "Beer" &&
            (recipe.ingredients?.beer_subtype === "fresh_wort_kit" ||
              recipe.ingredients?.beer_subtype === "malt_extract_kit")
          ? (recipe.hops || []).map((hop: Hop) => ({
              name: hop.name,
              amount: hop.amount,
              contact: "",
              alpha: hop.alpha ?? "",
              year: hop.year ?? "",
            }))
          : []
    );
  }

  function toggle(id: string) {
    setExpanded(expanded === id ? null : id);
  }

  function addFruit() {
  setEditFruits([...editFruits, { name: "", amount: "", unit: "" }]);
}


function updateFruit(index: number, key: keyof Fruit, value: string) {
  const updated = [...editFruits];
  updated[index][key] = value;
  setEditFruits(updated);
}


function removeFruit(index: number) {
  const updated = [...editFruits];
  updated.splice(index, 1);
  setEditFruits(updated);
}

function addMalt() {
  setEditMalts([...editMalts, { name: "", amount: "", unit: "kg", ebc: "", extract: "" }]);
}

function updateMalt(index: number, key: keyof Malt, value: string) {
  const updated = [...editMalts];
  updated[index] = key === "name" && editRecipe?.type === "Beer"
    ? renameMalt(editMalts[index], value, rememberedExtracts)
    : { ...editMalts[index], [key]: value };
  setEditMalts(updated);
}

function removeMalt(index: number) {
  const updated = [...editMalts];
  updated.splice(index, 1);
  setEditMalts(updated);
}


function addHop() {
  setEditHops([
    ...editHops,
    {
      name: "",
      alpha: "",
      year: "",
      amount: "",
      time: "",
      addition_type: "boil",
      temperature: "",
    },
  ]);
}

function updateHop<K extends keyof Hop>(index: number, key: K, value: Hop[K]) {
  const updated = [...editHops];
  updated[index][key] = value;
  setEditHops(updated);
}

function removeHop(index: number) {
  const updated = [...editHops];
  updated.splice(index, 1);
  setEditHops(updated);
}


function addDryHop() {
  setEditDryHops([...editDryHops, { name: "", amount: "", contact: "", alpha: "", year: "" }]);
}

function updateDryHop(index: number, key: keyof DryHop, value: string) {
  const updated = [...editDryHops];
  updated[index][key] = value;
  setEditDryHops(updated);
}

function removeDryHop(index: number) {
  const updated = [...editDryHops];
  updated.splice(index, 1);
  setEditDryHops(updated);
}




  const filteredRecipes = recipes
    .filter((recipe) =>
      filterType === "All" ||
      recipe.type?.toLowerCase() === filterType.toLowerCase()
    )
    .filter((recipe) =>
      !recipeSearch.trim() ||
      String(recipe.name ?? "").toLowerCase().includes(recipeSearch.trim().toLowerCase())
    )
    .sort((a, b) => {
      if (recipeSort === "style") {
        const styleA =
          a.type === "Beer" && typeof a.ingredients?.beer_style === "string"
            ? a.ingredients.beer_style
            : "";
        const styleB =
          b.type === "Beer" && typeof b.ingredients?.beer_style === "string"
            ? b.ingredients.beer_style
            : "";
        return styleA.localeCompare(styleB, undefined, { sensitivity: "base" }) ||
          String(a.name ?? "").localeCompare(String(b.name ?? ""), undefined, {
            sensitivity: "base",
          });
      }
      if (recipeSort === "name") {
        return String(a.name ?? "").localeCompare(String(b.name ?? ""), undefined, {
          sensitivity: "base",
        });
      }
      const direction = recipeSort === "newest" ? -1 : 1;
      return direction * (
        new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
      );
    });

  if (loading) {
    return (
      <PageLoading as="main" className="min-h-screen flex items-center justify-center text-white">
        <div className="bg-black/60 backdrop-blur-md px-6 py-4 rounded-xl border border-white/10">
            {t("Loading recipes…")}
          </div>
        </PageLoading>
    );
  }

  return (
    <main className="min-h-screen px-6 py-12 text-white flex justify-center">
      <div className="bg-black/60 backdrop-blur-md p-8 rounded-xl w-full max-w-4xl border border-white/10 relative pt-16 sm:pt-16">

        {/* TOP BAR */}
        <div className="absolute top-2 sm:top-4 right-4 z-40">
          <MenuOverlay />
        </div>

        <div className="absolute top-2 sm:top-4 left-4 z-40">
          <BackButton />
        </div>

        <PageHeading
          title={t("My recipes")}
          subtitle={t("All your recipes in one place.")}
        />
        {(limitNotice || recipeLimitReached) && (
          <p role="status" className="mb-4 rounded-lg border border-amber-400/30 bg-amber-950/40 p-3 text-center text-sm text-amber-100">
            {t("Free accounts can save up to")} {FREE_RECIPE_LIMIT} {t("recipes")}. {t("Delete a recipe or upgrade to Premium to save more.")}
            {" "}<Link href="/premium" className="font-semibold underline">{t("View Premium")}</Link>
          </p>
        )}
        {planLoaded && !isPremium && (
          <p className="mb-4 text-center text-sm text-white/60">
            {recipes.length} {t("of")} {FREE_RECIPE_LIMIT} {t("free recipes used")}
          </p>
        )}
        {planDialog && (
          <PlanBrewDialog
            recipe={planDialog.recipe}
            plan={planDialog.plan}
            plans={planned.plans}
            items={planned.items}
            vessels={vessels}
            onSaved={planned.reload}
            onClose={() => setPlanDialog(null)}
          />
        )}
        {/* NEW RECIPE BUTTON */}
        <div className="flex justify-center mb-6">
          <button
            onClick={() => setOpenStyleSelect(true)}
            disabled={recipeLimitReached}
            className="px-4 py-2 bg-green-700 hover:bg-green-600 border border-green-500 rounded-lg font-semibold disabled:cursor-not-allowed disabled:opacity-50"
          >
            {t("New recipe")}
          </button>
        </div>

        <RecipeImport
          disabled={recipeLimitReached}
          onImported={(importedRecipes) => {
            setRecipes((current) => [
              ...importedRecipes.map((recipe) => ({
                ...recipe,
                source_recipe_id: null,
                has_notes: false,
              })),
              ...current,
            ]);
          }}
        />

        <div className={openEdit ? "hidden" : undefined}>
          <PlannedBrews
            plans={planned.plans}
            stock={planned.stock}
            vessels={vessels}
            emptyVessels={emptyVessels}
            isPremium={isPremium}
            startingRecipeId={startingRecipeId}
            startErrors={recipeStartErrors}
            onStart={(plan, vesselId) => plan.recipe && void continueWithRecipe(plan.recipe, vesselId, plan)}
            onChange={(plan) => plan.recipe && setPlanDialog({ recipe: plan.recipe, plan })}
            onDeleted={planned.reload}
          />
          {planned.failed && (
            <p role="alert" className="mb-4 text-center text-sm text-amber-200">{t("Your planned brews could not be loaded. Please try again.")}</p>
          )}
        </div>

        {/* FILTER BAR */}
        <RecipeFilters
          type={filterType}
          onTypeChange={(nextType) => {
            setFilterType(nextType);
            if (nextType !== "Beer" && recipeSort === "style") {
              setRecipeSort("newest");
            }
          }}
          search={recipeSearch}
          onSearchChange={setRecipeSearch}
          sort={recipeSort}
          onSortChange={setRecipeSort}
        />

        {/* RECIPE LIST */}
        <div className={openEdit ? "hidden" : "space-y-4"}>
          {loadError ? (
            <div
              role="alert"
              className="rounded-lg border border-red-500/40 bg-red-950/40 p-5 text-center text-red-200"
            >
              <p>{loadError}</p>
              <button
                type="button"
                onClick={() => setLoadAttempt((attempt) => attempt + 1)}
                className="mt-3 rounded-lg border border-white/20 bg-white/10 px-4 py-2 font-semibold text-white hover:bg-white/20"
              >
                {t("Try again")}
              </button>
            </div>
          ) : filteredRecipes.length > 0 ? (
            filteredRecipes.map((r) => {
              const og = r.og ? Number(r.og).toFixed(3) : "—";
              const fg = r.fg ? Number(r.fg).toFixed(3) : "—";
              const abv = r.abv ? Number(r.abv).toFixed(1) : "—";
              const ibu = r.ibu ? Number(r.ibu).toFixed(0) : "—";
              const ebc = Number(r.ebc);
              const volume = r.volume ?? "—";
              // Plans are sorted by date, so this is the next one.
              const recipePlan = planned.plans.find((plan) => plan.recipe_id === r.id);
              const recipeCategory =
                r.type === "Beer" && typeof r.ingredients?.beer_style === "string" &&
                r.ingredients.beer_style.trim()
                  ? `Beer - ${r.ingredients.beer_style.trim()}`
                  : r.type === "Other" && getOtherRecipeStyle(r.ingredients)
                    ? getOtherRecipeStyle(r.ingredients)
                    : r.type === VEGETABLES ? t(VEGETABLES) : r.type;
              const stats: [string, string][] = r.type === VEGETABLES
                ? vegetableStats(r.brew_process, t)
                : [["OG", og], ["FG", fg], ["ABV", `${abv}%`]];

              return (
                              <div
                key={r.id}
                className="rounded-2xl border border-white/15 bg-gradient-to-br from-white/[0.09] via-white/[0.05] to-black/40 p-4 shadow-lg shadow-black/15 sm:p-5"
              >



{/* HEADER */}
<div
  className="flex w-full items-start justify-between gap-3 sm:items-center"
>
  {/* Tittel */}
  <div
    className={`min-w-0 flex-1 text-left ${expanded === r.id ? "flex flex-wrap items-center gap-2" : ""}`}
  >
    <Link
      href={`/my-recipes/${encodeURIComponent(r.id)}`}
      className="flex items-center gap-3 text-lg font-bold leading-tight text-green-300 hover:text-green-200 sm:text-xl"
    >
      {r.name ? r.name.charAt(0).toUpperCase() + r.name.slice(1) : t("Unnamed recipe")}
    </Link>
    {expanded === r.id ? (
      <RecipeBadges recipe={r} />
    ) : (
      <p className="mt-1 text-sm text-white/60">{recipeCategory}</p>
    )}
  </div>

<div className="flex shrink-0 items-center justify-end sm:mt-[6px]">
  <ExpandArrowButton
    expanded={expanded === r.id}
    label={r.name || t("recipe")}
    controls={`recipe-details-${r.id}`}
    onClick={() => toggle(r.id)}
  />
</div>

</div>
                  {/* Stats line */}
{expanded !== r.id && (
<div
  aria-label={`${r.name} ${t("recipe summary")}`}
  className="mt-3 grid grid-cols-3 gap-x-2 gap-y-1.5 text-sm sm:flex sm:flex-wrap sm:items-center sm:gap-x-4 sm:gap-y-1"
>
  {stats.map(([label, value]) => (
    <span key={label} className="inline-flex min-w-0 items-center gap-1 whitespace-nowrap rounded-md border border-white/10 bg-black/20 px-2 py-1 sm:gap-1.5 sm:rounded-none sm:border-0 sm:bg-transparent sm:px-0 sm:py-0">
      <strong className="text-[10px] text-white/55 sm:text-sm sm:text-white">{label}:</strong>
      <span className="text-xs sm:text-sm">{value}</span>
    </span>
  ))}
  {(r.type === "Beer" || r.type === "Braggot") && (
    <>
      <span className="inline-flex min-w-0 items-center gap-1 whitespace-nowrap rounded-md border border-white/10 bg-black/20 px-2 py-1 sm:gap-1.5 sm:rounded-none sm:border-0 sm:bg-transparent sm:px-0 sm:py-0">
        <strong className="text-[10px] text-white/55 sm:text-sm sm:text-white">IBU:</strong>
        <span className="text-xs sm:text-sm">{ibu}</span>
      </span>
      <span className="inline-flex min-w-0 items-center gap-1 whitespace-nowrap rounded-md border border-white/10 bg-black/20 px-2 py-1 sm:gap-1.5 sm:rounded-none sm:border-0 sm:bg-transparent sm:px-0 sm:py-0">
        <strong className="text-[10px] text-white/55 sm:text-sm sm:text-white">EBC:</strong>
        <span className="inline-flex items-center gap-0.5 text-xs sm:gap-1 sm:text-sm">
          {Number.isFinite(ebc) ? ebc.toFixed(0) : "—"}
          {Number.isFinite(ebc) && <BeerColorGlass ebc={ebc} compact />}
        </span>
      </span>

    </>
  )}
</div>
)}

<div className="mt-3 flex flex-wrap gap-2">
  <Link
    href={`/my-recipes/${encodeURIComponent(r.id)}`}
    className="rounded-lg border border-white/20 bg-white/10 px-3 py-2 text-sm font-semibold hover:bg-white/20"
  >
    {t("View recipe")}
  </Link>
  <button
    type="button"
    onClick={() => {
      setExpanded(r.id);
      setStartRecipeId(r.id);
      setSelectedVesselId(emptyVessels.find((vessel) => vessel.id === recipePlan?.kar_id)?.id ?? "");
      setStartVolume(null);
      setRecipeStartErrors((previous) => ({ ...previous, [r.id]: "" }));
    }}
    className="rounded-lg border border-green-500 bg-green-700 px-3 py-2 text-sm font-semibold hover:bg-green-600"
  >
    {t("Start a batch")}
  </button>
  <button
    type="button"
    onClick={() => setPlanDialog({ recipe: r, plan: null })}
    className="rounded-lg border border-white/20 bg-white/10 px-3 py-2 text-sm font-semibold hover:bg-white/20"
  >
    {t("Plan brew")}
  </button>
</div>

                  {/* SLIDER CONTENT */}
                  <div
                    id={`recipe-details-${r.id}`}
                    className={`transition-all duration-300 ease-in-out overflow-hidden ${
                    expanded === r.id ? "max-h-[6000px] mt-2" : "max-h-0"
                    }`}
                  >
                    <div className="space-y-3 opacity-90">
                      {r.source_recipe_id && (
                        <p className="text-sm text-white/65">
                          {t("This is your version of a shared community recipe.")}
                        </p>
                      )}
                      {expanded === r.id && <RecipeLabelPreview recipeId={r.id} />}
                      <RecipePresentation
                        recipe={r}
                        compact
                        showBadges={false}
                        beforeMetrics={
                          <div className="mb-3 w-full rounded-lg border border-white/10 bg-black/20">
                            <button
                              type="button"
                              aria-expanded={recipeManageOpen === r.id}
                              aria-controls={`recipe-manage-${r.id}`}
                              onClick={() =>
                                setRecipeManageOpen((current) =>
                                  current === r.id ? null : r.id
                                )
                              }
                              className="w-full cursor-pointer px-4 py-3 text-left text-sm font-semibold text-white/75 hover:text-white"
                            >
                              {t("Manage recipe")}
                              <span aria-hidden="true" className="float-right text-white/60">
                                {recipeManageOpen === r.id ? "−" : "+"}
                              </span>
                            </button>
                            {recipeManageOpen === r.id && (
                              <div
                                id={`recipe-manage-${r.id}`}
                                className="border-t border-white/10 p-4"
                              >
                                {recipeActionErrors[r.id] && (
                                  <p
                                    role="alert"
                                    className="mb-3 rounded-lg border border-red-400/40 bg-red-950/50 p-3 text-sm text-red-200"
                                  >
                                    {translateRecipeError(recipeActionErrors[r.id], t)}
                                  </p>
                                )}
                                <div className="flex flex-wrap items-center gap-3">
                                  <VisibilitySwitch
                                    checked={r.is_public}
                                    onChange={() => togglePublic(r.id, r.is_public)}
                                    publicText={t("Public")}
                                    privateText={t("Private")}
                                    ariaLabel={`${t("Recipe")} ${r.name} ${t("visibility")}`}
                                  />
                                  <button
                                    type="button"
                                    onClick={() => openRecipeEditor(r)}
                                    className="rounded-lg border border-green-500 bg-green-700 px-4 py-2 text-sm font-semibold hover:bg-green-600"
                                  >
                                    {t("Edit recipe")}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(r.id)}
                                    className="rounded-lg border border-white/20 bg-white/10 px-4 py-2 text-sm font-semibold hover:bg-white/20"
                                  >
                                    {t("Delete recipe")}
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        }
                      />
                      {r.source_recipe_id ? (
                        <section className="rounded-xl border border-white/10 bg-white/[0.04] p-4">
                          <p className="text-sm text-white/70">
                            {r.source_copyright_free === true
                              ? t("The original author marked this recipe as copyright-free.")
                              : r.source_copyright_free === false
                                ? t("Copyright belongs to the original recipe author.")
                                : t("Copyright status belongs to the original recipe author.")}
                          </p>
                          <p className="mt-2 text-xs text-white/55">
                            {t("This private brewing copy does not transfer ownership or change the source recipe’s copyright.")}
                          </p>
                        </section>
                      ) : (
                      <section className="rounded-xl border border-white/10 bg-white/[0.04] p-4">
                        <p className="text-sm text-white/70">
                          {t("Copyright belongs to you as the recipe uploader by default.")}
                        </p>
                        <label className="mt-3 flex items-start gap-3 text-sm">
                          <input
                            type="checkbox"
                            checked={r.copyright_free === true}
                            disabled={savingCopyrightRecipeId !== null}
                            onChange={(event) =>
                              void updateRecipeCopyright(
                                r.id,
                                event.target.checked
                              )
                            }
                            className="mt-1"
                          />
                          <span>
                            {t("Mark this recipe as copyright-free")}
                            <span className="mt-1 block text-xs text-white/55">
                              {t("Leave unchecked to keep it marked as copyrighted by you.")}
                            </span>
                          </span>
                        </label>
                        {savingCopyrightRecipeId === r.id && (
                          <p role="status" className="mt-2 text-xs text-white/55">
                            {t("Saving copyright setting…")}
                          </p>
                        )}
                      </section>
                      )}
                      {r.notes_log?.length > 0 && (
                        <div className="rounded-xl border border-white/10 bg-white/[0.04] p-5">
                          <h3 className="mb-3 text-lg font-semibold text-green-300">{t("Recipe note log")}</h3>
                          <ul className="space-y-2">
                            {r.notes_log.map((note: any, index: number) => (
                              <li key={note.id ?? index} className="whitespace-pre-line text-sm text-white/80">
                                <PublicMentionText text={note.note} unitAware />
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                    <div
                      className="flex flex-wrap items-center gap-3 border-t border-white/10 pt-4"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {startRecipeId === r.id && recipePlan && (
                        <p className="w-full text-sm text-white/70">
                          {t("This starts the brew you planned for {date}, with {volume}.")
                            .replace("{date}", new Date(`${recipePlan.planned_date}T12:00:00`).toLocaleDateString(language === "nb" ? "nb-NO" : "en-GB", { day: "numeric", month: "short" }))
                            .replace("{volume}", formatQuantity("volume", recipePlan.volume_l, system) ?? "")}
                        </p>
                      )}
                      {startRecipeId === r.id && !recipePlan && Number(r.volume) > 0 && (
                        <div className="w-full">
                          <label className="flex flex-wrap items-center gap-3">
                            <span className="text-sm font-semibold">{t("Volume")} (<UnitSymbol kind="volume" />)</span>
                            <UnitInput
                              kind="volume"
                              min={0.1}
                              value={startVolume ?? String(r.volume)}
                              onValueChange={setStartVolume}
                              className="w-32 rounded border border-white/20 bg-black/40 p-3"
                            />
                          </label>
                          {startVolume !== null && Number(startVolume) > 0 && Number(startVolume) !== Number(r.volume) && (
                            <p className="mt-2 text-xs leading-5 text-white/60">
                              {t("The ingredients follow the volume. Additives and yeast keep the amounts in the recipe.")}
                            </p>
                          )}
                        </div>
                      )}
                      {startRecipeId === r.id ? (
                        <div className="flex min-w-0 flex-1 flex-col gap-3 sm:flex-row">
                          <select
                            aria-label={t("Select an empty vessel for {recipe}").replace("{recipe}", r.name)}
                            value={selectedVesselId}
                            onChange={(e) => setSelectedVesselId(e.target.value)}
                            className="flex-1 p-3 rounded bg-black/40 border border-white/20"
                          >
                            <option value="">
                              {vesselsLoaded
                                ? emptyVessels.length
                                  ? t("Select an empty vessel")
                                  : t("No empty vessels available")
                                : t("Loading vessels…")}
                            </option>
                            <VesselOptions vessels={emptyVessels} plans={planned.plans} planId={recipePlan?.id} />
                          </select>
                          <button
                            type="button"
                            disabled={
                              !selectedVesselId ||
                              !vesselsLoaded ||
                              startingRecipeId !== null ||
                              (!recipePlan && startVolume !== null && !parseBatchVolume(startVolume)) ||
                              !batchFormRoutes[r.type?.toLowerCase()]
                            }
                            onClick={() => void continueWithRecipe(r, selectedVesselId, recipePlan, parseBatchVolume(startVolume) ?? undefined)}
                            className="px-4 py-3 bg-green-700 hover:bg-green-600 border border-green-500 rounded-lg font-semibold disabled:opacity-50"
                          >
                            {startingRecipeId === r.id ? t("Checking inventory...") : t("Continue with recipe")}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setStartRecipeId(null);
                              setSelectedVesselId("");
                            }}
                            className="px-4 py-3 bg-white/10 hover:bg-white/20 border border-white/20 rounded-lg"
                          >
                            {t("Cancel")}
                          </button>
                        </div>
                      ) : null}
                      {recipeStartErrors[r.id] && (
                        <p
                          role="alert"
                          className="w-full rounded-lg border border-red-400/40 bg-red-950/50 p-3 text-sm text-red-200"
                        >
                          {recipeStartErrors[r.id]}
                        </p>
                      )}
                    </div>
                    </div>
                    <p className="mt-4 border-t border-white/10 pt-3 text-center text-xs text-white/55">
                      {t("Created")}{" "}
                      {r.created_at
                        ? new Date(r.created_at).toLocaleDateString(language === "nb" ? "nb-NO" : "en-GB")
                        : t("date unavailable")}
                      {" · "}
                      {r.source_recipe_id
                        ? r.source_copyright_free === true
                          ? "Marked copyright-free by the original author"
                          : "Copyright belongs to the original author"
                        : r.copyright_free === true
                          ? "Marked copyright-free by you"
                          : `Copyright © ${r.created_at ? new Date(r.created_at).getFullYear() : new Date().getFullYear()} you. All rights reserved.`}
                    </p>
                  </div>
                </div>
              );
            })
          ) : recipes.length === 0 ? (
            <div role="status" className="rounded-xl border border-white/10 bg-white/5 p-8 text-center">
              <p className="text-white/75">{t("You haven’t saved any recipes yet.")}</p>
              <button
                type="button"
                onClick={() => setOpenStyleSelect(true)}
                className="mt-4 rounded-lg border border-green-500/40 bg-green-800/60 px-4 py-2 font-semibold hover:bg-green-700"
              >
                {t("Create your first recipe")}
              </button>
            </div>
          ) : (
            <div role="status" className="rounded-xl border border-white/10 bg-white/5 p-6 text-center">
              <p className="text-white/75">{t("No recipes match your search or filters.")}</p>
              <button
                type="button"
                onClick={() => {
                  setFilterType("All");
                  setRecipeSearch("");
                }}
                className="mt-3 rounded-lg border border-white/20 bg-white/10 px-4 py-2 font-semibold hover:bg-white/20"
              >
                {t("Clear filters")}
              </button>
            </div>
          )}
        </div>

          {openEdit && editRecipe && (
  <>
    <div aria-hidden="true" className="fixed inset-0 z-40 bg-black/70 backdrop-blur-sm" />
    <div
      ref={editDialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-recipe-title"
      className="relative z-50 mx-auto mt-0 mb-8 w-full max-w-2xl rounded-xl border border-white/20 bg-zinc-900 p-6 text-white"
    >

      <h2 id="edit-recipe-title" className="text-2xl font-bold mb-4">{t("Edit recipe")}</h2>

      <form
        className="flex flex-col gap-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setEditError(null);
          setSavingEdit(true);

          const formData = new FormData(e.currentTarget);
          const payload = Object.fromEntries(formData.entries());

          try {
            const response = await fetch("/api/recipes/update", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              credentials: "include",
              body: JSON.stringify({ id: openEdit, ...payload }),
            });
            const result: { error?: string; details?: string } = await response.json();
            if (!response.ok) {
              setEditError(
                result.details
                ? `${result.error ? translateRecipeError(result.error, t) : t("Could not save the recipe.")}: ${result.details}`
                : result.error ? translateRecipeError(result.error, t) : t("Could not save the recipe.")
              );
              return;
            }
            setOpenEdit(null);
            window.location.reload();
          } catch (error) {
            console.error("Could not save recipe changes", error);
            setEditError(t("Could not save the recipe."));
          } finally {
            setSavingEdit(false);
          }
        }}
      >

        {editError && (
          <p role="alert" className="rounded border border-red-400/40 bg-red-950/50 p-3 text-red-200">
            {editError}
          </p>
        )}

        <input type="hidden" name="type" value={editRecipe.type} />


        {/* COMMON FIELDS */}
        <label className="font-semibold">
          {editRecipe.type === "Beer" && editBeerSubtype !== "all_grain" ? t("Kit name") : t("Name")}
        </label>
        <input
          name="name"
          defaultValue={editRecipe.name}
          required={editRecipe.type === "Beer" && editBeerSubtype !== "all_grain"}
          className="p-3 rounded bg-black/40 border border-white/20"
        />

        {editRecipe.type === "Beer" && editBeerSubtype !== "all_grain" && (
          <label className="block">
            <span className="font-semibold">{t("Kit link (optional)")}</span>
            <input
              name="kit_url"
              type="url"
              defaultValue={editRecipe.ingredients?.kit_url ?? ""}
              placeholder="https://example.com/kit"
              className="mt-1 w-full rounded border border-white/20 bg-black/40 p-3"
            />
          </label>
        )}

        <label className="font-semibold">
          {t("Volume")} (<UnitSymbol kind="volume" />)
        </label>
        <UnitInput
          kind="volume"
          name="volume"
          value={editVolume}
          onValueChange={setEditVolume}
          required={editRecipe.type === "Beer" && editBeerSubtype !== "all_grain"}
          className="p-3 rounded bg-black/40 border border-white/20"
        />

        {editRecipe.type !== VEGETABLES && (
          <>
            <label className="font-semibold">OG</label>
            <GravityField
              name="og"
              {...editGravity.og}
              required={editRecipe.type === "Beer" && editBeerSubtype !== "all_grain"}
              className="w-full p-3 rounded bg-black/40 border border-white/20"
            />
          </>
        )}

        {editRecipe.type === "Beer" && editBeerSubtype === "fresh_wort_kit" && (
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block font-semibold">
            {t("IBU (from kit)")}
              <input
                name="ibu"
                type="number"
                min="0"
                step="any"
                defaultValue={
                  editRecipe.ingredients?.beer_subtype === "fresh_wort_kit"
                    ? String(editRecipe.ibu ?? "")
                    : ""
                }
                required
                className="mt-1 w-full rounded border border-white/20 bg-black/40 p-3 font-normal"
              />
            </label>
            <label className="block font-semibold">
            {t("EBC (from kit)")}
              <input
                name="ebc"
                type="number"
                min="0"
                step="any"
                defaultValue={
                  editRecipe.ingredients?.beer_subtype === "fresh_wort_kit"
                    ? String(editRecipe.ebc ?? "")
                    : ""
                }
                required
                className="mt-1 w-full rounded border border-white/20 bg-black/40 p-3 font-normal"
              />
            </label>
          </div>
        )}
        {editRecipe.type !== VEGETABLES && !(editRecipe.type === "Beer" && editBeerSubtype !== "all_grain") && (
          <>
            <label className="font-semibold">FG</label>
            <GravityField
              name="fg"
              {...editGravity.fg}
              className="w-full p-3 rounded bg-black/40 border border-white/20"
            />
          </>
        )}

        {editRecipe.type === VEGETABLES
          ? <VegetableFields key={`vegetables-${editRecipe.id}`} ingredients={editRecipe.ingredients} process={editRecipe.brew_process} />
          : <YeastFields key={`yeast-${editRecipe.id}`} recipe={editRecipe} label={t("Yeast")} required={editRecipe.type === "Beer" && editBeerSubtype !== "all_grain"} />}

        {/* TYPE SPECIFIC */}
        {editRecipe.type === "Mead" && (
  <>
    <label className="block mb-2 font-semibold">{t("Honey type")}</label>
    <input
      name="honey_type"
      defaultValue={editRecipe.honey_type}
      className="p-3 rounded bg-black/40 border border-white/20"
    />

    <label className="block mb-2 font-semibold">
      {t("Honey amount")} (<UnitSymbol kind="kg" />)
    </label>
    <UnitInput
      kind="kg"
      name="honey_amount"
      defaultValue={String(editRecipe.honey_amount ?? "")}
      className="p-3 rounded bg-black/40 border border-white/20"
    />
    <label className="font-semibold">{t("Base liquid")}</label>
    <input
      name="base_liquid"
      defaultValue={editRecipe.base_liquid ?? ""}
      className="p-3 rounded bg-black/40 border border-white/20"
    />
    <label className="font-semibold">
      {t("Base liquid amount")} (<UnitSymbol kind="volume" />)
    </label>
    <UnitInput
      kind="volume"
      name="base_liquid_amount"
      defaultValue={String(editRecipe.base_liquid_amount ?? "")}
      className="p-3 rounded bg-black/40 border border-white/20"
    />

    {/* ⭐ Fruits — identisk med batch creation */}
    <div className="space-y-2">
      <label className="block font-semibold">{t("Fruit additions")}</label>

      {editFruits.map((f, i) => (
        <div
          key={i}
          className="flex w-full flex-col gap-2 md:flex-row md:items-center"
        >
          <input
            placeholder={t("Fruit (e.g. Mango, Raspberry)")}
            className="p-3 rounded bg-black/40 border border-white/20 w-full md:flex-1"
            value={f.name}
            onChange={(e) => updateFruit(i, "name", e.target.value)}
          />

          <input
            placeholder={t("Amount")}
            className="p-3 rounded bg-black/40 border border-white/20 w-full md:w-24"
            value={f.amount}
            onChange={(e) => updateFruit(i, "amount", e.target.value)}
          />

          <input
            placeholder={t("Unit")}
            className="p-3 rounded bg-black/40 border border-white/20 w-full md:w-20"
            value={f.unit}
            onChange={(e) => updateFruit(i, "unit", e.target.value)}
          />

          <button
            type="button"
            onClick={() => removeFruit(i)}
            className="px-3 py-2 bg-white/10 hover:bg-white/20 border border-white/20 rounded-lg text-sm self-start md:self-auto"
          >
            {t("Remove")}
          </button>
        </div>
      ))}

      <button
        type="button"
        onClick={addFruit}
        className="inline-flex w-32 self-start items-center justify-center whitespace-nowrap rounded-lg border border-white/20 bg-white/10 px-3 py-2 text-sm hover:bg-white/20"
      >
        + {t("Add")} {t("fruit")}
      </button>
    </div>
    <input type="hidden" name="fruits" value={JSON.stringify(editFruits)} />
  </>
)}



        {(editRecipe.type === "Wine" || editRecipe.type === "Cider") && (
          <>
            <label className="font-semibold">{t("Juice / Must")}</label>
            <input
              name="juice_type"
              defaultValue={editRecipe.juice_type}
              className="p-3 rounded bg-black/40 border border-white/20"
            />

            <label className="font-semibold">
              {t("Sugar added")} (<UnitSymbol kind="kg" />)
            </label>
            <UnitInput
              kind="kg"
              name="sugar_amount"
              defaultValue={String(editRecipe.sugar_amount ?? "")}
              className="p-3 rounded bg-black/40 border border-white/20"
            />
          </>
        )}

        {editRecipe.type === "Seltzer" && (
  <>
    <label className="font-semibold">
      {t("Sugar added")} (<UnitSymbol kind="kg" />)
    </label>
    <UnitInput
      kind="kg"
      name="sugar_amount"
      defaultValue={String(editRecipe.sugar_amount ?? "")}
      className="p-3 rounded bg-black/40 border border-white/20"
    />
  </>
)}


        {(editRecipe.type === "Beer" || editRecipe.type === "Braggot") && (
  <>
    {editRecipe.type === "Beer" && (
      <label className="block">
        <span className="font-semibold">{t("Brewing method")}</span>
        <select
          name="beer_subtype"
          value={editBeerSubtype}
          onChange={(event) => setEditBeerSubtype(event.target.value)}
          className="mt-1 w-full rounded border border-white/20 bg-zinc-900 p-3"
        >
          <option value="all_grain">{t("All-grain")}</option>
          <option value="fresh_wort_kit">{t("Fresh wort kit")}</option>
          <option value="malt_extract_kit">{t("Malt extract kit")}</option>
        </select>
      </label>
    )}
    {editRecipe.type === "Beer" && (
      <BeerStyleSelect
        id="edit-beer-style"
        value={editBeerStyle}
        onChange={setEditBeerStyle}
      />
    )}

    {/* Boil Volume */}
    {(editRecipe.type === "Braggot" || editBeerSubtype === "all_grain") && (
    <>
          <div>
            <label className="block mb-1 font-semibold">
              {t("Boil Volume")} (<UnitSymbol kind="volume" />)
            </label>
            <UnitInput
              kind="volume"
              name="boil_volume"
              defaultValue={String(editRecipe.boil_volume ?? "")}
              placeholder={t("Total wort volume before the boil")}
              className="w-full p-3 rounded bg-black/40 border border-white/20"
            />
          </div>
    </>
    )}
    
    {/* MALTS */}
    {(editRecipe.type === "Braggot" || editBeerSubtype === "all_grain") && (
    <>
    <div>
      <label className="block mb-2 font-semibold">{t("Malt additions")}</label>

      {editMalts.map((m, i) => (
        <div key={i} className="flex flex-col md:flex-row md:items-center gap-2 mb-2 w-full">
          <input
            placeholder={t("Malt type")}
            className="p-3 rounded bg-black/40 border border-white/20 w-full md:flex-1"
            value={m.name}
            onChange={(e) => updateMalt(i, "name", e.target.value)}
          />

          <input
            type="number"
            min="0"
            step="any"
            placeholder="EBC"
            aria-label={`${t("Malt")} ${i + 1} EBC`}
            className="p-3 rounded bg-black/40 border border-white/20 w-full md:w-24"
            value={m.ebc}
            onChange={(e) => updateMalt(i, "ebc", e.target.value)}
          />

          <UnitInput
            kind="kg"
            placeholder={`${t("Amount")} (${label("kg")})`}
            className="p-3 rounded bg-black/40 border border-white/20 w-full md:w-32"
            value={m.amount}
            onValueChange={(value) => updateMalt(i, "amount", value)}
          />

          {editRecipe.type === "Beer" && (
            <MaltExtractInput
              malt={m}
              index={i}
              className="p-3 rounded bg-black/40 border border-white/20 w-full md:w-32"
              onChange={(extract) => updateMalt(i, "extract", extract)}
            />
          )}

          <button
            type="button"
            onClick={() => removeMalt(i)}
            className="px-3 py-2 bg-white/10 hover:bg-white/20 border border-white/20 rounded-lg text-sm"
          >
            {t("Remove")}
          </button>
        </div>
      ))}

      <button
        type="button"
        onClick={addMalt}
        className="px-3 py-2 bg-white/10 hover:bg-white/20 border border-white/20 rounded-lg text-sm"
      >
        + {t("Add")} {t("malt")}
      </button>
      <GuessedExtractNote names={editGravity.guessed} />
    </div>

    <input type="hidden" name="malts" value={JSON.stringify(editMalts)} />
    </>
    )}

    {/* HOPS */}
    {(editRecipe.type === "Braggot" || editBeerSubtype === "all_grain") && (
    <>
    <div>
      <label className="block mb-2 font-semibold">{t("Hop additions")}</label>

      {editHops.map((h, i) => (
        <div key={i} className="mb-4 w-full space-y-2">

          <input
            placeholder={t("Hop type")}
            className="w-full min-w-0 rounded-lg border border-white/20 bg-black/40 p-3"
            value={h.name}
            onChange={(e) => updateHop(i, "name", e.target.value)}
          />

          <select
            aria-label={t("Hop addition {index} type").replace("{index}", String(i + 1))}
            value={h.addition_type}
            onChange={(e) =>
              updateHop(i, "addition_type", e.target.value as "boil" | "whirlpool")
            }
            className="w-full min-w-0 rounded-lg border border-white/20 bg-black/40 p-3"
          >
            <option value="boil">{t("Boil addition")}</option>
            <option value="whirlpool">{t("Whirlpool / hop stand")}</option>
          </select>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-[minmax(6.5rem,0.8fr)_minmax(5rem,0.6fr)_minmax(7rem,1fr)_minmax(9rem,1.4fr)_auto]">
          <input
            placeholder={t("Alpha (%)")}
            className="w-full min-w-0 rounded-lg border border-white/20 bg-black/40 p-3"
            value={h.alpha}
            onChange={(e) => updateHop(i, "alpha", e.target.value)}
          />

          <input
            placeholder={t("Year")}
            className="w-full min-w-0 rounded-lg border border-white/20 bg-black/40 p-3"
            value={h.year}
            onChange={(e) => updateHop(i, "year", e.target.value)}
          />

          <UnitInput
            kind="g"
            placeholder={`${t("Amount")} (${label("g")})`}
            className="w-full min-w-0 rounded-lg border border-white/20 bg-black/40 p-3"
            value={h.amount}
            onValueChange={(value) => updateHop(i, "amount", value)}
          />

          <input
            aria-label={t("Hop addition {index} time in minutes").replace("{index}", String(i + 1))}
            placeholder={
              h.addition_type === "whirlpool"
                ? t("Stand time (min)")
                : t("Boil time (min)")
            }
            type="number"
            min="0"
            step="any"
            required={Boolean(h.name.trim() || h.amount.trim() || h.alpha.trim())}
            className="w-full min-w-0 rounded-lg border border-white/20 bg-black/40 p-3"
            value={h.time}
            onChange={(e) => updateHop(i, "time", e.target.value)}
          />

          {h.addition_type === "whirlpool" && (
            <input
              aria-label={t("Hop addition {index} whirlpool temperature in Celsius").replace("{index}", String(i + 1))}
              placeholder={t("Temperature (°C)")}
              type="number"
              min="0"
              max="100"
              step="any"
              required={Boolean(h.name.trim() || h.amount.trim() || h.alpha.trim())}
              className="w-full min-w-0 rounded-lg border border-white/20 bg-black/40 p-3"
              value={h.temperature}
              onChange={(e) => updateHop(i, "temperature", e.target.value)}
            />
          )}

          <button
            type="button"
            onClick={() => removeHop(i)}
            className="col-span-2 justify-self-end rounded-lg border border-white/20 bg-white/10 px-4 py-3 text-sm hover:bg-white/20 sm:col-span-1 sm:justify-self-auto"
          >
            {t("Remove")}
          </button>
          </div>
        </div>
      ))}

      <button
        type="button"
        onClick={addHop}
        className="px-3 py-2 bg-white/10 hover:bg-white/20 border border-white/20 rounded-lg text-sm"
      >
        + {t("Add")} {t("hop")}
      </button>
    </div>

    <input type="hidden" name="hops" value={JSON.stringify(editHops)} />
    </>
    )}

    {/* DRY HOPS */}
    {(editRecipe.type === "Braggot" || editRecipe.type === "Beer") && (
    <>
    <div>
      <label className="mb-2 block font-semibold">
        {t("Dry hop additions")}
      </label>

      {editDryHops.map((h, i) => (
        <div key={i} className="mb-4 w-full space-y-2">

          <input
            placeholder={t("Hop type")}
            className="w-full min-w-0 rounded-lg border border-white/20 bg-black/40 p-3"
            value={h.name}
            onChange={(e) => updateDryHop(i, "name", e.target.value)}
          />

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-[minmax(6rem,0.8fr)_minmax(5rem,0.6fr)_minmax(7rem,1fr)_minmax(9rem,1.4fr)_auto]">
          <input
            type="number"
            min="0"
            max="100"
            step="any"
            placeholder={t("Alpha (%)")}
            aria-label={t("Dry hop {index} alpha acid percentage").replace("{index}", String(i + 1))}
            className="w-full min-w-0 rounded-lg border border-white/20 bg-black/40 p-3"
            value={h.alpha}
            onChange={(e) => updateDryHop(i, "alpha", e.target.value)}
          />

          <input
            type="number"
            min="1900"
            step="1"
            placeholder={t("Year")}
            aria-label={t("Dry hop {index} crop year").replace("{index}", String(i + 1))}
            className="w-full min-w-0 rounded-lg border border-white/20 bg-black/40 p-3"
            value={h.year}
            onChange={(e) => updateDryHop(i, "year", e.target.value)}
          />

          <UnitInput
            kind="g"
            placeholder={`${t("Amount")} (${label("g")})`}
            className="w-full min-w-0 rounded-lg border border-white/20 bg-black/40 p-3"
            value={h.amount}
            onValueChange={(value) => updateDryHop(i, "amount", value)}
          />

          <input
            placeholder={t("Contact time (days)")}
            className="w-full min-w-0 rounded-lg border border-white/20 bg-black/40 p-3"
            value={h.contact}
            onChange={(e) => updateDryHop(i, "contact", e.target.value)}
          />

          <button
            type="button"
            onClick={() => removeDryHop(i)}
            className="col-span-2 justify-self-end rounded-lg border border-white/20 bg-white/10 px-4 py-3 text-sm hover:bg-white/20 sm:col-span-1 sm:justify-self-auto"
          >
            {t("Remove")}
          </button>
          </div>
        </div>
      ))}

      <button
        type="button"
        onClick={addDryHop}
        className="px-3 py-2 bg-white/10 hover:bg-white/20 border border-white/20 rounded-lg text-sm"
      >
        + {t("Add")} {t("dry hop")}
      </button>

      

      
    </div>

    <input type="hidden" name="dry_hops" value={JSON.stringify(editDryHops)} />
    </>
    )}


    {/* Boil time */}
    {(editRecipe.type === "Braggot" || editBeerSubtype === "all_grain") && (
    <>
          <div>
            <label className="block mb-1 font-semibold">{t("Total boil time (minutes)")}</label>
            <input
              name="boil_time"
              type="text"
              defaultValue={editRecipe.boil_time}
              placeholder={t("Length of the boil")}
              className="w-full p-3 rounded bg-black/40 border border-white/20"
            />
          </div>
          {editRecipe.type === "Beer" && <BrewProcessFields key={`process-${editRecipe.id}`} value={editRecipe.brew_process} onChange={editGravity.setProcess} />}
    </>
    )}

  </>
)}


        {editRecipe.type === "Other" && (
          <>
            <label className="font-semibold">
              {t("Style or type (optional)")}
              <input
                name="other_style"
                value={editOtherStyle}
                maxLength={80}
                onChange={(event) => setEditOtherStyle(event.target.value)}
                placeholder={t("Example: Kombucha")}
                className="mt-2 w-full rounded border border-white/20 bg-black/40 p-3"
              />
            </label>
            <label className="font-semibold">
              {t("Ingredients (JSON)")}
              <textarea
                name="ingredients"
                defaultValue={
                  JSON.stringify(getOtherRecipeIngredients(editRecipe.ingredients), null, 2)
                }
                rows={5}
                className="mt-2 w-full rounded border border-white/20 bg-black/40 p-3 font-mono text-sm"
              />
            </label>
            <label className="font-semibold">
              {t("Steps (JSON)")}
              <textarea
                name="steps"
                defaultValue={
                  typeof editRecipe.steps === "string"
                    ? editRecipe.steps
                    : JSON.stringify(editRecipe.steps ?? [], null, 2)
                }
                rows={5}
                className="mt-2 w-full rounded border border-white/20 bg-black/40 p-3 font-mono text-sm"
              />
            </label>
          </>
        )}

        {/* Shared fields */}
        {editRecipe.type !== VEGETABLES && (
          <div>
            <label className="mb-2 block font-semibold">{t("Additives")}</label>
            <RecipeAdditiveFields
              defaultValue={String(editRecipe.additives ?? "")}
            />
          </div>
        )}

        <label className="font-semibold">{t("Full process")}</label>
        <PublicMentionTextarea
          name="full_process"
          defaultValue={editRecipe.full_process ?? ""}
          autoGrow
          rows={6}
          className="block w-full rounded border border-white/20 bg-black/40 p-3"
        />

        <label className="font-semibold">{t("Notes")}</label>
        <PublicMentionTextarea
          name="notes"
          defaultValue={editRecipe.notes ?? ""}
          autoGrow
          rows={4}
          className="block w-full rounded border border-white/20 bg-black/40 p-3"
        />

        {editRecipe.type !== VEGETABLES && <RecipeSecondaryFields
          key={editRecipe.id}
          defaultValue={editRecipe.secondary_additions}
          defaultNotes={editRecipe.secondary_notes}
          defaultEnabled={
            editRecipe.had_secondary === true ||
            Boolean(editRecipe.secondary_additions || editRecipe.secondary_notes)
          }
        />}


        <button
          disabled={savingEdit}
          className="px-4 py-3 bg-green-700 hover:bg-green-600 border border-green-500 rounded-lg font-semibold disabled:opacity-50"
        >
          {savingEdit ? t("Saving...") : t("Save changes")}
        </button>
      </form>

      <button
        onClick={() => setOpenEdit(null)}
        className="mt-4 w-full px-4 py-2 bg-zinc-700 hover:bg-zinc-600 border border-zinc-500 rounded-lg font-semibold"
      >
        {t("Cancel")}
      </button>
    </div>
  </>
)}

{batchInventoryDialog && typeof document !== "undefined" && createPortal(
  <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 px-4">
    <section
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="batch-inventory-dialog-title"
      className="w-full max-w-lg rounded-xl border border-amber-400/30 bg-zinc-900 p-6 text-white shadow-2xl"
    >
      <h2 id="batch-inventory-dialog-title" className="mb-3 text-xl font-bold">
        {batchInventoryDialog.error
          ? t("Could not check inventory")
          : t("Not enough inventory for this recipe")}
      </h2>
      {batchInventoryDialog.error ? (
        <p role="alert" className="mb-6 text-sm text-amber-200">
          {batchInventoryDialog.error}
        </p>
      ) : (
        <>
          <p className="mb-3 text-sm text-zinc-300">
            {t("The new batch has not been opened. Add or match these ingredients before continuing:")}
          </p>
          <ul className="mb-4 list-disc space-y-1 pl-5 text-sm text-amber-200">
            {batchInventoryDialog.issues?.map((issue, index) => (
              <li key={`${index}:${issue}`}>{issue}</li>
            ))}
          </ul>
          <p className="mb-6 text-sm text-zinc-300">
            {t("You can temporarily continue without using inventory for this batch. Your inventory and inventory setting will not be changed.")}
          </p>
        </>
      )}
      <div className="flex flex-col-reverse justify-end gap-3 sm:flex-row">
        <button
          type="button"
          onClick={() => setBatchInventoryDialog(null)}
          className="rounded-lg border border-white/20 bg-white/10 px-4 py-2 font-semibold hover:bg-white/20"
        >
          {batchInventoryDialog.error ? t("Close") : t("Review recipe")}
        </button>
        {!batchInventoryDialog.error && (
          <button
            type="button"
            onClick={() => {
              openRecipeBatch(
                batchInventoryDialog.recipe,
                batchInventoryDialog.vesselId,
                batchInventoryDialog.planId,
                true,
                batchInventoryDialog.volume
              );
              setBatchInventoryDialog(null);
            }}
            className="rounded-lg border border-amber-400/40 bg-amber-700/80 px-4 py-2 font-semibold hover:bg-amber-700"
          >
            {t("Continue without inventory")}
          </button>
        )}
      </div>
    </section>
  </div>,
  document.body
)}

<ConfirmDialog
  open={confirmDeleteId !== null}
  title={t("Delete recipe?")}
  message={
    confirmDeleteId && recipeActionErrors[confirmDeleteId]
      ? `${t("Could not delete this recipe:")} ${translateRecipeError(recipeActionErrors[confirmDeleteId], t)}`
      : t("Are you sure you want to delete this recipe? This action cannot be undone.")
  }
  confirmLabel={t("Delete")}
  onConfirm={async () => {
    if (!confirmDeleteId) return false;
    return await deleteRecipe(confirmDeleteId);
  }}
  onCancel={() => setConfirmDeleteId(null)}
/>

        {/* STYLE SELECT MODAL */}
        {openStyleSelect && typeof document !== "undefined" && createPortal(
          <div
            className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/70 px-4 py-8 backdrop-blur-sm sm:items-center"
            onClick={() => setOpenStyleSelect(false)}
          >
            <div
              className="max-h-[calc(100dvh-4rem)] w-full max-w-md overflow-y-auto rounded-xl border border-white/10 bg-black/60 p-6"
              onClick={(e) => e.stopPropagation()}
            >
              <h2 className="text-2xl font-bold text-center mb-6">{t("Choose recipe type")}</h2>

              <div className="flex flex-col gap-4">
                {["Mead", "Beer", "Cider", "Wine", "Seltzer", "Braggot", VEGETABLES, "Other"].map((type) => (
                  <button
                    key={type}
                    onClick={() => {
                      router.push(`/my-recipes/new/${type.toLowerCase()}`);
                    }}
                    className="px-4 py-3 bg-white/10 hover:bg-white/20 border border-white/20 rounded-lg font-semibold"
                  >
                    {t(type)}
                  </button>
                ))}
              </div>

              <button
                onClick={() => setOpenStyleSelect(false)}
                className="mt-8 w-full px-4 py-2 bg-white/10 hover:bg-white/20 border border-white/20 rounded-lg font-semibold"
              >
                {t("Cancel")}
              </button>
            </div>
          </div>,
          document.body
        )}

      </div>
      <RecipesGuide />
    </main>
  );
}
