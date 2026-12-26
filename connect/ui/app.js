import {
  ACCENT_PROPERTIES,
  SAMPLE_BATCHES,
  accentPalette,
  advanceSampleDevices,
  apiErrorKey,
  connectionProblems,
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
import { GUIDES } from "./guides.js";
import { createBrewCam } from "./brewcam.js";
import { createKegScales } from "./kegscales.js";
import { createRapt } from "./rapt.js";
import { createG30 } from "./g30.js";
import { createControllers } from "./controllers.js";

const TICK_SECONDS = 5;
const LANGUAGE_KEY = "batchlogg-connect-language";
const SESSION_KEY = "batchlogg-connect-session";
const INSTALL_KEY = "batchlogg-connect-install";
const TIMELAPSE_KEY = "batchlogg-connect-timelapse";
const DEVICES_URL = "https://batchlogg.com/settings#batchlogg-connect";
const TAPROOM_URL = "https://batchlogg.com/taproom";
const LINKS_REFRESH_MS = 60_000;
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
  settings: loadSettings(),
  syncOnline: true,
  previewLastUploadAt: Date.now(),
  queuedReadings: 0,
  simulationStatusKey: "",
  selectedDeviceId: null,
  // Batch names by device, chosen in Batchlogg. Null until they are loaded.
  links: null,
  update: null,
  // Developers and moderators can test new equipment. Batchlogg decides, and Connect asks again before a test.
  equipmentTests: false,
  view: "main",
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
const account = document.getElementById("account");
const accountToggle = document.getElementById("account-toggle");
const accountMenu = document.getElementById("account-menu");
const signedInAs = document.getElementById("signed-in-as");
const accountAvatar = document.getElementById("account-avatar");
const DEFAULT_AVATAR = "./assets/default-avatar.png";
const logoutButton = document.getElementById("logout");
const languageSelect = document.getElementById("language");
const devicesList = document.getElementById("devices");
const devicesCount = document.getElementById("devices-count");
const filters = document.getElementById("filters");
const emptyDevices = document.getElementById("empty-devices");
const toggleSampleData = document.getElementById("toggle-sample-data");
const deviceDialog = document.getElementById("device-dialog");
const settingsDialog = document.getElementById("settings-dialog");
const guidesDialog = document.getElementById("guides-dialog");
const deviceNameInput = document.getElementById("device-name");
const lastSync = document.getElementById("last-sync");
const deviceRefs = new Map();

loginEmail.value = localStorage.getItem(EMAIL_KEY) ?? "";
rememberEmail.checked = Boolean(loginEmail.value);

const activeLanguage = () => (state.session ? state.language : "en");
const t = (key, vars) => translate(STRINGS[activeLanguage()], key, vars);
const locale = () => LOCALES[activeLanguage()];
// Tells this PC's cameras apart from the same kind of camera on another PC.
function installId() {
  let id = localStorage.getItem(INSTALL_KEY);
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem(INSTALL_KEY, id);
  }
  return id;
}
// The cameras that take pictures for a timelapse. Off until the user turns it on for a camera.
function savedTimelapseCameras() {
  let keys = [];
  try {
    keys = JSON.parse(localStorage.getItem(TIMELAPSE_KEY)) ?? [];
  } catch {
    // Start again with every camera off.
  }
  const cameras = new Set(Array.isArray(keys) ? keys : []);
  const save = () => localStorage.setItem(TIMELAPSE_KEY, JSON.stringify([...cameras]));
  return {
    has: (key) => cameras.has(key),
    add(key) {
      cameras.add(key);
      save();
    },
    delete(key) {
      cameras.delete(key);
      save();
    },
  };
}
const brewcam = createBrewCam({
  root: document.getElementById("brewcam-card"),
  t,
  invoke,
  installId: installId(),
  openBatchlogg: () => openExternal(DEVICES_URL),
  networkCameras: Boolean(desktop),
  timelapseCameras: savedTimelapseCameras(),
  signalWorker: desktop ? new Worker("signal-worker.js", { type: "module" }) : null,
  formatTime: (value) => new Date(value).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" }),
});
const kegScales = createKegScales({
  root: document.getElementById("keg-scales-section"),
  t,
  invoke,
  desktop: Boolean(desktop),
  locale,
  formatTemperature: (celsius) => formatTemperatureUnit(celsius, locale(), state.settings.temperatureUnit),
  formatAge: (seconds) => formatAge(seconds, STRINGS[activeLanguage()]),
  openTaproom: () => openExternal(TAPROOM_URL),
});

