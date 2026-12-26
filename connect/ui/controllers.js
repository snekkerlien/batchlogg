// Temperature controllers. Connect reads an Inkbird and a Brewblox server itself, while BrewPiLess sends
// its readings here. None of them can be changed from Connect.
export const BREWPILESS_FORMAT =
  '{"name":"BrewPiLess","tempUnit":"C","beerTemp":%b,"beerSet":%B,"fridgeTemp":%f,"fridgeSet":%F,"gravity":%g}';
const ERRORS = [
  "controllerInvalidAddress",
  "controllerUnreachable",
  "controllerNoTemperature",
  "controllerNotSaved",
  "controllerTooMany",
  "inkbirdInvalidId",
  "inkbirdInvalidKey",
  "inkbirdNoAnswer",
  "inkbirdKeyMissing",
  "inkbirdSensorFault",
  "brewbloxRefused",
  "brewbloxNoAnswer",
  "brewbloxNoSensors",
];
const MODELS = { inkbird: "Inkbird ITC-308 Wi-Fi", brewblox: "Brewblox" };

export function controllerErrorKey(code) {
  return ERRORS.includes(code) ? code : "controllerUnreachable";
}

/** "spark-one/Beer Sensor/value[degC]" is shown as "Beer Sensor · value · spark-one". */
export function sensorLabel(key) {
  const [service, ...parts] = key.split("/");
  const last = (parts.pop() ?? "").replace(/\[[^\]]*\]$/, "");
  return [...parts, last, service].filter(Boolean).join(" · ");
}

