import {
  ACCENT_PROPERTIES,
  SAMPLE_BATCHES,
  accentPalette,
  advanceSampleDevices,
  apiErrorKey,
  createSampleDevices,
  createSimulatedWifiDevice,
  deviceFromRecord,
  deviceWarnings,
  formatAge,
  formatGravityUnit,
  formatSyncAge,
  formatTemperatureUnit,
  formatVoltage,
  parseSession,
  serializeSession,
  translate,
  validateLogin,
} from "./model.js";
import { STRINGS } from "./strings.js";
import { createBrewCam } from "./brewcam.js";
import { createKegScales } from "./kegscales.js";

const TICK_SECONDS = 5;
const LANGUAGE_KEY = "batchlogg-connect-language";
const SESSION_KEY = "batchlogg-connect-session";
const EMAIL_KEY = "batchlogg-connect-remembered-email";
const SETTINGS_KEY = "batchlogg-connect-settings";
const NAMES_KEY = "batchlogg-connect-device-names";
const LOCALES = { en: "en-GB", nb: "nb-NO" };
const WIFI_ADDRESS = "http://192.168.1.20:8085/readings";
const DEFAULT_SETTINGS = {
  temperatureUnit: "celsius",
  gravityUnit: "sg",
  startWithWindows: false,
  minimizeToTray: false,
};

function readStoredJson(key, fallback) {
  try {
    const value = JSON.parse(localStorage.getItem(key));
    return value && typeof value === "object" ? value : fallback;
  } catch {
    return fallback;
  }
}

function loadSettings() {
  const saved = readStoredJson(SETTINGS_KEY, {});
  return {
    temperatureUnit: ["celsius", "fahrenheit"].includes(saved.temperatureUnit) ? saved.temperatureUnit : DEFAULT_SETTINGS.temperatureUnit,
    gravityUnit: ["sg", "plato"].includes(saved.gravityUnit) ? saved.gravityUnit : DEFAULT_SETTINGS.gravityUnit,
    startWithWindows: typeof saved.startWithWindows === "boolean" ? saved.startWithWindows : false,
    minimizeToTray: typeof saved.minimizeToTray === "boolean" ? saved.minimizeToTray : false,
  };
}

const storedLanguage = localStorage.getItem(LANGUAGE_KEY);
const storedNames = readStoredJson(NAMES_KEY, {});
let sampleDevices = createSampleDevices().map((device) => ({
  ...device,
  name: typeof storedNames[device.id] === "string" ? storedNames[device.id] : device.name,
}));
// Inside the Tauri window Connect signs in and uploads for real; in a plain browser it stays a clickable preview.
const desktop = window.__TAURI__?.core ?? null;
const invoke = (command, args) => desktop.invoke(command, args);
const state = {
  language: STRINGS[storedLanguage] ? storedLanguage : "en",
  session: parseSession(localStorage.getItem(SESSION_KEY)),
  batches: desktop ? [] : SAMPLE_BATCHES,
  sync: { queued: 0, online: true, lastUploadAt: null, lastError: null },
  syncing: false,
  filter: "all",
  sampleDataHidden: false,
  devices: desktop ? [] : sampleDevices,
  wifi: null,
  wifiAddress: WIFI_ADDRESS,
  loginErrorKey: "",
  rapt: {
    connected: false,
    controllers: [],
    assignments: [],
    assignmentsReady: false,
    errorKey: "",
    syncErrorKey: "",
    refreshing: false,
  },
  settings: loadSettings(),
  syncOnline: true,
  previewLastUploadAt: Date.now(),
  queuedReadings: 0,
  simulationStatusKey: "",
  selectedDeviceId: null,
  update: null,
};

const loginView = document.getElementById("login-view");
const loginForm = document.getElementById("login-form");
const loginEmail = document.getElementById("login-email");
const loginPassword = document.getElementById("login-password");
const loginError = document.getElementById("login-error");
const loginSubmit = document.getElementById("login-submit");
const rememberEmail = document.getElementById("remember-email");
const togglePassword = document.getElementById("toggle-password");
const capsLockWarning = document.getElementById("caps-lock-warning");
const dashboardView = document.getElementById("dashboard-view");
const signedInAs = document.getElementById("signed-in-as");
const logoutButton = document.getElementById("logout");
const languageSelect = document.getElementById("language");
const devicesList = document.getElementById("devices");
const devicesCount = document.getElementById("devices-count");
const filters = document.getElementById("filters");
const emptyDevices = document.getElementById("empty-devices");
const toggleSampleData = document.getElementById("toggle-sample-data");
const deviceDialog = document.getElementById("device-dialog");
const settingsDialog = document.getElementById("settings-dialog");
const deviceNameInput = document.getElementById("device-name");
const lastSync = document.getElementById("last-sync");
const deviceRefs = new Map();

loginEmail.value = localStorage.getItem(EMAIL_KEY) ?? "";
rememberEmail.checked = Boolean(loginEmail.value);

