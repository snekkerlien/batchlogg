export const MAX_TIMER_MINUTES = 480;

export type ChecklistStep = {
  id: string;
  title: string;
  description: string;
  timerMinutes?: number;
};

const allGrainBeerSteps = [
  {
    id: "prepare",
    title: "Prepare and sanitize equipment",
    description:
      "Clean the kettle, mash tun, fermenter, and anything that will touch cooled wort.",
  },
  {
    id: "heat-strike",
    title: "Heat strike water",
    description:
      "Use your water plan and heat to the strike temperature for your recipe.",
  },
  {
    id: "mash",
    title: "Mash in and rest",
    description:
      "Mix grain and water thoroughly, check mash temperature, then start the timer.",
    timerMinutes: 60,
  },
  {
    id: "sparge",
    title: "Sparge and collect wort",
    description:
      "Rinse the grain bed as planned and collect the pre-boil volume.",
    timerMinutes: 15,
  },
  {
    id: "boil",
    title: "Boil and follow the hop schedule",
    description:
      "Start the timer at the beginning of the boil; add hops and other ingredients per recipe.",
    timerMinutes: 60,
  },
  {
    id: "whirlpool",
    title: "Whirlpool and let the wort settle",
    description:
      "Turn off the heat, stir the wort into a gentle whirlpool, and add any whirlpool hops. Skip this if your recipe does not use it.",
    timerMinutes: 15,
  },
  {
    id: "chill",
    title: "Chill wort to pitching temperature",
    description:
      "Cool promptly, using a sanitized chiller or another safe method.",
    timerMinutes: 20,
  },
  {
    id: "pitch",
    title: "Transfer, aerate, and pitch yeast",
    description:
      "Transfer into the sanitized fermenter, take an original-gravity reading, and pitch yeast.",
  },
  {
    id: "finish",
    title: "Seal, label, and clean up",
    description:
      "Fit the airlock, record the batch details, and clean your equipment.",
  },
] as const satisfies readonly ChecklistStep[];

const freshWortBeerSteps = [
  {
    id: "prepare",
    title: "Prepare and sanitize equipment",
    description: "Clean the fermenter and anything that will touch the wort.",
  },
  {
    id: "prepare-wort",
    title: "Prepare the fresh wort kit",
    description:
      "Follow the fresh wort kit instructions to thaw or dilute the pre-boiled wort; it does not need another boil.",
  },
  {
    id: "pitch",
    title: "Transfer, aerate, and pitch yeast",
    description:
      "Transfer into the sanitized fermenter, take an original-gravity reading, and pitch yeast.",
  },
  {
    id: "finish",
    title: "Seal, label, and clean up",
    description:
      "Fit the airlock, record the batch details, and clean your equipment.",
  },
] as const satisfies readonly ChecklistStep[];

const maltExtractBeerSteps = [
  {
    id: "prepare",
    title: "Prepare and sanitize equipment",
    description: "Clean the fermenter and anything that will touch the wort.",
  },
  {
    id: "prepare-wort",
    title: "Prepare the kit wort",
    description:
      "Follow the kit instructions to dissolve the extract and prepare the wort.",
  },
  {
    id: "pitch",
    title: "Transfer, aerate, and pitch yeast",
    description:
      "Transfer into the sanitized fermenter, take an original-gravity reading, and pitch yeast.",
  },
  {
    id: "finish",
    title: "Seal, label, and clean up",
    description:
      "Fit the airlock, record the batch details, and clean your equipment.",
  },
] as const satisfies readonly ChecklistStep[];

