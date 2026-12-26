import { parseRecipeAdditives } from "@/lib/brewing/brewDayChecklist";
import { ingredientTotals } from "@/lib/brewing/ingredientTotals";
import { getOtherRecipeIngredients } from "@/lib/recipes/otherRecipe";
import { vegetableIngredients, VEGETABLES } from "@/lib/recipes/vegetables";
import { readYeasts } from "@/lib/recipes/yeasts";
import { parseSecondaryAdditions } from "@/lib/recipes/secondaryAdditions";
import { formatMetricText, formatQuantity, temperatureText, type UnitSystem } from "@/lib/units";

export type PrintRecipe = Record<string, unknown> & { id?: string; name?: string | null; type: string };
export type PrintRow = { name: string; detail: string; amount: string };
export type PrintGroup = { title: string; rows: PrintRow[]; totals?: PrintRow[] };

function rowsOf(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter((row) => row && typeof row === "object") : [];
}

function text(value: unknown) {
  return typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
}

function numberOf(value: unknown) {
  const number = Number(text(value).replace(",", ".") || Number.NaN);
  return Number.isFinite(number) ? number : null;
}

/** Every ingredient of a recipe under a heading, with the amounts in the units of the reader. */
export function ingredientGroups(recipe: PrintRecipe, system: UnitSystem, t: (key: string) => string): PrintGroup[] {
  const { type } = recipe;
  const quantity = (kind: "volume" | "kg" | "g", value: unknown) => formatQuantity(kind, numberOf(value), system) ?? "";
  const join = (...parts: (string | false | null)[]) => parts.filter(Boolean).join(" · ");
  const hopDetails = (hop: Record<string, unknown>) =>
    [numberOf(hop.alpha) !== null && `${numberOf(hop.alpha)}% alpha`, text(hop.year)] as const;
  const written = (row: { name?: unknown; amount?: unknown; unit?: unknown }): PrintRow => ({
    name: text(row.name), detail: "", amount: formatMetricText(`${text(row.amount)} ${text(row.unit)}`.trim(), system),
  });
  const groups: PrintGroup[] = [];
  const add = (title: string, rows: PrintRow[]) => {
    const filled = rows.filter((row) => row.name || row.amount);
    if (filled.length) groups.push({ title: t(title), rows: filled });
  };

  const isBeer = type === "Beer";
  if (type === "Mead" && (text(recipe.base_liquid) || numberOf(recipe.base_liquid_amount) !== null)) {
    add("Base liquid", [{ name: text(recipe.base_liquid) || t("Water"), detail: "", amount: quantity("volume", recipe.base_liquid_amount) }]);
  }
  if (isBeer || type === "Braggot") {
    const malts = rowsOf(recipe.malts);
    const total = malts.reduce((sum, malt) => sum + (numberOf(malt.amount) ?? 0), 0);
    add("Malts", malts.map((malt) => {
      const amount = numberOf(malt.amount);
      const ebc = numberOf(malt.ebc);
      return {
        name: text(malt.name),
        detail: join(ebc !== null && `EBC ${Math.round(ebc)}`, malts.length > 1 && total > 0 && amount !== null && `${Math.round((amount / total) * 100)}%`),
        amount: quantity("kg", malt.amount),
      };
    }));
    add("Hops", rowsOf(recipe.hops).map((hop) => {
      const temperature = numberOf(hop.temperature);
      const minutes = text(hop.time) && `${text(hop.time)} min`;
      return {
        name: text(hop.name),
        detail: join(
          hop.addition_type === "whirlpool" && t("Whirlpool"),
          minutes,
          hop.addition_type === "whirlpool" && temperature !== null && temperatureText(temperature, system),
          ...hopDetails(hop)
        ),
        amount: quantity("g", hop.amount),
      };
    }));
  }
  if (isBeer) {
    add("Dry hops", rowsOf(recipe.dry_hops).map((hop) => ({
      name: text(hop.name),
      detail: join(text(hop.contact) && `${text(hop.contact)} ${t("days contact")}`, ...hopDetails(hop)),
      amount: quantity("g", hop.amount),
    })));
  }
  if (isBeer || type === "Braggot") {
    const totals = ingredientTotals({ malts: recipe.malts, hops: recipe.hops, dry_hops: isBeer ? recipe.dry_hops : null });
    const malts = groups.find((group) => group.title === t("Malts"));
    if (malts && totals.malt !== null) malts.totals = [{ name: t("Total malt"), detail: "", amount: quantity("kg", totals.malt) }];
    // Below the last hops, since dry hops are counted too.
    const hops = groups.filter((group) => group.title === t("Hops") || group.title === t("Dry hops")).pop();
    if (hops && totals.hops !== null) {
      hops.totals = [{
        name: t("Total hops"),
        detail: totals.hopsByName.map((hop) => `${hop.name} ${quantity("g", hop.amount)}`).join(" · "),
        amount: quantity("g", totals.hops),
      }];
    }
  }
  if ((type === "Mead" || type === "Braggot") && (text(recipe.honey_type) || numberOf(recipe.honey_amount) !== null)) {
    add("Honey", [{ name: text(recipe.honey_type) || t("Unspecified"), detail: "", amount: quantity("kg", recipe.honey_amount) }]);
  }
  if (type === "Mead") add("Fruits", rowsOf(recipe.fruits).map(written));
  if (["Cider", "Wine", "Seltzer"].includes(type)) {
    add(type === "Wine" ? "Must / juice" : "Juice", [{ name: text(recipe.juice_type), detail: "", amount: "" }]);
    if (numberOf(recipe.sugar_amount)) add("Sugar added", [{ name: t("Sugar"), detail: "", amount: quantity("kg", recipe.sugar_amount) }]);
  }
  if (type === VEGETABLES) add("Ingredients", vegetableIngredients({ ingredients: recipe.ingredients, brew_process: recipe.brew_process }, system, t));
  if (type === "Other") add("Ingredients", getOtherRecipeIngredients(recipe.ingredients).map(written));
  add("Yeast", readYeasts(recipe).map(({ name, count }) => ({ name, detail: "", amount: count ? `× ${count}` : "" })));
  add("Additives", parseRecipeAdditives(recipe.additives).map((additive) => ({
    name: additive.name,
    detail: additive.minutes !== null ? `${additive.minutes} min` : "",
    amount: formatMetricText(additive.amount, system),
  })));
  return groups;
}

export function secondaryGroup(recipe: PrintRecipe, system: UnitSystem): { rows: PrintRow[]; text: string } {
  const additions = parseSecondaryAdditions(recipe.secondary_additions);
  return {
    rows: [...additions.additives, ...additions.fruits]
      .filter((item) => item.name.trim())
      .map((item) => ({ name: item.name.trim(), detail: "", amount: formatMetricText(`${item.amount} ${item.unit}`.trim(), system) })),
    text: [additions.legacyText, text(recipe.secondary_notes)].filter(Boolean).join("\n"),
  };
}