const activeLanguage = () => (state.session ? state.language : "en");
const t = (key, vars) => translate(STRINGS[activeLanguage()], key, vars);
const locale = () => LOCALES[activeLanguage()];
const brewcam = createBrewCam({
  root: document.getElementById("brewcam-card"),
  t,
  invoke,
  getBatches: () => state.batches,
  networkCameras: Boolean(desktop),
});
const onvifDiscover = document.getElementById("onvif-discover");
onvifDiscover.addEventListener("click", async () => {
  const session = state.session;
  if (!session) return;
  const status = document.getElementById("onvif-status");
  const list = document.getElementById("onvif-devices");
  onvifDiscover.disabled = true;
  status.textContent = t("onvifSearching");
  list.replaceChildren();
  try {
    const addresses = await invoke("discover_onvif_cameras");
    if (state.session !== session) return;
    status.textContent = t(addresses.length ? "onvifFound" : "onvifNone");
    for (const address of addresses) list.append(element("li", "", address));
  } catch (error) {
    if (state.session !== session) return;
    status.textContent = t(error === "signedOut" ? "errorSignedOut" : "onvifFailed");
  } finally {
    onvifDiscover.disabled = false;
  }
});
const kegScales = createKegScales({
  root: document.getElementById("keg-scales-section"),
  t,
  invoke,
  desktop: Boolean(desktop),
  locale,
  formatTemperature: (celsius) => formatTemperatureUnit(celsius, locale(), state.settings.temperatureUnit),
  formatAge: (seconds) => formatAge(seconds, STRINGS[activeLanguage()]),
});

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function applyText(root) {
  for (const node of root.querySelectorAll("[data-i18n]")) node.textContent = t(node.dataset.i18n);
  for (const node of root.querySelectorAll("[data-i18n-aria-label]")) {
    node.setAttribute("aria-label", t(node.dataset.i18nAriaLabel));
  }
}

// Signed-in users see their Batchlogg accent; the login screen always uses Batchlogg green.
function applyAccent(color) {
  const root = document.documentElement.style;
  const palette = accentPalette(color);
  for (const property of ACCENT_PROPERTIES) {
    if (palette) root.setProperty(property, palette[property]);
    else root.removeProperty(property);
  }
}

function saveSession(account) {
  localStorage.setItem(SESSION_KEY, serializeSession(account));
  state.session = parseSession(localStorage.getItem(SESSION_KEY));
}

function signOutView(errorKey = "") {
  void brewcam.stopAll();
  localStorage.removeItem(SESSION_KEY);
  state.session = null;
  state.loginErrorKey = errorKey;
  document.getElementById("onvif-status").textContent = "";
  document.getElementById("onvif-devices").replaceChildren();
  state.rapt = {
    connected: false,
    controllers: [],
    assignments: [],
    assignmentsReady: false,
    errorKey: "",
    syncErrorKey: "",
    refreshing: false,
  };
  state.batches = desktop ? [] : SAMPLE_BATCHES;
  render();
}

async function loadBatches() {
  try {
    const batches = await invoke("connect_batches");
    state.batches = batches.map((batch) => ({ id: batch.id, name: batch.name }));
  } catch (error) {
    if (error === "signedOut") return;
    state.batches = [];
  }
  brewcam.renderBatches();
  // Assignments are cleared when an account signs out, so refresh them for this account.
  await loadDevices();
  if (state.session) renderDevices();
  await kegScales.load();
  await loadRapt();
}

async function loadDevices() {
  try {
    showDeviceRecords(await invoke("connect_devices"));
  } catch {
    // Keep the devices already shown.
  }
}

function showDeviceRecords(records) {
  const now = Date.now();
  const next = records.map((record) => deviceFromRecord(record, now));
  const sameList = next.length === state.devices.length && next.every((device, index) => {
    const current = state.devices[index];
    return current.id === device.id && current.name === device.name && current.batchId === device.batchId;
  });
  state.devices = next;
  if (!state.session) return;
  // New readings update cards in place so an open batch menu is not closed.
  if (sameList) {
    for (const device of next) updateDevice(device);
    return;
  }
  renderFilters();
  renderDevices();
}

const RAPT_ERRORS = [
  "invalidCredentials",
  "offline",
  "server",
  "notConnected",
  "credentialStore",
  "controllerNotFound",
  "controllerAssigned",
  "batchInactive",
  "rateLimited",
];

function raptErrorKey(error) {
  const code = typeof error === "string" ? error : error?.message;
  if (code === "signedOut") return "errorSignedOut";
  const name = RAPT_ERRORS.includes(code) ? code : "server";
  return `errorRapt${name[0].toUpperCase()}${name.slice(1)}`;
}

