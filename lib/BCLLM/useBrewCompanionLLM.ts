"use client";

import { BREWCOMPANION_ERROR_KEYS, translateApiError } from "@/lib/i18n/apiErrors";
import { useTranslation } from "@/lib/i18n/useTranslation";

const UNAVAILABLE = "BrewCompanion is unavailable right now. Please try again.";

export function useBrewCompanionLLM() {
  const { t } = useTranslation();

  async function ask(
    prompt: string,
    history: { role: "assistant" | "user"; content: string }[] = []
  ): Promise<string> {
    try {
      const response = await fetch("/api/brewcompanion", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt, history }),
      });
      const data = await response.json();
      if (response.ok && typeof data.answer === "string") return data.answer;
      return translateApiError(
        typeof data.error === "string" ? data.error : UNAVAILABLE,
        t,
        BREWCOMPANION_ERROR_KEYS
      );
    } catch (error) {
      console.error("Could not ask BrewCompanion", error);
      return translateApiError(UNAVAILABLE, t, BREWCOMPANION_ERROR_KEYS);
    }
  }

  return { ask };
}