const rapt = createRapt({
  root: document.getElementById("rapt-card"),
  t,
  invoke,
  desktop,
  locale,
  errorKey: apiErrorKey,
  formatTemperature: (celsius) => formatTemperatureUnit(celsius, locale(), state.settings.temperatureUnit),
  formatGravity: (gravity) => formatGravityUnit(gravity, locale(), state.settings.gravityUnit),
  chooseBatchButton,
  onChange: () => renderConnectionAlert(),
});

const controllers = createControllers({
  root: document.getElementById("controllers-card"),
  t,
  invoke,
  desktop: Boolean(desktop),
  formatTemperature: (celsius) => formatTemperatureUnit(celsius, locale(), state.settings.temperatureUnit),
  // The user may have renamed the device.
  deviceName: (id) => state.devices.find((device) => device.id === id)?.name,
  receiverAddress: () => (!desktop || state.wifi?.address ? state.wifiAddress : null),
});

const g30 = createG30({
  root: document.getElementById("g30-view"),
  t,
  english: (key) => translate(STRINGS.en, key),
  formatTemperature: (celsius) => formatTemperatureUnit(celsius, locale(), state.settings.temperatureUnit),
  invoke,
  onClose: () => showView("main"),
});

function showView(view) {
  state.view = view;
  render();
  window.scrollTo(0, 0);
  if (view === "g30") {
    void g30.open();
    document.getElementById("g30-title").focus({ preventScroll: true });
  } else accountToggle.focus();
}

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
  for (const node of root.querySelectorAll("[data-i18n-placeholder]")) node.placeholder = t(node.dataset.i18nPlaceholder);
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
  brewcam.forgetBatches();
  setAccountMenuOpen(false);
  localStorage.removeItem(SESSION_KEY);
  state.session = null;
  state.loginErrorKey = errorKey;
  rapt.reset();
  g30.reset();
  controllers.reset();
  state.equipmentTests = false;
  state.view = "main";
  state.links = null;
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
  void brewcam.loadBatches();
  void brewcam.startSaved();
  void controllers.load();
  await loadDevices();
  await loadLinks();
  if (state.session) renderDevices();
  await kegScales.load();
  if (state.session) await rapt.load();
}

// Batches are chosen in Batchlogg, possibly from another computer, so they are checked regularly.
async function loadLinks() {
  const email = state.session?.email;
  if (!email) return;
  try {
    const { devices } = await invoke("device_links");
    if (state.session?.email !== email) return;
    state.links = new Map(devices.map((device) => [device.externalId, device.batchName]));
  } catch {
    // Keep the batches already shown.
    return;
  }
  for (const device of state.devices) updateDevice(device);
}

// The name of the batch a device is connected to, null when there is none and undefined when it is not known yet.
function connectedBatch(device) {
  if (desktop) return state.links ? state.links.get(device.id) ?? null : undefined;
  return state.batches.find((batch) => batch.id === device.batchId)?.name ?? null;
}

function chooseBatchButton(deviceName) {
  const button = element("button", "text-button", t("chooseBatch"));
  button.type = "button";
  button.setAttribute("aria-label", `${t("chooseBatch")}: ${deviceName}`);
  button.addEventListener("click", () => openExternal(DEVICES_URL));
  return button;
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
    return current.id === device.id && current.name === device.name
      && current.hasGravity === device.hasGravity
      && (current.targetTemperatureC === null) === (device.targetTemperatureC === null);
  });
  state.devices = next;
  if (!state.session) return;
  renderConnectionAlert();
  // New readings update cards in place so an open batch menu is not closed.
  if (sameList) {
    for (const device of next) updateDevice(device);
    return;
  }
  renderFilters();
  renderDevices();
}

