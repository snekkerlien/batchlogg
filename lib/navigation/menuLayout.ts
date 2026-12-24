export type MenuItem = { href: string; label: string; key: string };
export type MenuGroup = {
  id: string;
  label: string;
  items: MenuItem[];
};
export type MenuLayoutGroup = { id: string; name?: string; items: string[] };
export type MenuLayout = { version: 1; groups: MenuLayoutGroup[]; hidden: string[] };

const REQUIRED_MENU_ITEM = "/settings";
const MAX_CUSTOM_GROUPS = 8;
const MAX_GROUP_NAME_LENGTH = 40;
const MAX_MENU_PRESETS = 3;
export const MAX_SHORTCUTS = 6;
// The first six that are available to the user. Notes steps in for people without Taproom.
const STANDARD_SHORTCUTS = ["/dashboard", "/batch-history", "/my-recipes", "/calendar", "/inventory", "/taproom", "/notes"];
export type MenuPreset = { id: string; name: string; layout: MenuLayout };
// Presets come from the old menu editor. They are kept, and the active one suggests shortcuts until the
// user saves their own. An empty shortcuts list means the standard shortcuts. The same goes for hidden pages.
export type MenuPreferences = {
  version: 1;
  activeId: string | null;
  presets: MenuPreset[];
  shortcuts?: string[];
  hidden?: string[];
};
const MAX_HIDDEN_PAGES = 100;
const BUILTIN_GROUPS = ["brewing", "tools", "community", "admin", "account"];
export function parseMenuLayout(value: unknown): MenuLayout | null {
  if (value == null) return null;
  if (typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid menu layout");
  const layout = value as Record<string, unknown>;
  if (layout.version !== 1 || !Array.isArray(layout.groups) || !Array.isArray(layout.hidden) ||
      layout.groups.length > BUILTIN_GROUPS.length + MAX_CUSTOM_GROUPS || layout.hidden.length > 100) {
    throw new Error("Invalid menu layout");
  }
  const groupIds = new Set<string>();
  const itemIds = new Set<string>();
  const groups = layout.groups.map((raw: unknown): MenuLayoutGroup => {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw new Error("Invalid menu group");
    const group = raw as Record<string, unknown>;
    if (typeof group.id !== "string" ||
        (!BUILTIN_GROUPS.includes(group.id) && !/^custom-[a-f0-9-]{36}$/i.test(group.id)) ||
        groupIds.has(group.id) || !Array.isArray(group.items) || group.items.length > 100) {
      throw new Error("Invalid menu group");
    }
    groupIds.add(group.id);
    if (group.id.startsWith("custom-") &&
        (typeof group.name !== "string" || !group.name.trim() || group.name.length > MAX_GROUP_NAME_LENGTH)) {
      throw new Error("Invalid menu group name");
    }
    const items = group.items.map((item: unknown) => {
      if (typeof item !== "string" || !item.startsWith("/") || item.length > 200 || itemIds.has(item)) {
        throw new Error("Invalid menu item");
      }
      itemIds.add(item);
      return item;
    });
    return group.id.startsWith("custom-")
      ? { id: group.id, name: (group.name as string).trim(), items }
      : { id: group.id, items };
  });
  const hidden = layout.hidden.map((item: unknown) => {
    if (typeof item !== "string" || !item.startsWith("/") || item.length > 200) {
      throw new Error("Invalid hidden menu item");
    }
    return item;
  }).filter((item) => item !== REQUIRED_MENU_ITEM);
  return { version: 1, groups, hidden: [...new Set(hidden)] };
}

function parsePages(value: unknown, max: number): string[] {
  if (!Array.isArray(value) || value.length > max || new Set(value).size !== value.length ||
      value.some((href) => typeof href !== "string" || !href.startsWith("/") || href.length > 200)) {
    throw new Error("Invalid menu pages");
  }
  return [...value];
}

export function parseMenuPreferences(value: unknown): MenuPreferences {
  if (value == null) return { version: 1, activeId: null, presets: [] };
  if (typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid menu preferences");
  const preferences = value as Record<string, unknown>;
  if (preferences.version !== 1 || !Array.isArray(preferences.presets) ||
      preferences.presets.length > MAX_MENU_PRESETS ||
      (preferences.activeId !== null && typeof preferences.activeId !== "string")) {
    throw new Error("Invalid menu preferences");
  }
  const ids = new Set<string>();
  const presets = preferences.presets.map((raw: unknown): MenuPreset => {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw new Error("Invalid menu preset");
    const preset = raw as Record<string, unknown>;
    if (typeof preset.id !== "string" || !/^[a-f0-9-]{36}$/i.test(preset.id) ||
        ids.has(preset.id) || typeof preset.name !== "string" || !preset.name.trim() ||
        preset.name.length > MAX_GROUP_NAME_LENGTH) {
      throw new Error("Invalid menu preset");
    }
    ids.add(preset.id);
    const layout = parseMenuLayout(preset.layout);
    if (!layout) throw new Error("Invalid menu preset layout");
    return { id: preset.id, name: preset.name.trim(), layout };
  });
  if (preferences.activeId !== null && !ids.has(preferences.activeId as string)) {
    throw new Error("Invalid active menu preset");
  }
  const parsed: MenuPreferences = { version: 1, activeId: preferences.activeId as string | null, presets };
  if (preferences.shortcuts !== undefined) parsed.shortcuts = parsePages(preferences.shortcuts, MAX_SHORTCUTS);
  if (preferences.hidden !== undefined) parsed.hidden = parsePages(preferences.hidden, MAX_HIDDEN_PAGES);
  return parsed;
}

export function standardShortcuts(available: string[]): string[] {
  return STANDARD_SHORTCUTS.filter((href) => available.includes(href)).slice(0, MAX_SHORTCUTS);
}

export function resolveShortcuts(preferences: MenuPreferences | null, available: string[]): string[] {
  const preset = preferences?.presets.find((entry) => entry.id === preferences.activeId)?.layout;
  const saved = preferences?.shortcuts ??
    preset?.groups.flatMap((group) => group.items).filter((href) => !preset.hidden.includes(href)) ?? [];
  const shortcuts = saved.filter((href) => available.includes(href)).slice(0, MAX_SHORTCUTS);
  return shortcuts.length ? shortcuts : standardShortcuts(available);
}

export function resolveHidden(preferences: MenuPreferences | null): string[] {
  return preferences?.hidden ??
    preferences?.presets.find((entry) => entry.id === preferences.activeId)?.layout.hidden ?? [];
}

// Main pages that are neither shortcuts nor hidden move into the first group. A shortcut is always shown.
export function buildMenu(shortcuts: string[], hidden: string[], mainItems: MenuItem[], groups: MenuGroup[]) {
  const items = new Map([...mainItems, ...groups.flatMap((group) => group.items)].map((item) => [item.href, item]));
  return {
    shortcuts: shortcuts.flatMap((href) => items.get(href) ?? []),
    groups: groups
      .map((group, index) => ({
        ...group,
        items: [...(index === 0 ? mainItems : []), ...group.items]
          .filter((item) => !shortcuts.includes(item.href) && !hidden.includes(item.href)),
      }))
      .filter((group) => group.items.length > 0),
  };
}

export function moveShortcut(shortcuts: string[], href: string, target: string): string[] {
  const from = shortcuts.indexOf(href);
  const to = shortcuts.indexOf(target);
  if (from < 0 || to < 0 || from === to) return shortcuts;
  const next = shortcuts.filter((entry) => entry !== href);
  next.splice(to, 0, href);
  return next;
}