function formatRaptTemperature(value, unit) {
  if (typeof value !== "number" || !Number.isFinite(value)) return t("valueMissing");
  const normalized = String(unit ?? "").trim().toLowerCase();
  const suffix = ["c", "celsius"].includes(normalized)
    ? "°C"
    : ["f", "fahrenheit"].includes(normalized)
      ? "°F"
      : normalized ? ` ${unit}` : "";
  const number = new Intl.NumberFormat(locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(value);
  return `${number}${suffix ? ` ${suffix.trim()}` : ""}`;
}

function renderRapt() {
  const card = document.getElementById("rapt-card");
  if (!desktop) return;
  card.hidden = false;
  const status = document.getElementById("rapt-status");
  const error = document.getElementById("rapt-error");
  const syncError = document.getElementById("rapt-sync-error");
  const list = document.getElementById("rapt-controllers");
  const refresh = document.getElementById("rapt-refresh");
  const disconnect = document.getElementById("rapt-disconnect");
  status.textContent = t(state.rapt.connected ? "raptConnected" : "raptNotConnected");
  status.className = `badge ${state.rapt.connected ? "badge-bluetooth" : "badge-idle"}`;
  error.hidden = !state.rapt.errorKey;
  error.textContent = state.rapt.errorKey ? t(state.rapt.errorKey) : "";
  syncError.hidden = !state.rapt.syncErrorKey;
  syncError.textContent = state.rapt.syncErrorKey ? t(state.rapt.syncErrorKey) : "";
  list.replaceChildren();
  refresh.hidden = !state.rapt.connected;
  refresh.disabled = state.rapt.refreshing;
  disconnect.hidden = !state.rapt.connected;
  if (!state.rapt.connected) return;

  if (!state.rapt.controllers.length && !state.rapt.errorKey && !state.rapt.refreshing) {
    list.append(element("li", "card empty-state", t("raptNoControllers")));
    return;
  }

  for (const controller of state.rapt.controllers) {
    const item = element("li", "card device");
    const head = element("div", "card-head");
    const title = element("div");
    title.append(
      element("h4", "", controller.name),
      element("p", "muted device-model", controller.serialNumber || t("raptDeviceLabel")),
    );
    const connection = String(controller.connectionState ?? "").trim();
    const normalized = connection.toLowerCase();
    const stateKey = ["connected", "online"].includes(normalized)
      ? "raptOnline"
      : ["offline", "disconnected"].includes(normalized)
        ? "raptOffline"
        : "";
    head.append(title, element("span", `badge ${stateKey === "raptOnline" ? "badge-bluetooth" : "badge-idle"}`, stateKey ? t(stateKey) : connection || t("raptStatusUnknown")));
    const stats = element("dl", "stats");
    const addStat = (labelKey, value) => {
      const wrapper = element("div", "stat");
      wrapper.append(element("dt", "", t(labelKey)), element("dd", "", value));
      stats.append(wrapper);
    };
    addStat("raptTemperature", formatRaptTemperature(controller.temperature, controller.tempUnit));
    addStat("raptTarget", formatRaptTemperature(controller.targetTemperature, controller.tempUnit));
    const activityMs = controller.lastActivityTime ? Date.parse(controller.lastActivityTime) : NaN;
    addStat(
      "raptLastUpdate",
      Number.isFinite(activityMs) ? formatAge(Math.max(0, (Date.now() - activityMs) / 1000), STRINGS[activeLanguage()]) : t("valueMissing"),
    );
    const assigned = state.rapt.assignments.find(
      (assignment) => assignment.controllerId.toLowerCase() === controller.id.toLowerCase(),
    );
    const controls = element("div", "rapt-assignment");
    const assignedBatch = assigned && state.batches.find((batch) => batch.id === assigned.batchId);
    const assignedLabel = assignedBatch
      ? t("raptAssignedTo", { batch: assignedBatch.name })
      : assigned
        ? t("raptAssignedBatchUnavailable")
        : t("raptNotAssigned");
    controls.append(element("p", "muted", assignedLabel));
    const batchSelect = element("select", "assign");
    batchSelect.setAttribute("aria-label", t("raptAssignToBatch"));
    batchSelect.add(new Option(t("raptChooseBatch"), ""));
    for (const batch of state.batches) {
      batchSelect.add(new Option(batch.name, batch.id));
    }
    batchSelect.disabled = !state.rapt.assignmentsReady || !state.batches.length;
    batchSelect.addEventListener("change", async () => {
      if (!batchSelect.value) return;
      batchSelect.disabled = true;
      try {
        await invoke("assign_rapt_controller", { controller, batchId: batchSelect.value });
        const existingIndex = state.rapt.assignments.findIndex(
          (assignment) => assignment.controllerId.toLowerCase() === controller.id.toLowerCase(),
        );
        const nextAssignment = {
          controllerId: controller.id,
          batchId: batchSelect.value,
          controllerName: controller.name,
          serialNumber: controller.serialNumber,
        };
        if (existingIndex < 0) state.rapt.assignments.push(nextAssignment);
        else state.rapt.assignments[existingIndex] = nextAssignment;
        state.rapt.syncErrorKey = "";
      } catch (assignmentError) {
        state.rapt.syncErrorKey = raptErrorKey(assignmentError);
      }
      renderRapt();
    });
    controls.append(batchSelect);
    if (assigned) {
      const unassign = element("button", "text-button", t("raptUnassign"));
      unassign.type = "button";
      unassign.disabled = !state.rapt.assignmentsReady;
      unassign.addEventListener("click", async () => {
        unassign.disabled = true;
        try {
          await invoke("assign_rapt_controller", { controller, batchId: null });
          state.rapt.assignments = state.rapt.assignments.filter(
            (assignment) => assignment.controllerId.toLowerCase() !== controller.id.toLowerCase(),
          );
          state.rapt.syncErrorKey = "";
        } catch (assignmentError) {
          state.rapt.syncErrorKey = raptErrorKey(assignmentError);
        }
        renderRapt();
      });
      controls.append(unassign);
    }
    item.append(head, stats, controls);
    list.append(item);
  }
}

function applyRaptDashboard(dashboard) {
  state.rapt.controllers = dashboard.controllers;
  if (Array.isArray(dashboard.assignments)) {
    state.rapt.assignments = dashboard.assignments;
    state.rapt.assignmentsReady = true;
  }
  state.rapt.syncErrorKey = dashboard.syncError ? "raptSyncFailed" : "";
}

async function refreshRaptControllers() {
  if (state.rapt.refreshing) return;
  state.rapt.refreshing = true;
  renderRapt();
  try {
    applyRaptDashboard(await invoke("connect_rapt_controllers"));
    state.rapt.errorKey = "";
  } catch (error) {
    state.rapt.errorKey = raptErrorKey(error);
  } finally {
    state.rapt.refreshing = false;
  }
  renderRapt();
}

async function loadRapt() {
  if (!desktop) return;
  try {
    state.rapt.connected = await invoke("rapt_connection_status");
  } catch (error) {
    state.rapt.errorKey = raptErrorKey(error);
    renderRapt();
    return;
  }
  state.rapt.errorKey = "";
  if (!state.rapt.connected) {
    state.rapt.controllers = [];
    state.rapt.assignments = [];
    state.rapt.assignmentsReady = false;
    renderRapt();
    return;
  }
  await refreshRaptControllers();
}

async function loadWifiReceiver() {
  try {
    state.wifi = await invoke("wifi_receiver");
  } catch {
    state.wifi = { listening: false, address: null, error: "unavailable" };
  }
  if (state.wifi.address) state.wifiAddress = state.wifi.address;
  if (state.session) renderConnections();
}

async function loadBluetooth() {
  try {
    state.bluetooth = await invoke("bluetooth_scanner");
  } catch {
    state.bluetooth = { listening: false, error: "unavailable" };
  }
  if (state.session) renderConnections();
}

const BLUETOOTH_ERRORS = { radio_off: "bluetoothRadioOff", not_allowed: "bluetoothNotAllowed" };

function renderConnections() {
  if (!desktop) return;
  const bluetooth = document.getElementById("bluetooth-status");
  const scanning = Boolean(state.bluetooth?.listening);
  const failed = Boolean(state.bluetooth) && !scanning;
  bluetooth.textContent = t(scanning ? "bluetoothListening" : "wifiStopped");
  bluetooth.classList.toggle("badge-idle", !scanning);
  bluetooth.classList.toggle("badge-bluetooth", scanning);
  bluetooth.classList.toggle("badge-warning", failed);
  document.getElementById("bluetooth-error").textContent = failed
    ? t(BLUETOOTH_ERRORS[state.bluetooth.error] ?? "bluetoothUnavailable")
    : "";
  document.getElementById("restart-bluetooth").hidden = !failed;
  const badge = document.getElementById("wifi-status");
  const listening = Boolean(state.wifi?.listening);
  badge.textContent = t(listening ? "wifiListening" : "wifiStopped");
  badge.classList.toggle("badge-idle", !listening);
  badge.classList.toggle("badge-wifi", listening);
  badge.classList.toggle("badge-warning", Boolean(state.wifi) && !listening);
  const error = state.wifi && !listening ? "wifiReceiverFailed" : listening && !state.wifi.address ? "wifiNoNetwork" : "";
  document.getElementById("wifi-error").textContent = error ? t(error) : "";
  document.getElementById("wifi-address").textContent = state.wifi?.address ?? t("valueMissing");
  document.getElementById("brewfather-address").textContent = state.wifi?.address
    ? state.wifi.address.replace(/\/readings\/?$/, "/stream?id=local")
    : t("valueMissing");
  document.getElementById("copy-address").disabled = !state.wifi?.address;
}

function updateTrayLanguage() {
  if (desktop) invoke("set_tray_language", { show: t("trayShow"), quit: t("trayQuit") }).catch(() => {});
}

function openExternal(url) {
  const opener = window.__TAURI__?.opener;
  if (opener) opener.openUrl(url);
  else window.open(url, "_blank", "noopener");
}

function renderLogin() {
  applyText(loginView);
  loginError.hidden = !state.loginErrorKey;
  loginError.textContent = state.loginErrorKey ? t(state.loginErrorKey) : "";
  togglePassword.textContent = t(loginPassword.type === "password" ? "showPassword" : "hidePassword");
  togglePassword.setAttribute("aria-pressed", String(loginPassword.type === "text"));
  for (const input of [loginEmail, loginPassword]) {
    input.setAttribute("aria-invalid", String(Boolean(state.loginErrorKey)));
    if (state.loginErrorKey) input.setAttribute("aria-describedby", "login-error");
    else input.removeAttribute("aria-describedby");
  }
}

function stat(labelKey) {
  const wrapper = element("div", "stat");
  wrapper.append(element("dt", "", t(labelKey)));
  const value = element("dd");
  wrapper.append(value);
  return { wrapper, value };
}

function renderFilters() {
  filters.replaceChildren();
  for (const [value, labelKey] of [["all", "filterAll"], ["bluetooth", "bluetoothTitle"], ["wifi", "wifiTitle"]]) {
    const button = element("button", "filter", t(labelKey));
    button.type = "button";
    button.setAttribute("aria-pressed", String(state.filter === value));
    button.addEventListener("click", () => {
      state.filter = value;
      renderFilters();
      renderDevices();
    });
    filters.append(button);
  }
  filters.hidden = !state.devices.length;
}

function updateDevice(device) {
  const refs = deviceRefs.get(device.id);
  if (!refs) return;
  const missing = t("valueMissing");
  refs.gravity.textContent = formatGravityUnit(device.gravity, locale(), state.settings.gravityUnit);
  refs.temperature.textContent = typeof device.temperatureC === "number"
    ? formatTemperatureUnit(device.temperatureC, locale(), state.settings.temperatureUnit)
    : missing;
  if (device.transport === "bluetooth") refs.extra.textContent = typeof device.rssi === "number" ? `${device.rssi} dBm` : missing;
  else refs.extra.textContent = typeof device.batteryV === "number" ? formatVoltage(device.batteryV, locale()) : missing;
  refs.lastSeen.textContent = formatAge(device.secondsAgo, STRINGS[activeLanguage()]);
  const batch = state.batches.find((candidate) => candidate.id === device.batchId);
  refs.upload.textContent = batch ? t("uploadsOn", { batch: batch.name }) : t("uploadsOff");
  refs.item.classList.toggle("is-unassigned", !batch);
  refs.warnings.replaceChildren();
  for (const warning of deviceWarnings(device)) {
    refs.warnings.append(element("span", "badge badge-warning", t(warning)));
  }
}

function renderDevices() {
  const visible = state.devices.filter((device) => state.filter === "all" || device.transport === state.filter);
  devicesCount.textContent = t("devicesCount", { count: state.devices.length });
  emptyDevices.hidden = state.devices.length !== 0;
  devicesList.hidden = state.devices.length === 0;
  toggleSampleData.textContent = t(state.sampleDataHidden ? "showSampleData" : "hideSampleData");
  deviceRefs.clear();
  devicesList.replaceChildren();

  for (const device of visible) {
    const item = element("li", "card device");
    const head = element("div", "card-head");
    const title = element("div");
    title.append(
      element("h3", "", device.isSimulated ? t("simulatedGravityMon") : device.name),
      element("p", "muted device-model", device.isSimulated ? t("simulatedReading") : device.model),
    );
    const transportAndWarnings = element("div", "device-badges");
    transportAndWarnings.append(element("span", `badge badge-${device.transport}`, t(device.transport === "bluetooth" ? "bluetoothTitle" : "wifiTitle")));
    const warnings = element("div", "device-badges");
    transportAndWarnings.append(warnings);
    head.append(title, transportAndWarnings);

    const stats = element("dl", "stats");
    const gravity = stat("gravity");
    const temperature = stat("temperature");
    const extra = stat(device.transport === "bluetooth" ? "signal" : "battery");
    const lastSeen = stat("lastSeen");
    stats.append(gravity.wrapper, temperature.wrapper, extra.wrapper, lastSeen.wrapper);

    const assign = element("label", "assign");
    assign.append(element("span", "", t("batchLabel")));
    const select = element("select");
    select.append(new Option(t(state.batches.length ? "noBatch" : "noActiveBatches"), ""));
    for (const batch of state.batches) select.append(new Option(batch.name, batch.id));
    select.value = state.batches.some((batch) => batch.id === device.batchId) ? device.batchId : "";
    select.addEventListener("change", async () => {
      const nextBatchId = select.value || null;
      if (desktop) {
        select.disabled = true;
        try {
          await invoke("assign_device", { externalId: device.id, batchId: nextBatchId });
        } catch {
          select.value = device.batchId ?? "";
          return;
        } finally {
          select.disabled = false;
        }
      }
      state.devices = state.devices.map((candidate) => (candidate.id === device.id ? { ...candidate, batchId: nextBatchId } : candidate));
      if (!desktop) sampleDevices = state.devices;
      const updatedDevice = state.devices.find((candidate) => candidate.id === device.id);
      updateDevice(updatedDevice);
      if (device.isSimulated && !device.batchId && nextBatchId) recordSimulatedPreviewReading(updatedDevice);
      renderSync();
    });
    assign.append(select);

    const upload = element("p", "upload-state");
    const details = element("button", "text-button", t("deviceDetails"));
    details.type = "button";
    details.addEventListener("click", () => openDeviceDetails(device.id));

    item.append(head, stats, assign, upload, details);
    devicesList.append(item);
    deviceRefs.set(device.id, { gravity: gravity.value, temperature: temperature.value, extra: extra.value, lastSeen: lastSeen.value, upload, item, warnings });
    updateDevice(device);
  }
}

function recordSimulatedPreviewReading(device) {
  if (!device.batchId) {
    state.simulationStatusKey = "simulatedReadingNeedsBatch";
  } else if (state.syncOnline) {
    state.previewLastUploadAt = Date.now();
    state.simulationStatusKey = "simulatedReadingSynced";
  } else {
    state.queuedReadings += 1;
    state.simulationStatusKey = "simulatedReadingQueued";
  }
  renderSimulationStatus();
}

function renderSimulationStatus() {
  document.getElementById("simulation-status").textContent =
    state.simulationStatusKey ? t(state.simulationStatusKey) : "";
}

function renderLastSync() {
  const lastUploadAt = desktop ? state.sync.lastUploadAt : state.previewLastUploadAt;
  lastSync.textContent = lastUploadAt == null
    ? t("syncNever")
    : formatSyncAge((Date.now() - lastUploadAt) / 1000, STRINGS[activeLanguage()]);
}

function renderSync() {
  renderLastSync();
  if (desktop) {
    const { online, queued, lastError } = state.sync;
    const mode = document.getElementById("sync-mode");
    mode.textContent = t(online ? "syncOnline" : "syncOffline");
    mode.classList.toggle("badge-warning", !online);
    document.getElementById("queued-readings").textContent = String(queued);
    document.getElementById("sync-error").textContent = lastError ? t(apiErrorKey(lastError)) : "";
    const button = document.getElementById("toggle-sync");
    button.textContent = t(state.syncing ? "syncing" : "syncNow");
    button.disabled = state.syncing || queued === 0;
    return;
  }
  document.getElementById("sync-mode").textContent = t(state.syncOnline ? "syncOnline" : "syncOffline");
  document.getElementById("sync-mode").classList.toggle("badge-warning", !state.syncOnline);
  document.getElementById("queued-readings").textContent = String(state.queuedReadings);
  document.getElementById("toggle-sync").textContent = t(state.syncOnline ? "simulateOffline" : "simulateOnline");
}

function renderUpdate() {
  const banner = document.getElementById("update-banner");
  const button = document.getElementById("install-update");
  banner.hidden = !state.update;
  if (!state.update) return;
  document.getElementById("update-message").textContent = state.update.failed
    ? t("updateFailed")
    : t("updateAvailable", { version: state.update.version });
  button.textContent = t(state.update.installing ? "updateInstalling" : "updateInstall");
  button.disabled = state.update.installing;
}

function renderDashboard() {
  applyText(dashboardView);
  applyText(deviceDialog);
  applyText(settingsDialog);
  renderUpdate();
  renderSimulationStatus();
  renderConnections();
  renderRapt();
  brewcam.render();
  languageSelect.value = state.language;
  signedInAs.textContent = t("signedInAs", { email: state.session.email });
  renderFilters();
  renderDevices();
  kegScales.render();
  renderSync();
}

function render() {
  document.documentElement.lang = activeLanguage();
  const signedIn = Boolean(state.session);
  applyAccent(signedIn ? state.session.accentColor : null);
  loginView.hidden = signedIn;
  dashboardView.hidden = !signedIn;
  if (signedIn) renderDashboard();
  else renderLogin();
}

function addSvgElement(svg, name, attributes) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", name);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  svg.append(node);
  return node;
}

