import { maltWeightInKilograms } from "@/lib/brewing/beerCalculators";

type Malt = { name?: unknown; amount?: unknown; unit?: unknown; ebc?: unknown; extract?: unknown };

/** How much sugar an ingredient gives, compared with the same weight of table sugar. */
type Extract = {
  percent: number;
  /** False when neither the brewer nor the name says it, so a typical value is used. */
  known: boolean;
  /** Sugar and malt extract dissolve completely, so nothing is lost in the mash. */
  mashed: boolean;
  /** How much of it the yeast eats, when that doesn't depend on the yeast. */
  fermentable: number | null;
};

/** Gravity points from 1 kg of sugar in 1 liter. */
const SUGAR_POINTS = 384;
export const DEFAULT_EFFICIENCY = 75;
export const DEFAULT_ATTENUATION = 75;

const GRAIN = { mashed: true, fermentable: null };
const EXTRACT = { mashed: false, fermentable: null };
const SUGAR = { mashed: false, fermentable: 1 };

/** The first match counts, so "Chocolate wheat" is a roasted malt and "Caramunich" a crystal malt. */
const KNOWN: [RegExp, number, Omit<Extract, "percent" | "known">][] = [
  [/\b(rice hulls?|oat hulls?|risskall|havreskall)\b/, 0, GRAIN],
  [/lactose|laktose|milk sugar|melkesukker/, 76, { mashed: false, fermentable: 0 }],
  [/\b(dme|spray ?malt)\b|dr(y|ied) (malt )?extract|tørr(et)? ?malt|tørket malt ?ekstrakt|extract.*\bdry\b/, 95, EXTRACT],
  [/\blme\b|malt.*(extract|ekstrakt)|(extract|ekstrakt).*malt|liquid extract/, 80, EXTRACT],
  [/honey ?malt|honning ?malt/, 75, GRAIN],
  [/(maple|lønne).*(syrup|sirup)/, 65, SUGAR],
  [/honey|honning/, 76, SUGAR],
  [/syrup|sirup|molasses|melasse/, 75, SUGAR],
  [/sugar|sukker|sucrose|sukrose|dextrose|dekstrose|glucose|glukose/, 100, SUGAR],
  [/acid|surmalt|syremalt|sauermalz/, 60, GRAIN],
  [/chocolate|sjokolade|\bblack\b|roast|røstet|ristet|carafa|patent|svart|\bsort\b|\bbrent|fargemalt/, 70, GRAIN],
  [/\bcara|crystal|krystall|karamell|melano|special b\b/, 75, GRAIN],
  [/(flaked|torrified|flak).*(corn|maize|rice|mais|ris)|(corn|maize|rice|mais|ris).*flak/, 87, GRAIN],
  [/\b(oats?|havre)|havre/, 72, GRAIN],
  [/flaked.*barley|bygg ?flak|byggryn/, 70, GRAIN],
  [/biscuit|victory|\bamber\b|\bbrown\b|aromatic|abbey|smoked|røyk|røkt|rauch|peated|brunmalt|ravmalt|kjeksmalt|aromamalt/, 77, GRAIN],
  [/pale|pils|maris|golden promise|lager|two[- ]row|2[- ]row|\bale\b|vienna|wiener|munich|münch|wheat|hvete|weizen|\brye\b|\brug|roggen|spelt|munke ?malt|\bbygg? ?malt|\blys malt|barke|basemalt|base malt|basismalt/, 80, GRAIN],
];

/** Words a misspelled one is compared with. Each of them is found in KNOWN. */
const WORDS = [
  "pale", "pilsner", "pilsen", "pils", "maris", "golden promise", "lager", "vienna", "wiener", "munich", "münchner", "münchen", "munkemalt",
  "wheat", "hvete", "weizen", "spelt", "roggen", "rugmalt", "byggmalt", "basismalt", "chocolate", "sjokolade", "black", "roasted", "røstet",
  "ristet", "carafa", "fargemalt", "crystal", "krystall", "caramel", "karamell", "caramunich", "carapils", "melanoidin", "oats", "havre",
  "havregryn", "byggflak", "byggryn", "biscuit", "victory", "amber", "brown", "brunmalt", "aromatic", "aromamalt", "smoked", "røykmalt", "rauch", "peated",
  "acidulated", "surmalt", "syremalt", "lactose", "laktose", "melkesukker", "dextrose", "dekstrose", "druesukker", "glucose", "sucrose",
  "sugar", "sukker", "honey", "honning", "syrup", "sirup", "molasses", "maltekstrakt", "malt extract", "tørrmalt", "spraymalt",
];
/** Correct words that look like one of the above. */
const OTHER_WORDS = new Set(["malt", "malts", "dark", "light", "extra", "special", "white", "dry", "dried", "liquid", "flaked", "barley", "extract", "ekstrakt", "corn", "maize", "rice", "mais", "hulls", "grain", "pearl"]);