/** The sensor and setpoint a brewer most likely wants, from their names. */
export function suggestSensors(sensors) {
  const find = (pattern) => sensors.find(({ key }) => pattern.test(key))?.key ?? "";
  return {
    temperature: find(/beer.*sensor.*\/value\[/i) || find(/beer.*\/value\[/i) || find(/\/value\[/i) || sensors[0]?.key || "",
    target: find(/beer.*\/(desiredSetting|setting|storedSetting)\[/i),
  };
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function createControllers({ root, t, invoke, desktop, formatTemperature, deviceName, receiverAddress }) {
  const get = (name) => root.querySelector(`#controllers-${name}`);
  const form = get("form");
  let controllers = [];
  let sensors = null;
  let open = false;
  let busy = "";
  let errorKey = "";
  let statusKey = "";
  // Raised on sign-out so a late answer is dropped.
  let session = 0;

  const kind = () => get("kind").value;

  function renderList() {
    get("list").hidden = controllers.length === 0;
    get("list").replaceChildren(...controllers.map((controller) => {
      const name = deviceName(controller.id) ?? controller.name;
      const row = element("li", "brewcam-slot");
      const state = controller.connected === null ? "controllerConnecting" : controller.connected ? "controllerConnected" : controllerErrorKey(controller.error);
      const remove = element("button", "text-button", t("controllerRemove"));
      remove.type = "button";
      remove.disabled = Boolean(busy);
      remove.setAttribute("aria-label", `${t("controllerRemove")}: ${name}`);
      remove.addEventListener("click", () => void run("remove", async () => {
        controllers = await invoke("forget_controller", { id: controller.id });
        statusKey = "controllerRemoved";
      }));
      row.append(
        element("strong", "", name),
        element("span", "muted", MODELS[controller.kind] ?? controller.kind),
        element("span", controller.connected === false ? "hint sync-error" : "hint", t(state)),
        remove,
      );
      return row;
    }));
  }

  function renderAddress() {
    const address = receiverAddress();
    get("url").textContent = address ? address.replace(/\/readings\/?$/, "/brewpiless") : t("valueMissing");
  }

  function renderSensors() {
    get("sensors").hidden = !sensors;
    if (!sensors) return;
    const options = () => sensors.map(({ key, valueC }) => {
      const option = element("option", "", `${sensorLabel(key)} (${formatTemperature(valueC)})`);
      option.value = key;
      return option;
    });
    const none = element("option", "", t("controllersNoTarget"));
    none.value = "";
    const suggested = suggestSensors(sensors);
    for (const [name, list] of [["temperature", options()], ["target", [none, ...options()]]]) {
      const select = get(name);
      const chosen = select.value;
      select.replaceChildren(...list);
      select.value = chosen && sensors.some(({ key }) => key === chosen) ? chosen : suggested[name];
    }
  }

  function render() {
    renderList();
    renderAddress();
    get("format").textContent = BREWPILESS_FORMAT;
    get("open").hidden = open;
    form.hidden = !open;
    get("brewpiless").hidden = kind() !== "brewpiless";
    get("fields").hidden = kind() === "brewpiless";
    get("inkbird").hidden = kind() !== "inkbird";
    get("brewblox").hidden = kind() !== "brewblox";
    renderSensors();
    get("search").textContent = t(busy === "search" ? "controllersSearching" : "controllersSearch");
    get("add").textContent = t(busy === "add" ? "controllersAdding" : "controllersAdd");
    get("add").hidden = kind() === "brewpiless" || (kind() === "brewblox" && !sensors);
    for (const control of form.elements) control.disabled = Boolean(busy);
    get("error").textContent = errorKey ? t(errorKey) : "";
    get("status").textContent = statusKey ? t(statusKey) : "";
  }

  async function run(name, action) {
    if (busy) return;
    const started = session;
    busy = name;
    errorKey = "";
    statusKey = "";
    render();
    try {
      await action(() => started === session);
    } catch (error) {
      if (started === session) errorKey = controllerErrorKey(error);
    } finally {
      if (started === session) {
        busy = "";
        render();
      }
    }
  }

  const search = () => run("search", async (current) => {
    sensors = null;
    const found = await invoke("find_brewblox_sensors", { address: get("address").value });
    if (current()) sensors = found;
  });

  const add = () => run("add", async (current) => {
    const shared = { kind: kind(), name: get("name").value, address: get("address").value };
    const controller = kind() === "inkbird"
      ? { ...shared, deviceId: get("device-id").value, localKey: get("local-key").value }
      : { ...shared, temperature: get("temperature").value, target: get("target").value || null };
    const list = await invoke("add_controller", { controller });
    if (!current()) return;
    controllers = list;
    close();
    statusKey = "controllerAdded";
  });

  function close() {
    open = false;
    sensors = null;
    errorKey = "";
    form.reset();
  }

  get("open").addEventListener("click", () => {
    open = true;
    statusKey = "";
    render();
    get("kind").focus();
  });
  get("cancel").addEventListener("click", () => {
    close();
    render();
    get("open").focus();
  });
  get("kind").addEventListener("change", () => {
    sensors = null;
    errorKey = "";
    render();
  });
  // Sensors from another server no longer count.
  get("address").addEventListener("input", () => {
    if (!sensors) return;
    sensors = null;
    render();
  });
  get("search").addEventListener("click", () => void search());
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (kind() === "brewblox" && !sensors) void search();
    else if (kind() !== "brewpiless") void add();
  });
  for (const button of root.querySelectorAll("[data-copy]")) {
    button.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(document.getElementById(button.dataset.copy).textContent);
        statusKey = "controllersCopied";
      } catch {
        statusKey = "addressCopyFailed";
      }
      get("status").textContent = t(statusKey);
    });
  }

  return {
    kind,
    render,
    renderAddress,
    async load() {
      if (!desktop) return;
      try {
        controllers = await invoke("temperature_controllers");
      } catch {
        // Keep the controllers already shown.
      }
      renderList();
    },
    /** One controller was connected or lost. */
    show(change) {
      controllers = controllers.map((controller) => (
        controller.id === change.id ? { ...controller, connected: change.connected, error: change.error } : controller
      ));
      renderList();
    },
    reset() {
      session += 1;
      controllers = [];
      busy = "";
      statusKey = "";
      close();
    },
  };
}