function drawHistory(device) {
  const svg = document.getElementById("device-chart");
  svg.replaceChildren();
  svg.setAttribute("aria-label", t("chartAria"));
  for (let y = 30; y <= 190; y += 40) {
    addSvgElement(svg, "line", { x1: 40, y1: y, x2: 580, y2: y, class: "chart-grid" });
  }
  const history = device.history.slice(-12);
  const lineFor = (key) => {
    const points = history.map((reading, index) => [index, reading[key]]).filter(([, value]) => typeof value === "number");
    if (!points.length) return "";
    const values = points.map(([, value]) => value);
    const min = Math.min(...values);
    const range = Math.max(...values) - min || 1;
    return points.map(([index, value], position) => {
      const x = 45 + (index * 530) / Math.max(1, history.length - 1);
      const y = 185 - ((value - min) / range) * 145;
      return `${position === 0 ? "M" : "L"}${x},${y}`;
    }).join(" ");
  };
  addSvgElement(svg, "path", { d: lineFor("gravity"), class: "chart-gravity" });
  addSvgElement(svg, "path", { d: lineFor("temperatureC"), class: "chart-temperature" });
}

function openDeviceDetails(deviceId) {
  const device = state.devices.find((candidate) => candidate.id === deviceId);
  if (!device) return;
  state.selectedDeviceId = deviceId;
  document.getElementById("device-dialog-title").textContent = device.name;
  document.getElementById("device-dialog-model").textContent = device.model;
  deviceNameInput.value = device.name;
  drawHistory(device);
  deviceDialog.showModal();
  deviceNameInput.focus();
}