async function loadWifiReceiver() {
  try {
    state.wifi = await invoke("wifi_receiver");
  } catch {
    state.wifi = { listening: false, address: null, error: "unavailable" };
  }
  if (state.wifi.address) state.wifiAddress = state.wifi.address;
  if (state.session) renderConnections();
  controllers.renderAddress();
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
  renderConnectionAlert();
}

// Connections sit below the devices, so problems with them are repeated at the top of the dashboard.
function renderConnectionAlert() {
  if (!desktop) return;
  const messages = {
    bluetooth: () => t(BLUETOOTH_ERRORS[state.bluetooth.error] ?? "bluetoothUnavailable"),
    wifi: () => t(state.wifi.listening ? "wifiNoNetwork" : "wifiReceiverFailed"),
    sync: () => t(state.sync.lastError ? apiErrorKey(state.sync.lastError) : "errorOffline"),
  };
  const problems = connectionProblems({ ...state, scaleCount: kegScales.count(), raptCount: rapt.count() });
  const text = problems.map((problem) => messages[problem]()).join("\n");
  document.getElementById("connection-alert").hidden = !text;
  const message = document.getElementById("connection-alert-message");
  // Unchanged text is left alone so screen readers do not repeat it.
  if (message.textContent !== text) message.textContent = text;
}

document.getElementById("show-connections").addEventListener("click", () => {
  const title = document.getElementById("connections-title");
  title.scrollIntoView({ block: "start" });
  title.focus({ preventScroll: true });
});

function updateTrayLanguage() {
  if (!desktop) return;
  const labels = {
    show: t("trayShow"),
    quit: t("trayQuit"),
    active: t("trayActive"),
    none: t("trayNone"),
    more: t("trayMore"),
    signedOut: t("traySignedOut"),
    connected: t("trayConnected"),
    offline: t("trayOffline"),
    offlineWaiting: t("trayOfflineWaiting"),
  };
  invoke("set_tray_language", { labels }).catch(() => {});
}

let trayCameras = "[]";
function updateTrayCameras() {
  const names = brewcam.sharedNames();
  const text = JSON.stringify(names);
  if (!desktop || text === trayCameras) return;
  trayCameras = text;
  invoke("set_tray_cameras", { names }).catch(() => {});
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

// These devices do not report a battery voltage.
function updateDevice(device) {
  const refs = deviceRefs.get(device.id);
  if (!refs) return;
  const missing = t("valueMissing");
  refs.gravity.textContent = typeof device.gravity === "number"
    ? formatGravityUnit(device.gravity, locale(), state.settings.gravityUnit)
    : missing;
  refs.temperature.textContent = typeof device.temperatureC === "number"
    ? formatTemperatureUnit(device.temperatureC, locale(), state.settings.temperatureUnit)
    : missing;
  if (typeof device.targetTemperatureC === "number") {
    refs.extra.textContent = formatTemperatureUnit(device.targetTemperatureC, locale(), state.settings.temperatureUnit);
  } else if (device.transport === "bluetooth") refs.extra.textContent = typeof device.rssi === "number" ? `${device.rssi} dBm` : missing;
  else refs.extra.textContent = typeof device.batteryV === "number" ? formatVoltage(device.batteryV, locale()) : missing;
  refs.lastSeen.textContent = formatAge(device.secondsAgo, STRINGS[activeLanguage()]);
  const batchName = connectedBatch(device);
  refs.upload.textContent = batchName ? t("uploadsOn", { batch: batchName }) : batchName === null ? t("uploadsOff") : "";
  refs.item.classList.toggle("is-unassigned", batchName === null);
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
    const hasTarget = typeof device.targetTemperatureC === "number";
    const extra = stat(hasTarget ? "targetTemperature" : device.transport === "bluetooth" ? "signal" : "battery");
    const lastSeen = stat("lastSeen");
    if (device.hasGravity !== false) stats.append(gravity.wrapper);
    stats.append(temperature.wrapper);
    // A controller has neither a battery nor a signal to show.
    if (hasTarget || device.hasGravity !== false) stats.append(extra.wrapper);
    stats.append(lastSeen.wrapper);

    const upload = element("p", "upload-state");
    const choose = chooseBatchButton(device.name);
    const details = element("button", "text-button", t("deviceDetails"));
    details.type = "button";
    details.addEventListener("click", () => openDeviceDetails(device.id));

    const actions = element("div", "device-actions");
    actions.append(choose, details);
    item.append(head, stats, upload, actions);
    devicesList.append(item);
    deviceRefs.set(device.id, { gravity: gravity.value, temperature: temperature.value, extra: extra.value, lastSeen: lastSeen.value, upload, item, warnings });
    updateDevice(device);
  }
}

