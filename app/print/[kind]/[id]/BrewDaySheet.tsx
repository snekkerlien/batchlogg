import { useUnits } from "@/app/components/Units";
import { defaultTimerMinutes, getBrewDayQuest, stepAdditions } from "@/lib/brewing/brewDayChecklist";
import { buildDryHopSchedule, parseDryHops } from "@/lib/brewing/dryHopSchedule";
import { ingredientGroups, type PrintRecipe } from "@/lib/brewing/printSheet";
import { numberedSteps } from "@/lib/brewing/textBlocks";
import { brewStepTargets, readBrewProcess } from "@/lib/recipes/brewProcess";
import { vegetablePlan, VEGETABLES } from "@/lib/recipes/vegetables";
import { useTranslation } from "@/lib/i18n/useTranslation";
import { formatMetricText, formatQuantity, temperatureText } from "@/lib/units";
import { IngredientGroups, KeyNumbers, PrintText, useRecipeNumbers } from "./PrintParts";

// Longer texts would leave the column next to them empty.
const SHORT_METHOD = 500;

/** To write on while brewing: boxes to tick, and room for what was measured. */
export default function BrewDaySheet({ recipe, date }: { recipe: PrintRecipe; date: string }) {
  const { t } = useTranslation();
  const { system } = useUnits();
  const quest = getBrewDayQuest(recipe);
  const hasBoil = quest.steps.some((step) => step.id === "boil");
  const target = (value: unknown, format: (number: number) => string | null) =>
    value !== null && value !== undefined && value !== "" && Number.isFinite(Number(value)) ? format(Number(value)) : "";
  const volume = (value: unknown) => target(value, (number) => formatQuantity("volume", number, system));
  const process = readBrewProcess(recipe.brew_process);
  const temperature = (celsius: number | null | undefined) => (celsius == null ? "" : temperatureText(celsius, system));
  const mashTemperatures = process.mash_steps.map((step) => temperature(step.temperature)).filter(Boolean).join(", ");
  const isVegetables = recipe.type === VEGETABLES;
  const measurements = isVegetables ? [
    ...vegetablePlan({ brew_process: recipe.brew_process }, system, t),
    [t("pH at the start"), ""],
  ] : [
    ...(hasBoil ? [
      [t("Strike water temperature"), ""],
      [t("Mash temperature"), mashTemperatures],
      ...(process.mash_ph === null ? [] : [[t("Mash pH"), String(process.mash_ph)]]),
      [t("Boil volume"), volume(recipe.boil_volume)],
      [t("Gravity before the boil"), ""],
    ] : []),
    [t("Original gravity"), target(recipe.og, (number) => number.toFixed(3))],
    [t("Volume in the fermenter"), volume(recipe.volume)],
    [t("Temperature when the yeast is added"), temperature(process.fermentation_steps.find((step) => step.temperature !== null)?.temperature)],
  ];
  const method = [numberedSteps(recipe.steps), recipe.full_process]
    .filter((text): text is string => typeof text === "string" && Boolean(text.trim()))
    .map((text) => text.trim())
    .join("\n\n");
  const methodText = method && (
    <>
      <h2>{t(isVegetables ? "Full process" : "Brewing method")}</h2>
      <PrintText text={method} />
    </>
  );
  const methodFits = method.length <= SHORT_METHOD;
  // Dry hops have their own table, since they are not weighed on the brew day.
  const ingredients = ingredientGroups({ ...recipe, dry_hops: [] }, system, t);
  // Only the days between the additions are used, so any start date will do.
  const dryHopDays = buildDryHopSchedule(parseDryHops(recipe.type, recipe.dry_hops), "2026-01-01").days;
  // Hops are saved in grams, and additives as text with their own unit.
  const additionAmount = (kind: string, amount: string) =>
    kind === "additive" ? formatMetricText(amount, system) : target(amount, (number) => formatQuantity("g", number, system));

  return (
    <>
      <KeyNumbers numbers={useRecipeNumbers(recipe)} />
      <div className="columns">
        <div>
          <h2>{t("Ingredients")}</h2>
          <IngredientGroups groups={ingredients} boxes />
        </div>
        <div>
          <h2>{t("Measurements")}</h2>
          <table className="grid-lines">
            <thead><tr><th>{t("Date")}</th><th colSpan={2}>{date}</th></tr>
              <tr><th /><th>{t("Target")}</th><th>{t("Measured")}</th></tr></thead>
            <tbody>
              {measurements.map(([label, value]) => (
                <tr key={label} className="blank"><td>{label}</td><td>{value}</td><td style={{ width: "28mm" }} /></tr>
              ))}
            </tbody>
          </table>
          {methodFits && methodText}
        </div>
      </div>
      {!methodFits && methodText}

      <h2>{t("Brew day steps")}</h2>
      <table>
        <thead><tr><th /><th>{t("Step")}</th><th>{t("Duration")}</th><th style={{ width: "28mm" }}>{t("Started at")}</th></tr></thead>
        <tbody>
          {quest.steps.map((step) => {
            const minutes = defaultTimerMinutes(quest, step.id);
            const additions = stepAdditions(quest, step.id);
            const targets = brewStepTargets(recipe.brew_process, step.id, system, t);
            return (
              <tr key={step.id}>
                <td className="box" />
                <td>
                  <strong>{t(step.title)}</strong>
                  {targets.map((target) => <div key={target}>{target}</div>)}
                  {additions.length > 0 && (
                    <ul>
                      {additions.map((addition) => (
                        <li key={addition.id} className="tick">
                          {(step.id === "boil" ? t("{minutes} min left") : t("{minutes} min")).replace("{minutes}", String(addition.minutes))}
                          {": "}{addition.name} <strong>{additionAmount(addition.kind, addition.amount)}</strong>
                          {addition.temperatureC !== undefined && ` · ${temperatureText(addition.temperatureC, system)}`}
                        </li>
                      ))}
                    </ul>
                  )}
                </td>
                <td>{minutes ? `${minutes} min` : ""}</td>
                <td />
              </tr>
            );
          })}
        </tbody>
      </table>

      {dryHopDays.length > 0 && (
        <div className="keep">
          <h2>{t("Dry hops")}</h2>
          <table>
            <thead><tr><th /><th>{t("Day")}</th><th>{t("Hops")}</th><th style={{ width: "36mm" }}>{t("Date")}</th></tr></thead>
            <tbody>
              {dryHopDays.map((day) => (
                <tr key={day.offset}>
                  <td className="box" />
                  <td style={{ width: "14mm" }}>{day.offset + 1}</td>
                  <td>{day.hops.map((hop) => `${hop.name} ${formatQuantity("g", hop.amount, system) ?? ""}`.trim()).join(", ")}</td>
                  <td />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="keep">
        <h2>{t("Fermentation log")}</h2>
        <table className="grid-lines">
          <thead><tr><th style={{ width: "28mm" }}>{t("Date")}</th><th style={{ width: "24mm" }}>{isVegetables ? "pH" : t("Gravity")}</th><th style={{ width: "28mm" }}>{t("Temperature")}</th><th>{t("Notes")}</th></tr></thead>
          <tbody>{Array.from({ length: hasBoil ? 6 : 5 }, (_, index) => <tr key={index} className="blank"><td /><td /><td /><td /></tr>)}</tbody>
        </table>
      </div>
      <div className="keep">
        <h2>{t("Notes")}</h2>
        {Array.from({ length: hasBoil ? 4 : 2 }, (_, index) => <div key={index} className="line" />)}
      </div>
    </>
  );
}
