import assert from "node:assert/strict";
import { test } from "node:test";
import { buildMenu, moveShortcut, parseMenuPreferences, resolveHidden, resolveShortcuts, standardShortcuts } from "./menuLayout.ts";

const item = (href) => ({ href, label: href, key: href });
const main = ["/dashboard", "/batch-history", "/my-recipes", "/calendar", "/inventory", "/taproom"];
const groups = [
  { id: "tools", label: "Brewing tools", items: ["/shopping-list", "/notes"].map(item) },
  { id: "community", label: "Community", items: ["/recipes"].map(item) },
];
const available = [...main, "/shopping-list", "/notes", "/recipes"];
const presetId = "11111111-1111-4111-8111-111111111111";
const customId = "custom-22222222-2222-4222-8222-222222222222";
const withPreset = (groupItems, hidden = [], extra = {}) => ({
  version: 1, activeId: presetId, ...extra,
  presets: [{ id: presetId, name: "Mine", layout: { version: 1, groups: [{ id: customId, name: "Favorites", items: groupItems }], hidden } }],
});

test("everyone starts with six shortcuts, with or without Taproom", () => {
  assert.deepEqual(standardShortcuts(available), main);
  assert.deepEqual(standardShortcuts(available.filter((href) => href !== "/taproom")), [...main.slice(0, 5), "/notes"]);
  assert.deepEqual(resolveShortcuts(null, available), main);
});

test("an old active preset suggests its first six visible pages", () => {
  const preferences = parseMenuPreferences(withPreset(["/settings", "/notes", "/calendar", "/recipes"], ["/calendar"]));
  assert.deepEqual(resolveShortcuts(preferences, available), ["/notes", "/recipes"]);
  assert.deepEqual(resolveShortcuts({ ...preferences, activeId: null }, available), main);
});

test("saved shortcuts replace the old preset without deleting it", () => {
  const saved = parseMenuPreferences(withPreset(["/notes"], [], { shortcuts: ["/recipes", "/dashboard"] }));
  assert.deepEqual(resolveShortcuts(saved, available), ["/recipes", "/dashboard"]);
  assert.equal(saved.presets.length, 1);
  assert.deepEqual(resolveShortcuts(parseMenuPreferences(withPreset(["/notes"], [], { shortcuts: [] })), available), main);
});

test("pages the user cannot open are never shown", () => {
  const preferences = parseMenuPreferences({ version: 1, activeId: null, presets: [], shortcuts: ["/admin", "/taproom", "/notes"] });
  assert.deepEqual(resolveShortcuts(preferences, ["/notes", "/dashboard"]), ["/notes"]);
  assert.deepEqual(resolveShortcuts(preferences, ["/dashboard"]), ["/dashboard"]);
});

test("every page appears exactly once, whatever the shortcuts are", () => {
  for (const shortcuts of [main, ["/notes", "/recipes", "/dashboard"]]) {
    const menu = buildMenu(shortcuts, [], main.map(item), groups);
    assert.deepEqual(menu.shortcuts.map((entry) => entry.href), shortcuts);
    const all = [...menu.shortcuts, ...menu.groups.flatMap((group) => group.items)].map((entry) => entry.href);
    assert.deepEqual([...all].sort(), [...available].sort());
  }
  assert.deepEqual(buildMenu(["/recipes"], [], main.map(item), groups).groups.map((group) => group.id), ["tools"]);
});

test("hidden pages leave the lists, but never remove a shortcut", () => {
  const menu = buildMenu(main, ["/notes", "/recipes", "/dashboard"], main.map(item), groups);
  assert.deepEqual(menu.shortcuts.map((entry) => entry.href), main);
  assert.deepEqual(menu.groups.map((group) => group.items.map((entry) => entry.href)), [["/shopping-list"]]);
});

test("pages hidden in an old preset stay hidden until the user saves a new choice", () => {
  const preferences = parseMenuPreferences(withPreset(["/notes"], ["/recipes"]));
  assert.deepEqual(resolveHidden(preferences), ["/recipes"]);
  assert.deepEqual(resolveHidden(parseMenuPreferences({ ...preferences, hidden: [] })), []);
  assert.deepEqual(resolveHidden(null), []);
  assert.throws(() => parseMenuPreferences({ ...preferences, hidden: ["notes"] }));
});

test("shortcuts can be reordered in both directions", () => {
  assert.deepEqual(moveShortcut(["a", "b", "c"], "a", "c"), ["b", "c", "a"]);
  assert.deepEqual(moveShortcut(["a", "b", "c"], "c", "a"), ["c", "a", "b"]);
  assert.deepEqual(moveShortcut(["a", "b"], "a", "missing"), ["a", "b"]);
});

test("invalid preferences are rejected", () => {
  const base = { version: 1, activeId: null, presets: [] };
  for (const shortcuts of ["x", ["notes"], ["/a", "/a"], [1], Array.from({ length: 7 }, (_, i) => `/${i}`), [`/${"a".repeat(200)}`]]) {
    assert.throws(() => parseMenuPreferences({ ...base, shortcuts }));
  }
  const preset = withPreset(["/notes"]).presets[0];
  assert.throws(() => parseMenuPreferences({ ...base, presets: [preset, preset, preset, preset] }));
  assert.throws(() => parseMenuPreferences({ ...base, activeId: "missing", presets: [preset] }));
  assert.deepEqual(parseMenuPreferences(null), base);
});
