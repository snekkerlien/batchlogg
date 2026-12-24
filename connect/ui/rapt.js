// RAPT devices send readings straight to Batchlogg. Connect creates the address they send to, lists
// the devices Batchlogg has heard from. Their batch is chosen in Batchlogg.
const REFRESH_MS = 5 * 60 * 1000;
const EMPTY = { address: null, lastReceivedAt: null, problem: null, devices: [] };
const PREVIEW_ADDRESS = "https://batchlogg.com/api/rapt/stream/preview";

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function createRapt({ root, t, invoke, desktop, locale, errorKey, formatTemperature, formatGravity, chooseBatchButton, onChange }) {
  const find = (id) => root.querySelector(`#rapt-${id}`);
  const list = find("devices");
  let settings = EMPTY;
  let loaded = !desktop;
  let busy = false;
  let messageKey = "";
  let failedKey = "";
  // "replace" or "delete" while the user is asked to confirm it.
  let confirming = null;
  // Raised on sign-out so a late answer for the previous account is dropped.
  let session = 0;

  const formatTime = (value) => new Date(value).toLocaleString(locale(), { dateStyle: "short", timeStyle: "short" });

  function previewRequest(command, args) {
    if (command === "create_rapt_address") {
      const at = new Date().toISOString();
      return {
        ...settings,
        address: `${PREVIEW_ADDRESS}${args.replace ? "-2" : ""}`,
        lastReceivedAt: at,
        devices: settings.devices.length ? settings.devices : [
          { id: "preview-pill", name: "RAPT 3F2A", batchName: null, gravity: 1.048, temperatureC: 19.2, lastReceivedAt: at },
          { id: "preview-controller", name: "RAPT 77C1", batchName: null, gravity: null, temperatureC: 18, lastReceivedAt: at },
        ],
      };
    }
    return command === "delete_rapt_address" ? EMPTY : settings;
  }

  async function request(command, args = {}) {
    if (busy) return;
    const started = session;
    busy = true;
    messageKey = "";
    failedKey = "";
    render();
    try {
      const next = desktop ? await invoke(command, args) : previewRequest(command, args);
      if (started !== session) return;
      settings = next;
      loaded = true;
    } catch (error) {
      if (started !== session) return;
      failedKey = errorKey(error);
    }
    busy = false;
    render();
    onChange();
  }

  function reset() {
    session += 1;
    settings = EMPTY;
    loaded = !desktop;
    busy = false;
    messageKey = "";
    failedKey = "";
    confirming = null;
    render();
  }

  function renderDevice(device) {
    const item = element("li", "brewcam-slot");
    const readings = [
      t(device.gravity === null ? "raptController" : "raptPill"),
      ...(device.gravity === null ? [] : [formatGravity(device.gravity)]),
      ...(device.temperatureC === null ? [] : [formatTemperature(device.temperatureC)]),
    ];
    item.append(
      element("h4", "", device.name),
      element("p", "muted device-model", readings.join(" · ")),
      element("p", "hint", t("raptLastReading", { time: formatTime(device.lastReceivedAt) })),
      element("p", "upload-state", device.batchName ? t("uploadsOn", { batch: device.batchName }) : t("uploadsOff")),
      chooseBatchButton(device.name),
    );
    return item;
  }

  function render() {
    const { address } = settings;
    find("create").hidden = !loaded || Boolean(address);
    find("setup").hidden = !address;
    find("address").textContent = address ?? "";
    find("problem").hidden = !settings.problem;
    find("problem").textContent = settings.problem ? t("raptProblem", { details: settings.problem }) : "";
    find("last").textContent = settings.lastReceivedAt
      ? t("raptLastMessage", { time: formatTime(settings.lastReceivedAt) })
      : t("raptNoMessages");
    find("refresh").hidden = loaded ? !address : !failedKey;
    for (const id of ["create", "replace", "delete", "confirm-ok", "refresh"]) find(id).disabled = busy;
    find("error").textContent = failedKey ? t(failedKey) : "";
    find("status").textContent = messageKey ? t(messageKey) : "";
    find("manage").hidden = Boolean(confirming);
    find("confirm").hidden = !confirming;
    find("confirm-text").textContent = confirming ? t(confirming === "delete" ? "raptDeleteWarning" : "raptReplaceWarning") : "";
    find("confirm-ok").textContent = confirming ? t(confirming === "delete" ? "raptDeleteConfirm" : "raptReplaceConfirm") : "";
    list.replaceChildren(...settings.devices.map(renderDevice));
  }

  const load = () => request("rapt_settings");
  const askToConfirm = (action) => {
    confirming = action;
    render();
    find("confirm-cancel").focus();
  };
  const closeConfirm = () => {
    const action = confirming;
    confirming = null;
    render();
    find(settings.address ? action : "create").focus();
  };
  find("create").addEventListener("click", () => request("create_rapt_address", { replace: false }));
  find("refresh").addEventListener("click", load);
  find("replace").addEventListener("click", () => askToConfirm("replace"));
  find("delete").addEventListener("click", () => askToConfirm("delete"));
  find("confirm-cancel").addEventListener("click", closeConfirm);
  find("confirm-ok").addEventListener("click", async () => {
    if (confirming === "delete") await request("delete_rapt_address");
    else await request("create_rapt_address", { replace: true });
    if (confirming) closeConfirm();
  });
  find("copy").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(settings.address);
      messageKey = "raptAddressCopied";
      failedKey = "";
    } catch {
      messageKey = "";
      failedKey = "raptCopyFailed";
    }
    render();
  });
  // A focused button is left alone, because rendering again would replace it.
  if (desktop) setInterval(() => {
    if (settings.address && !root.contains(document.activeElement)) load();
  }, REFRESH_MS);

  return { load, render, reset, count: () => settings.devices.length };
}
