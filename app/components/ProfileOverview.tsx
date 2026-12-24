"use client";

import { useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "@/lib/i18n/useTranslation";
import AchievementIcon, { type AchievementCategory } from "@/app/components/AchievementIcon";
import {
  getAccessibleAccentStyle,
  isAccentColor,
} from "@/lib/theme/accentColor";
import { useFeatureVisibility } from "@/lib/features/useFeatureVisibility";
import { visibleAchievementCategories } from "@/lib/features/visibility";
import {
  COMMUNITY_ACHIEVEMENT_TIERS,
  RATING_ACHIEVEMENT_TIERS,
} from "@/lib/community/achievementTiers";

type ProfileStats = {
  totalBatches: number;
  totalRecipes: number;
  publicRecipes: number;
  forumPosts: number;
  totalRatings: number;
};

type Achievement = {
  name: string;
  goal: number;
  progress: number;
  stat: keyof ProfileStats;
  category: AchievementCategory;
  tier: number;
  unlocked: boolean;
  ratio: number;
};

const CATEGORIES: {
  name: AchievementCategory;
  stat: keyof ProfileStats;
  tiers: [string, number][];
}[] = [
  {
    name: "Brewing",
    stat: "totalBatches",
    tiers: [
      ["First Batch", 1],
      ["Brew Day Regular", 2],
      ["Hop Companion", 3],
      ["Brew Rhythm", 5],
      ["Steady Ferment", 8],
      ["Batch Ten", 10],
      ["Brewery Regular", 15],
      ["Wort Keeper", 20],
      ["Brew Enthusiast", 25],
      ["Cellar Builder", 35],
      ["Batch Fifty", 50],
      ["Seasoned Brewer", 75],
      ["Century of Brews", 100],
      ["Fermentation Fanatic", 150],
      ["Grand Brewmaster", 200],
      ["Brewing Legend", 250],
      ["Master of the Mash", 300],
      ["Brewery Builder", 400],
      ["Head of the Brewhouse", 450],
      ["Mythic Brewmaster", 500],
    ],
  },
  {
    name: "Recipe craft",
    stat: "totalRecipes",
    tiers: [
      ["First Recipe", 1],
      ["Recipe Tinkerer", 2],
      ["Recipe Notebook", 3],
      ["Recipe Developer", 5],
      ["Recipe Architect", 7],
      ["Recipe Collector", 10],
      ["Recipe Library", 15],
      ["Recipe Designer", 20],
      ["Recipe Curator", 25],
      ["Recipe Master", 30],
      ["Recipe Archive", 35],
      ["Recipe Sage", 40],
      ["Recipe Encyclopedia", 50],
      ["Master Recipe Maker", 60],
      ["Recipe Innovator", 70],
      ["Recipe Authority", 80],
      ["Recipe Visionary", 85],
      ["Recipe Grandmaster", 90],
      ["Recipe Legend", 95],
      ["The Infinite Cookbook", 100],
    ],
  },
  {
    name: "Sharing",
    stat: "publicRecipes",
    tiers: [
      ["First Share", 1],
      ["Generous Brewer", 2],
      ["Recipe Friend", 3],
      ["Open Cellar", 5],
      ["Open Recipe Shelf", 7],
      ["Shared Inspiration", 10],
      ["Community Cookbook", 15],
      ["Recipe Advocate", 20],
      ["Recipe Ambassador", 25],
      ["Shared Cellar", 30],
      ["Open Source Cellar", 35],
      ["The Great Recipe Exchange", 40],
      ["Community Recipe Shelf", 50],
      ["Recipe Beacon", 60],
      ["A World of Recipes", 70],
      ["Inspiration Without Borders", 80],
      ["The Open Cookbook", 85],
      ["Recipe Philanthropist", 90],
      ["Legendary Recipe Exchange", 95],
      ["A Gift to Every Brewer", 100],
    ],
  },
  {
    name: "Community",
    stat: "forumPosts",
    tiers: COMMUNITY_ACHIEVEMENT_TIERS,
  },
  {
    name: "Ratings",
    stat: "totalRatings",
    tiers: RATING_ACHIEVEMENT_TIERS,
  },
];

const HOW_TO: Record<keyof ProfileStats, [string, string]> = {
  totalBatches: ["Brew and log {count} batch in Batchlogg.", "Brew and log {count} batches in Batchlogg."],
  totalRecipes: ["Create {count} recipe in your recipe library.", "Create {count} recipes in your recipe library."],
  publicRecipes: ["Make {count} of your recipes public so others can see it.", "Make {count} of your recipes public so others can see them."],
  forumPosts: ["Write {count} post in the community forum.", "Write {count} posts in the community forum."],
  totalRatings: ["Rate and review {count} brewery product.", "Rate and review {count} brewery products."],
};

export default function ProfileOverview({ stats }: { stats: ProfileStats }) {
  const { t } = useTranslation();
  const features = useFeatureVisibility();
  const ratingsEnabled = features["brewery-reviews"];
  const overviewStats = [
    ["Batches brewed", stats.totalBatches],
    ["Recipes created", stats.totalRecipes],
    ["Public recipes", stats.publicRecipes],
    ["Forum posts", stats.forumPosts],
    ...(ratingsEnabled ? [["Ratings given", stats.totalRatings] as const] : []),
  ] as const;
  return (
    <section className="mb-10">
      <h2 className="mb-3 text-center text-2xl font-semibold text-green-300">
        {t("Brewing overview")}
      </h2>
      <dl
        className={`grid grid-cols-2 gap-3 ${
          ratingsEnabled ? "sm:grid-cols-3 lg:grid-cols-5" : "sm:grid-cols-4"
        }`}
      >
        {overviewStats.map(([label, value]) => (
          <div
            key={label}
            className="rounded-xl border border-white/10 bg-white/5 p-4 text-center"
          >
            <dt className="text-xs text-white/55">{t(label)}</dt>
            <dd className="mt-1 break-words text-lg font-semibold text-white">
              {value}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function ProfileAchievements({
  stats,
  showProgress = true,
  accentColor,
  categoryPercentiles,
}: {
  stats: ProfileStats;
  showProgress?: boolean;
  accentColor?: string | null;
  categoryPercentiles?: Record<string, number | null> | null;
}) {
  const { t } = useTranslation();
  const features = useFeatureVisibility();
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [activeCategory, setActiveCategory] = useState(CATEGORIES[0].name);
  const accentStyle: CSSProperties = isAccentColor(accentColor)
    ? getAccessibleAccentStyle(accentColor)
    : {};
  const categories = visibleAchievementCategories(CATEGORIES, features["brewery-reviews"]);
  const achievements = categories.flatMap(({ name: category, stat, tiers }) =>
    tiers.map(([name, goal], index): Achievement => {
      const progress = Math.max(0, stats[stat]);
      return {
        name,
        goal,
        progress,
        stat,
        category,
        tier: index + 1,
        unlocked: progress >= goal,
        ratio: Math.min(progress / goal, 1),
      };
    })
  );
  const unlockedCount = achievements.filter((a) => a.unlocked).length;
  const earnedHighlights = categories.flatMap(({ name }) => {
    const unlockedInCategory = achievements.filter(
      (achievement) => achievement.category === name && achievement.unlocked
    );
    const highestUnlocked = unlockedInCategory[unlockedInCategory.length - 1];
    return highestUnlocked ? [highestUnlocked] : [];
  });
  const visibleAchievements = showProgress
    ? achievements
    : achievements.filter((achievement) => achievement.unlocked);
  const visibleCategories = categories.map((category) => ({
    ...category,
    achievements: visibleAchievements.filter(
      (achievement) => achievement.category === category.name
    ),
    earned: achievements.filter(
      (achievement) => achievement.category === category.name && achievement.unlocked
    ).length,
  })).filter((category) => showProgress || category.earned > 0);
  const currentCategory =
    visibleCategories.find((category) => category.name === activeCategory) ??
    visibleCategories[0];
  const active =
    visibleAchievements.find((achievement) => achievement.name === selected) ?? null;

  return (
    <section
      className="mt-10 rounded-xl border border-white/10 bg-white/5 p-5"
      style={accentStyle}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls="profile-achievements-list"
        className="flex w-full items-center justify-between gap-3 text-left"
      >
        <div>
          <h3 className="text-lg font-semibold text-green-200">{t("Achievements")}</h3>
          <span className="mt-1 block text-xs text-white/50">
            {t("{count} earned").replace("{count}", String(unlockedCount))}
            {showProgress ? ` · ${t("{count} to go").replace("{count}", String(achievements.length - unlockedCount))}` : ""}
          </span>
        </div>
        <span aria-hidden className="text-sm text-white/60">
          {t(open ? "Hide" : "Explore")}
        </span>
      </button>
      {!open && earnedHighlights.length > 0 && (
        <ul className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {earnedHighlights.map((achievement) => (
            <li
              key={achievement.name}
              className="flex min-w-0 items-center gap-3 rounded-lg border border-green-300/15 bg-green-300/5 p-3 transition-colors hover:bg-green-300/10"
            >
              <AchievementIcon
                name={achievement.name}
                category={achievement.category}
                tier={achievement.tier}
                unlocked={achievement.unlocked}
                className="h-14 w-14"
              />
              <span className="min-w-0 flex-1">
                <span className="block text-[10px] font-medium uppercase tracking-wider text-white/50">
                  {t(achievement.category)}
                </span>
                <span className="mt-0.5 flex min-w-0 items-center justify-between gap-2">
                  <span className="min-w-0 text-xs font-semibold leading-snug text-white/90">
                    {t(achievement.name)}
                  </span>
                  {typeof categoryPercentiles?.[achievement.category] === "number" && (
                    <span className="shrink-0 rounded-full border border-green-300/20 bg-green-300/10 px-2 py-1 text-[9px] font-semibold uppercase tracking-wide text-green-200">
                      {t("Top")} {categoryPercentiles[achievement.category]}%
                    </span>
                  )}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
      <div
        id="profile-achievements-list"
        aria-hidden={!open}
        className={`grid transition-[grid-template-rows] duration-300 ease-in-out ${
          open ? "[grid-template-rows:1fr]" : "[grid-template-rows:0fr]"
        }`}
      >
        <div className="min-h-0 overflow-hidden">
          <div className="mt-5 space-y-4">
            {!!visibleCategories.length && (
              <div
                role="group"
                aria-label={t("Achievement categories")}
                className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5"
              >
                {visibleCategories.map((category) => {
                  const isCurrent = currentCategory?.name === category.name;
                  const total = category.tiers.length;
                  const ratio = total ? category.earned / total : 0;
                  return (
                    <button
                      key={category.name}
                      type="button"
                      aria-pressed={isCurrent}
                      aria-controls="achievement-category-list"
                      tabIndex={open ? 0 : -1}
                      onClick={() => setActiveCategory(category.name)}
                      className={`rounded-lg border p-3 text-left transition ${
                        isCurrent
                          ? "border-green-300/40 bg-green-300/10"
                          : "border-white/10 bg-black/10 hover:bg-white/5"
                      }`}
                    >
                      <span className="block truncate text-xs font-semibold text-white/90">
                        {t(category.name)}
                      </span>
                      <span className="mt-1 block text-[11px] text-white/50">
                        {showProgress
                          ? t("{earned} / {total} earned").replace("{earned}", String(category.earned)).replace("{total}", String(total))
                          : t("{count} earned").replace("{count}", String(category.earned))}
                      </span>
                      <span
                        className="mt-2 block h-1 overflow-hidden rounded-full bg-white/10"
                        role="progressbar"
                        aria-label={t("{category} achievements").replace("{category}", t(category.name))}
                        aria-valuemin={0}
                        aria-valuemax={total}
                        aria-valuenow={category.earned}
                      >
                        <span
                          className="block h-full rounded-full bg-green-300"
                          style={{ width: `${ratio * 100}%` }}
                        />
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
            {currentCategory && (
              <div id="achievement-category-list">
                <div className="mb-2 flex items-baseline justify-between gap-2">
                  <h4 className="text-sm font-semibold text-white/85">
                    {t(currentCategory.name)}
                  </h4>
                  <span className="text-xs text-white/45">
                    {showProgress
                      ? t("{earned} / {total} earned").replace("{earned}", String(currentCategory.earned)).replace("{total}", String(currentCategory.tiers.length))
                      : t("{count} earned").replace("{count}", String(currentCategory.earned))}
                  </span>
                </div>
                <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-5">
                  {currentCategory.achievements.map((achievement) => (
                    <li key={achievement.name}>
                      <button
                        type="button"
                        onClick={() => setSelected(achievement.name)}
                        tabIndex={open ? 0 : -1}
                        title={`${t(achievement.name)} · ${achievement.progress} / ${achievement.goal}`}
                        className={`flex h-full w-full flex-col items-center justify-start gap-2 rounded-lg border p-2 text-center transition hover:bg-white/10 sm:p-3 ${
                          achievement.unlocked
                            ? "border-green-300/15 bg-green-300/5"
                            : "border-white/10 bg-black/10 opacity-75"
                        }`}
                      >
                        <AchievementIcon
                          name={achievement.name}
                          category={achievement.category}
                          tier={achievement.tier}
                          unlocked={achievement.unlocked}
                          className="h-16 w-16 sm:h-[4.5rem] sm:w-[4.5rem]"
                        />
                        <span className="min-w-0">
                          <span className="line-clamp-2 block text-[10px] font-semibold leading-tight text-white/90 sm:text-xs">
                            {t(achievement.name)}
                          </span>
                          {showProgress && !achievement.unlocked && (
                            <span className="mt-1 block text-[10px] text-white/50">
                              {achievement.progress} / {achievement.goal}
                            </span>
                          )}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          {!visibleAchievements.length && (
            <p className="text-sm text-white/55">
              {features["brewery-reviews"]
                ? t("No achievements earned yet. Start brewing, sharing recipes, posting, or rating products.")
                : t("No achievements earned yet.")}
            </p>
          )}
          </div>
        </div>
      </div>
      {active && typeof document !== "undefined" && createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t(active.name)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-6"
          onClick={() => setSelected(null)}
        >
          <div
            className="flex w-full max-w-sm flex-col items-center gap-3 rounded-xl border border-white/15 bg-zinc-950 p-6 text-center"
            onClick={(event) => event.stopPropagation()}
          >
            <AchievementIcon
              name={active.name}
              category={active.category}
              tier={active.tier}
              unlocked={active.unlocked}
              className="h-32 w-32"
            />
            <h4 className="text-xl font-semibold text-white">{t(active.name)}</h4>
            <span
              className={`rounded-full px-2 py-1 text-[11px] font-semibold ${
                active.unlocked ? "bg-green-400/15 text-green-200" : "bg-white/5 text-white/50"
              }`}
            >
              {active.unlocked ? t("Earned") : t("In progress")}
            </span>
            <p className="text-sm text-white/75">
              <span className="font-semibold text-white/90">
                {active.unlocked ? t("Milestone: ") : t("How to earn: ")}
              </span>
              {t(HOW_TO[active.stat][active.goal === 1 ? 0 : 1]).replace("{count}", String(active.goal))}
            </p>
            {showProgress && (
              <>
                {!active.unlocked && (
                  <span className="block h-1.5 w-full overflow-hidden rounded-full bg-white/10" aria-hidden="true">
                    <span
                      className="block h-full rounded-full bg-green-300"
                      style={{ width: `${active.ratio * 100}%` }}
                    />
                  </span>
                )}
                <p className="text-xs text-white/50">
                  {t("Progress: {progress} / {goal}").replace("{progress}", String(Math.min(active.progress, active.goal))).replace("{goal}", String(active.goal))}
                </p>
              </>
            )}
            <button
              type="button"
              onClick={() => setSelected(null)}
              className="mt-2 rounded-lg border border-white/20 px-4 py-2 text-sm hover:bg-white/10"
            >
              {t("Close")}
            </button>
          </div>
        </div>,
        document.body
      )}
    </section>
  );
}