const meadSteps = [
  {
    id: "prepare",
    title: "Prepare and sanitize equipment",
    description:
      "Clean the fermenter and anything that will touch the must.",
  },
  {
    id: "prepare-mead",
    title: "Prepare the must",
    description:
      "Mix honey, water, fruit, and other ingredients according to your recipe.",
  },
  {
    id: "record-gravity",
    title: "Measure and record starting gravity",
    description:
      "Take an original-gravity reading and make any recipe-planned adjustments.",
  },
  {
    id: "pitch",
    title: "Aerate and pitch yeast",
    description:
      "Prepare the yeast as directed, aerate the must if needed, and pitch it.",
  },
  {
    id: "nutrients",
    title: "Note the nutrient schedule",
    description:
      "Record any staggered nutrient additions and their dates from your recipe.",
  },
  {
    id: "seal",
    title: "Fit the airlock and label the batch",
    description:
      "Seal the fermenter, record the batch details, and clean your equipment.",
  },
] as const satisfies readonly ChecklistStep[];

const ciderSteps = [
  {
    id: "prepare",
    title: "Prepare and sanitize equipment",
    description:
      "Clean the fermenter and anything that will touch the juice.",
  },
  {
    id: "prepare-cider",
    title: "Prepare the cider",
    description:
      "Prepare juice and any recipe ingredients, checking any required treatment or additions.",
  },
  {
    id: "record-gravity",
    title: "Measure and record starting gravity",
    description:
      "Take an original-gravity reading and make any recipe-planned adjustments.",
  },
  {
    id: "pitch",
    title: "Pitch yeast",
    description:
      "Prepare and pitch the yeast according to its instructions and your recipe.",
  },
  {
    id: "seal",
    title: "Fit the airlock and label the batch",
    description:
      "Seal the fermenter, record the batch details, and clean your equipment.",
  },
] as const satisfies readonly ChecklistStep[];

const wineSteps = [
  {
    id: "prepare",
    title: "Prepare and sanitize equipment",
    description:
      "Clean the fermenter and anything that will touch the must.",
  },
  {
    id: "prepare-wine",
    title: "Prepare the must",
    description:
      "Prepare fruit, juice, and other ingredients according to your recipe.",
  },
  {
    id: "record-gravity",
    title: "Measure and record starting gravity",
    description:
      "Take an original-gravity reading and make any recipe-planned adjustments.",
  },
  {
    id: "pitch",
    title: "Pitch yeast",
    description:
      "Prepare and pitch the yeast according to its instructions and your recipe.",
  },
  {
    id: "seal",
    title: "Fit the airlock and label the batch",
    description:
      "Seal the fermenter, record the batch details, and clean your equipment.",
  },
] as const satisfies readonly ChecklistStep[];

const seltzerSteps = [
  {
    id: "prepare",
    title: "Prepare and sanitize equipment",
    description:
      "Clean the fermenter and anything that will touch the base or flavoring.",
  },
  {
    id: "prepare-seltzer",
    title: "Prepare the fermentable base",
    description:
      "Dissolve sugar and prepare the base according to your recipe.",
  },
  {
    id: "record-gravity",
    title: "Measure and record starting gravity",
    description:
      "Take an original-gravity reading and make any recipe-planned adjustments.",
  },
  {
    id: "pitch",
    title: "Pitch yeast",
    description:
      "Prepare and pitch the yeast according to its instructions and your recipe.",
  },
  {
    id: "seal",
    title: "Fit the airlock and label the batch",
    description:
      "Seal the fermenter, record the batch details, and clean your equipment.",
  },
] as const satisfies readonly ChecklistStep[];

const otherSteps = [
  {
    id: "prepare",
    title: "Prepare and sanitize equipment",
    description:
      "Clean the fermenter and anything that will touch the batch.",
  },
  {
    id: "prepare-other",
    title: "Prepare ingredients",
    description:
      "Follow the batch recipe and notes to prepare its ingredients.",
  },
  {
    id: "record-gravity",
    title: "Record starting measurements",
    description:
      "Take any relevant starting readings and record them with the batch.",
  },
  {
    id: "pitch",
    title: "Add the culture or fermentation starter",
    description:
      "Follow the batch instructions for preparing and adding the culture.",
  },
  {
    id: "seal",
    title: "Seal, label, and clean up",
    description:
      "Close the vessel as appropriate, record the batch details, and clean your equipment.",
  },
] as const satisfies readonly ChecklistStep[];

