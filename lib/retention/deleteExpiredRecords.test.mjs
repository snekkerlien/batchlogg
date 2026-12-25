import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";

const ts = createRequire(import.meta.url)("typescript");
const exports = {};
new Function("exports", ts.transpileModule(readFileSync(new URL("./deleteExpiredRecords.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText)(exports);

function client({ removeError = null } = {}) {
  const calls = [];
  return {
    calls,
    rpc: async (name, args) => {
      calls.push([name, args]);
      return name === "expired_community_reports"
        ? { data: [
            { id: "a", reporter_id: "r1", attachments: ["r1/1.png", "someone-else/2.png", 3] },
            { id: "b", reporter_id: "r2", attachments: null },
          ], error: null }
        : { data: { reports: 2 }, error: null };
    },
    storage: { from: (bucket) => ({ remove: async (paths) => (calls.push([bucket, paths]), { error: removeError }) }) },
  };
}

test("the pictures of old reports are removed before the reports", async () => {
  const fake = client();
  assert.deepEqual(await exports.deleteExpiredRecords(fake), { reports: 2 });
  assert.deepEqual(fake.calls, [
    ["expired_community_reports", undefined],
    ["community-report-evidence", ["r1/1.png"]],
    ["delete_expired_records", { p_report_ids: ["a", "b"] }],
  ]);
});

test("nothing is deleted from the database when a picture can't be removed", async () => {
  const fake = client({ removeError: { message: "offline" } });
  await assert.rejects(exports.deleteExpiredRecords(fake), /offline/);
  assert.ok(!fake.calls.some(([name]) => name === "delete_expired_records"));
});
