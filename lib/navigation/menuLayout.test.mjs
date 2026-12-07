import assert from "node:assert/strict";
import { test } from "node:test";
import {
  defaultMenuLayout,
  mergeMenuLayout,
  moveMenuGroupTo,
  moveMenuItem,
  parseMenuPreferences,
  placeMenuItem,
  visibleMenuGroups,
} from "./menuLayout.ts";

const defaults = [
  { id: "brewing", label: "Brewing", items: [
    { href: "/dashboard", label: "Dashboard", key: "dashboard" },
    { href: "/calendar", label: "Calendar", key: "calendar" },
  ] },
  { id: "account", label: "Account", items: [
    { href: "/settings", label: "Settings", key: "settings" },
  ] },
];
const presetId = "11111111-1111-4111-8111-111111111111";
const customId = "custom-22222222-2222-4222-8222-222222222222";

test("drag helpers reorder items across groups and reorder groups", () => {
  const layout = defaultMenuLayout(defaults);
  const down = placeMenuItem(layout, "/dashboard", "brewing", "/calendar");
  assert.deepEqual(down.groups[0].items, ["/calendar", "/dashboard"]);
  const across = placeMenuItem(layout, "/calendar", "account", "/settings");
  assert.deepEqual(across.groups.map((group) => group.items), [["/dashboard"], ["/calendar", "/settings"]]);
  const toEnd = placeMenuItem(layout, "/dashboard", "account", null);
  assert.deepEqual(toEnd.groups[1].items, ["/settings", "/dashboard"]);
  assert.deepEqual(moveMenuGroupTo(layout, "account", "brewing").groups.map((group) => group.id), ["account", "brewing"]);
});

test("layouts preserve custom order and unavailable items while adding newly available items", () => {
  const saved = {
    version: 1,
    groups: [
      { id: customId, name: "Favorites", items: ["/calendar", "/kegs"] },
      { id: "account", items: ["/settings"] },
      { id: "brewing", items: ["/dashboard"] },
    ],
    hidden: ["/kegs"],
  };
  const updatedDefaults = [
    { ...defaults[0], items: [...defaults[0].items, { href: "/new", label: "New", key: "new" }] },
    defaults[1],
  ];
  const result = mergeMenuLayout(saved, updatedDefaults);
  assert.deepEqual(result.groups.map((group) => group.id), [customId, "account", "brewing"]);
  assert.deepEqual(result.groups[0].items, ["/calendar", "/kegs"]);
  assert.deepEqual(result.groups[2].items, ["/dashboard", "/new"]);
  assert.deepEqual(result.hidden, ["/kegs"]);
});

test("moving an item preserves other entries", () => {
  const layout = defaultMenuLayout(defaults);
  const moved = moveMenuItem(layout, "/calendar", "account");
  assert.deepEqual(moved.groups[0].items, ["/dashboard"]);
  assert.deepEqual(moved.groups[1].items, ["/settings", "/calendar"]);
  assert.deepEqual(layout.groups[0].items, ["/dashboard", "/calendar"]);
});

test("permission changes do not expose restricted items or hide settings moved into their group", () => {
  const layout = mergeMenuLayout({
    version: 1,
    groups: [{ id: "admin", items: ["/admin", "/settings"] }],
    hidden: [],
  }, defaults);
  const groups = visibleMenuGroups(layout, defaults);
  const admin = groups.find((group) => group.id === "admin");
  assert.deepEqual(admin.items.map((item) => item.href), ["/settings"]);
  assert.equal(groups.some((group) => group.items.some((item) => item.href === "/admin")), false);
});

test("presets may omit built-in groups and merging does not bring them back", () => {
  const layout = { version: 1, groups: [{ id: "account", items: ["/settings", "/dashboard", "/calendar"] }], hidden: [] };
  const parsed = parseMenuPreferences({ version: 1, activeId: presetId, presets: [{ id: presetId, name: "Minimal", layout }] });
  const merged = mergeMenuLayout(parsed.presets[0].layout, defaults);
  assert.deepEqual(merged.groups.map((group) => group.id), ["account"]);
  assert.deepEqual(visibleMenuGroups(merged, defaults).map((group) => group.id), ["account"]);
});

test("presets enforce the limit, reject invalid layouts and never hide settings", () => {
  const layout = defaultMenuLayout(defaults);
  const preset = { id: presetId, name: "Everyday", layout: { ...layout, hidden: ["/settings", "/calendar"] } };
  const parsed = parseMenuPreferences({ version: 1, activeId: presetId, presets: [preset] });
  assert.deepEqual(parsed.presets[0].layout.hidden, ["/calendar"]);
  const secondId = "22222222-2222-4222-8222-222222222222";
  const thirdId = "33333333-3333-4333-8333-333333333333";
  const three = parseMenuPreferences({ version: 1, activeId: secondId, presets: [
    preset, { ...preset, id: secondId, name: "Second" }, { ...preset, id: thirdId, name: "Third" },
  ] });
  assert.equal(three.activeId, secondId);
  assert.equal(three.presets.length, 3);
  assert.throws(() => parseMenuPreferences({ version: 1, activeId: null, presets: [preset, preset, preset, preset] }));
  assert.throws(() => parseMenuPreferences({ version: 1, activeId: "missing", presets: [preset] }));
  assert.throws(() => parseMenuPreferences({ version: 1, activeId: null, presets: [
    { ...preset, layout: { ...layout, groups: [...layout.groups, { id: customId, name: " ", items: [] }] } },
  ] }));
  assert.throws(() => parseMenuPreferences({ version: 1, activeId: null, presets: [
    { ...preset, layout: { ...layout, groups: [...layout.groups, { id: customId, name: "Duplicate", items: ["/calendar"] }] } },
  ] }));
});
