export const MAX_TAPROOM_CONTAINERS = 40;
export const CONTAINER_KINDS = ["keg", "gas"] as const;
export const KEG_STATUSES = ["on_tap", "filled", "empty"] as const;
export const GAS_STATUSES = ["in_use", "spare", "empty"] as const;
export const GAS_TYPES = ["co2", "nitrogen", "beer_gas"] as const;
export const KEG_SIZE_PRESETS_L = [5, 9.5, 19, 30, 50] as const;
export const GAS_SIZE_PRESETS_KG = [2, 2.6, 6, 10] as const;
export const LOW_KEG_PERCENT = 15;
export const LOW_GAS_PERCENT = 20;

export type ContainerKind = (typeof CONTAINER_KINDS)[number];
export type KegStatus = (typeof KEG_STATUSES)[number];
export type GasStatus = (typeof GAS_STATUSES)[number];
export type GasType = (typeof GAS_TYPES)[number];

export type ContainerValues = {
  name: string;
  status: KegStatus | GasStatus;
  capacity: number;
  remaining: number;
  tare_weight_kg: number | null;
  gas_type: GasType | null;
  batch_id: string | null;
  beer_name: string | null;
  abv: number | null;
  tap_number: number | null;
  filled_at: string | null;
  tapped_at: string | null;
};

export const EDITABLE_CONTAINER_FIELDS = [
  "name",
  "status",
  "capacity",
  "remaining",
  "tare_weight_kg",
  "gas_type",
  "batch_id",
  "beer_name",
  "abv",
  "tap_number",
  "filled_at",
  "tapped_at",
] as const satisfies readonly (keyof ContainerValues)[];

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isContainerKind(value: unknown): value is ContainerKind {
  return (CONTAINER_KINDS as readonly unknown[]).includes(value);
}

function isMissing(value: unknown) {
  return value === undefined || value === null || value === "";
}

function toNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value.trim().replace(",", "."));
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function round(value: number, decimals: number) {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function optionalDate(value: unknown): string | null | undefined {
  if (isMissing(value)) return null;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
    ? value
    : undefined;
}

/** Validates a complete set of container fields. Updates merge the stored row with the changes first. */
export function validateContainer(
  kind: ContainerKind,
  input: Record<string, unknown>
): { value: ContainerValues } | { error: string } {
  const name = typeof input.name === "string" ? input.name.split(/\s+/).filter(Boolean).join(" ") : "";
  if (!name || name.length > 60) return { error: "Enter a name up to 60 characters" };

  const statuses: readonly string[] = kind === "keg" ? KEG_STATUSES : GAS_STATUSES;
  if (typeof input.status !== "string" || !statuses.includes(input.status)) {
    return { error: "Choose a valid status" };
  }

  const capacity = toNumber(input.capacity);
  if (capacity === null || round(capacity, 2) <= 0 || capacity > 100) {
    return {
      error: kind === "keg"
        ? "Keg size must be between 0.01 and 100 L"
        : "Cylinder size must be between 0.01 and 100 kg",
    };
  }
  const remaining = isMissing(input.remaining) ? 0 : toNumber(input.remaining);
  if (remaining === null || remaining < 0 || round(remaining, 2) > round(capacity, 2)) {
    return { error: "The amount left must be between zero and the full size" };
  }

  const tare = isMissing(input.tare_weight_kg) ? null : toNumber(input.tare_weight_kg);
  if (!isMissing(input.tare_weight_kg) && (tare === null || tare < 0 || tare > 100)) {
    return { error: "Empty weight must be between 0 and 100 kg" };
  }

  const filledAt = optionalDate(input.filled_at);
  if (filledAt === undefined) return { error: "Enter valid dates" };

  const shared = {
    name,
    status: input.status as KegStatus | GasStatus,
    capacity: round(capacity, 2),
    remaining: round(remaining, 2),
    tare_weight_kg: tare === null ? null : round(tare, 2),
    filled_at: filledAt,
  };

  if (kind === "gas") {
    if (!(GAS_TYPES as readonly unknown[]).includes(input.gas_type)) {
      return { error: "Choose a valid gas" };
    }
    return {
      value: {
        ...shared,
        gas_type: input.gas_type as GasType,
        batch_id: null,
        beer_name: null,
        abv: null,
        tap_number: null,
        tapped_at: null,
      },
    };
  }

  if (
    !isMissing(input.batch_id) &&
    (typeof input.batch_id !== "string" || !UUID_PATTERN.test(input.batch_id))
  ) {
    return { error: "Choose a valid batch" };
  }
  if (!isMissing(input.beer_name) && typeof input.beer_name !== "string") {
    return { error: "Beer names must be 120 characters or fewer" };
  }
  const beerName = typeof input.beer_name === "string" ? input.beer_name.trim() : "";
  if (beerName.length > 120) return { error: "Beer names must be 120 characters or fewer" };

  const abv = isMissing(input.abv) ? null : toNumber(input.abv);
  if (!isMissing(input.abv) && (abv === null || abv < 0 || abv > 100)) {
    return { error: "ABV must be a number between 0 and 100" };
  }
  const tapNumber = isMissing(input.tap_number) ? null : toNumber(input.tap_number);
  if (
    !isMissing(input.tap_number) &&
    (tapNumber === null || !Number.isInteger(tapNumber) || tapNumber < 1 || tapNumber > 99)
  ) {
    return { error: "Tap numbers must be whole numbers from 1 to 99" };
  }
  const tappedAt = optionalDate(input.tapped_at);
  if (tappedAt === undefined) return { error: "Enter valid dates" };

  return {
    value: {
      ...shared,
      gas_type: null,
      batch_id: isMissing(input.batch_id) ? null : (input.batch_id as string).toLowerCase(),
      beer_name: beerName || null,
      abv: abv === null ? null : round(abv, 1),
      tap_number: tapNumber,
      tapped_at: tappedAt,
    },
  };
}

export function fillPercent(remaining: number, capacity: number) {
  if (!(capacity > 0) || !Number.isFinite(remaining)) return 0;
  return Math.max(0, Math.min(100, Math.round((remaining / capacity) * 100)));
}

/** Finished beer is close enough to 1.01 kg per litre for a keg gauge. */
export const BEER_KG_PER_LITRE = 1.01;

/**
 * Turns a keg scale's gross weight into the remaining litres of beer or kilograms of gas. Returns
 * null when the container has no tare weight, since the scale alone cannot tell keg from contents.
 */
export function remainingFromScale(
  container: { kind: ContainerKind; capacity: number; tare_weight_kg: number | null },
  grossWeightKg: number
) {
  if (container.tare_weight_kg === null || !Number.isFinite(grossWeightKg)) return null;
  const net = grossWeightKg - container.tare_weight_kg;
  const amount = container.kind === "keg" ? net / BEER_KG_PER_LITRE : net;
  return Math.round(Math.max(0, Math.min(container.capacity, amount)) * 100) / 100;
}

/** The same from either a weight or the litres a flow meter says are left, which only makes sense for a keg. */
export function remainingFromLevel(
  container: { kind: ContainerKind; capacity: number; tare_weight_kg: number | null },
  level: { weightKg: number | null; remainingL: number | null }
) {
  if (level.remainingL === null) {
    return level.weightKg === null ? null : remainingFromScale(container, level.weightKg);
  }
  if (container.kind !== "keg") return null;
  return Math.round(Math.max(0, Math.min(container.capacity, level.remainingL)) * 100) / 100;
}

/** Only containers being drawn from can run low; filled kegs and spare cylinders cannot. */
export function isRunningLow(container: {
  kind: ContainerKind;
  status: string;
  remaining: number;
  capacity: number;
}) {
  const percent = fillPercent(container.remaining, container.capacity);
  if (container.kind === "keg") return container.status === "on_tap" && percent < LOW_KEG_PERCENT;
  return container.status === "in_use" && percent < LOW_GAS_PERCENT;
}