function recordSimulatedPreviewReading() {
  if (state.syncOnline) {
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
    renderConnectionAlert();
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

function setAccountMenuOpen(open) {
  accountMenu.hidden = !open;
  accountToggle.setAttribute("aria-expanded", String(open));
}

accountToggle.addEventListener("click", () => setAccountMenuOpen(accountMenu.hidden));
account.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || accountMenu.hidden) return;
  setAccountMenuOpen(false);
  accountToggle.focus();
});
account.addEventListener("focusout", (event) => {
  if (event.relatedTarget && !account.contains(event.relatedTarget)) setAccountMenuOpen(false);
});
document.addEventListener("pointerdown", (event) => {
  if (!account.contains(event.target)) setAccountMenuOpen(false);
});

function renderAccount() {
  signedInAs.textContent = t("signedInAs", { email: state.session.email });
  const source = state.session.avatarUrl ?? DEFAULT_AVATAR;
  // Only reload when the picture changes, so a failed image keeps its fallback between renders.
  if (accountAvatar.dataset.source === source) return;
  accountAvatar.dataset.source = source;
  accountAvatar.src = source;
}

accountAvatar.addEventListener("error", () => {
  if (accountAvatar.getAttribute("src") !== DEFAULT_AVATAR) accountAvatar.src = DEFAULT_AVATAR;
});

function renderDashboard() {
  applyText(dashboardView);
  applyText(deviceDialog);
  applyText(settingsDialog);
  applyText(guidesDialog);
  renderUpdate();
  renderSimulationStatus();
  renderConnections();
  brewcam.render();
  languageSelect.value = state.language;
  renderAccount();
  renderFilters();
  renderDevices();
  kegScales.render();
  rapt.render();
  controllers.render();
  renderSync();
}

