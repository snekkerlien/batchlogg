import TranslatedText from "@/app/components/TranslatedText";
import { readYeasts } from "@/lib/recipes/yeasts";

/** The yeast of a recipe or batch. Several yeasts are shown as a list with the packages of each. */
export default function YeastDetails({ recipe }: {
  recipe: { yeast?: string | null; yeast_package_count?: number | string | null; yeasts?: unknown };
}) {
  const yeasts = readYeasts(recipe);
  if (yeasts.length > 1) {
    return (
      <div>
        <p className="mb-2 font-semibold text-white"><TranslatedText text="Yeast" /></p>
        <ul className="divide-y divide-white/10 rounded-lg border border-white/10">
          {yeasts.map((yeast, index) => (
            <li key={index} className="flex justify-between gap-4 px-3 py-2">
              <span className="min-w-0 break-words">{yeast.name}</span>
              {yeast.count !== null && <span className="shrink-0 font-medium">× {yeast.count}</span>}
            </li>
          ))}
        </ul>
      </div>
    );
  }
  return (
    <>
      {yeasts.length > 0 && <p><strong><TranslatedText text="Yeast" />:</strong> {yeasts[0].name}</p>}
      {recipe.yeast_package_count != null && (
        <p><strong><TranslatedText text="Yeast package count" />:</strong> {recipe.yeast_package_count}</p>
      )}
    </>
  );
}
