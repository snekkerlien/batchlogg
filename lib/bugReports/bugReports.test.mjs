import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";

const ts = createRequire(import.meta.url)("typescript");
function load(name, modules = {}) {
  const exports = {};
  new Function("exports", "require", ts.transpileModule(readFileSync(new URL(`./${name}.ts`, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText)(exports, (path) => modules[path]);
  return exports;
}
const clean = load("clean");
const report = load("report", { "./clean": clean });
const { describeClick } = load("clicks", { "./clean": clean });
const { groupBugReports } = load("groups");
const { saveServerErrors } = load("serverErrors", { "./clean": clean, "@supabase/supabase-js": {} });
const { deleteOldBugReports } = load("deleteOld");

const ID = "60b1a47e-8c06-4168-b82a-039829e7d3ef";
const input = (changes = {}) => ({
  kind: "crash",
  occurredAt: "2026-12-26T12:00:30.000Z",
  page: `https://batchlogg.com/kar/${ID}?tab=notes`,
  error: { name: "TypeError", message: "Cannot read 'name'", stack: "TypeError\n at page.js:1:2" },
  steps: [{ at: "2026-12-26T12:00:00.000Z", kind: "request", text: "GET /api/kar answered 500" }],
  app: { version: "2.8.6", commit: "abc12345", type: "Browser" },
  device: { browser: "Firefox", secret: "no" },
  ...changes,
});

test("private things are taken out of texts and addresses", () => {
  assert.equal(clean.cleanText("Hi anna@example.com, eyJhbGciOi.eyJzdWIi.sig"), "Hi [email], [token]");
  assert.equal(clean.cleanText("at https://batchlogg.com/_next/a.js?v=17:12:34)"), "at https://batchlogg.com/_next/a.js:12:34)");
  assert.equal(clean.cleanText("GET /api/taplist/aB3dE failed"), "GET /api/taplist/[hidden] failed");
  assert.equal(clean.cleanText("at app/taplist/[token]/page-1a.js:1:2"), "at app/taplist/[token]/page-1a.js:1:2");
  assert.equal(clean.cleanAddress(`https://batchlogg.com/shared-recipes/xYz?code=${ID}&batchId=${ID}&q=anna`),
    `/shared-recipes/[hidden]?code=[hidden]&batchId=${ID}&q=[hidden]`);
});

test("a report keeps what is needed and nothing else", () => {
  const details = report.parseBugDetails(input({ extra: "no" }));
  assert.equal(details.page, `/kar/${ID}?tab=notes`);
  assert.deepEqual(details.device, { browser: "Firefox" });
  assert.equal("extra" in details, false);
  assert.match(report.describeBug(details, "I clicked"), /30 s before, request: GET \/api\/kar answered 500/);
  for (const wrong of [null, [], {}, input({ kind: "other" }), input({ occurredAt: "never" }), input({ page: 3 })]) {
    assert.equal(report.parseBugDetails(wrong), null);
  }
  const long = report.parseBugDetails(input({ error: { stack: "a ".repeat(50000) }, steps: Array(100).fill(input().steps[0]) }));
  assert.equal(long.error.stack.length, 8000);
  assert.equal(long.steps.length, report.BUG_MAX_STEPS);
});

test("a click is named by the site's own texts, never by what members wrote", () => {
  const known = { Lagre: "Save", Open: "Open" };
  const click = (texts, attributes = {}) => {
    const element = {
      getAttribute: (name) => attributes[name] ?? null,
      textContent: texts.join(""),
      childNodes: texts.map((nodeValue) => ({ nodeType: 3, nodeValue })),
    };
    return describeClick({ closest: () => element }, (text) => known[text], "https://batchlogg.com");
  };
  assert.equal(click([" Lagre "]), '"Save"');
  assert.equal(click(["Anna's IPA", "Open"], { href: `/kar/${ID}?q=anna` }), `"Open" to /kar/${ID}?q=[hidden]`);
  assert.equal(click(["Anna's IPA"], { "aria-label": "Delete Anna's IPA" }), "a button without a known name");
  assert.equal(click(["x"], { href: "https://example.com/anna?token=1" }), "a link to example.com");
  assert.equal(click(["x"], { href: "mailto:anna@example.com" }), "a link to mailto:");
  assert.equal(describeClick({ closest: () => null }, () => "x", "https://batchlogg.com"), "");
  const steps = [{ at: "2026-12-26T12:00:25.000Z", kind: "click", text: '"Save"' }, { at: "2026-12-26T12:00:26.000Z", kind: "save", text: "POST /api/kar worked" }];
  assert.match(report.describeBug(report.parseBugDetails(input({ steps }))), /5 s before, click: "Save"\n- 4 s before, save: POST/);
});

test("the same problem is recognised across vessels, versions and numbers", () => {
  const problem = (changes) => report.problemOf(report.parseBugDetails(input(changes)));
  const same = { page: "/kar/11111111-1111-4111-8111-111111111111", app: { version: "9" } };
  assert.equal(problem(), problem(same));
  assert.notEqual(problem(), problem({ page: "/taproom" }));
  assert.notEqual(problem(), problem({ error: { name: "TypeError", message: "Other" } }));
  assert.equal(problem({ kind: "not-found" }), "not-found /kar/[id]");
});

test("reports are grouped, with open problems first and returned ones marked", () => {
  const row = (fingerprint, created_at, status) => ({ id: created_at, fingerprint, created_at, status, read_at: null });
  const groups = groupBugReports([row("a", "4", "fixed"), row("b", "3", "open"), row("c", "2", "open"), row("b", "1", "fixed")]);
  assert.deepEqual(groups.map(({ fingerprint, open, returned }) => [fingerprint, open, returned]),
    [["b", true, true], ["c", true, false], ["a", false, false]]);
});

test("server errors with a code are saved once, and redirects are not", async () => {
  const original = console.error;
  const rows = [];
  console.error = () => {};
  try {
    saveServerErrors(async (row) => { rows.push(row); throw new Error("database down"); });
    const error = Object.assign(new Error("No such batch for anna@example.com"), { digest: "123" });
    console.error(error);
    console.error(error);
    console.error(Object.assign(new Error("x"), { digest: "NEXT_REDIRECT;/login" }));
    console.error("text", error);
    console.error(null);
    await new Promise((resolve) => setImmediate(resolve));
  } finally {
    console.error = original;
  }
  assert.equal(rows.length, 1);
  assert.equal(rows[0].message, "No such batch for [email]");
});

test("old reports and server errors are deleted", async () => {
  const calls = [];
  const client = { from: (table) => ({ delete: () => ({ lt: async (column, date) => { calls.push([table, column, date]); return { count: 2, error: null }; } }) }) };
  assert.deepEqual(await deleteOldBugReports(client, Date.parse("2026-12-26T00:00:00Z")), { bug_reports: 2, server_errors: 2 });
  assert.deepEqual(calls, [
    ["bug_reports", "created_at", "2025-12-26T00:00:00.000Z"],
    ["server_errors", "seen_at", "2026-11-26T00:00:00.000Z"],
  ]);
});