function render() {
  document.documentElement.lang = activeLanguage();
  const signedIn = Boolean(state.session);
  applyAccent(signedIn ? state.session.accentColor : null);
  loginView.hidden = signedIn;
  dashboardView.hidden = !signedIn;
  document.getElementById("open-g30").hidden = !state.equipmentTests;
  document.getElementById("g30-view").hidden = state.view !== "g30";
  document.getElementById("main-view").hidden = state.view === "g30";
  if (signedIn) {
    renderDashboard();
    if (state.view === "g30") g30.render();
  }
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
    state.equipmentTests = account.equipmentTests === true;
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
    document.getElementById("devices-title").focus({ preventScroll: true });
  };

  if (desktop) {
    invoke("connect_login", { email: loginEmail.value.trim(), password: loginPassword.value })
      .then((session) => {
        finishLogin({ email: session.account.email ?? loginEmail.value, accentColor: session.account.accentColor, avatarUrl: session.account.avatarUrl, equipmentTests: session.account.equipmentTests });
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

document.getElementById("open-g30").addEventListener("click", () => {
  setAccountMenuOpen(false);
  showView("g30");
});
document.getElementById("open-settings").addEventListener("click", () => {
  setAccountMenuOpen(false);
  // The dialog returns focus here when it closes.
  accountToggle.focus();
  openSettings();
});
document.getElementById("close-settings-dialog").addEventListener("click", () => settingsDialog.close());
document.getElementById("cancel-settings").addEventListener("click", () => settingsDialog.close());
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

// Shows one guide, or the list of devices when no guide is chosen.
function renderGuides(guideId) {
  const guides = GUIDES[state.language];
  const guide = guides.find((candidate) => candidate.id === guideId);
  const title = document.getElementById("guides-title");
  const body = document.getElementById("guides-body");
  title.textContent = guide ? guide.title : t("guidesTitle");
  document.getElementById("guides-back").hidden = !guide;
  if (guide) {
    const steps = element("ol", "guide-steps");
    steps.append(...guide.steps.map((step) => element("li", "", step)));
    body.replaceChildren(element("p", "muted", guide.intro), steps, element("p", "guide-help", guide.help));
  } else {
    const list = element("ul", "guide-list");
    for (const item of guides) {
      const button = element("button", "guide-link");
      button.type = "button";
      button.append(element("span", "", item.title), element("span", "muted", item.connection));
      button.addEventListener("click", () => renderGuides(item.id));
      const row = element("li");
      row.append(button);
      list.append(row);
    }
    body.replaceChildren(list);
  }
  guidesDialog.scrollTop = 0;
  if (guidesDialog.open) title.focus();
}

for (const button of document.querySelectorAll("[data-guide]")) {
  button.addEventListener("click", () => {
    renderGuides(button.dataset.guide);
    guidesDialog.showModal();
  });
}
document.getElementById("controllers-guide").addEventListener("click", () => {
  renderGuides(controllers.kind());
  guidesDialog.showModal();
});
document.getElementById("guides-back").addEventListener("click", () => renderGuides());
document.getElementById("close-guides").addEventListener("click", () => guidesDialog.close());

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
  recordSimulatedPreviewReading();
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
    state.queuedReadings = state.devices.length;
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
  updateTrayCameras();
  if (!desktop) {
    if (state.syncOnline) state.previewLastUploadAt = Date.now();
    else state.queuedReadings += state.devices.length;
  }
  renderSync();
}, TICK_SECONDS * 1000);

setInterval(() => {
  if (state.session) renderLastSync();
}, 1000);

if (desktop) {
  const refreshLinks = () => {
    if (document.hidden || !state.session) return;
    void loadLinks();
    void kegScales.loadLinks();
    void brewcam.loadBatches();
  };
  setInterval(refreshLinks, LINKS_REFRESH_MS);
  // The user has often just chosen a batch in the browser.
  window.addEventListener("focus", refreshLinks);
  for (const node of document.querySelectorAll("[data-preview-only]")) node.hidden = true;
  document.getElementById("sync-note").dataset.i18n = "syncDesktopNote";
  for (const node of document.querySelectorAll("[data-desktop-only]")) node.hidden = false;
  const events = window.__TAURI__.event;
  events.listen("connect://sync", (event) => {
    state.sync = event.payload;
    renderSync();
  });
  events.listen("connect://devices", (event) => showDeviceRecords(event.payload));
  events.listen("connect://controllers", (event) => controllers.show(event.payload));
  events.listen("connect://g30", (event) => void g30.add(event.payload));
  events.listen("connect://scales", (event) => kegScales.show(event.payload));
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
  window.__TAURI__.app.getVersion()
    .then((version) => {
      const label = document.getElementById("app-version");
      label.textContent = `v${version}`;
      label.hidden = false;
    })
    .catch((error) => console.error("Could not read the Connect version:", error));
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
      saveSession({ email: session.account.email ?? state.session?.email ?? "", accentColor: session.account.accentColor, avatarUrl: session.account.avatarUrl });
      if (!state.session) {
        localStorage.removeItem(SESSION_KEY);
        return;
      }
      state.equipmentTests = session.account.equipmentTests === true;
      render();
      loadBatches();
    })
    .catch((error) => signOutView(apiErrorKey(error)));
} else document.getElementById("brewcam-card").hidden = true;

render();