async function openSettings() {
  document.getElementById("settings-error").hidden = true;
  document.getElementById("rapt-settings-error").hidden = true;
  if (desktop) {
    try {
      const desktopSettings = await invoke("desktop_settings");
      state.settings.startWithWindows = desktopSettings.startWithWindows;
      state.settings.minimizeToTray = desktopSettings.closeToTray;
    } catch {
      // Fall back to the last saved values.
    }
  }
  document.getElementById("temperature-unit").value = state.settings.temperatureUnit;
  document.getElementById("gravity-unit").value = state.settings.gravityUnit;
  document.getElementById("start-with-windows").checked = state.settings.startWithWindows;
  document.getElementById("minimize-to-tray").checked = state.settings.minimizeToTray;
  settingsDialog.showModal();
}

for (const link of document.querySelectorAll("a[data-external]")) {
  link.addEventListener("click", (event) => {
    event.preventDefault();
    openExternal(link.href);
  });
}

loginForm.addEventListener("submit", (event) => {
  event.preventDefault();
  state.loginErrorKey = validateLogin(loginEmail.value, loginPassword.value) ?? "";
  if (state.loginErrorKey) {
    renderLogin();
    (loginEmail.value.trim() && state.loginErrorKey === "loginMissing" ? loginPassword : loginEmail).focus();
    return;
  }

  loginSubmit.disabled = true;
  loginSubmit.textContent = t("loggingIn");
  const finishLogin = (account) => {
    saveSession(account);
    if (rememberEmail.checked) localStorage.setItem(EMAIL_KEY, loginEmail.value.trim());
    else localStorage.removeItem(EMAIL_KEY);
    loginForm.reset();
    rememberEmail.checked = Boolean(localStorage.getItem(EMAIL_KEY));
    loginEmail.value = localStorage.getItem(EMAIL_KEY) ?? "";
    loginPassword.type = "password";
    loginSubmit.disabled = false;
    render();
    updateTrayLanguage();
    document.getElementById("connections-title").focus({ preventScroll: true });
  };

  if (desktop) {
    invoke("connect_login", { email: loginEmail.value.trim(), password: loginPassword.value })
      .then((session) => {
        finishLogin({ email: session.account.email ?? loginEmail.value, accentColor: session.account.accentColor });
        loadBatches();
      })
      .catch((error) => {
        state.loginErrorKey = apiErrorKey(error);
        loginSubmit.disabled = false;
        renderLogin();
        loginPassword.focus();
      });
    return;
  }
  setTimeout(() => finishLogin({ email: loginEmail.value }), 400);
});

