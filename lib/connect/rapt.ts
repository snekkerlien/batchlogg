export type RaptControllerSnapshot = {
  id: string;
  name: string;
  serialNumber: string | null;
  connectionState: string | null;
  temperature: number | null;
  targetTemperature: number | null;
  tempUnit: string | null;
  lastActivityTime: string | null;
};

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_CONTROLLERS_PER_UPLOAD = 50;

function optionalText(
  value: unknown,
  maxLength: number
): { value: string | null } | { error: string } {
  if (value === undefined || value === null) return { value: null };
  if (typeof value !== "string" || value.length > maxLength) {
    return { error: "Invalid controller data" };
  }
  const trimmed = value.trim();
  return { value: trimmed || null };
}

function optionalNumber(value: unknown): { value: number | null } | { error: string } {
  if (value === undefined || value === null) return { value: null };
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return { error: "Invalid controller data" };
  }
  return { value };
}

export function parseRaptControllerSnapshot(
  value: unknown
): { controller: RaptControllerSnapshot } | { error: string } {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { error: "Invalid controller data" };
  }
  const record = value as Record<string, unknown>;
  const id = typeof record.id === "string" ? record.id.trim() : "";
  const name = typeof record.name === "string" ? record.name.trim() : "";
  if (!UUID_PATTERN.test(id) || !name || name.length > 120) {
    return { error: "Invalid controller data" };
  }

  const serialNumber = optionalText(record.serialNumber, 80);
  const connectionState = optionalText(record.connectionState, 80);
  const tempUnit = optionalText(record.tempUnit, 20);
  const temperature = optionalNumber(record.temperature);
  const targetTemperature = optionalNumber(record.targetTemperature);
  if ("error" in serialNumber) return serialNumber;
  if ("error" in connectionState) return connectionState;
  if ("error" in tempUnit) return tempUnit;
  if ("error" in temperature) return temperature;
  if ("error" in targetTemperature) return targetTemperature;
  const activity = record.lastActivityTime;
  let lastActivityTime: string | null = null;
  if (activity !== undefined && activity !== null) {
    if (typeof activity !== "string" || !Number.isFinite(Date.parse(activity))) {
      return { error: "Invalid controller data" };
    }
    lastActivityTime = new Date(activity).toISOString();
  }

  return {
    controller: {
      id: id.toLowerCase(),
      name,
      serialNumber: serialNumber.value,
      connectionState: connectionState.value,
      temperature: temperature.value,
      targetTemperature: targetTemperature.value,
      tempUnit: tempUnit.value,
      lastActivityTime,
    },
  };
}

export function parseRaptAssignment(body: unknown):
  | { controller: RaptControllerSnapshot; batchId: string | null }
  | { error: string } {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { error: "Invalid request body" };
  }
  const record = body as Record<string, unknown>;
  const parsed = parseRaptControllerSnapshot(record.controller);
  if ("error" in parsed) return parsed;
  if (record.batchId === null) return { controller: parsed.controller, batchId: null };
  if (typeof record.batchId !== "string" || !UUID_PATTERN.test(record.batchId)) {
    return { error: "Invalid batch ID" };
  }
  return { controller: parsed.controller, batchId: record.batchId.toLowerCase() };
}

export function parseRaptTelemetryUpload(body: unknown):
  | { controllers: RaptControllerSnapshot[] }
  | { error: string } {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { error: "Invalid request body" };
  }
  const input = (body as Record<string, unknown>).controllers;
  if (!Array.isArray(input) || input.length > MAX_CONTROLLERS_PER_UPLOAD) {
    return { error: "Invalid controller data" };
  }
  const controllers: RaptControllerSnapshot[] = [];
  const ids = new Set<string>();
  for (const item of input) {
    const parsed = parseRaptControllerSnapshot(item);
    if ("error" in parsed || ids.has(parsed.controller.id)) {
      return { error: "Invalid controller data" };
    }
    ids.add(parsed.controller.id);
    controllers.push(parsed.controller);
  }
  return { controllers };
}
