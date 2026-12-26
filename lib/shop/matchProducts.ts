import type { MaltPacking, ShopProduct, ShopVariant } from "./catalogue";

export type WantedItem = {
  id: string;
  name: string;
  /** 0 when the list doesn't say how much. */
  amount: number;
  unit: string;
  category: string | null;
  ebc: number | null;
};

export type ShopOption = {
  key: string;
  title: string;
  url: string;
  quantity: number;
  /** What each piece holds, such as "100 g". */
  pack: string;
  /** The amount could not be compared with the pack, so it needs a look. */
  checkAmount: boolean;
  variants: Partial<Record<MaltPacking | "only", { id: string; price: number }>>;
};

export type ShopMatch = {
  id: string;
  /** Sure enough to be put in the cart without being asked. */
  sure: boolean;
  options: ShopOption[];
  /** What would have been the first choice if the shop had not sold out of it. */
  soldOut: { title: string; url: string } | null;
};

export type ShopSearch = {
  results: { option: ShopOption; available: boolean }[];
  /** There were more than are shown. */
  more: boolean;
};

const MAX_OPTIONS = 6;
const MAX_RESULTS = 40;
const POSSIBLE = 0.55;
const SURE = 0.8;
const MAX_QUANTITY = 999;

// The list is often in English and the shop in Norwegian, so both are written the same way.
const SAME_WORDS: [RegExp, string][] = [
  [/\beast kent goldings?\b|\bekg\b/g, "eastkentgolding"],
  [/\bflak(ed|et) (oats?|havre)\b|\bhavregryn\b|\b(rolled|quick) oats\b/g, "flaket havre"],
  [/\bflak(ed|et) (barley|bygg)\b|\bbygggryn\b/g, "flaket bygg"],
  [/\bflak(ed|et) (wheat|hvete)\b|\bhvetegryn\b/g, "flaket hvete"],
  [/\bflak(ed|et) (rye|rug)\b|\bruggryn\b/g, "flaket rug"],
  [/\bflak(ed|et) (corn|maize|mais)\b/g, "flaket mais"],
  [/\bflak(ed|et) (rice|ris)\b/g, "flaket ris"],
  [/\brice hulls?\b|\brisskall\b/g, "risskall"],
  [/\b(dry|dried) malt extract\b|\bdme\b|\bspray malt\b/g, "spraymalt"],
  [/\b(liquid malt extract|lme|flytende maltekstrakt)\b/g, "maltekstrakt"],
  [/\bhvetespraymalt\b/g, "hvete spraymalt"],
  [/\bhvetemalt\b|\bwheat malt\b|\b(pale|light) wheat\b/g, "hvete malt"],
  [/\brugmalt\b|\brye malt\b/g, "rug malt"],
  [/\bhavremalt\b|\boat malt\b|\bmalted oats\b/g, "havre malt"],
  [/\bpils(ner|ener|en)?malt\b/g, "pilsner malt"],
  [/\bpils(en|ener|enr)?\b/g, "pilsner"],
  [/\b(?!cara|spray|hvetespray)([a-z]{4,})malt\b/g, "$1 malt"],
  [/\b(auto ?)?siphons?\b|\bautohevert\b/g, "hevert"],
  [/\b(corn sugar|dextrose|glucose|priming sugar|druesukker|dekstrose)\b/g, "druesukker"],
  [/\bcand[iy] sugar\b|\bkandissukker\b|\bkandis\b/g, "kandis"],
  [/\bmaltodextrine?\b/g, "maltodextrin"],
  [/\blactose\b|\bmilk sugar\b|\bmelkesukker\b/g, "laktose"],
  [/\bcalcium chloride\b|\bcacl2?\b|\bkalsiumklorid\b/g, "kalsiumklorid"],
  [/\bcalcium sul(f|ph)ate\b|\bgypsum\b|\bgips\b|\bcaso4\b/g, "kalsiumsulfat"],
  [/\bcalcium carbonate\b|\bchalk\b|\bkritt\b|\bcaco3\b/g, "kalsiumkarbonat"],
  [/\bmagnesium sul(f|ph)ate\b|\bepsom( salts?)?\b|\bepsomsalt\b|\bmgso4\b/g, "magnesiumsulfat"],
  [/\bsodium bicarbonate\b|\bbaking soda\b/g, "natriumbikarbonat"],
  [/\bsodium metabisul(f|ph)ite\b/g, "natriummetabisulfitt"],
  [/\bpotassium metabisul(f|ph)ite\b|\bkaliumdisulfitt\b/g, "kaliummetabisulfitt"],
  [/\bpotassium sorbate\b/g, "kaliumsorbat"],
  [/\blactic acid\b/g, "melkesyre"],
  [/\bcitric acid\b/g, "sitronsyre"],
  [/\bmalic acid\b/g, "eplesyre"],
  [/\btartaric acid\b/g, "vinsyre"],
  [/\bascorbic acid\b/g, "askorbinsyre"],
  [/\bphosphoric acid\b/g, "fosforsyre"],
  [/\bpect(ic|inase|olase|ic enzyme)\b( enzyme?)?|\bpektolase\b( enzym)?/g, "pektolase"],
  [/\byeast nutrients?\b|\bgjaernaering(ssalt)?\b/g, "gjaernaering"],
  [/\b(finings?|klaringsmiddel)\b/g, "klaring"],
  // The same clarifier under two names.
  [/\bwhirl?floc\b/g, "protafloc"],
  [/\bcoriander( seeds?)?\b|\bkorianderfro\b/g, "koriander"],
  [/\bsweet orange peel\b|\bsott appelsinskall\b/g, "sott appelsinskall"],
  [/\bbitter orange peel\b|\bcura[cs]ao\b/g, "bitter appelsinskall"],
  [/\borange peel\b/g, "appelsinskall"],
  [/\bchamomile\b|\bkamilleblomst\b/g, "kamille"],
  [/\bgrains of paradise\b/g, "paradisfro"],
  [/\b(juniper( berries)?|einebaer)\b/g, "einebaer"],
  [/\b(cloves?|nellikspiker)\b/g, "nellik"],
  [/\b(star anise)\b/g, "stjerneanis"],
  [/\bcinnamon\b/g, "kanel"],
  [/\bginger\b/g, "ingefaer"],
  [/\bcardamom\b/g, "kardemomme"],
  [/\blicorice( root)?\b|\bliquorice( root)?\b|\blakrisrot\b/g, "lakris"],
  [/\b(oak chips?|eikechips)\b/g, "eikechips"],
  [/\bhoney\b/g, "honning"],
  [/\b(crown caps?|bottle caps?|flaskekapsler)\b/g, "kapsler"],
  [/\bextra (light|lys)\b|\bekstra lys\b/g, "ekstralys"],
  [/\bextra dark\b|\bekstra mork\b/g, "ekstramork"],
];
// Only the same in these kinds of products: Crystal Light is the name of a malt.
const EXTRACT_WORDS: [RegExp, string][] = [
  [/\blight\b/g, "lys"],
  [/\bdark\b/g, "mork"],
  [/\bwheat\b/g, "hvete"],
];