const vegetableSteps = [
  {
    id: "prepare",
    title: "Clean jars, weights, and tools",
    description:
      "Wash everything that will touch the vegetables with hot water and soap, and rinse it well.",
  },
  {
    id: "prepare-vegetables",
    title: "Rinse, trim, and cut the vegetables",
    description:
      "Remove damaged or soft parts, then slice, shred, or leave them whole as the recipe says.",
  },
  {
    id: "salt",
    title: "Weigh the vegetables and the salt",
    description:
      "Weigh the vegetables after trimming. Use the salt amount in the recipe, and salt without iodine.",
  },
  {
    id: "massage-or-brine",
    title: "Work in the salt, or mix the brine",
    description:
      "Dry salt: massage until the vegetables release liquid. Brine: stir until all the salt is dissolved.",
  },
  {
    id: "pack",
    title: "Pack the jar and keep everything under the liquid",
    description:
      "Press out air pockets, put a weight on top, and leave some space for the liquid to rise.",
  },
  {
    id: "seal",
    title: "Close, label, and put the jar in place",
    description:
      "Use an airlock, or open the lid a little every day to let gas out. Write the date on the jar.",
  },
] as const satisfies readonly ChecklistStep[];

export const BREW_DAY_STEPS = {
  "Beer:all_grain": allGrainBeerSteps,
  "Beer:fresh_wort_kit": freshWortBeerSteps,
  "Beer:malt_extract_kit": maltExtractBeerSteps,
  Braggot: [
    ...allGrainBeerSteps.slice(0, 7),
    {
      id: "add-honey",
      title: "Add honey at the recipe stage",
      description:
        "Add honey and any other ingredients at the stage specified in your recipe.",
    },
    ...allGrainBeerSteps.slice(7),
  ],
  Mead: meadSteps,
  Cider: ciderSteps,
  Wine: wineSteps,
  Seltzer: seltzerSteps,
  Vegetables: vegetableSteps,
  Other: otherSteps,
} as const satisfies Record<string, readonly ChecklistStep[]>;

export const SECONDARY_FERMENTATION_STEPS = [
  {
    id: "secondary-sanitize",
    title: "Sanitize the secondary vessel and transfer equipment",
    description:
      "Sanitize the receiving vessel, siphon, tubing, and anything else that will contact the batch.",
  },
  {
    id: "secondary-record-gravity",
    title: "Record gravity before racking",
    description:
      "Take and record a gravity reading before transferring the batch.",
  },
  {
    id: "secondary-rack",
    title: "Rack the batch into secondary",
    description:
      "Transfer gently, leaving sediment behind and minimizing splashing.",
  },
  {
    id: "secondary-additions",
    title: "Add planned fruit or other additions",
    description:
      "Add recipe-planned fruit, flavorings, or other additions and record what you used.",
  },
  {
    id: "secondary-seal",
    title: "Seal, label, and record the secondary start date",
    description:
      "Fit the airlock, label the vessel, and record the date and any additions in the batch notes.",
  },
  {
    id: "secondary-monitor",
    title: "Monitor secondary fermentation",
    description:
      "Check the airlock and batch condition periodically; record readings or observations in the batch notes.",
  },
  {
    id: "secondary-ready",
    title: "Confirm the batch is ready to package",
    description:
      "Check that fermentation is complete and gravity is stable before packaging.",
  },
] as const satisfies readonly ChecklistStep[];

export function getBrewDaySteps(
  batchType: string,
  beerSubtype?: string | null
): readonly ChecklistStep[] {
  const templateKey =
    batchType === "Beer" ? `Beer:${beerSubtype ?? "all_grain"}` : batchType;
  return BREW_DAY_STEPS[templateKey as keyof typeof BREW_DAY_STEPS] ?? otherSteps;
}

export type ChecklistState = {
  completed: string[];
  durations: Record<string, number>;
  timer: {
    stepId: string;
    endsAt: number | null;
    remainingMs: number;
  } | null;
};

