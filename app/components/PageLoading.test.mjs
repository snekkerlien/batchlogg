import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const ts = require("typescript");
const compiled = ts.transpileModule(readFileSync(new URL("./PageLoading.tsx", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const exports = {};
runInNewContext(compiled, { exports, require });

test("page loading marks the chosen element and preserves its content", () => {
  const html = renderToStaticMarkup(React.createElement(exports.default, { as: "main", className: "loading" }, "Loading"));
  assert.match(html, /^<main class="loading" data-page-loading="">Loading<\/main>$/);
});

test("an inactive loading placeholder does not hide the service notice", () => {
  const html = renderToStaticMarkup(React.createElement(exports.default, { as: "p", active: false }, "Error"));
  assert.equal(html, "<p>Error</p>");
});