// Makers. The shop may have the same ingredient from another one, so these count for little.
const MAKERS = new Set(
  ("crisp weyermann simpsons muntons bestmalz best viking castle malting chateau thomas fawcett warminster maltings " +
    "briess avangard ireks dingemans bairds stangeland molle brewferm fermentis lallemand lalbrew mangrove jacks jack " +
    "white labs whitelabs imperial wyeast aeb brewing lalvin gervin still spirits five star handcraft supplies coopers " +
    "sudzucker edelmans organic").split(" ")
);
// Words that say nothing about which product it is.
const FILLER = new Set(
  ("malt humlepellets pellets hops hop humle torrgjaer torrgjaerol gjaer gjar yeast dry torr ale lager olgjaer til for og med the of and i av " +
    "ca stk pk pose hel hele knust knuste hakket hakkede whole crushed us uk de nz au cz fr be si no tabletter tabletts tablets tablet pulver powder " +
    "purepitch ebc type typ prod malted torket dried naeringsmiddelkvalitet bryggesukker brewing sugar lyst").split(" ")
);

const TYPES: Record<string, string[]> = {
  malts: ["Basemalt", "Spesialmalt", "Andre korn"],
  hops: ["Humle", "Pellets"],
  yeast: ["Tørrgjær", "Ølgjær", "Fersk gjær", "Vingjær", "Cidergjær", "Gjær", "Turbogjær"],
  fermentables: ["Sukker", "Bryggesukker", "Spraymalt", "Maltekstrakt", "Andre korn", "Vinråstoff", "Enhancer"],
  additives: ["Næring & Klaring", "Gjærnæring", "Vinkjemikalier", "Vannjustering", "Andre tilsetninger", "Tilsetninger", "vintilsetning", "Sukker"],
  flavorings: ["Krydder", "Kryddo", "Andre tilsetninger", "Smakstilsetninger", "Vinråstoff"],
  fruit: ["Vinråstoff", "Krydder", "Smakstilsetninger"],
  water: ["Vannjustering", "Vinkjemikalier", "pH"],
  chemicals: ["Kjemikalier", "Vinkjemikalier", "Vannjustering", "rengjøring", "Næring & Klaring"],
  packaging: ["Flasker", "Flasker, Korker & Påsettere", "Kapsler", "Propper og hetter", "Flaskevoks", "Mini Keg"],
};
const INGREDIENT_TYPES = new Set(Object.values(TYPES).flat());
// Kits and other shops' goods share names with ingredients, such as a Citra beer kit.
const NEVER = new Set([
  "Allgrain", "Ekstrakt", "Fresh Wort", "Ølsett", "Cidersett", "Hard Seltzer", "Whisky", "Rom", "Vodka", "Gin", "Likører", "Cognac",
  "Akevitt", "Fill-up", "Snusaroma", "Porsjonssnus", "Griller", "Grillutstyr", "Brensel", "Bøker", "Gavekort", "gave", "Candy Shot",
  "Ysting", "Barmix", "Startpakker", "Reservedeler",
]);

