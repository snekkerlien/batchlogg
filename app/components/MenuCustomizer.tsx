"use client";

import { useEffect, useRef, useState } from "react";
import {
  BUILTIN_GROUP_LABELS,
  MAX_CUSTOM_GROUPS,
  MAX_GROUP_NAME_LENGTH,
  REQUIRED_MENU_ITEM,
  defaultMenuLayout,
  mergeMenuLayout,
  moveMenuGroupTo,
  moveMenuItem,
  placeMenuItem,
  type MenuGroup,
  type MenuLayout,
} from "@/lib/navigation/menuLayout";
import { useTranslation } from "@/lib/i18n/useTranslation";

type Props = {
  initialLayout: MenuLayout;
  initialName: string;
  defaults: MenuGroup[];
  saving: boolean;
  onSave: (name: string, layout: MenuLayout) => void;
  onCancel: () => void;
};

export default function MenuCustomizer({ initialLayout, initialName, defaults, saving, onSave, onCancel }: Props) {
  const { t } = useTranslation();
  const [layout, setLayout] = useState(initialLayout);
  const [name, setName] = useState(initialName);
  const [newGroup, setNewGroup] = useState("");
  const [error, setError] = useState("");
  const defaultsRef = useRef(defaults);
  defaultsRef.current = defaults;
  const availableItems = JSON.stringify(defaults.map((group) => [group.id, group.items.map((item) => item.href)]));
  useEffect(() => {
    setLayout((current) => mergeMenuLayout(current, defaultsRef.current));
  }, [availableItems]);
  const items = new Map(defaults.flatMap((group) => group.items.map((item) => [item.href, item] as const)));
  const builtinLabels = new Map(defaults.map((group) => [group.id, group.label]));
  const visibleGroups = layout.groups.filter((group) =>
    group.name !== undefined || builtinLabels.has(group.id) || group.items.some((href) => items.has(href))
  );
  const customGroupCount = layout.groups.filter((group) => group.id.startsWith("custom-")).length;
  const [drag, setDrag] = useState<{ kind: "group" | "item"; id: string } | null>(null);

  useEffect(() => {
    if (!drag) return;
    const handleMove = (event: PointerEvent) => {
      const element = document.elementFromPoint(event.clientX, event.clientY);
      if (!element) return;
      const groupId = element.closest<HTMLElement>("[data-group-id]")?.dataset.groupId;
      if (!groupId) return;
      if (drag.kind === "group") {
        if (groupId !== drag.id) setLayout((current) => moveMenuGroupTo(current, drag.id, groupId));
        return;
      }
      const targetHref = element.closest<HTMLElement>("[data-item-href]")?.dataset.itemHref ?? null;
      setLayout((current) => {
        if (targetHref) return placeMenuItem(current, drag.id, groupId, targetHref);
        const alreadyHere = current.groups.some((group) => group.id === groupId && group.items.includes(drag.id));
        return alreadyHere ? current : placeMenuItem(current, drag.id, groupId, null);
      });
    };
    const stop = () => setDrag(null);
    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
    return () => {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
    };
  }, [drag]);

  function dragHandle(kind: "group" | "item", id: string, label: string) {
    return (
      <button type="button" aria-label={t("Drag to reorder {name}").replace("{name}", label)}
        onPointerDown={(event) => {
          event.preventDefault();
          setDrag({ kind, id });
        }}
        style={{ touchAction: "none" }}
        className="inline-flex min-h-10 min-w-8 shrink-0 cursor-grab select-none items-center justify-center rounded-lg text-lg text-white/50 hover:bg-white/10 hover:text-white active:cursor-grabbing">
        ⠿
      </button>
    );
  }

  const previewGroups = visibleGroups.flatMap((group) => {
    const previewItems = group.items.filter((href) => items.has(href) && !layout.hidden.includes(href));
    return previewItems.length ? [{ id: group.id, label: groupLabel(group), items: previewItems.map((href) => t(items.get(href)!.label)) }] : [];
  });

  function groupLabel(group: MenuLayout["groups"][number]) {
    return group.name !== undefined ? group.name : t(builtinLabels.get(group.id) ?? BUILTIN_GROUP_LABELS[group.id]);
  }

  function moveGroup(id: string, direction: -1 | 1) {
    const index = visibleGroups.findIndex((group) => group.id === id);
    const other = visibleGroups[index + direction];
    if (!other) return;
    setLayout((current) => {
      const groups = [...current.groups];
      const from = groups.findIndex((group) => group.id === id);
      const to = groups.findIndex((group) => group.id === other.id);
      [groups[from], groups[to]] = [groups[to], groups[from]];
      return { ...current, groups };
    });
  }

  function moveItem(groupId: string, href: string, direction: -1 | 1) {
    setLayout((current) => ({
      ...current,
      groups: current.groups.map((group) => {
        if (group.id !== groupId) return group;
        const visibleItems = group.items.filter((item) => items.has(item));
        const index = visibleItems.indexOf(href);
        const other = visibleItems[index + direction];
        if (!other) return group;
        const reordered = [...group.items];
        const from = reordered.indexOf(href);
        const to = reordered.indexOf(other);
        [reordered[from], reordered[to]] = [reordered[to], reordered[from]];
        return { ...group, items: reordered };
      }),
    }));
  }

  function addGroup() {
    const trimmed = newGroup.trim();
    if (!trimmed) {
      setError(t("Enter a group name."));
      return;
    }
    if (customGroupCount >= MAX_CUSTOM_GROUPS) {
      setError(t("You can create up to 8 custom groups."));
      return;
    }
    setLayout((current) => ({
      ...current,
      groups: [...current.groups, { id: `custom-${crypto.randomUUID()}`, name: trimmed, items: [] }],
    }));
    setNewGroup("");
    setError("");
  }

  function removeGroup(id: string) {
    setLayout((current) => {
      const removed = current.groups.find((group) => group.id === id);
      if (!removed) return current;
      const remaining = visibleGroups.filter((group) => group.id !== id);
      const target = remaining.find((group) => group.id === "brewing") ?? remaining[0];
      if (!target) return current;
      return {
        ...current,
        groups: current.groups
          .filter((group) => group.id !== id)
          .map((group) => group.id === target.id
            ? { ...group, items: [...group.items, ...removed.items] }
            : group),
      };
    });
  }

  function submit() {
    if (!name.trim()) {
      setError(t("Enter a preset name."));
      return;
    }
    if (layout.groups.some((group) => group.name !== undefined && !group.name.trim())) {
      setError(t("Enter a group name."));
      return;
    }
    setError("");
    onSave(name.trim(), layout);
  }

  const control = "inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-sm text-white/85 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-35";

  return (
    <div className="grid gap-6 text-sm lg:grid-cols-[minmax(0,1fr)_15rem]">
    <div className="min-w-0 space-y-5">
      <div className="space-y-2">
        <h2 className="text-lg font-semibold text-green-200">{t("Customize menu")}</h2>
        <p className="leading-relaxed text-white/65">{t("Hidden items are only removed from the menu; their features and data remain available.")}</p>
        <p className="leading-relaxed text-white/65">{t("Checked items appear in the menu. Settings and logout stay available.")}</p>
      </div>
      <label className="block space-y-2">
        <span className="font-medium text-white/85">{t("Preset name")}</span>
        <input value={name} onChange={(event) => setName(event.target.value)} maxLength={MAX_GROUP_NAME_LENGTH}
          className="w-full rounded-lg border border-white/20 bg-black/50 px-4 py-3 text-white" />
      </label>
      {visibleGroups.map((group, groupIndex) => {
        const visibleItems = group.items.filter((href) => items.has(href));
        const label = groupLabel(group);
        return (
          <section key={group.id} data-group-id={group.id}
            className={`rounded-xl border bg-white/[0.03] p-4 ${drag?.kind === "group" && drag.id === group.id ? "border-green-400/60 opacity-70" : "border-white/10"}`}>
            <div className="flex items-center gap-2 pb-3">
              {dragHandle("group", group.id, label)}
              {group.name !== undefined ? (
                <input aria-label={t("Group name")} value={group.name} maxLength={MAX_GROUP_NAME_LENGTH}
                  onChange={(event) => {
                    const value = event.target.value;
                    setLayout((current) => ({
                      ...current,
                      groups: current.groups.map((entry) => entry.id === group.id ? { ...entry, name: value } : entry),
                    }));
                  }}
                  className="min-w-0 flex-1 rounded-lg border border-white/20 bg-black/50 px-3 py-2" />
              ) : <h3 className="min-w-0 flex-1 text-base font-semibold text-green-200">{label}</h3>}
              <button type="button" className={control} disabled={groupIndex === 0} onClick={() => moveGroup(group.id, -1)}
                aria-label={t("Move {name} up").replace("{name}", label)}>↑</button>
              <button type="button" className={control} disabled={groupIndex === visibleGroups.length - 1} onClick={() => moveGroup(group.id, 1)}
                aria-label={t("Move {name} down").replace("{name}", label)}>↓</button>
              {visibleGroups.length > 1 && (
                <button type="button" className={control} onClick={() => removeGroup(group.id)}
                  aria-label={t("Remove group {name}").replace("{name}", label)}>{t("Remove")}</button>
              )}
            </div>
            {visibleItems.map((href, itemIndex) => {
              const item = items.get(href);
              if (!item) return null;
              const itemLabel = t(item.label);
              return (
                <div key={href} data-item-href={href}
                  className={`space-y-2 border-t border-white/10 py-3 ${drag?.kind === "item" && drag.id === href ? "rounded-lg bg-green-500/10 opacity-70" : ""}`}>
                  <div className="flex items-center gap-2">
                    {dragHandle("item", href, itemLabel)}
                    <label className="flex min-w-0 flex-1 items-center gap-3">
                      <input type="checkbox" checked={!layout.hidden.includes(href)} disabled={href === REQUIRED_MENU_ITEM}
                        onChange={(event) => {
                          const checked = event.target.checked;
                          setLayout((current) => ({
                            ...current,
                            hidden: checked
                              ? current.hidden.filter((value) => value !== href)
                              : [...current.hidden, href],
                          }));
                        }} className="h-4 w-4 shrink-0 accent-green-500" />
                      <span className="min-w-0 break-words font-medium text-white/90">{itemLabel}</span>
                    </label>
                    <button type="button" className={control} disabled={itemIndex === 0} onClick={() => moveItem(group.id, href, -1)}
                      aria-label={t("Move {name} up").replace("{name}", itemLabel)}>↑</button>
                    <button type="button" className={control} disabled={itemIndex === visibleItems.length - 1} onClick={() => moveItem(group.id, href, 1)}
                      aria-label={t("Move {name} down").replace("{name}", itemLabel)}>↓</button>
                  </div>
                  <label className="flex items-center gap-3 pl-7 text-xs text-white/65">
                    <span>{t("Group")}</span>
                    <select aria-label={t("Group for {name}").replace("{name}", itemLabel)} value={group.id}
                      onChange={(event) => {
                        const targetId = event.target.value;
                        setLayout((current) => moveMenuItem(current, href, targetId));
                      }}
                      className="min-w-0 flex-1 rounded-lg border border-white/15 bg-zinc-900 px-3 py-2 text-white">
                      {visibleGroups.map((target) => <option key={target.id} value={target.id}>{groupLabel(target)}</option>)}
                    </select>
                  </label>
                </div>
              );
            })}
          </section>
        );
      })}
      <div className="space-y-2 rounded-xl border border-white/10 bg-white/[0.03] p-4">
        <label htmlFor="menu-new-group" className="font-medium text-white/85">{t("New group name")}</label>
        <div className="flex flex-wrap gap-2">
          <input id="menu-new-group" value={newGroup} onChange={(event) => setNewGroup(event.target.value)}
            maxLength={MAX_GROUP_NAME_LENGTH} className="min-w-0 flex-1 rounded-lg border border-white/20 bg-black/50 px-3 py-2" />
          <button type="button" className={control} disabled={customGroupCount >= MAX_CUSTOM_GROUPS} onClick={addGroup}>{t("Add group")}</button>
        </div>
        <p className="text-xs text-white/55">{t("Removing a group moves its items to Brewing, or the first remaining group.")}</p>
      </div>
      {error && <p role="alert" className="text-red-300">{error}</p>}
      <div className="flex flex-wrap gap-3 border-t border-white/10 pt-5">
        <button type="button" disabled={saving} onClick={submit} className="min-h-11 rounded-lg bg-green-700 px-5 py-2.5 font-semibold transition hover:bg-green-600 disabled:opacity-50">
          {saving ? t("Saving…") : t("Save preset")}
        </button>
        <button type="button" disabled={saving} onClick={onCancel} className={control}>{t("Cancel")}</button>
        <button type="button" disabled={saving} onClick={() => setLayout(defaultMenuLayout(defaultsRef.current))} className={control}>{t("Reset to default")}</button>
      </div>
    </div>
    <aside aria-label={t("Menu preview")} className="hidden lg:block">
      <div className="sticky top-4 space-y-3 rounded-xl border border-white/10 bg-black/40 p-4">
        <h3 className="text-base font-semibold text-green-200">{t("Preview")}</h3>
        {previewGroups.map((group) => (
          <div key={group.id} className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wide text-white/50">{group.label}</p>
            <ul className="space-y-0.5">
              {group.items.map((label, index) => <li key={index} className="rounded-md px-2 py-1 text-white/85">{label}</li>)}
            </ul>
          </div>
        ))}
      </div>
    </aside>
    </div>
  );
}
