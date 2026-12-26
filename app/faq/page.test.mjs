import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const compiled = ts.transpileModule(readFileSync(new URL("./page.tsx", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
}).outputText;

const expectedLinks = {
  "What is Batchlogg, and who is it for?": ["/about"],
  "What’s included in the free plan versus Premium?": ["/premium"],
  "How do I create and track my first batch?": ["/dashboard"],
  "How do I create or find a recipe?": ["/my-recipes", "/recipes"],
  "How do I manage my ingredients and inventory?": ["/inventory"],
  "Can I share recipes or batches with other members?": ["/my-recipes", "/dashboard"],
  "Can I use Batchlogg on my phone or computer?": ["/install", "/download-app"],
  "How do I reset my password?": ["/auth/forgot"],
  "How do I delete my account and data?": ["/settings", "/premium"],
  "How can I contact support or suggest a feature?": ["/contact", "/settings"],
  "How do I cancel Premium?": ["/premium"],
  "How do I request a refund?": ["/premium", "/settings"],
  "How can I track a refund request?": ["/premium"],
  "What happens to my data if I cancel Premium?": ["/premium", "/dashboard", "/my-recipes"],
  "When does my Premium subscription renew?": ["/premium"],
  "Can I export my recipes?": ["/my-recipes"],
  "How do I add gravity readings to a batch?": ["/dashboard", "/premium"],
  "How do I set reminders for a batch?": ["/dashboard"],
  "Who can see my recipes and profile?": ["/my-recipes", "/my-account", "/settings#sharing-privacy"],
  "How do shared vessels work?": ["/dashboard", "/premium"],
  "Where can I write tasting notes?": ["/batch-history", "/taproom"],
  "Can I import recipes from another brewing app?": ["/my-recipes"],
  "How do I plan a brew?": ["/my-recipes", "/calendar"],
  "Can I brew a different volume than the recipe?": ["/my-recipes", "/shopping-list"],
  "How do I track ingredients used in a batch?": ["/settings#notifications", "/inventory", "/dashboard"],
  "Can I change the language or appearance of Batchlogg?": ["/settings"],
  "How do I finish and bottle a batch?": ["/dashboard", "/batch-history"],
  "How does the brew calendar work?": ["/calendar", "/premium"],
  "How do I use the shopping list?": ["/shopping-list", "/premium"],
  "What are brewing insights?": ["/brew-insights", "/premium"],
  "How do I change measurement units?": ["/settings#appearance-units"],
  "How can I customize the navigation menu?": ["/menu-customization", "/premium"],
  "How do I manage friend requests and messages?": ["/community/friends", "/community/messages"],
  "Can I export my account data?": ["/settings#data"],
};

function renderFaq(language) {
  const messages = JSON.parse(readFileSync(new URL(`../../lib/i18n/locales/${language}.json`, import.meta.url), "utf8"));
  const exports = {};
  runInNewContext(compiled, {
    exports,
    require(name) {
      if (name === "react/jsx-runtime") return require(name);
      if (name === "next/link") return { __esModule: true, default: ({ href, children }) => React.createElement("a", { href }, children) };
      if (name === "@/app/components/PublicPageNavigation") return { __esModule: true, default: () => null };
      if (name === "@/app/components/TranslatedText") return { __esModule: true, default: ({ text }) => {
        assert.ok(messages[text], `${language}: missing translation for ${text}`);
        assert.doesNotMatch(messages[text], /[-;]/, `${language}: punctuation in ${text}`);
        return messages[text];
      } };
      throw new Error(`Unexpected import: ${name}`);
    },
  });
  return { html: renderToStaticMarkup(React.createElement(exports.default)), messages };
}

for (const language of ["en", "nb"]) {
  test(`each FAQ answer has relevant links and translations (${language})`, () => {
    const { html, messages } = renderFaq(language);
    const items = [...html.matchAll(/<details\b[^>]*>(.*?)<\/details>/g)].map((match) => match[1]);
    assert.equal(items.length, Object.keys(expectedLinks).length);
    for (const item of items) {
      assert.doesNotMatch(item, /\b(?:sign[ -]?in|signed[ -]?in|log[ -]?in|logg inn|innlogg\w*)\b/i);
    }
    for (const [question, hrefs] of Object.entries(expectedLinks)) {
      const heading = renderToStaticMarkup(React.createElement("span", null, messages[question])).replace(/^<span>|<\/span>$/g, "");
      const item = items.find((part) => part.includes(`>${heading}</span>`));
      assert.ok(item, `Missing question: ${question}`);
      for (const href of hrefs) assert.ok(item.includes(`href="${href}"`), `${question}: missing ${href}`);
    }
  });

  test(`recipe export is described as available on every plan (${language})`, () => {
    const { html, messages } = renderFaq(language);
    const question = messages["Can I export my recipes?"];
    const item = [...html.matchAll(/<details\b[^>]*>(.*?)<\/details>/g)]
      .map((match) => match[1])
      .find((part) => part.includes(question));
    assert.ok(item);
    assert.ok(item.includes(messages["Open a recipe in My recipes and export it as JSON, CSV, or BeerJSON. BeerXML export is available for beer and braggot recipes. Recipe export is available on every plan."]));
    assert.doesNotMatch(item, /href="\/premium"/);
  });
}
