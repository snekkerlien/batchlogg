"use client";

import { useEffect, useState } from "react";
import { loadFeatures } from "@/lib/auth/ownProfile";
import type { FeatureToggleKey } from "./toggles";

type FeatureVisibility = Record<FeatureToggleKey, boolean>;

export function useFeatureVisibility(): FeatureVisibility {
  const [features, setFeatures] = useState<FeatureVisibility>({
    "business-accounts": false,
    "brewery-reviews": false,
    "brewing-academy": false,
    taproom: false,
    payments: false,
  });

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const result = await loadFeatures();
        if (active) {
          setFeatures({
            "business-accounts": result["business-accounts"] === true,
            "brewery-reviews": result["brewery-reviews"] === true,
            "brewing-academy": result["brewing-academy"] === true,
            taproom: result.taproom === true,
            payments: result.payments === true,
          });
        }
      } catch (error) {
        console.error("Could not load feature visibility", error);
        if (active) setFeatures({
          "business-accounts": false,
          "brewery-reviews": false,
          "brewing-academy": false,
          taproom: false,
          payments: false,
        });
      }
    }
    void load();
    window.addEventListener("batchlogg-preferences-saved", load);
    return () => {
      active = false;
      window.removeEventListener("batchlogg-preferences-saved", load);
    };
  }, []);

  return features;
}
