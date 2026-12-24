"use client";

import { useEffect, useState } from "react";
import MenuIcon from "@/app/components/MenuIcon";
import { MAX_SHORTCUTS, moveShortcut, standardShortcuts, type MenuItem } from "@/lib/navigation/menuLayout";
import { useTranslation } from "@/lib/i18n/useTranslation";

type Pages = { shortcuts: string[]; hidden: string[] };

type Props = {
  initial: Pages;
  items: MenuItem[];
  saving: boolean;
  // An empty list means the standard shortcuts.
  onSave: (pages: Pages) => Promise<boolean>;
};

const EYE_PATHS = {
  shown: "M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  hidden: "M4 4l16 16M9.5 5.8A10 10 0 0 1 12 5.5c6.5 0 10 6.5 10 6.5a17 17 0 0 1-3 3.7M6 7.5A17 17 0 0 0 2 12s3.5 6.5 10 6.5a10 10 0 0 0 4.5-1M10 10a3 3 0 0 0 4 4",
};

const same = (a: string[], b: string[]) => a.length === b.length && a.every((href, index) => href === b[index]);

export default function MenuShortcutsEditor({ initial, items, saving, onSave }: Props) {
  const { t } = useTranslation();
  const [shortcuts, setShortcuts] = useState(initial.shortcuts);
  const [hidden, setHidden] = useState(initial.hidden);
  const [saved, setSaved] = useState(initial);
  const [justSaved, setJustSaved] = useState(false);
  const [dragging, setDragging] = useState<string | null>(null);
  const standard = standardShortcuts(items.map((item) => item.href));
  const chosen = shortcuts.flatMap((href) => items.find((item) => item.href === href) ?? []);
  const others = items.filter((item) => !shortcuts.includes(item.href));
  const full = shortcuts.length >= MAX_SHORTCUTS;

  const unchanged = same(shortcuts, saved.shortcuts) && same([...hidden].sort(), [...saved.hidden].sort());

  function change(next: string[]) {
    setShortcuts(next);
    setJustSaved(false);
  }

  function changeHidden(next: string[]) {
    setHidden(next);
    setJustSaved(false);
  }

  useEffect(() => {
    if (!dragging) return;
    const handleMove = (event: PointerEvent) => {
      const target = document.elementFromPoint(event.clientX, event.clientY)
        ?.closest<HTMLElement>("[data-shortcut]")?.dataset.shortcut;
      if (!target || target === dragging) return;
      setShortcuts((current) => moveShortcut(current, dragging, target));
      setJustSaved(false);
    };
    const stop = () => setDragging(null);
    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
    return () => {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
    };
  }, [dragging]);

  async function submit() {
    if (await onSave({ shortcuts: same(shortcuts, standard) ? [] : shortcuts, hidden })) {
      setSaved({ shortcuts, hidden });
      setJustSaved(true);
    }
  }

  const control = "inline-flex min-h-11 min-w-9 items-center justify-center rounded-lg text-white/70 transition hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-30 sm:min-w-11";

  return (
    <div className="space-y-8 text-left">
      <section aria-labelledby="menu-shortcuts-heading">
        <div className="mb-3 flex items-baseline justify-between gap-3">
          <h2 id="menu-shortcuts-heading" className="text-lg font-semibold text-white">{t("Your shortcuts")}</h2>
          <span className="text-sm text-white/60">{chosen.length} / {MAX_SHORTCUTS}</span>
        </div>
        <ol className="space-y-2">
          {chosen.map((item, index) => {
            const label = t(item.label);
            return (
              <li key={item.href} data-shortcut={item.href}
                className={`flex items-center gap-1 rounded-xl border bg-white/[0.04] p-1.5 max-sm:pl-3 ${dragging === item.href ? "border-white/40 bg-white/10" : "border-white/10"}`}>
                <span aria-hidden="true" style={{ touchAction: "none" }}
                  onPointerDown={(event) => {
                    event.preventDefault();
                    setDragging(item.href);
                  }}
                  className="hidden min-h-11 w-8 shrink-0 cursor-grab select-none items-center justify-center text-lg text-white/40 active:cursor-grabbing sm:inline-flex">⠿</span>
                <MenuIcon href={item.href} />
                <span className="min-w-0 flex-1 break-words px-2 text-sm font-medium text-white/90">{label}</span>
                <button type="button" className={control} disabled={index === 0}
                  onClick={() => change(moveShortcut(shortcuts, item.href, shortcuts[index - 1]))}
                  aria-label={t("Move {name} up").replace("{name}", label)}>↑</button>
                <button type="button" className={control} disabled={index === chosen.length - 1}
                  onClick={() => change(moveShortcut(shortcuts, item.href, shortcuts[index + 1]))}
                  aria-label={t("Move {name} down").replace("{name}", label)}>↓</button>
                <button type="button" className={control} disabled={chosen.length === 1}
                  onClick={() => change(shortcuts.filter((href) => href !== item.href))}
                  aria-label={t("Remove {name}").replace("{name}", label)}>×</button>
              </li>
            );
          })}
        </ol>
      </section>

      <section aria-labelledby="menu-other-pages-heading">
        <h2 id="menu-other-pages-heading" className="text-lg font-semibold text-white">{t("Other pages")}</h2>
        <p className="mb-3 mt-1 text-sm text-white/60">
          {t("Tap the eye to hide a page from your menu. You can still open it from links, and nothing is deleted.")}
          {full && <> {t("Remove a shortcut to make room for another.")}</>}
        </p>
        <ul className="grid gap-2 sm:grid-cols-2">
          {others.map((item) => {
            const label = t(item.label);
            const isHidden = hidden.includes(item.href);
            return (
              <li key={item.href} className="flex items-center gap-1 rounded-xl border border-white/10 bg-white/[0.04] p-1.5 pl-3">
                <span className={`flex min-w-0 flex-1 items-center gap-2 text-sm font-medium ${isHidden ? "text-white/40" : "text-white/90"}`}>
                  <MenuIcon href={item.href} />
                  <span className={`min-w-0 break-words ${isHidden ? "line-through" : ""}`}>{label}</span>
                </span>
                <button type="button" className={control} disabled={full}
                  onClick={() => {
                    change([...shortcuts, item.href]);
                    changeHidden(hidden.filter((href) => href !== item.href));
                  }}
                  aria-label={t("Add {name}").replace("{name}", label)} title={t("Add shortcut")}>+</button>
                <button type="button" className={control}
                  onClick={() => changeHidden(isHidden ? hidden.filter((href) => href !== item.href) : [...hidden, item.href])}
                  aria-label={t(isHidden ? "Show {name}" : "Hide {name}").replace("{name}", label)}
                  title={isHidden ? t("Show in menu") : t("Hide from menu")}>
                  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                    <path d={isHidden ? EYE_PATHS.hidden : EYE_PATHS.shown} />
                  </svg>
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      <div className="flex flex-wrap items-center gap-3 border-t border-white/10 pt-5">
        <button type="button" disabled={saving || unchanged} onClick={submit}
          className="min-h-11 rounded-lg bg-green-700 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-green-600 disabled:cursor-not-allowed disabled:opacity-50">
          {saving ? t("Saving…") : t("Save")}
        </button>
        <button type="button" disabled={saving || (same(shortcuts, standard) && hidden.length === 0)}
          onClick={() => {
            change(standard);
            changeHidden([]);
          }}
          className="min-h-11 rounded-lg border border-white/20 bg-white/5 px-5 py-2.5 text-sm font-semibold text-white/85 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40">
          {t("Reset to default")}
        </button>
        <span role="status" className="text-sm text-white/70">{justSaved ? t("Saved") : ""}</span>
      </div>
    </div>
  );
}
