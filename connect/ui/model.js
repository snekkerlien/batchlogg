export const SAMPLE_BATCHES = [
  { id: "b12", name: "#12 Citra Pale Ale" },
  { id: "b13", name: "#13 Oatmeal Stout" },
  { id: "b14", name: "#14 Hefeweizen" },
];

export const WIFI_REPORT_INTERVAL_SECONDS = 900;

export function createSampleDevices() {
  return [
    { id: "tilt-red", name: "Tilt Red", model: "Tilt", transport: "bluetooth", gravity: 1.018, temperatureC: 19.4, rssi: -62, secondsAgo: 4, batchId: "b12" },
    { id: "tilt-blue", name: "Tilt Blue", model: "Tilt", transport: "bluetooth", gravity: 1.052, temperatureC: 18.6, rssi: -78, secondsAgo: 9, batchId: null },
    { id: "ispindel-01", name: "iSpindel 01", model: "iSpindel", transport: "wifi", gravity: 1.046, temperatureC: 18.1, batteryV: 3.92, secondsAgo: 610, batchId: "b13" },
    { id: "gravitymon-03", name: "Fermenter 3", model: "GravityMon", transport: "wifi", gravity: 1.009, temperatureC: 20.3, batteryV: 4.05, secondsAgo: 95, batchId: "b14" },
  ].map((device) => ({
    ...device,
    history: Array.from({ length: 12 }, (_, index) => ({
      gravity: device.gravity + (11 - index) * 0.0007,
      temperatureC: device.temperatureC + Math.sin(index / 2) * 0.35,
    })),
  }));
}

export function createSimulatedWifiDevice(previous = null) {
  const gravity = previous ? Math.max(0.99, previous.gravity - 0.0004) : 1.046;
  const temperatureC = previous ? previous.temperatureC + 0.1 : 20.1;
  const next = {
    ...(previous ?? {}),
    id: "gravitymon-simulator",
    name: "Simulated GravityMon",
    model: "GravityMon",
    transport: "wifi",
    gravity,
    temperatureC,
    batteryV: previous?.batteryV ?? 4.08,
    secondsAgo: 0,
    batchId: previous?.batchId ?? null,
    isSimulated: true,
  };
  next.history = [...(previous?.history ?? []).slice(-11), { gravity, temperatureC }];
  return next;
}

export function translate(strings, key, vars = {}) {
  const template = strings[key] ?? key;
  return template.replace(/\{(\w+)\}/g, (match, name) => (name in vars ? String(vars[name]) : match));
}

export function normalizeEmail(email) {
  return email.trim().toLowerCase();
}

export function validateLogin(email, password) {
  if (!email.trim() || !password) return "loginMissing";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return "loginInvalidEmail";
  return null;
}

export const SESSION_FORMAT = "batchlogg-connect-session";

function isAvatarUrl(url) {
  return typeof url === "string" && url.startsWith("https://");
}

// Cached account details shown while Connect confirms the sign-in; the Connect token itself lives in Windows Credential Manager.
export function serializeSession({ email, accentColor, avatarUrl } = {}) {
  return JSON.stringify({
    format: SESSION_FORMAT,
    version: 1,
    email: normalizeEmail(email ?? ""),
    accentColor: isAccentColor(accentColor) ? accentColor.toLowerCase() : DEFAULT_ACCENT_COLOR,
    avatarUrl: isAvatarUrl(avatarUrl) ? avatarUrl : null,
  });
}

export function parseSession(raw) {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw);
    if (value?.format !== SESSION_FORMAT || value.version !== 1 || typeof value.email !== "string" || validateLogin(value.email, "x")) return null;
    return {
      email: value.email,
      accentColor: isAccentColor(value.accentColor) ? value.accentColor : DEFAULT_ACCENT_COLOR,
      avatarUrl: isAvatarUrl(value.avatarUrl) ? value.avatarUrl : null,
    };
  } catch {
    return null;
  }
}

export function apiErrorKey(code) {
  const known = ["invalidCredentials", "emailNotConfirmed", "requiresPro", "restricted", "tooManyComputers", "signedOut", "offline", "server", "unsupportedVersion", "credentialStore"];
  const name = known.includes(code) ? code : "server";
  return `error${name[0].toUpperCase()}${name.slice(1)}`;
}