/** Accents and double letters are what people most often leave out or add. */
export function foldSpelling(text: string) {
  return text.toLowerCase().replaceAll("ø", "o").replaceAll("æ", "a").normalize("NFD").replace(/[^a-z]/g, "").replace(/(.)\1+/g, "$1");
}

/** How many letters are wrong, missing, added or swapped with the next one. */
export function countMistakes(a: string, b: string) {
  const rows = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) rows[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      rows[i][j] = Math.min(rows[i - 1][j] + 1, rows[i][j - 1] + 1, rows[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) rows[i][j] = Math.min(rows[i][j], rows[i - 2][j - 2] + 1);
    }
  }
  return rows[a.length][b.length];
}

const FOLDED_WORDS = WORDS.map((word) => [word, foldSpelling(word)] as const);

function closestWord(word: string) {
  const folded = foldSpelling(word);
  let best: { word: string; count: number } | null = null;
  for (const [candidate, spelling] of FOLDED_WORDS) {
    const length = Math.min(folded.length, spelling.length);
    const allowed = length >= 7 ? 2 : length >= 4 ? 1 : 0;
    if (length < 3 || Math.abs(folded.length - spelling.length) > allowed) continue;
    // Another first letter is usually another word, such as "money" for "honey".
    if (folded[0] !== spelling[0] && length < 6) continue;
    const count = countMistakes(folded, spelling);
    if (count <= allowed && (!best || count < best.count)) best = { word: candidate, count };
  }
  return best?.word ?? null;
}

/** The name with misspelled malt types corrected, so "Choclate wheet" is found as "chocolate wheat". */
function correctSpelling(name: string) {
  return name.split(/[^\p{L}\d]+/u).map((word) => {
    if (word.length < 4 || /\d/.test(word) || OTHER_WORDS.has(word) || KNOWN.some(([pattern]) => pattern.test(word))) return word;
    const whole = closestWord(word);
    if (whole) return whole;
    // Norwegian writes it as one word, such as "sjokolademalt".
    const type = /^(.{3,}?)(ma+l+t|matl|mlat|mal)$/.exec(word)?.[1];
    const corrected = type && (KNOWN.some(([pattern]) => pattern.test(type)) ? type : closestWord(type));
    return corrected ? `${corrected} malt` : word;
  }).join(" ");
}

const corrections = new Map<string, string>();

function correctedName(name: string) {
  const saved = corrections.get(name);
  if (saved !== undefined) return saved;
  if (corrections.size > 500) corrections.clear();
  const corrected = correctSpelling(name);
  corrections.set(name, corrected);
  return corrected;
}

function numberOf(value: unknown) {
  if (typeof value !== "number" && typeof value !== "string") return null;
  const text = String(value).trim().replace(",", ".");
  const number = Number(text);
  return text && Number.isFinite(number) ? number : null;
}

/** The brewer's own number, then what is normal for a malt with this name, then what is normal for its color. */
export function maltExtract(malt: Malt): Extract {
  const typed = typeof malt.name === "string" ? malt.name.trim().toLowerCase().slice(0, 200) : "";
  const name = `${typed} | ${correctedName(typed)}`;
  const match = KNOWN.find(([pattern]) => pattern.test(name));
  const own = numberOf(malt.extract);
  const kind = match?.[2] ?? GRAIN;
  if (own !== null && own >= 0 && own <= 100) return { ...kind, percent: own, known: true };
  if (match) return { ...kind, percent: match[1], known: true };
  const ebc = numberOf(malt.ebc) ?? 0;
  return { ...kind, percent: ebc >= 400 ? 70 : ebc >= 50 ? 75 : 80, known: false };
}

