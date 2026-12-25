"use client";

import { useCallback, useId, useMemo, useState } from "react";
import { estimateFinalGravity, estimateGravity } from "@/lib/brewing/gravityEstimate";
import { useTranslation } from "@/lib/i18n/useTranslation";
import { readBrewProcess } from "@/lib/recipes/brewProcess";

type GravityValue = {
  /** What the brewer typed, or null while the estimate is used. */
  value: string | null;
  estimate: number | null;
  onChange: (value: string | null) => void;
};

function gravityNumber(text: string) {
  const number = Number(text.trim().replace(",", "."));
  return text.trim() && Number.isFinite(number) ? number : null;
}

/** The gravities of a recipe that is being written. They follow the malts until the brewer types their own. */
export function useRecipeGravity(malts: unknown, volume: unknown) {
  const [og, setOg] = useState<string | null>(null);
  const [fg, setFg] = useState<string | null>(null);
  const [process, setProcess] = useState({ efficiency: "", attenuation: "" });
  const estimate = useMemo(() => estimateGravity({ malts, volume, ...process }), [malts, volume, process]);
  const originalGravity = og === null ? estimate?.og ?? null : gravityNumber(og);
  const finalEstimate = estimate && originalGravity !== null && originalGravity > 1 ? estimateFinalGravity(originalGravity, estimate.left) : null;

  /** Starts with a saved recipe. A gravity that is the same as the estimate keeps following the malts. */
  const load = useCallback((recipe: { og?: unknown; fg?: unknown; malts?: unknown; volume?: unknown; brew_process?: unknown }) => {
    const { efficiency, attenuation } = readBrewProcess(recipe.brew_process);
    const saved = estimateGravity({ malts: recipe.malts, volume: recipe.volume, efficiency, attenuation });
    const typed = (value: unknown, estimated: number | null) => {
      const number = value == null ? null : gravityNumber(String(value));
      return number === null || number.toFixed(3) === estimated?.toFixed(3) ? null : String(value);
    };
    setProcess({ efficiency: String(efficiency ?? ""), attenuation: String(attenuation ?? "") });
    setOg(typed(recipe.og, saved?.og ?? null));
    const savedOg = recipe.og == null ? saved?.og ?? null : gravityNumber(String(recipe.og));
    setFg(typed(recipe.fg, saved && savedOg !== null ? estimateFinalGravity(savedOg, saved.left) : null));
  }, []);

  return {
    og: { value: og, estimate: estimate?.og ?? null, onChange: setOg } satisfies GravityValue,
    fg: { value: fg, estimate: finalEstimate, onChange: setFg } satisfies GravityValue,
    originalGravity,
    finalGravity: fg === null ? finalEstimate : gravityNumber(fg),
    guessed: estimate?.guessed ?? [],
    setProcess,
    load,
  };
}

/** A gravity with the estimate from the recipe. For a batch it is only offered, since that one is measured. */
export default function GravityField({ value, estimate, onChange, fillIn = true, className, "aria-describedby": describedBy, ...props }: GravityValue & {
  id?: string;
  name: string;
  placeholder?: string;
  required?: boolean;
  /** Puts the estimate in the field while it is empty. */
  fillIn?: boolean;
  className: string;
  "aria-describedby"?: string;
}) {
  const { t } = useTranslation();
  const noteId = useId();
  const estimated = estimate?.toFixed(3) ?? "";
  const follows = fillIn && value === null;
  const isSame = gravityNumber(value ?? "")?.toFixed(3) === estimated;
  const note = estimated !== "" && (follows || !isSame);
  return (
    <div>
      <input
        {...props}
        type="text"
        inputMode="decimal"
        pattern="\s*[0-9]+([.,][0-9]+)?\s*"
        title={props.placeholder}
        value={follows ? estimated : value ?? ""}
        onChange={(event) => onChange(event.target.value)}
        onBlur={() => {
          if (fillIn && value !== null && !value.trim()) onChange(null);
        }}
        aria-describedby={[describedBy, note && noteId].filter(Boolean).join(" ") || undefined}
        className={className}
      />
      {note && (
        <p id={noteId} className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-white/60">
          {follows ? t("Estimated from the recipe. Type your own number to change it.") : (
            <>
              <span>{t("Estimated from the recipe: {gravity}").replace("{gravity}", estimated)}</span>
              <button type="button" onClick={() => onChange(fillIn ? null : estimated)} className="font-semibold text-green-300 underline underline-offset-4">
                {t("Use the estimate")}
              </button>
            </>
          )}
        </p>
      )}
    </div>
  );
}