export function filterChecklistForSteps(
  state: ChecklistState,
  steps: readonly ChecklistStep[]
): ChecklistState {
  const stepIds = new Set(steps.map((step) => step.id));
  const timedStepIds = new Set(
    steps.filter((step) => step.timerMinutes !== undefined).map((step) => step.id)
  );
  return {
    ...state,
    completed: state.completed.filter((id) => stepIds.has(id)),
    timer: state.timer && timedStepIds.has(state.timer.stepId) ? state.timer : null,
  };
}

export const DEFAULT_DURATIONS: Record<string, number> = {
  mash: 60,
  sparge: 15,
  boil: 60,
  whirlpool: 15,
  chill: 20,
};

const ALL_STEPS: readonly ChecklistStep[] = Object.values(BREW_DAY_STEPS).flat();
const STEP_IDS = new Set([
  ...ALL_STEPS.map((step) => step.id),
  ...SECONDARY_FERMENTATION_STEPS.map((step) => step.id),
]);
const TIMER_STEP_IDS = new Set(
  ALL_STEPS.filter((step) => step.timerMinutes !== undefined).map((step) => step.id)
);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function createDefaultChecklistState(boilMinutes?: number, mash?: number | null): ChecklistState {
  const durations = { ...DEFAULT_DURATIONS };
  if (mash) durations.mash = mash;
  if (
    typeof boilMinutes === "number" &&
    Number.isInteger(boilMinutes) &&
    boilMinutes >= 1 &&
    boilMinutes <= MAX_TIMER_MINUTES
  ) {
    durations.boil = boilMinutes;
  }
  return { completed: [], durations, timer: null };
}

export function parseChecklistState(value: unknown): ChecklistState {
  if (!isRecord(value) || value.version !== 1) {
    throw new Error("Saved brew-day checklist data has an unsupported format.");
  }
  if (
    !Array.isArray(value.completed) ||
    !value.completed.every(
      (id) => typeof id === "string" && STEP_IDS.has(id)
    )
  ) {
    throw new Error("Saved brew-day checklist has invalid step data.");
  }
  if (!isRecord(value.durations)) {
    throw new Error("Saved brew-day checklist has invalid timer settings.");
  }

  const durations = { ...DEFAULT_DURATIONS };
  for (const stepId of Object.keys(DEFAULT_DURATIONS)) {
    // Checklists saved before the whirlpool step existed have no duration for it.
    const duration = value.durations[stepId] ??
      (stepId === "whirlpool" ? DEFAULT_DURATIONS.whirlpool : undefined);
    if (
      typeof duration !== "number" ||
      !Number.isInteger(duration) ||
      duration < 1 ||
      duration > MAX_TIMER_MINUTES
    ) {
      throw new Error("Saved brew-day checklist has an invalid timer duration.");
    }
    durations[stepId] = duration;
  }

  let timer: ChecklistState["timer"] = null;
  if (value.timer !== null) {
    if (
      !isRecord(value.timer) ||
      typeof value.timer.stepId !== "string" ||
      !TIMER_STEP_IDS.has(value.timer.stepId) ||
      (value.timer.endsAt !== null &&
        (typeof value.timer.endsAt !== "number" ||
          !Number.isFinite(value.timer.endsAt))) ||
      typeof value.timer.remainingMs !== "number" ||
      !Number.isFinite(value.timer.remainingMs) ||
      value.timer.remainingMs < 0 ||
      value.timer.remainingMs > MAX_TIMER_MINUTES * 60_000
    ) {
      throw new Error("Saved brew-day checklist has invalid timer data.");
    }
    timer = {
      stepId: value.timer.stepId,
      endsAt: value.timer.endsAt,
      remainingMs: value.timer.remainingMs,
    };
  }

  return {
    completed: [...new Set(value.completed as string[])],
    durations,
    timer,
  };
}

export const PRESENCE_WINDOW_MS = 20_000;
export const CUSTOM_TIMER_ID = "custom";

export type HopAddition = {
  id: string;
  kind: "hop" | "additive" | "whirlpool";
  name: string;
  amount: string;
  /** Minutes left on the step's timer when it goes in; for whirlpool hops, how long they stand. */
  minutes: number;
  temperatureC?: number;
};