function plain(text: string) {
  return text
    .toLowerCase()
    .replace(/æ/g, "ae").replace(/ø/g, "o").replace(/å/g, "a").replace(/ß/g, "ss")
    .normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[’'`´®™]/g, "");
}

// Sizes, strengths, colors and dates tell packs apart, not products.
const NUMBERS =
  /\([^)]*(prod|best)[^)]*\)|\bbest for:?\s*[\d.]+|[≤<>~]?\s*\d+([.,]\d+)?(\s*[-–]\s*\d+([.,]\d+)?)?\s*(%|(kg|g|gram|mg|ml|cl|l|liter|stk|pk|ebc|srm|lovibond|mm|oz|lbs?|gallon|x)\b)|\b20[2-3]\d\b/g;

function words(text: string, isExtract = false): string[] {
  let value = plain(text).replace(NUMBERS, " ");
  // Yeast codes are written in many ways: US-05, S 04, W-34/70, WLP 001.
  value = value
    .replace(/\bw[\s-]*34\s*\/\s*70\b/g, "w3470")
    .replace(/\b([a-z]{1,4})[\s-]*(\d{1,4})\b/g, (all, letters: string, digits: string) =>
      /^(type|typ|ii?|no|for|and|og)$/.test(letters) ? all : `${letters}${digits}`)
    .replace(/[^a-z0-9]+/g, " ");
  for (const [pattern, word] of SAME_WORDS) value = value.replace(pattern, word);
  if (isExtract || value.includes("spraymalt") || value.includes("maltekstrakt")) {
    for (const [pattern, word] of EXTRACT_WORDS) value = value.replace(pattern, word);
  }
  value = value.replace(/\biii\b/g, "3").replace(/\bii\b/g, "2").replace(/\bcara\s+(?=[a-z])/g, "cara");
  return [...new Set(value.split(" ").filter(Boolean))];
}

/** A code or a number, such as WLP001 or the 2 in Carafa Type 2, which has to be the same. */
const isCode = (word: string) => /\d/.test(word);

function distance(a: string, b: string, limit: number) {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    row = next;
  }
  return row[b.length];
}

function sameWord(a: string, b: string) {
  if (a === b) return true;
  if (isCode(a) || isCode(b)) return false;
  const shortest = Math.min(a.length, b.length);
  if (shortest < 5) return false;
  if ((a.startsWith(b) || b.startsWith(a)) && Math.abs(a.length - b.length) <= 2) return true;
  const limit = shortest >= 8 ? 2 : 1;
  return a[0] === b[0] && distance(a, b, limit) <= limit;
}

