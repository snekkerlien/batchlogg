import type { SiteLanguage } from "./language";
import englishWording from "./englishWording.json";

export type MessageKey = string;
type Messages = Record<MessageKey, string>;

// English keys are the text itself, so only the few that differ are part of every page.
// Other languages are large and are only downloaded by the people who use them.
const loaders: Record<Exclude<SiteLanguage, "en">, () => Promise<{ default: Messages }>> = {
  nb: () => import("./locales/nb.json"),
};
const loaded: Partial<Record<SiteLanguage, Messages>> = { en: englishWording };

export function isLanguageLoaded(language: SiteLanguage) {
  return loaded[language] !== undefined;
}

export async function loadLanguage(language: SiteLanguage) {
  if (language === "en" || loaded[language]) return;
  loaded[language] = (await loaders[language]()).default;
}

// The texts shown so far in this browser, with their English key. `t` only gets the site's own texts, so
// this tells them apart from what members have written.
const shown = new Map<string, MessageKey>();

export function siteText(text: string): MessageKey | undefined {
  return shown.get(text);
}

// English is shown until the language has been loaded with loadLanguage.
export function getMessage(language: SiteLanguage, key: MessageKey) {
  const message = findMessage(language, key);
  if (typeof window !== "undefined") shown.set(message, key);
  return message;
}

function findMessage(language: SiteLanguage, key: MessageKey) {
  const messages = loaded[language];
  const message = messages?.[key];
  if (message !== undefined) return message;
  if (language === "en" || !messages) return loaded.en?.[key] ?? key;
  throw new Error(`Missing ${language} translation for "${key}"`);
}
