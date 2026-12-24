import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ACHIEVEMENT_SYMBOLS } from "../../app/components/achievementSymbols.ts";
import { COMMUNITY_ACHIEVEMENT_TIERS, RATING_ACHIEVEMENT_TIERS } from "./achievementTiers.ts";

test("every achievement has its own symbol, and the cap has a tooth for each", () => {
  const profile = readFileSync(new URL("../../app/components/ProfileOverview.tsx", import.meta.url), "utf8");
  const names = [
    ...[...profile.matchAll(/^\s+\["([^"]+)", \d+\],/gm)].map((match) => match[1]),
    ...[...COMMUNITY_ACHIEVEMENT_TIERS, ...RATING_ACHIEVEMENT_TIERS].map(([name]) => name),
  ];
  assert.equal(names.length, 5 * 20);
  assert.deepEqual(Object.keys(ACHIEVEMENT_SYMBOLS).sort(), [...names].sort());
  assert.equal(new Set(Object.values(ACHIEVEMENT_SYMBOLS).map((symbol) => symbol.join("|"))).size, names.length);
});