type IndexedProduct = { product: ShopProduct; words: string[]; ebc: [number, number] | null };

function colorRange(title: string): [number, number] | null {
  const found = /(\d+(?:[.,]\d+)?)(?:\s*[-–]\s*(\d+(?:[.,]\d+)?))?\s*EBC/i.exec(title);
  if (!found) return null;
  const low = Number(found[1].replace(",", "."));
  return [low, found[2] ? Number(found[2].replace(",", ".")) : low];
}

function weightOf(word: string) {
  if (FILLER.has(word)) return 0.1;
  if (MAKERS.has(word)) return 0.2;
  return isCode(word) ? 2 : 1;
}

/** From 0 to 1. All of the wanted words should be there, and preferably little else. */
function similarity(wanted: string[], offered: string[]) {
  const sum = (list: string[]) => list.reduce((total, word) => total + weightOf(word), 0);
  const found = wanted.filter((word) => offered.some((other) => sameWord(word, other)));
  if (wanted.some((word) => isCode(word) && !found.includes(word))) return 0;
  // Something has to match other than a maker or a filler word, unless that is all there is.
  const matters = wanted.filter((word) => weightOf(word) >= 1);
  if (matters.length && !matters.some((word) => found.includes(word))) return 0;
  const used = offered.filter((word) => wanted.some((other) => sameWord(word, other)));
  return 0.8 * (sum(found) / sum(wanted)) + 0.2 * (sum(used) / sum(offered));
}

const MONTHS = ["jan", "feb", "mar", "apr", "ma[iy]", "jun", "jul", "aug", "sep", "o[kc]t", "nov", "de[sc]"];

/** Whether the shop says that it was best before a day that has passed. */
export function isPastBestBefore(text: string, today = new Date()) {
  const value = plain(text);
  const found = /best for\D*(\d{1,2})[.\s]*([a-z]+|\d{1,2})[.\s]*(\d{4}|\d{2})/.exec(value) ??
    /^(\d{1,2})[.\s]*([a-z]{3,})[.\s]*(\d{4})/.exec(value);
  if (!found) return false;
  const month = /\d/.test(found[2]) ? Number(found[2]) - 1 : MONTHS.findIndex((name) => new RegExp(`^${name}`).test(found[2]));
  if (month < 0) return false;
  const year = Number(found[3]) + (found[3].length === 2 ? 2000 : 0);
  return Date.UTC(year, month, Number(found[1]) + 1) <= today.getTime();
}

/** The year hops were harvested. Old hops are cheaper, but have lost aroma. */
const harvestYear = (title: string) => Number(/.*\b(20[2-3]\d)\b/.exec(title)?.[1] ?? 0);

type Size = { kind: "g" | "ml" | "count"; amount: number };
const UNITS: Record<string, Size> = {
  mg: { kind: "g", amount: 0.001 }, g: { kind: "g", amount: 1 }, gram: { kind: "g", amount: 1 }, kg: { kind: "g", amount: 1000 },
  oz: { kind: "g", amount: 28.35 }, lb: { kind: "g", amount: 453.6 }, lbs: { kind: "g", amount: 453.6 },
  ml: { kind: "ml", amount: 1 }, cl: { kind: "ml", amount: 10 }, dl: { kind: "ml", amount: 100 },
  l: { kind: "ml", amount: 1000 }, liter: { kind: "ml", amount: 1000 }, litre: { kind: "ml", amount: 1000 },
  stk: { kind: "count", amount: 1 }, pcs: { kind: "count", amount: 1 }, tablets: { kind: "count", amount: 1 }, tabletter: { kind: "count", amount: 1 },
};

function sizeIn(text: string): (Size & { text: string }) | null {
  const found = /(?:^|[^\d.,])(\d{1,3}(?:[  ]\d{3})+|\d+(?:[.,]\d+)?)\s*(kg|gram|g|mg|ml|cl|dl|liter|l|stk|tabletter)\b/i.exec(text);
  if (!found) return null;
  const unit = UNITS[found[2].toLowerCase()];
  const amount = Number(found[1].replace(/[  ]/g, "").replace(",", ".")) * unit.amount;
  return amount > 0 ? { kind: unit.kind, amount, text: `${found[1]} ${found[2]}` } : null;
}

