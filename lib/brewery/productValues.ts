/** What a shop writes about a beer or a kit in its text. Empty when it doesn't say. */
export type ProductValues = { batchSizeLiters: string; abv: string; ebc: string; ibu: string };

const NUMBER = String.raw`(?<![\d.,/])(\d{1,4}(?:[.,]\d{1,2})?)(?:\s*(?:[-–—]|til|to)\s*(\d{1,4}(?:[.,]\d{1,2})?))?(?![\d/]|[.,]\d)`;
/** Words such as "ca." between a label and its number, but never another number or a new line of text. */
const AROUND = String.raw`[\s:=~≈(*?–-]*(?:(?:ca|cirka|circa|rundt|omtrent|omkring|about|approx|approximately|typisk|typically|usually|hele|around|på|of|er|is|value|verdi)\b[\s.:~(]*)*`;
const LITERS = String.raw`\s*-?\s*(?:l|ltr|lit(?:er|re)s?)(?![\p{L}\d]|\s*/)`;
const GALLONS = String.raw`\s*-?\s*(?:us\s*)?(?:gal|gallons?)(?!\p{L})`;
const DRINK = String.raw`(?:øl|beer|cider|sider|vin|wine|mjød|mead|ipa|neipa|pils|lager|ale|stout|drikk)`;

type Reading = { low: number; high: number };

function read(text: string, pattern: string, [lowest, highest]: [number, number], times = 1): Reading | null {
  for (const match of text.matchAll(new RegExp(pattern, "giu"))) {
    const [low, high] = [match[1], match[2] ?? match[1]].map((part) => Number(part.replace(",", ".")) * times);
    if (low <= high && low >= lowest && high <= highest) return { low, high };
  }
  return null;
}

function first(readings: (() => Reading | null)[]) {
  for (const reading of readings) {
    const found = reading();
    if (found) return found;
  }
  return null;
}

/** "IBU 12–18" is saved as 15, since the catalogue has room for one number. */
const middle = (found: Reading | null, decimals: number) => (found ? String(Number(((found.low + found.high) / 2).toFixed(decimals))) : "");

function unitValue(text: string, unit: string, limits: [number, number]) {
  const other = String.raw`(?!\s*(?:ibu|ebc|srm|%))`;
  return first([
    () => read(text, String.raw`(?<!\p{L})${unit}(?!\p{L})${AROUND}${NUMBER}${other}`, limits),
    () => read(text, String.raw`${NUMBER}\s*\(?${unit}(?!\p{L})`, limits),
    () => read(text, String.raw`(?<!\p{L})${unit}(?!\p{L})${AROUND}${NUMBER}`, limits),
  ]);
}

/** Some kits can be brewed in several sizes, and have a line with the values of each. The standard size is used, or the middle one. */
function standardSize(text: string) {
  const sizes = text.split("\n").flatMap((line) => {
    const match = new RegExp(`${NUMBER}${LITERS}.*(?<!\\p{L})abv(?!\\p{L}).*`, "iu").exec(line);
    return match ? [{ liters: match[1], line: match[0] }] : [];
  });
  if (sizes.length < 2) return null;
  const standard = new RegExp(`${NUMBER}${LITERS}\\s+(?:er\\s+|is\\s+)?(?:the\\s+)?standard`, "iu").exec(text)?.[1];
  return sizes.find((size) => size.liters === standard) ?? sizes[Math.floor(sizes.length / 2)];
}

export function readProductValues(name: string, description: string): ProductValues {
  const whole = `${name}\n${description}`.normalize("NFC").replace(/[\u00a0\u202f]/g, " ");
  const size = standardSize(whole);
  const text = size?.line ?? whole;
  const strength: [number, number] = [0, 70];
  const alcohol = String.raw`(?:(?<!\p{L})abv|alkohol(?:prosent|innhold|styrken?|nivå|volum|prosenten)?|alcohol|(?<!\p{L})alc\.?|(?<!\p{L})styrken?)(?!\p{L})`;
  const abv = first([
    () => read(text, String.raw`${alcohol}(?:[ ]*(?:by volume|content|abv|vol\.?|\(abv\)))*${AROUND}${NUMBER}\s*%`, strength),
    () => read(text, String.raw`(?<!\+\s?)${NUMBER}\s*%\s*(?:abv|alkohol|alcohol|alc|vol)(?!um)`, strength),
    () => read(text, String.raw`(?<!\p{L})abv${AROUND}${NUMBER}`, strength),
    // "En hazy IPA på ca. 6 %": a strength without a label comes right after the drink.
    () => read(text, String.raw`(?<!\p{L})\p{L}*(?:${DRINK}|lit(?:er|re)s?)(?:\s+(?:med|havner|typisk|blir))*\s+(?:på|er på|of|at)\s+(?:(?:ca|rundt|about|around)\b\.?\s*)?${NUMBER}\s*%(?!\s*\p{L}*(?:malt|hvete|juice))`, [2, 20]),
  ]);
  const ebc = unitValue(text, "ebc", [0, 1000]);
  const srm = ebc ? null : unitValue(text, "srm", [0, 500]);
  const batch: [number, number] = [3, 1000];
  const volume = String.raw`(?:batch(?: ?(?:size|størrelse|volume?))?|mengde|(?:slutt|gjærings|ferdig |øl)?volum(?:et)?|final volume|volume|yields?|makes|gir)`;
  const liters = first([
    () => (size ? read(size.liters, NUMBER, batch) : null),
    // Fresh wort is often topped up with water, and the kit is as big as it gets then.
    () => read(text, String.raw`(?:topp(?:er|es)?|fyll(?:er|es)?|spe(?:s|d)?|top|fill)(?:\s+(?:den|det|it))?\s+(?:opp|up)[^\n.\d]{0,40}?(?:til|to)\s+(?:(?:ca|totalt)\b\.?\s*)?${NUMBER}${LITERS}`, batch),
    () => read(name, NUMBER + LITERS, batch),
    () => read(name, NUMBER + GALLONS, batch, 3.785),
    () => read(text, String.raw`${NUMBER}${LITERS}\s+(?:med\s+)?(?:ferdig(?:e)?\s+|finished\s+)?(?:of\s+)?\p{L}*${DRINK}(?!\p{L})`, batch),
    () => read(text, String.raw`(?<!\p{L})${volume}(?!\p{L})(?!\s+på fat)${AROUND}${NUMBER}${LITERS}`, batch),
    () => read(text, String.raw`(?<!\p{L})(?:til|for|lage|brygge|brew|make)\s+(?:(?:ca|rundt|about|omtrent)\b\.?\s*)?${NUMBER}${LITERS}`, batch),
    () => read(text, String.raw`${NUMBER}${LITERS}\s+standard`, batch),
    // The whole answer to "Hvor mye øl blir det?".
    () => read(text, String.raw`(?<=\n\W*)(?:ca\.?\s*)?${NUMBER}${LITERS}\.?(?=\n|$)`, batch),
    () => read(text, String.raw`(?<!\p{L})(?:gir|yields?|makes?|for|volume|batch size)${AROUND}${NUMBER}${GALLONS}`, batch, 3.785),
  ]);
  return {
    batchSizeLiters: liters ? String(Number(liters.high.toFixed(1))) : "",
    abv: middle(abv, 2),
    ebc: ebc ? middle(ebc, 1) : middle(srm && { low: srm.low * 1.97, high: srm.high * 1.97 }, 0),
    ibu: middle(unitValue(text, "ibu", [0, 1000]), 1),
  };
}
