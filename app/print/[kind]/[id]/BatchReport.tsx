import { useUnits } from "@/app/components/Units";
import { MomentDetails, useMomentTitle } from "@/app/batch-replay/[batchId]/MomentText";
import { ingredientGroups, type PrintRecipe } from "@/lib/brewing/printSheet";
import { buildReplay, type ReplayData, replayLines } from "@/lib/brewing/replay";
import { useTranslation } from "@/lib/i18n/useTranslation";
import { formatQuantity } from "@/lib/units";
import { brewProcessGroups } from "@/lib/recipes/brewProcess";
import { vegetablePlan, VEGETABLES } from "@/lib/recipes/vegetables";
import { IngredientGroups, KeyNumbers, type Numbers, PrintText, useDateText, useRecipeNumbers } from "./PrintParts";
import PrintGraph from "./PrintGraph";

export type ReportOptions = { notes: boolean; graph: boolean; pictures: boolean };

/** What happened to a batch, from the brew day until now or until it was finished. */
export default function BatchReport({ data, recipe, options }: { data: ReplayData; recipe: PrintRecipe | null; options: ReportOptions }) {
  const { t } = useTranslation();
  const { system } = useUnits();
  const dateText = useDateText();
  const title = useMomentTitle();
  const { batch } = data;
  const { start, moments } = buildReplay(data);
  const { gravity, temperature } = replayLines(data, start);
  const numbers: Numbers = [...useRecipeNumbers(recipe ?? { type: batch.type ?? "Other", volume: batch.volume_l, og: batch.og, fg: batch.fg, abv: batch.abv })];
  if (recipe?.type === VEGETABLES) numbers.push(...vegetablePlan({ brew_process: recipe.brew_process }, system, t));
  const packaged = formatQuantity("volume", batch.packaged_volume_l, system);
  if (packaged) numbers.push([t("Packaged volume"), packaged]);
  if (batch.rating !== null) numbers.push([t("Rating"), `${batch.rating}/5`]);
  const shown = moments.filter((moment) =>
    moment.kind === "photo" ? options.pictures || (options.notes && moment.text) : moment.kind !== "note" || options.notes);

  return (
    <>
      <KeyNumbers numbers={numbers} />
      {options.graph && gravity.length > 1 && (
        <div className="keep">
          <h2>{t("Fermentation")}</h2>
          <PrintGraph gravity={gravity} temperature={temperature} />
        </div>
      )}
      {recipe && (
        <>
          <h2>{t("Ingredients")}</h2>
          <IngredientGroups groups={ingredientGroups(recipe, system, t)} />
          <IngredientGroups groups={brewProcessGroups(recipe.brew_process, system, t)} />
        </>
      )}
      <h2>{t("History")}</h2>
      <table>
        <tbody>
          {shown.map((moment) => (
            <tr key={moment.id}>
              <td className="date">{dateText(moment.time)}</td>
              <td>
                <strong>{moment.kind === "photo" && !options.pictures ? t("Note") : title(moment)}</strong>
                {moment.kind === "photo" ? (
                  <>
                    {options.pictures && (
                      // eslint-disable-next-line @next/next/no-img-element -- printing doesn't wait for pictures that load later
                      <img src={moment.imageUrl} alt={t("Photo")} />
                    )}
                    {options.notes && moment.text && <PrintText text={moment.text} />}
                  </>
                ) : moment.kind === "note" ? <PrintText text={moment.text} /> : <MomentDetails moment={moment} data={data} />}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