export function formatGravity(gravity) {
  return gravity.toFixed(3);
}

export function formatTemperature(celsius, locale) {
  return formatTemperatureUnit(celsius, locale, "celsius");
}

export function formatTemperatureUnit(celsius, locale, unit) {
  const temperature = unit === "fahrenheit" ? (celsius * 9) / 5 + 32 : celsius;
  const symbol = unit === "fahrenheit" ? "°F" : "°C";
  const value = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(temperature);
  return `${value} ${symbol}`;
}

export function formatGravityUnit(gravity, locale, unit) {
  if (unit !== "plato") return gravity.toFixed(3);
  const plato = -616.868 + 1111.14 * gravity - 630.272 * gravity ** 2 + 135.997 * gravity ** 3;
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(plato)} °P`;
}

export function deviceWarnings(device) {
  const offlineLimit = device.transport === "wifi" ? WIFI_REPORT_INTERVAL_SECONDS * 2 : 30;
  const warnings = [];
  if (device.secondsAgo > offlineLimit) warnings.push("deviceOffline");
  if (device.transport === "wifi" && typeof device.batteryV === "number" && device.batteryV < 3.6) warnings.push("lowBattery");
  if (device.transport === "bluetooth" && typeof device.rssi === "number" && device.rssi < -75) warnings.push("weakSignal");
  return warnings;
}

const DEVICE_MODELS = { tilt: "Tilt", ispindel: "iSpindel", gravitymon: "GravityMon", brewfather: "Brewfather", brewpiless: "BrewPiLess", brewblox: "Brewblox", inkbird: "Inkbird ITC-308" };

// Lists connections that need attention. A connection the user does not rely on is left out, so a PC
// without Bluetooth is not warned about it forever; while nothing is set up yet, all are checked.
export function connectionProblems({ bluetooth, wifi, sync, devices, scaleCount, raptCount = 0 }) {
  const nothingSetUp = !devices.length && !scaleCount && !raptCount;
  const usesBluetooth = scaleCount > 0 || devices.some((device) => device.transport === "bluetooth");
  const usesWifi = devices.some((device) => device.transport === "wifi");
  const problems = [];
  if (bluetooth && !bluetooth.listening && (usesBluetooth || nothingSetUp)) problems.push("bluetooth");
  if (wifi && (!wifi.listening || !wifi.address) && (usesWifi || nothingSetUp)) problems.push("wifi");
  if (!sync.online) problems.push("sync");
  return problems;
}

// Converts a device saved by the desktop app into the shape the dashboard renders.
export function deviceFromRecord(record, now = Date.now()) {
  const latest = record.latest;
  return {
    id: record.externalId,
    name: record.name,
    model: DEVICE_MODELS[record.kind] ?? record.kind,
    transport: record.transport,
    gravity: latest.sg ?? null,
    // Temperature controllers have no gravity, unless a hydrometer is connected to them.
    hasGravity: [latest, ...record.history].some((sample) => typeof sample.sg === "number"),
    temperatureC: latest.temperatureC ?? null,
    targetTemperatureC: latest.targetTemperatureC ?? null,
    batteryV: latest.batteryV ?? null,
    rssi: latest.rssi ?? null,
    lastSeenAt: latest.atMs,
    secondsAgo: Math.max(0, (now - latest.atMs) / 1000),
    history: record.history.map((sample) => ({ gravity: sample.sg ?? null, temperatureC: sample.temperatureC ?? null })),
  };
}

export function formatVoltage(volts, locale) {
  const value = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(volts);
  return `${value} V`;
}

// KS-1 reports Li-ion cell voltage, not a measured state of charge.
export function kegScaleBatteryPercent(volts) {
  if (typeof volts !== "number" || !Number.isFinite(volts)) return null;
  return Math.round(Math.max(0, Math.min(1, (volts - 3.0) / 1.2)) * 100);
}

export function formatAge(seconds, strings) {
  if (seconds < 60) return translate(strings, "secondsAgo", { n: Math.max(0, Math.round(seconds)) });
  return translate(strings, "minutesAgo", { n: Math.floor(seconds / 60) });
}

export function formatSyncAge(seconds, strings) {
  const elapsed = Math.max(0, Math.floor(seconds));
  return translate(strings, "syncElapsed", {
    hours: Math.floor(elapsed / 3600),
    minutes: String(Math.floor(elapsed / 60) % 60).padStart(2, "0"),
    seconds: String(elapsed % 60).padStart(2, "0"),
  });
}

// Bluetooth hydrometers broadcast every few seconds; Wi-Fi hydrometers wake up and report on an interval.
export function advanceSampleDevices(devices, elapsedSeconds, random = Math.random) {
  return devices.map((device) => {
    const secondsAgo = device.secondsAgo + elapsedSeconds;
    const reports = device.transport === "bluetooth" ? true : secondsAgo >= WIFI_REPORT_INTERVAL_SECONDS;
    if (!reports) return { ...device, secondsAgo };
    const next = {
      ...device,
      secondsAgo: device.transport === "bluetooth" ? Math.floor(random() * 5) : 0,
      gravity: Math.max(0.99, device.gravity - random() * 0.0004),
      temperatureC: device.temperatureC + (random() - 0.5) * 0.2,
    };
    next.history = [...(device.history ?? []).slice(-11), { gravity: next.gravity, temperatureC: next.temperatureC }];
    if (device.transport === "bluetooth") next.rssi = Math.round(device.rssi + (random() - 0.5) * 4);
    return next;
  });
}

export const DEFAULT_ACCENT_COLOR = "#22c55e";

export function isAccentColor(value) {
  return typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value);
}

const hexToRgb = (hex) => [1, 3, 5].map((index) => Number.parseInt(hex.slice(index, index + 2), 16));
const rgbToHex = (rgb) => `#${rgb.map((channel) => Math.round(channel).toString(16).padStart(2, "0")).join("")}`;
const mix = (color, target, amount) => color.map((channel, index) => channel + (target[index] - channel) * amount);