/** A recipe additive that is not timed in the boil, shown as a reference on the Brew Day. */
export type RecipeAddition = {
  id: string;
  name: string;
  amount: string;
  stage: "brew_day" | "secondary";
};

export type BrewDayQuest = {
  steps: readonly ChecklistStep[];
  hopAdditions: HopAddition[];
  whirlpoolAdditions: HopAddition[];
  additions: RecipeAddition[];
  boilMinutes: number;
  mashMinutes: number;
};

const TIMED_ADDITIVE = /^(.*?)\s*(?:\bat\b|@|\bved\b)\s*(\d+)\s*min(?:utes?|utter)?\.?\s*(?::\s*(.*))?$/i;
const SECONDARY_ADDITIVE = /\b(?:secondary|sekundær\w*)\b/i;

type ParsedAdditive = { name: string; amount: string; minutes: number | null; secondary: boolean };

/** Additives are free text, one per line, often written as "Irish moss at 15 min.: 4 g". */
export function parseRecipeAdditives(value: unknown): ParsedAdditive[] {
  if (typeof value !== "string") return [];
  return value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const timed = TIMED_ADDITIVE.exec(line);
      if (timed && timed[1].trim()) {
        return { name: timed[1].trim(), amount: (timed[3] ?? "").trim(), minutes: Number(timed[2]), secondary: false };
      }
      const split = line.lastIndexOf(":");
      const name = (split > 0 ? line.slice(0, split) : line).trim().replace(/\.$/, "");
      const amount = split > 0 ? line.slice(split + 1).trim() : "";
      return { name: name || line, amount, minutes: null, secondary: SECONDARY_ADDITIVE.test(line) };
    });
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function wholeMinutes(value: unknown): number | null {
  const minutes = typeof value === "string" && value.trim() ? Number(value) : value;
  return typeof minutes === "number" && Number.isFinite(minutes) && minutes >= 0
    ? Math.round(minutes)
    : null;
}

/** How long the whole mash takes, with every temperature step, or null when the recipe doesn't say. */
export function mashMinutes(process: unknown): number | null {
  const steps = record(process).mash_steps;
  const minutes = (Array.isArray(steps) ? steps : []).reduce((total, step) => total + (Number(record(step).minutes) || 0), 0);
  return minutes > 0 ? Math.min(MAX_TIMER_MINUTES, Math.max(1, Math.round(minutes))) : null;
}

export function getBrewDayQuest(snapshot: unknown): BrewDayQuest {
  const recipe = record(snapshot);
  const type = typeof recipe.type === "string" ? recipe.type : "Other";
  const subtype = record(recipe.ingredients).beer_subtype;
  const steps = getBrewDaySteps(type, typeof subtype === "string" ? subtype : null);
  const hasBoil = steps.some((step) => step.id === "boil");

  const hopAdditions: HopAddition[] = [];
  const whirlpoolAdditions: HopAddition[] = [];
  if (hasBoil && Array.isArray(recipe.hops)) {
    recipe.hops.forEach((hop, index) => {
      const entry = record(hop);
      const minutes = wholeMinutes(entry.time);
      const additionType = typeof entry.addition_type === "string" ? entry.addition_type : "boil";
      if (minutes === null || minutes > MAX_TIMER_MINUTES) return;
      const isWhirlpool = additionType === "whirlpool";
      if (!isWhirlpool && additionType !== "boil") return;
      const temperature = isWhirlpool && entry.temperature !== "" && entry.temperature != null
        ? Number(entry.temperature)
        : Number.NaN;
      (isWhirlpool ? whirlpoolAdditions : hopAdditions).push({
        id: `hop-${index}`,
        kind: isWhirlpool ? "whirlpool" : "hop",
        name: typeof entry.name === "string" && entry.name.trim() ? entry.name.trim() : "Hops",
        amount: typeof entry.amount === "string" || typeof entry.amount === "number" ? String(entry.amount) : "",
        minutes,
        ...(Number.isFinite(temperature) ? { temperatureC: temperature } : {}),
      });
    });
  }

  const additions: RecipeAddition[] = [];
  parseRecipeAdditives(recipe.additives).forEach((additive, index) => {
    const id = `additive-${index}`;
    if (hasBoil && additive.minutes !== null && additive.minutes <= MAX_TIMER_MINUTES) {
      hopAdditions.push({ id, kind: "additive", name: additive.name, amount: additive.amount, minutes: additive.minutes });
      return;
    }
    const name = additive.minutes !== null ? `${additive.name} (${additive.minutes} min)` : additive.name;
    additions.push({ id, name, amount: additive.amount, stage: additive.secondary ? "secondary" : "brew_day" });
  });
  hopAdditions.sort((a, b) => b.minutes - a.minutes);
  whirlpoolAdditions.sort((a, b) => b.minutes - a.minutes);

  const recipeBoil = wholeMinutes(recipe.boil_time);
  const longestHop = hopAdditions[0]?.minutes ?? 0;
  const boilMinutes = Math.min(
    MAX_TIMER_MINUTES,
    Math.max(recipeBoil && recipeBoil > 0 ? recipeBoil : DEFAULT_DURATIONS.boil, longestHop)
  );
  return {
    steps, hopAdditions, whirlpoolAdditions, additions, boilMinutes,
    mashMinutes: mashMinutes(recipe.brew_process) ?? DEFAULT_DURATIONS.mash,
  };
}

