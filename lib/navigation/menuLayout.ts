export type MenuItem = { href: string; label: string; key: string };
export type MenuGroup = {
  id: string;
  label: string;
  labelHref?: string;
  items: MenuItem[];
};
export type MenuLayoutGroup = { id: string; name?: string; items: string[] };
export type MenuLayout = { version: 1; groups: MenuLayoutGroup[]; hidden: string[] };

export const REQUIRED_MENU_ITEM = "/settings";
export const MAX_CUSTOM_GROUPS = 8;
export const MAX_GROUP_NAME_LENGTH = 40;
export const MAX_MENU_PRESETS = 3;
export type MenuPreset = { id: string; name: string; layout: MenuLayout };
export type MenuPreferences = { version: 1; activeId: string | null; presets: MenuPreset[] };
const BUILTIN_GROUPS = ["brewing", "tools", "community", "admin", "account"];
export const BUILTIN_GROUP_LABELS: Record<string, string> = {
  brewing: "Brewing",
  tools: "More tools",
  community: "Community",
  admin: "Admin",
  account: "Account",
};

export function defaultMenuLayout(groups: MenuGroup[]): MenuLayout {
  return {
    version: 1,
    groups: groups.map((group) => ({
      id: group.id,
      items: group.items.map((item) => item.href),
    })),
    hidden: [],
  };
}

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
  return { version: 1, activeId: preferences.activeId as string | null, presets };
}

export function mergeMenuLayout(layout: MenuLayout | null, defaults: MenuGroup[]): MenuLayout {
  if (!layout) return defaultMenuLayout(defaults);
  const groups = layout.groups.map((group) => ({ ...group, items: [...group.items] }));
  const knownItems = new Set(groups.flatMap((group) => group.items));
  for (const defaultGroup of defaults) {
    let group = groups.find((candidate) => candidate.id === defaultGroup.id);
    for (const item of defaultGroup.items) {
      if (knownItems.has(item.href)) continue;
      if (!group) {
        group = { id: defaultGroup.id, items: [] };
        groups.push(group);
      }
      group.items.push(item.href);
      knownItems.add(item.href);
    }
  }
  return { version: 1, groups, hidden: layout.hidden.filter((item) => item !== REQUIRED_MENU_ITEM) };
}

export function visibleMenuGroups(layout: MenuLayout, defaults: MenuGroup[]): MenuGroup[] {
  const items = new Map(defaults.flatMap((group) => group.items.map((item) => [item.href, item] as const)));
  return layout.groups.flatMap((group) => {
    const original = defaults.find((entry) => entry.id === group.id);
    const label = group.name ?? original?.label ?? BUILTIN_GROUP_LABELS[group.id];
    if (!label) return [];
    const visibleItems = group.items
      .filter((href) => !layout.hidden.includes(href))
      .flatMap((href) => {
        const item = items.get(href);
        return item ? [item] : [];
      });
    return visibleItems.length ? [{ id: group.id, label, items: visibleItems }] : [];
  });
}

export function moveMenuGroupTo(layout: MenuLayout, id: string, targetId: string): MenuLayout {
  const from = layout.groups.findIndex((group) => group.id === id);
  const to = layout.groups.findIndex((group) => group.id === targetId);
  if (from < 0 || to < 0 || from === to) return layout;
  const groups = [...layout.groups];
  const [moved] = groups.splice(from, 1);
  groups.splice(to, 0, moved);
  return { ...layout, groups };
}

// Places an item in a group at the position of targetHref, or at the end when targetHref is null.
export function placeMenuItem(layout: MenuLayout, item: string, groupId: string, targetHref: string | null): MenuLayout {
  const target = layout.groups.find((group) => group.id === groupId);
  if (!target || item === targetHref) return layout;
  const sameGroup = target.items.includes(item);
  const movingDown = sameGroup && targetHref !== null && target.items.indexOf(item) < target.items.indexOf(targetHref);
  return {
    ...layout,
    groups: layout.groups.map((group) => {
      const items = group.items.filter((href) => href !== item);
      if (group.id !== groupId) return { ...group, items };
      const targetIndex = targetHref === null ? -1 : items.indexOf(targetHref);
      if (targetIndex < 0) return { ...group, items: [...items, item] };
      items.splice(targetIndex + (movingDown ? 1 : 0), 0, item);
      return { ...group, items };
    }),
  };
}

export function moveMenuItem(layout: MenuLayout, item: string, targetId: string): MenuLayout {
  if (!layout.groups.some((group) => group.id === targetId)) return layout;
  return {
    ...layout,
    groups: layout.groups.map((group) => ({
      ...group,
      items: group.id === targetId
        ? [...group.items.filter((href) => href !== item), item]
        : group.items.filter((href) => href !== item),
    })),
  };
}