togglePassword.addEventListener("click", () => {
  loginPassword.type = loginPassword.type === "password" ? "text" : "password";
  renderLogin();
  loginPassword.focus();
});

function updateCapsLock(event) {
  capsLockWarning.hidden = !event.getModifierState("CapsLock");
  capsLockWarning.textContent = capsLockWarning.hidden ? "" : t("capsLockWarning");
}

loginPassword.addEventListener("keydown", updateCapsLock);
loginPassword.addEventListener("keyup", updateCapsLock);
loginPassword.addEventListener("blur", () => { capsLockWarning.hidden = true; });

logoutButton.addEventListener("click", async () => {
  await brewcam.stopAll();
  logoutButton.disabled = true;
  if (desktop) await invoke("connect_logout").catch(() => {});
  logoutButton.disabled = false;
  signOutView();
  loginEmail.focus();
});

languageSelect.addEventListener("change", () => {
  state.language = languageSelect.value;
  localStorage.setItem(LANGUAGE_KEY, state.language);
  render();
  updateTrayLanguage();
});

document.getElementById("open-settings").addEventListener("click", openSettings);
document.getElementById("close-settings-dialog").addEventListener("click", () => settingsDialog.close());
document.getElementById("cancel-settings").addEventListener("click", () => settingsDialog.close());
settingsDialog.addEventListener("close", () => {
  document.getElementById("rapt-api-secret").value = "";
});
document.getElementById("rapt-open-settings").addEventListener("click", async () => {
  await openSettings();
  document.getElementById("rapt-username").focus();
});
document.getElementById("rapt-refresh").addEventListener("click", refreshRaptControllers);
document.getElementById("rapt-connect").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  const username = document.getElementById("rapt-username").value.trim();
  const apiSecret = document.getElementById("rapt-api-secret").value;
  const error = document.getElementById("rapt-settings-error");
  error.hidden = true;
  button.disabled = true;
  try {
    const request = invoke("connect_rapt", { username, apiSecret });
    document.getElementById("rapt-api-secret").value = "";
      applyRaptDashboard(await request);
    state.rapt.connected = true;
    state.rapt.errorKey = "";
    settingsDialog.close();
    renderRapt();
  } catch (requestError) {
    document.getElementById("rapt-api-secret").value = "";
    error.textContent = t(raptErrorKey(requestError));
    error.hidden = false;
  } finally {
    button.disabled = false;
  }
});
for (const input of ["rapt-username", "rapt-api-secret"]) {
  document.getElementById(input).addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      document.getElementById("rapt-connect").click();
    }
  });
}
document.getElementById("rapt-disconnect").addEventListener("click", async () => {
  try {
    await invoke("disconnect_rapt");
    state.rapt = {
      connected: false,
      controllers: [],
      assignments: [],
      assignmentsReady: false,
      errorKey: "",
      syncErrorKey: "",
      refreshing: false,
    };
  } catch (error) {
    state.rapt.errorKey = raptErrorKey(error);
  }
  renderRapt();
});
document.getElementById("settings-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const settingsError = document.getElementById("settings-error");
  const next = {
    temperatureUnit: document.getElementById("temperature-unit").value,
    gravityUnit: document.getElementById("gravity-unit").value,
    startWithWindows: document.getElementById("start-with-windows").checked,
    minimizeToTray: document.getElementById("minimize-to-tray").checked,
  };
  if (desktop) {
    try {
      await invoke("set_desktop_settings", { closeToTray: next.minimizeToTray, startWithWindows: next.startWithWindows });
    } catch {
      settingsError.textContent = t("settingsSaveFailed");
      settingsError.hidden = false;
      return;
    }
  }
  settingsError.hidden = true;
  state.settings = next;
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
  settingsDialog.close();
  render();
});