/** The additions made during a step, which its shared timer counts down to. */
export function stepAdditions(quest: BrewDayQuest, stepId: string | null): HopAddition[] {
  if (stepId === "boil") return quest.hopAdditions;
  return stepId === "whirlpool" ? quest.whirlpoolAdditions : [];
}

export function questItemIds(quest: BrewDayQuest): string[] {
  return [...quest.steps, ...quest.hopAdditions, ...quest.whirlpoolAdditions].map((item) => item.id);
}

/** Finished Brew Days keep their result when the optional whirlpool step was not done or did not exist yet. */
export function withoutSkippedWhirlpool(quest: BrewDayQuest): BrewDayQuest {
  return { ...quest, steps: quest.steps.filter((step) => step.id !== "whirlpool"), whirlpoolAdditions: [] };
}

export function defaultTimerMinutes(quest: BrewDayQuest, timerId: string): number | null {
  if (timerId === "boil" && quest.steps.some((step) => step.id === "boil")) return quest.boilMinutes;
  const step = quest.steps.find((item) => item.id === timerId);
  if (step?.id === "mash") return quest.mashMinutes;
  const longestStand = quest.whirlpoolAdditions[0]?.minutes;
  if (step?.id === "whirlpool" && longestStand) return longestStand;
  return step?.timerMinutes ?? null;
}

export function parseTimerStart(
  quest: BrewDayQuest,
  timerId: unknown,
  minutes: unknown
): { timerId: string; minutes: number } | null {
  if (typeof timerId !== "string") return null;
  if (timerId !== CUSTOM_TIMER_ID && defaultTimerMinutes(quest, timerId) === null) return null;
  if (
    typeof minutes !== "number" ||
    !Number.isInteger(minutes) ||
    minutes < 1 ||
    minutes > MAX_TIMER_MINUTES
  ) {
    return null;
  }
  return { timerId, minutes };
}

export function isParticipantOnline(lastSeenAt: string | null | undefined, now = Date.now()) {
  const seen = lastSeenAt ? Date.parse(lastSeenAt) : Number.NaN;
  return Number.isFinite(seen) && now - seen <= PRESENCE_WINDOW_MS;
}

export function hopAdditionsDue(
  hopAdditions: readonly HopAddition[],
  remainingMs: number
): { due: HopAddition[]; next: HopAddition | null } {
  const due = hopAdditions.filter((hop) => remainingMs <= hop.minutes * 60_000);
  const next = hopAdditions.find((hop) => remainingMs > hop.minutes * 60_000) ?? null;
  return { due, next };
}
