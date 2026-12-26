// Listens to a Grainfather G30 to learn what it says over Bluetooth. Only for developers and moderators.
// Nothing is sent to the G30: the buttons only write down what was done on the G30 itself.
export const G30_NOTES = [
  "g30NoteTempUp",
  "g30NoteTempDown",
  "g30NoteHeatOn",
  "g30NoteHeatOff",
  "g30NotePumpOn",
  "g30NotePumpOff",
  "g30NoteTimerStart",
  "g30NoteTimerStop",
];
const SHOWN_ENTRIES = 60;

/** Local date and time for the file name, such as 2026-12-26 14-05-09. */
export function fileStamp(date) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
    `${pad(date.getHours())}-${pad(date.getMinutes())}-${pad(date.getSeconds())}`;
}

// What the controller's messages mean, from the community's notes. Not confirmed on every G30 version.
export function decodeG30(text) {
  const message = /"([^"]*)"$/.exec(text)?.[1].trim() ?? "";
  const values = message.slice(1).split(",").map((value) => (value.trim() === "" ? NaN : Number(value)));
  const known = (...indexes) => indexes.every((index) => Number.isFinite(values[index]));
  if (message[0] === "X" && known(0, 1)) return { target: values[0], temperature: values[1] };
  if (message[0] === "Y" && known(0, 1)) return { heating: values[0] === 1, pump: values[1] === 1 };
  if (message[0] === "T" && known(0, 1, 2)) return { timer: values[0] === 1 ? { left: values[1], total: values[2] } : null };
  if (message[0] === "W" && known(0)) return { power: values[0] };
  if (message[0] === "V" && known(1)) return { fahrenheit: values[1] === 0 };
  return {};
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function createG30({ root, t, english, formatTemperature, invoke, onClose }) {
  const get = (name) => root.querySelector(`#g30-${name}`);
  let devices = null;
  let busy = "";
  let errorKey = "";
  let connected = false;
  let file = null;
  let entries = [];
  let deviceName = "";
  let values = {};

  const errorKeyFor = (error) => (typeof error === "string" && error.startsWith("g30") ? error : "g30ConnectFailed");

  function decode(list) {
    for (const entry of list) if (entry.kind === "message") values = { ...values, ...decodeG30(entry.text) };
  }

  // The unit is not known until the controller has sent it.
  function degrees(value) {
    if (value === undefined) return t("valueMissing");
    if (values.fahrenheit === undefined) return `${value}°`;
    return formatTemperature(values.fahrenheit ? ((value - 32) * 5) / 9 : value);
  }

  function renderValues() {
    const onOff = (value) => (value === undefined ? t("valueMissing") : t(value ? "g30On" : "g30Off"));
    const heating = values.heating && values.power !== undefined ? `${t("g30On")} (${values.power} %)` : onOff(values.heating);
    const timer = values.timer ? t("g30TimerLeft", values.timer) : values.timer === null ? t("g30Off") : t("valueMissing");
    get("values").hidden = !connected || Object.keys(values).length === 0;
    get("values").replaceChildren(...[
      ["temperature", degrees(values.temperature)],
      ["targetTemperature", degrees(values.target)],
      ["g30Heating", heating],
      ["g30Pump", onOff(values.pump)],
      ["g30Timer", timer],
    ].map(([label, value]) => {
      const stat = element("div", "stat");
      stat.append(element("dt", "", t(label)), element("dd", "", value));
      return stat;
    }));
  }

  function renderEntries() {
    renderValues();
    get("log").replaceChildren(...entries.slice(-SHOWN_ENTRIES).reverse().map((entry) => {
      const row = element("li", `g30-entry g30-${entry.kind}`);
      row.append(element("span", "muted", entry.seconds.toFixed(1)), element("span", "", entry.text));
      return row;
    }));
    get("log-empty").hidden = entries.some((entry) => entry.kind === "message");
  }

  function render() {
    const badge = get("status");
    badge.className = `badge ${connected ? "badge-bluetooth" : "badge-idle"}`;
    badge.textContent = t(connected ? "g30Connected" : "g30NotConnected");
    get("find-card").hidden = connected;
    get("record-card").hidden = !connected && !file;
    get("notes").hidden = !connected;
    get("stop").hidden = !connected;
    get("stop").disabled = Boolean(busy);
    get("scan").disabled = Boolean(busy);
    get("scan").textContent = t(busy === "scan" ? "g30Searching" : devices ? "g30SearchAgain" : "g30Search");
    get("error").textContent = errorKey ? t(errorKey) : "";
    get("none").hidden = !devices || devices.length > 0 || Boolean(busy);
    get("file").textContent = file ?? "";
    get("devices").replaceChildren(...(devices ?? []).map((device) => {
      const button = element("button", "guide-link");
      button.type = "button";
      button.disabled = Boolean(busy);
      const label = busy === device.address
        ? t("g30Connecting")
        : t(device.likely ? "g30Likely" : "g30Other", { rssi: device.rssi });
      button.append(element("span", "", device.name), element("span", "muted", label));
      button.addEventListener("click", () => void listen(device));
      const row = element("li");
      row.append(button);
      return row;
    }));
    renderEntries();
  }

  function show(status) {
    ({ connected, file, entries } = status);
    decode(entries);
  }

  async function run(name, action) {
    if (busy) return;
    busy = name;
    errorKey = "";
    render();
    try {
      await action();
    } catch (error) {
      errorKey = errorKeyFor(error);
    } finally {
      busy = "";
      render();
    }
  }

  const scan = () => run("scan", async () => {
    devices = await invoke("g30_scan");
  });

  const listen = (device) => run(device.address, async () => {
    values = {};
    deviceName = device.name;
    show(await invoke("g30_listen", {
      address: device.address,
      randomAddress: device.randomAddress,
      name: deviceName,
      stamp: fileStamp(new Date()),
    }));
  });

  const stop = () => run("stop", async () => {
    await invoke("g30_stop");
    show(await invoke("g30_status"));
  });

  async function note(text) {
    try {
      await invoke("g30_note", { note: text });
      errorKey = "";
      get("noted").textContent = t("g30Noted", { note: text });
      return true;
    } catch (error) {
      errorKey = errorKeyFor(error);
      return false;
    } finally {
      get("error").textContent = errorKey ? t(errorKey) : "";
    }
  }

  function renderNotes() {
    get("note-buttons").replaceChildren(...G30_NOTES.map((key) => {
      const button = element("button", "button-secondary", t(key));
      button.type = "button";
      // The file is always in English.
      button.addEventListener("click", () => void note(english(key)));
      return button;
    }));
  }

  get("scan").addEventListener("click", () => void scan());
  get("stop").addEventListener("click", () => void stop());
  get("back").addEventListener("click", onClose);
  get("show-file").addEventListener("click", () => {
    invoke("g30_show_file").catch((error) => {
      errorKey = errorKeyFor(error);
      render();
    });
  });
  get("note-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const input = get("note");
    const text = input.value.trim();
    if (text && await note(text)) input.value = "";
  });

  return {
    async open() {
      errorKey = "";
      get("noted").textContent = "";
      renderNotes();
      render();
      try {
        show(await invoke("g30_status"));
      } catch {
        // Nothing has been recorded yet.
      }
      render();
    },
    render() {
      renderNotes();
      render();
    },
    /** A new line in the recording. */
    async add(entry) {
      if (busy) return;
      decode([entry]);
      entries = [...entries, entry].slice(-SHOWN_ENTRIES);
      renderEntries();
      // The connection may have been lost.
      if (entry.kind !== "info") return;
      show(await invoke("g30_status"));
      render();
    },
    reset() {
      devices = null;
      errorKey = "";
      connected = false;
      file = null;
      entries = [];
      values = {};
      get("noted").textContent = "";
    },
  };
}