document.getElementById("close-device-dialog").addEventListener("click", () => deviceDialog.close());
document.getElementById("cancel-device-edit").addEventListener("click", () => deviceDialog.close());
document.getElementById("device-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const newName = deviceNameInput.value.trim();
  if (!newName || !state.selectedDeviceId) return;
  if (desktop) {
    try {
      await invoke("rename_device", { externalId: state.selectedDeviceId, name: newName });
    } catch {
      deviceNameInput.focus();
      return;
    }
  }
  state.devices = state.devices.map((device) => (
    device.id === state.selectedDeviceId ? { ...device, name: newName } : device
  ));
  if (!desktop) {
    sampleDevices = state.devices;
    const names = Object.fromEntries(state.devices.map((device) => [device.id, device.name]));
    localStorage.setItem(NAMES_KEY, JSON.stringify(names));
  }
  deviceDialog.close();
  renderDevices();
});

document.getElementById("forget-device").addEventListener("click", async () => {
  const deviceId = state.selectedDeviceId;
  if (!deviceId) return;
  if (desktop) {
    try {
      await invoke("forget_device", { externalId: deviceId });
    } catch {
      return;
    }
  }
  state.devices = state.devices.filter((device) => device.id !== deviceId);
  if (!desktop) sampleDevices = state.devices;
  deviceDialog.close();
  renderFilters();
  renderDevices();
});

document.getElementById("toggle-sample-data").addEventListener("click", () => {
  if (!state.sampleDataHidden) sampleDevices = state.devices;
  state.sampleDataHidden = !state.sampleDataHidden;
  state.devices = state.sampleDataHidden ? [] : sampleDevices;
  renderFilters();
  renderDevices();
  renderSync();
});

document.getElementById("open-wifi-guide").addEventListener("click", (event) => {
  const guide = document.getElementById("wifi-guide");
  guide.hidden = !guide.hidden;
  event.currentTarget.setAttribute("aria-expanded", String(!guide.hidden));
});