function luminance(rgb) {
  const [red, green, blue] = rgb.map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

export function contrastRatio(first, second) {
  const [lighter, darker] = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return (lighter + 0.05) / (darker + 0.05);
}

const DARK_SURFACES = [[0, 0, 0], [24, 24, 27]];
const WHITE = [255, 255, 255];
const BLACK = [0, 0, 0];

// Lightens a shade toward white only as much as needed for 4.5:1 text contrast on Connect's dark surfaces.
function readableOnDark(rgb) {
  const passes = (candidate) => DARK_SURFACES.every((surface) => contrastRatio(candidate, surface) >= 4.5);
  if (passes(rgb)) return rgb;
  let low = 0;
  let high = 1;
  for (let step = 0; step < 24; step += 1) {
    const middle = (low + high) / 2;
    if (passes(mix(rgb, WHITE, middle))) high = middle;
    else low = middle;
  }
  return mix(rgb, WHITE, high);
}

const textOn = (background) => (contrastRatio(BLACK, background) >= contrastRatio(WHITE, background) ? "#000000" : "#ffffff");

// Returns CSS custom properties for a user's Batchlogg accent, or null for the default green so the stylesheet's palette applies.
export function accentPalette(color) {
  if (!isAccentColor(color) || color.toLowerCase() === DEFAULT_ACCENT_COLOR) return null;
  const base = hexToRgb(color);
  const shade300 = readableOnDark(mix(base, WHITE, 0.48));
  const shade400 = readableOnDark(mix(base, WHITE, 0.28));
  const shade600 = mix(base, BLACK, 0.12);
  return {
    "--green-100": rgbToHex(readableOnDark(mix(base, WHITE, 0.84))),
    "--green-200": rgbToHex(readableOnDark(mix(base, WHITE, 0.68))),
    "--green-300": rgbToHex(shade300),
    "--green-400": rgbToHex(shade400),
    "--green-400-rgb": shade400.map(Math.round).join(" "),
    "--green-500": rgbToHex(base),
    "--green-600": rgbToHex(shade600),
    "--green-900-rgb": mix(base, BLACK, 0.6).map(Math.round).join(" "),
    "--on-green-500": textOn(base),
    "--on-green-600": textOn(shade600),
  };
}

export const ACCENT_PROPERTIES = ["--green-100", "--green-200", "--green-300", "--green-400", "--green-400-rgb", "--green-500", "--green-600", "--green-900-rgb", "--on-green-500", "--on-green-600"];