function howMany(item: WantedItem, size: Size | null): { quantity: number; checkAmount: boolean } {
  if (!(item.amount > 0)) return { quantity: 1, checkAmount: false };
  const unit = UNITS[plain(item.unit).replace(/\.$/, "").trim()];
  if (size && unit && unit.kind === size.kind) {
    // A yeast pack of 11 g is as good as one of 11.5 g.
    const slack = item.category === "yeast" ? 0.15 : 0.01;
    return { quantity: Math.min(MAX_QUANTITY, Math.max(1, Math.ceil((item.amount * unit.amount) / size.amount - slack))), checkAmount: false };
  }
  // Without a weight or volume it is a number of packs.
  if (!unit || unit.kind === "count") {
    if (Number.isInteger(item.amount) && item.amount <= 20) return { quantity: item.amount, checkAmount: false };
  }
  return { quantity: 1, checkAmount: true };
}

function packingOf(variant: ShopVariant): MaltPacking | null {
  const isSeparate = /separat/i.test(variant.title);
  if (/^knust/i.test(variant.title)) return isSeparate ? "crushedSeparate" : "crushed";
  if (/^hel\b/i.test(variant.title)) return isSeparate ? "wholeSeparate" : "whole";
  return null;
}

/** What can be bought: one option for each size, where the packing of malt is chosen later. */
function optionsFor(item: WantedItem, product: ShopProduct, isAvailable: boolean): ShopOption[] {
  const { url } = product;
  const available = product.variants.filter((variant) => variant.available === isAvailable);
  const option = (key: string, title: string, sizeText: string, variants: ShopOption["variants"]): ShopOption => {
    const size = sizeIn(sizeText);
    return { key, title, url, pack: size?.text ?? "", ...howMany(item, size), variants };
  };
  if (available.some(packingOf)) {
    const variants: ShopOption["variants"] = {};
    for (const variant of available) {
      const packing = packingOf(variant);
      if (packing) variants[packing] = { id: variant.id, price: variant.price };
    }
    // Sacks are only whole or crushed.
    if (!available.some((variant) => /separat|blandet/i.test(variant.title))) {
      if (variants.whole) variants.wholeSeparate = variants.whole;
      if (variants.crushed) variants.crushedSeparate = variants.crushed;
    }
    return [option(product.url, product.title, product.title, variants)];
  }
  return available.map((variant) => {
    const isOnly = variant.title === "Default Title";
    return option(
      variant.id,
      isOnly ? product.title : `${product.title} – ${variant.title}`,
      !isOnly && sizeIn(variant.title) ? variant.title : product.title,
      { only: { id: variant.id, price: variant.price } }
    );
  });
}

const cheapest = (option: ShopOption) =>
  Math.min(...Object.values(option.variants).map((variant) => variant.price)) * option.quantity;