document.getElementById("simulate-wifi-reading").addEventListener("click", () => {
  let device = state.devices.find((candidate) => candidate.id === "gravitymon-simulator");
  device = createSimulatedWifiDevice(device);
  if (state.sampleDataHidden) {
    state.sampleDataHidden = false;
    state.devices = sampleDevices;
  }
  const exists = state.devices.some((candidate) => candidate.id === device.id);
  state.devices = exists
    ? state.devices.map((candidate) => candidate.id === device.id ? device : candidate)
    : [...state.devices, device];
  sampleDevices = state.devices;
  renderFilters();
  renderDevices();
  recordSimulatedPreviewReading(device);
  renderSync();
});

document.getElementById("copy-address").addEventListener("click", async () => {
  const status = document.getElementById("address-status");
  try {
    await navigator.clipboard.writeText(state.wifiAddress);
    status.textContent = t("addressCopied");
  } catch {
    status.textContent = t("addressCopyFailed");
  }
});

document.addEventListener("visibilitychange", () => {
  if (document.hidden) brewcam.stopPreviewsOnly();
});
window.addEventListener("pagehide", () => brewcam.releaseAll());

document.getElementById("toggle-sync").addEventListener("click", async () => {
  if (desktop) {
    state.syncing = true;
    renderSync();
    try {
      state.sync = await invoke("flush_queue");
    } finally {
      state.syncing = false;
      renderSync();
    }
    return;
  }
  state.syncOnline = !state.syncOnline;
  if (state.syncOnline) {
    const hadQueuedReadings = state.queuedReadings > 0;
    state.queuedReadings = 0;
    if (hadQueuedReadings) state.previewLastUploadAt = Date.now();
  } else {
    state.queuedReadings = state.devices.filter((device) => device.batchId).length;
    state.previewLastUploadAt = Date.now() - 4 * 60_000;
  }
  renderSync();
});

setInterval(() => {
  if (desktop) {
    const now = Date.now();
    state.devices = state.devices.map((device) => ({ ...device, secondsAgo: Math.max(0, (now - device.lastSeenAt) / 1000) }));
  } else {
    state.devices = advanceSampleDevices(state.devices, TICK_SECONDS);
    if (state.devices.length) sampleDevices = state.devices;
  }
  for (const device of state.devices) updateDevice(device);
  if (state.session) kegScales.update();
  if (!desktop) {
    if (state.syncOnline) state.previewLastUploadAt = Date.now();
    else state.queuedReadings += state.devices.filter((device) => device.batchId).length;
  }
  renderSync();
}, TICK_SECONDS * 1000);

setInterval(() => {
  if (state.session) renderLastSync();
}, 1000);

if (desktop) {
  for (const node of document.querySelectorAll("[data-preview-only]")) node.hidden = true;
  document.getElementById("dashboard-notice").dataset.i18n = "desktopNotice";
  document.getElementById("sync-note").dataset.i18n = "syncDesktopNote";
  document.getElementById("wifi-guide-note").dataset.i18n = "wifiGuideDesktopNote";
  for (const node of document.querySelectorAll("[data-desktop-only]")) node.hidden = false;
  const events = window.__TAURI__.event;
  events.listen("connect://sync", (event) => {
    state.sync = event.payload;
    renderSync();
  });
  events.listen("connect://devices", (event) => showDeviceRecords(event.payload));
  events.listen("connect://scales", (event) => kegScales.show(event.payload));
  events.listen("connect://rapt-refresh", (event) => {
    if (!state.session || !state.rapt.connected) return;
    if (event.payload.dashboard) {
      applyRaptDashboard(event.payload.dashboard);
      state.rapt.errorKey = "";
    } else if (event.payload.error) {
      state.rapt.errorKey = raptErrorKey(event.payload.error);
    }
    renderRapt();
  });
  events.listen("connect://signed-out", () => signOutView("errorSignedOut"));
  const showUpdate = (update) => {
    if (!update?.version || state.update?.installing) return;
    state.update = { version: update.version, installing: false, failed: false };
    if (state.session) renderUpdate();
  };
  events.listen("connect://update", (event) => showUpdate(event.payload));
  invoke("update_status").then(showUpdate).catch(() => {});
  document.getElementById("install-update").addEventListener("click", async () => {
    if (!state.update || state.update.installing) return;
    state.update = { ...state.update, installing: true, failed: false };
    renderUpdate();
    try {
      await brewcam.stopAll();
      // On success the installer closes Connect and starts the new version.
      await invoke("install_update");
    } catch (error) {
      console.error("Could not install the Connect update:", error);
      state.update = { ...state.update, installing: false, failed: true };
      renderUpdate();
    }
  });
  events.listen("connect://bluetooth", (event) => {
    state.bluetooth = event.payload;
    if (state.session) renderConnections();
  });
  document.getElementById("restart-bluetooth").addEventListener("click", async () => {
    try {
      state.bluetooth = await invoke("restart_bluetooth");
    } catch {
      state.bluetooth = { listening: false, error: "unavailable" };
    }
    renderConnections();
  });
  invoke("sync_status").then((status) => { state.sync = status; renderSync(); }).catch(() => {});
  loadDevices();
  loadWifiReceiver();
  loadBluetooth();
  updateTrayLanguage();
  // Show the cached account straight away, then confirm the saved sign-in with Batchlogg.
  invoke("connect_session")
    .then((session) => {
      if (!session) {
        if (state.session) signOutView();
        return;
      }
      saveSession({ email: session.account.email ?? state.session?.email ?? "", accentColor: session.account.accentColor });
      if (!state.session) {
        localStorage.removeItem(SESSION_KEY);
        return;
      }
      render();
      loadBatches();
    })
    .catch((error) => signOutView(apiErrorKey(error)));
} else document.getElementById("brewcam-card").hidden = true;

render();
