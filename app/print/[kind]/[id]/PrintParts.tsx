import type { ReactNode } from "react";
import type { PrintGroup, PrintRecipe, PrintRow } from "@/lib/brewing/printSheet";
import { formatQuantity } from "@/lib/units";
import { UnitAwareText, useUnits } from "@/app/components/Units";
import { textBlocks } from "@/lib/brewing/textBlocks";
import { useTranslation } from "@/lib/i18n/useTranslation";

export type Numbers = [label: string, value: ReactNode][];

export function useDateText() {
  const { language } = useTranslation();
  return (value: string | number | null | undefined, month: "short" | "long" = "short") => {
    if (!value) return "";
    // A day without a time is the same day everywhere.
    const date = new Date(typeof value === "string" && value.length === 10 ? `${value}T12:00:00` : value);
    return Number.isFinite(date.getTime())
      ? date.toLocaleDateString(language === "nb" ? "nb-NO" : "en-GB", { day: "numeric", month, year: "numeric" })
      : "";
  };
}

export function KeyNumbers({ numbers }: { numbers: Numbers }) {
  return (
    <dl className="numbers">
      {numbers.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
    </dl>
  );
}

/** What the recipe aims for. */
export function useRecipeNumbers(recipe: PrintRecipe): Numbers {
  const { t } = useTranslation();
  const { system } = useUnits();
  const numbers: Numbers = [];
  const add = (label: string, value: unknown, format: (number: number) => string | null) => {
    if (value === null || value === undefined || value === "" || !Number.isFinite(Number(value))) return;
    numbers.push([label, format(Number(value))]);
  };
  add(t("Batch volume"), recipe.volume, (value) => formatQuantity("volume", value, system));
  add("OG", recipe.og, (value) => value.toFixed(3));
  add("FG", recipe.fg, (value) => value.toFixed(3));
  add("ABV", recipe.abv, (value) => `${value.toFixed(1)}%`);
  if (recipe.type === "Beer" || recipe.type === "Braggot") {
    add("IBU", recipe.ibu, (value) => value.toFixed(0));
    add("EBC", recipe.ebc, (value) => value.toFixed(0));
    add(t("Boil volume"), recipe.boil_volume, (value) => formatQuantity("volume", value, system));
    add(t("Boil time"), recipe.boil_time, (value) => `${value} min`);
  }
  return numbers;
}

export function IngredientTable({ rows, totals = [], boxes = false }: { rows: PrintRow[]; totals?: PrintRow[]; boxes?: boolean }) {
  return (
    <table>
      <tbody>
        {rows.map((row, index) => (
          <tr key={index}>
            {boxes && <td className="box" />}
            <td>{row.name}{row.detail && <span className="muted"> · {row.detail}</span>}</td>
            <td className="amount">{row.amount}</td>
          </tr>
        ))}
        {totals.map((row) => (
          <tr key={row.name} className="total">
            {boxes && <td />}
            <td>{row.name}{row.detail && <span className="muted"> · {row.detail}</span>}</td>
            <td className="amount">{row.amount}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** What a brewer has written, with its lists set up as lists. */
export function PrintText({ text }: { text: string }) {
  return textBlocks(text).map((block, index) => {
    if (block.kind === "heading") return <h3 key={index}><UnitAwareText text={block.text} /></h3>;
    if (block.kind === "text") return <p key={index} className="text"><UnitAwareText text={block.text} /></p>;
    const items = block.kind === "numbers" ? block.items : block.items.map((item) => ({ number: null, text: item }));
    const List = block.kind === "numbers" ? "ol" : "ul";
    return (
      <List key={index} className="list">
        {items.map((item, position) => (
          <li key={position}>
            <span className="marker">{item.number === null ? "•" : `${item.number}.`}</span>
            <span className="text"><UnitAwareText text={item.text} /></span>
          </li>
        ))}
      </List>
    );
  });
}

export function IngredientGroups({ groups, boxes }: { groups: PrintGroup[]; boxes?: boolean }) {
  return groups.map((group) => (
    <div key={group.title}>
      <h3>{group.title}</h3>
      <IngredientTable rows={group.rows} totals={group.totals} boxes={boxes} />
    </div>
  ));
}
