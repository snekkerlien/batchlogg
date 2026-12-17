import { kegScaleBatteryPercent } from "./model.js";

// Keg scales sit under a taproom keg or gas cylinder. Connect sends their weight to Batchlogg,
// which works out how much is left from the container's empty weight.
const PREVIEW_CONTAINERS = [
  { id: "preview-keg", kind: "keg", name: "Keg 1", status: "on_tap", hasTare: true },
  { id: "preview-gas", kind: "gas", name: "CO2 kegerator", status: "in_use", hasTare: false },
];
const PREVIEW_SCALES = [
  {
    externalId: "kegscale-preview",
    name: "KegScale 8366",
    containerId: "preview-keg",
    needsTare: false,
    latest: { weightKg: 17.432, temperatureC: 4.2, batteryV: 3.97, rssi: -68, atMs: Date.now() },
  },
];

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function createKegScales({ root, t, invoke, desktop, locale, formatTemperature, formatAge }) {
  const list = root.querySelector("#keg-scales");
  const count = root.querySelector("#keg-scales-count");
  const empty = root.querySelector("#keg-scales-empty");
  let scales = desktop ? [] : PREVIEW_SCALES;
  let containers = desktop ? [] : PREVIEW_CONTAINERS;
  let taproomAvailable = !desktop;

  const containerName = (id) => containers.find((container) => container.id === id)?.name;
  const formatWeight = (kg) =>
    `${new Intl.NumberFormat(locale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(kg)} kg`;

  async function load() {
    if (!desktop) return render();
    try {
      scales = await invoke("connect_scales");
    } catch {
      // Keep the scales already shown.
    }
    try {
      containers = await invoke("connect_taproom");
      taproomAvailable = true;
    } catch {
      containers = [];
      taproomAvailable = false;
    }
    render();
  }

  function show(records) {
    const same = records.length === scales.length && records.every((record, index) => {
      const current = scales[index];
      return current.externalId === record.externalId && current.name === record.name &&
        current.containerId === record.containerId && current.needsTare === record.needsTare;
    });
    scales = records;
    if (same) update();
    else render();
  }

  const refs = new Map();

  // Updates readings in place so an open keg menu is not closed by a new broadcast.
  function update() {
    const now = Date.now();
    const missing = t("valueMissing");
    for (const scale of scales) {
      const ref = refs.get(scale.externalId);
      if (!ref) continue;
      const { latest } = scale;
      ref.weight.textContent = formatWeight(latest.weightKg);
      ref.temperature.textContent = typeof latest.temperatureC === "number" ? formatTemperature(latest.temperatureC) : missing;
      const batteryPercent = kegScaleBatteryPercent(latest.batteryV);
      ref.battery.textContent = batteryPercent === null
        ? missing
        : new Intl.NumberFormat(locale(), { style: "percent", maximumFractionDigits: 0 }).format(batteryPercent / 100);
      ref.lastSeen.textContent = formatAge(Math.max(0, (now - latest.atMs) / 1000));
    }
  }

  function statusText(scale) {
    const name = containerName(scale.containerId);
    if (!name) return t("kegScaleNotSending");
    if (scale.needsTare) return t("kegScaleNeedsTare", { name });
    return t("kegScaleSending", { name });
  }

  function containerSelect(scale) {
    const select = element("select");
    select.append(new Option(t(containers.length ? "kegScaleNoContainer" : "kegScaleNoContainers"), ""));
    for (const [kind, labelKey] of [["keg", "kegScaleKegs"], ["gas", "kegScaleGas"]]) {
      const group = document.createElement("optgroup");
      group.label = t(labelKey);
      for (const container of containers.filter((candidate) => candidate.kind === kind)) {
        const label = container.hasTare ? container.name : t("kegScaleMissingTare", { name: container.name });
        group.append(new Option(label, container.id));
      }
      if (group.children.length) select.append(group);
    }
    select.value = containerName(scale.containerId) ? scale.containerId : "";
    select.addEventListener("change", async () => {
      const containerId = select.value || null;
      if (desktop) {
        select.disabled = true;
        try {
          await invoke("assign_scale", { externalId: scale.externalId, containerId });
          scales = await invoke("connect_scales");
        } catch {
          select.value = scale.containerId ?? "";
          return;
        } finally {
          select.disabled = false;
        }
      } else {
        scales = scales.map((candidate) => ({
          ...candidate,
          containerId: candidate.externalId === scale.externalId
            ? containerId
            : candidate.containerId === containerId ? null : candidate.containerId,
        }));
      }
      render();
    });
    return select;
  }

  function nameInput(scale) {
    const input = element("input", "scale-name");
    input.value = scale.name;
    input.maxLength = 80;
    input.setAttribute("aria-label", t("kegScaleName"));
    input.addEventListener("change", async () => {
      const name = input.value.trim();
      if (!name) {
        input.value = scale.name;
        return;
      }
      if (desktop) {
        try {
          await invoke("rename_scale", { externalId: scale.externalId, name });
        } catch {
          input.value = scale.name;
          return;
        }
      }
      scale.name = name;
    });
    return input;
  }

  function stat(labelKey) {
    const wrapper = element("div", "stat");
    const value = element("dd");
    wrapper.append(element("dt", "", t(labelKey)), value);
    return { wrapper, value };
  }

  function render() {
    root.hidden = !taproomAvailable && scales.length === 0;
    count.textContent = t("kegScalesCount", { count: scales.length });
    empty.hidden = scales.length !== 0;
    list.hidden = scales.length === 0;
    list.replaceChildren();
    refs.clear();
    for (const scale of scales) {
      const item = element("li", "card device");
      item.classList.toggle("is-unassigned", !containerName(scale.containerId));
      const head = element("div", "card-head");
      const title = element("div");
      title.append(nameInput(scale), element("p", "muted device-model", "KegMaster KegScale KS-1"));
      head.append(title, element("span", "badge badge-bluetooth", t("bluetoothTitle")));

      const weight = stat("kegScaleWeight");
      const temperature = stat("temperature");
      const battery = stat("kegScaleBatteryEstimate");
      const lastSeen = stat("lastSeen");
      const stats = element("dl", "stats");
      stats.append(weight.wrapper, temperature.wrapper, battery.wrapper, lastSeen.wrapper);
      refs.set(scale.externalId, {
        weight: weight.value,
        temperature: temperature.value,
        battery: battery.value,
        lastSeen: lastSeen.value,
      });

      const assign = element("label", "assign");
      assign.append(element("span", "", t("kegScaleContainer")), containerSelect(scale));
      const upload = element("p", scale.needsTare ? "upload-state sync-error" : "upload-state", statusText(scale));

      const forget = element("button", "text-button", t("kegScaleForget"));
      forget.type = "button";
      forget.addEventListener("click", async () => {
        if (desktop) {
          try {
            await invoke("forget_scale", { externalId: scale.externalId });
          } catch {
            return;
          }
        }
        scales = scales.filter((candidate) => candidate.externalId !== scale.externalId);
        render();
      });

      item.append(head, stats, assign, upload, forget);
      list.append(item);
    }
    update();
  }

  return { load, show, render, update };
}
