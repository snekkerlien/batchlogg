import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const ts = require("typescript");
const compiled = ts.transpileModule(readFileSync(new URL("./SiteStatusBanner.tsx", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText;

function renderBanner(auth, status) {
  const effects = [];
  const exports = {};
  runInNewContext(compiled, {
    exports,
    require(name) {
      if (name === "react/jsx-runtime") return require(name);
      if (name === "react") return {
        useState: () => [status, () => {}],
        useEffect: (effect) => effects.push(effect),
      };
      if (name === "@/app/providers/AuthProvider") return { useAuthContext: () => auth };
      if (name === "@/lib/i18n/useTranslation") return { useTranslation: () => ({ t: (text) => text }) };
      throw new Error(`Unexpected import: ${name}`);
    },
  });
  return { html: renderToStaticMarkup(React.createElement(exports.default)), effects };
}

test("service notice is not shown or fetched while logged out or checking authentication", () => {
  for (const auth of [{ user: null, loading: false }, { user: { id: "one" }, loading: true }]) {
    const { html, effects } = renderBanner(auth, { userId: "one", message: "Notice" });
    assert.equal(html, "");
    assert.equal(effects[0](), undefined);
  }
});

test("service notice is shown only for the authenticated account that fetched it", () => {
  const auth = { user: { id: "one" }, loading: false };
  assert.match(renderBanner(auth, { userId: "one", message: "Notice" }).html, /Service notice:.*Notice/);
  assert.equal(renderBanner(auth, { userId: "other", message: "Notice" }).html, "");
});
