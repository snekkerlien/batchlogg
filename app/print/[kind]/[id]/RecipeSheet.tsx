import { useUnits } from "@/app/components/Units";
import { ingredientGroups, type PrintRecipe, secondaryGroup } from "@/lib/brewing/printSheet";
import { brewProcessGroups } from "@/lib/recipes/brewProcess";
import { numberedSteps } from "@/lib/brewing/textBlocks";
import { useTranslation } from "@/lib/i18n/useTranslation";
import { IngredientGroups, IngredientTable, KeyNumbers, PrintText, useRecipeNumbers } from "./PrintParts";

export default function RecipeSheet({ recipe, name }: { recipe: PrintRecipe; name: string }) {
  const { t } = useTranslation();
  const { system } = useUnits();
  const groups = ingredientGroups(recipe, system, t);
  const process = brewProcessGroups(recipe.brew_process, system, t);
  const secondary = secondaryGroup(recipe, system);
  const texts = [[t("Process"), numberedSteps(recipe.steps)], [t("Brewing method"), recipe.full_process], [t("Brewer’s notes"), recipe.notes]]
    .filter((entry): entry is [string, string] => typeof entry[1] === "string" && Boolean(entry[1].trim()));
  return (
    <>
      <KeyNumbers numbers={useRecipeNumbers(recipe)} />
      {groups.length > 0 && <h2>{t("Ingredients")}</h2>}
      <IngredientGroups groups={groups} />
      {process.length > 0 && <h2>{t("Mash and fermentation")}</h2>}
      <IngredientGroups groups={process} />
      {texts.map(([title, value]) => (
        <section key={title}><h2>{title}</h2><PrintText text={value} /></section>
      ))}
      {/* Weeks after the brew day, so it gets its own page and isn't mixed up with the recipe itself. */}
      {(secondary.rows.length > 0 || secondary.text) && (
        <section className="new-page">
          <p className="muted">{name}</p>
          <h2 className="page-title">{t("Secondary fermentation")}</h2>
          {secondary.rows.length > 0 && <IngredientTable rows={secondary.rows} />}
          {secondary.text && <PrintText text={secondary.text} />}
        </section>
      )}
    </>
  );
}
