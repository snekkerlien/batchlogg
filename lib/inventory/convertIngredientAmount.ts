export function convertIngredientAmount(
  amount: number,
  fromUnit: string,
  toUnit: string
): number | null {
  const normalizeUnit = (unit: string) =>
    unit.trim().toLocaleLowerCase().replace(/[.\s]/g, "");
  const from = normalizeUnit(fromUnit);
  const to = normalizeUnit(toUnit);
  const pieces = { family: "count", factor: 1 };
  const unitFactors: Record<string, { family: string; factor: number }> = {
    kg: { family: "mass", factor: 1000 },
    g: { family: "mass", factor: 1 },
    mg: { family: "mass", factor: 0.001 },
    lb: { family: "mass", factor: 453.59237 },
    lbs: { family: "mass", factor: 453.59237 },
    oz: { family: "mass", factor: 28.349523125 },
    l: { family: "volume", factor: 1000 },
    ml: { family: "volume", factor: 1 },
    gal: { family: "volume", factor: 3785.411784 },
    gallon: { family: "volume", factor: 3785.411784 },
    gallons: { family: "volume", factor: 3785.411784 },
    pcs: pieces, pc: pieces, piece: pieces, pieces: pieces, each: pieces, stk: pieces,
    // What yeast is often counted in, in English and Norwegian.
    pack: pieces, packs: pieces, packet: pieces, packets: pieces, package: pieces, packages: pieces, pkg: pieces,
    sachet: pieces, sachets: pieces, pk: pieces, pakke: pieces, pakker: pieces, pose: pieces, poser: pieces,
  };

  if (from === to) return amount;
  const fromFactor = unitFactors[from];
  const toFactor = unitFactors[to];
  if (!fromFactor || !toFactor || fromFactor.family !== toFactor.family) return null;
  return (amount * fromFactor.factor) / toFactor.factor;
}
