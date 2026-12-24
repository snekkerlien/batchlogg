// Marks temperatures entered by hand in batch_temperatures.device_name. RAPT names never start with "@".
export const MANUAL_TEMPERATURE_SOURCE = "@manual";

// The limits the database accepts.
const MIN_TEMPERATURE_C = -20;
const MAX_TEMPERATURE_C = 110;

export function isBrewingTemperature(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= MIN_TEMPERATURE_C &&
    value <= MAX_TEMPERATURE_C
  );
}