/** Finds the shop's products for each item on a shopping list. */
export function matchProducts(items: WantedItem[], products: ShopProduct[]): ShopMatch[] {
  const index: IndexedProduct[] = products
    .filter((product) => !NEVER.has(product.type))
    .map((product) => ({ product, words: words(product.title), ebc: colorRange(product.title) }));

  return items.map((item) => {
    let wanted = words(item.name);
    // The number in a name such as Crystal 150 is a color, but not always in EBC.
    const colorInName = item.category === "malts" ? wanted.find((word) => /^\d{2,4}$/.test(word)) : undefined;
    if (colorInName) wanted = wanted.filter((word) => word !== colorInName);
    const color = item.ebc ?? (colorInName ? Number(colorInName) : null);
    if (!wanted.length) return { id: item.id, sure: false, options: [], soldOut: null };
    const types = item.category ? TYPES[item.category] : undefined;
    const score = ({ product, words: offered, ebc }: IndexedProduct) => {
      let value = similarity(wanted, offered);
      if (!value) return 0;
      if (color && ebc && item.category === "malts") {
        const difference = Math.max(ebc[0] - color, color - ebc[1], 0) / Math.max(color, 10);
        value -= Math.min(difference, 1) * 0.15;
      }
      return value;
    };
    const found = index
      .map((entry) => ({ product: entry.product, name: entry.words.join(" "), score: score(entry) }))
      .filter((entry) => entry.score >= POSSIBLE)
      .sort((a, b) => b.score - a.score);
    // Other kinds of products are only shown when nothing of the right kind fits.
    const isRightKind = ({ product }: { product: ShopProduct }) =>
      // Some products have no type in the shop.
      !product.type || (types ? types.includes(product.type) : INGREDIENT_TYPES.has(product.type));
    const hasRightKind = found.some(isRightKind);
    const ranked = hasRightKind ? found.filter(isRightKind) : found;
    const everything = ranked
      .flatMap(({ product, name, score: value }) =>
        [true, false].flatMap((isAvailable) =>
          optionsFor(item, product, isAvailable).map((option) => ({ option, name, score: value, isAvailable }))))
      .map((entry) => ({ ...entry, expired: isPastBestBefore(entry.option.title.split(" – ").pop() ?? "") || isPastBestBefore(entry.option.title) }))
      // Of equally good matches, the freshest and then the one that costs least for the amount.
      .sort((a, b) =>
        Number(a.expired) - Number(b.expired) ||
        Math.round((b.score - a.score) * 20) ||
        Number(a.option.checkAmount) - Number(b.option.checkAmount) ||
        (item.category === "hops" ? harvestYear(b.option.title) - harvestYear(a.option.title) : 0) ||
        cheapest(a.option) - cheapest(b.option));
    const options = everything.filter((entry) => entry.isAvailable).slice(0, MAX_OPTIONS);
    const best = options[0];
    const first = everything[0];
    // Something else is offered than what would have been chosen: a poorer match, another size or older hops.
    // Bottle caps in another color are as good.
    const isSwapped = Boolean(best) && !first.isAvailable && (
      first.score - best.score > 0.02 ||
      (first.name === best.name && (first.option.pack !== best.option.pack || harvestYear(first.option.title) !== harvestYear(best.option.title)))
    );
    const sure = Boolean(best) && best.score >= SURE && hasRightKind && !best.expired && !isSwapped &&
      !best.option.checkAmount && !(colorInName && item.ebc === null);
    return {
      id: item.id,
      sure,
      options: options.map(({ option }) => option),
      soldOut: first && (!best || isSwapped) ? { title: first.option.title, url: first.option.url } : null,
    };
  });
}

/** Searches everything in the shop, also equipment and kits, with quantities that fit the item on the list. */
export function searchProducts(item: WantedItem, query: string, products: ShopProduct[]): ShopSearch {
  const typed = plain(query).split(/[^a-z0-9]+/).filter(Boolean);
  const wanted = words(query);
  if (!typed.length) return { results: [], more: false };
  const types = item.category ? TYPES[item.category] : undefined;
  const results = products
    .map((product) => {
      const text = plain(`${product.title} ${product.type}`);
      const found = typed.filter((word) => text.includes(word));
      const alike = wanted.length ? similarity(wanted, words(product.title)) : 0;
      // Everything that was typed is there, also when the last word is only half written.
      if (found.length === typed.length) {
        // The same kind as the item first, then other ingredients, then equipment and kits.
        const kind = types?.includes(product.type) ? 3 : INGREDIENT_TYPES.has(product.type) ? 2 : 1;
        return { product, score: kind + alike };
      }
      // Otherwise something that matters has to be the same.
      const matters = found.some((word) => word.length >= 4 && weightOf(word) >= 1 && ` ${text.replace(/[^a-z0-9]+/g, " ")}`.includes(` ${word}`));
      return { product, score: Math.max(alike, matters ? (0.5 * found.length) / typed.length : 0) };
    })
    .filter(({ score }) => score > 0.2)
    .flatMap(({ product, score }) => [true, false].flatMap((available) =>
      optionsFor(item, product, available).map((option) => ({ option, available, score }))))
    // Malt is one product, even when some ways of packing it are sold out.
    .filter((entry, _, all) => entry.available || !all.some((other) => other.available && other.option.key === entry.option.key))
    .sort((a, b) =>
      Number(b.available) - Number(a.available) || Math.round((b.score - a.score) * 10) ||
      // Then what costs least for the amount, so a sack isn't first when a little is needed.
      cheapest(a.option) - cheapest(b.option) || a.option.title.localeCompare(b.option.title, "nb"));
  return {
    results: results.slice(0, MAX_RESULTS).map(({ option, available }) => ({ option, available })),
    more: results.length > MAX_RESULTS,
  };
}
