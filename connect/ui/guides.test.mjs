import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { GUIDES } from "./guides.js";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8").replaceAll("\r\n", "\n");

test("in-app guides match the guides on the website in both languages", () => {
  const page = read("../../app/connect/guides/page.tsx");
  const start = page.indexOf("const guides = [");
  const source = page.slice(start, page.indexOf("\n];", start) + 3);
  const website = new Function(`${source}; return guides;`)();
  const messages = JSON.parse(read("../../lib/i18n/locales/nb.json"));
  assert.deepEqual(GUIDES.en, website);
  assert.deepEqual(GUIDES.nb, website.map((guide) => ({
    ...guide,
    title: messages[guide.title],
    intro: messages[guide.intro],
    steps: guide.steps.map((step) => messages[step]),
    help: messages[guide.help],
  })));
});