/** Points in the whole batch, from the mash at 100% efficiency and from what is only dissolved. */
function gravityPoints(malts: unknown) {
  const total = { mashed: 0, dissolved: 0, fixedLeft: 0, fixed: 0, guessed: [] as string[] };
  for (const malt of Array.isArray(malts) ? malts as Malt[] : []) {
    if (!malt || typeof malt !== "object") continue;
    const kilograms = maltWeightInKilograms(malt as Parameters<typeof maltWeightInKilograms>[0]);
    if (!kilograms) continue;
    const extract = maltExtract(malt);
    const points = kilograms * (extract.percent / 100) * SUGAR_POINTS;
    if (extract.mashed) total.mashed += points;
    else total.dissolved += points;
    if (extract.fermentable !== null) {
      total.fixed += points;
      total.fixedLeft += points * (1 - extract.fermentable);
    }
    if (!extract.known && typeof malt.name === "string" && malt.name.trim()) total.guessed.push(malt.name.trim());
  }
  return total;
}

export type GravityEstimate = {
  og: number;
  /** How much of the gravity is left when the yeast is done, from 0 to 1. */
  left: number;
  /** Ingredients where a typical extract is used, because the name isn't known. */
  guessed: string[];
};

/** Original gravity of an all-grain beer, or null when the malts or the volume are missing. */
export function estimateGravity({ malts, volume, efficiency, attenuation }: {
  malts: unknown;
  volume: unknown;
  efficiency?: unknown;
  attenuation?: unknown;
}): GravityEstimate | null {
  const liters = numberOf(volume);
  if (!liters || liters <= 0) return null;
  const share = (value: unknown, normal: number) => {
    const percent = numberOf(value);
    return (percent !== null && percent > 0 && percent <= 100 ? percent : normal) / 100;
  };
  const points = gravityPoints(malts);
  const total = points.mashed * share(efficiency, DEFAULT_EFFICIENCY) + points.dissolved;
  const og = 1 + total / liters / 1000;
  // Above this the numbers are most likely typed wrong, such as grams as kilograms.
  if (total <= 0 || og > 1.25) return null;
  const left = ((total - points.fixed) * (1 - share(attenuation, DEFAULT_ATTENUATION)) + points.fixedLeft) / total;
  return { og, left, guessed: [...new Set(points.guessed)] };
}

export function estimateFinalGravity(og: number, left: number) {
  return 1 + (og - 1) * left;
}

export type EfficiencyBatch = {
  og: unknown;
  volume_l: unknown;
  malts: unknown;
  brew_process?: unknown;
  recipe_og?: unknown;
};

const sameGravity = (a: number, b: number) => Math.abs(a - b) < 0.0005;

/**
 * The efficiency a finished brew day had, or null when it can't be known. An OG that is the same
 * as the recipe's or the estimate was most likely never measured.
 */
export function measuredEfficiency(batch: EfficiencyBatch): number | null {
  const og = numberOf(batch.og);
  const liters = numberOf(batch.volume_l);
  if (!og || og <= 1 || !liters || liters <= 0) return null;
  const recipeOg = numberOf(batch.recipe_og);
  if (recipeOg !== null && sameGravity(recipeOg, og)) return null;
  const process = batch.brew_process as { efficiency?: unknown } | null | undefined;
  const estimate = estimateGravity({ malts: batch.malts, volume: liters, efficiency: process?.efficiency });
  if (!estimate || sameGravity(estimate.og, og)) return null;
  const points = gravityPoints(batch.malts);
  if (points.mashed <= 0) return null;
  const percent = (((og - 1) * 1000 * liters - points.dissolved) / points.mashed) * 100;
  return percent >= 35 && percent <= 100 ? percent : null;
}

const BATCHES_TO_AVERAGE = 5;
const BATCHES_NEEDED = 3;

/** The average of the latest brews, newest first, or null until there are enough of them. */
export function usualEfficiency(batches: EfficiencyBatch[]) {
  const measured = batches.map(measuredEfficiency).filter((percent): percent is number => percent !== null).slice(0, BATCHES_TO_AVERAGE);
  return measured.length < BATCHES_NEEDED
    ? null
    : { percent: Math.round(measured.reduce((sum, percent) => sum + percent, 0) / measured.length), batches: measured.length };
}
