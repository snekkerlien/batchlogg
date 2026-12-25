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

function renderPage(profile, language, purchasesOpen = true, payments = true) {
  const messages = JSON.parse(readFileSync(new URL(`../../lib/i18n/locales/${language}.json`, import.meta.url), "utf8"));
  const exports = {};
  let stateIndex = 0;
  runInNewContext(compiled, {
    exports,
    require(name) {
      if (name === "react/jsx-runtime") return require(name);
      if (name === "react") return {
        ...React,
        useEffect: () => {},
        useRef: (value) => ({ current: value }),
        useState: (initial) => [stateIndex++ === 0 ? profile : initial, () => {}],
      };
      if (name === "next/link") return { __esModule: true, default: ({ href, children }) => React.createElement("a", { href }, children) };
      if (name === "@/app/components/PageHeading") return { __esModule: true, default: ({ title }) => React.createElement("h1", null, title) };
      if (name === "@/app/components/BackButton" || name === "@/app/components/MenuOverlay") return { __esModule: true, default: () => null };
      if (name === "@/lib/i18n/useTranslation") return { useTranslation: () => ({ t: (key) => messages[key] || key, language }) };
      if (name === "@/lib/recipes/constants") return { FREE_RECIPE_LIMIT: 20 };
      if (name === "@/lib/features/useFeatureVisibility") return { useFeatureVisibility: () => ({ payments }) };
      if (name === "@/lib/billing/purchases") return { CHECKOUT_READY: purchasesOpen };
      if (name === "@/lib/billing/refundStatus") return { REFUND_STATUS_LABELS: {} };
      if (name === "@/lib/i18n/apiErrors") return { translateBillingError: (message) => message };
      if (name === "@/app/actions/feedback" || name === "@/lib/billing/formatStripeAmount" || name === "@/lib/supabase/supabaseBrowser") return {};
      throw new Error(`Unexpected import: ${name}`);
    },
  });
  return { html: renderToStaticMarkup(React.createElement(exports.default)), messages };
}

for (const language of ["en", "nb"]) {
  test(`no price or purchase button is shown before purchases open (${language})`, () => {
    const free = { account_tier: "free", has_premium_access: false, premium_grant_source: null, stripe_subscription_status: null };
    const { html, messages } = renderPage(free, language, false);
    assert.ok(html.includes(messages["Coming soon"]));
    assert.doesNotMatch(html, /\$\d/);
    assert.ok(!html.includes(messages["Upgrade to Premium"]) && !html.includes(messages["Upgrade to Pro"]));
  });

  test(`the page says that everything is free while payments are off (${language})`, () => {
    const member = { account_tier: "free", has_premium_access: true, has_pro_access: true, premium_grant_source: null, stripe_subscription_status: null };
    for (const profile of [member, null]) {
      const { html, messages } = renderPage(profile, language, true, false);
      assert.ok(html.includes(messages["Everything is free for now. Every member can use all Premium and Pro features. We will tell you well before that changes."]));
      assert.doesNotMatch(html, /\$\d/);
      assert.ok(!html.includes(messages["Coming soon"]) && !html.includes(messages["Upgrade to Pro"]));
    }
  });

  test(`Premium features and FAQ are available for granted access (${language})`, () => {
    const { html, messages } = renderPage({
      account_tier: "free",
      has_premium_access: true,
      membership_status: "developer",
      premium_grant_source: "manual",
      stripe_subscription_status: null,
    }, language);
    for (const key of ["What Premium unlocks", "Visit the Premium FAQ"]) {
      assert.ok(messages[key], `${language}: missing ${key}`);
      assert.ok(html.includes(messages[key]));
    }
    assert.match(html, /href="\/faq#premium"/);
    assert.doesNotMatch(html, /id="plan-comparison-heading"/);
    assert.ok(!html.includes(messages["Cancel subscription"]));
    assert.ok(!html.includes(messages["Request a refund"]));
  });

  test(`paid subscription controls appear before Premium features (${language})`, () => {
    const { html, messages } = renderPage({
      account_tier: "premium",
      has_premium_access: true,
      membership_status: "member",
      premium_grant_source: "stripe",
      stripe_subscription_status: "active",
    }, language);
    const features = html.indexOf('id="premium-features-heading"');
    assert.ok(features >= 0);
    for (const key of ["Manage subscription", "Cancel subscription", "Request a refund"]) {
      const position = html.indexOf(messages[key]);
      assert.ok(position >= 0 && position < features, key);
    }
    assert.ok(html.indexOf('href="/faq#premium"') < features);
  });
}
