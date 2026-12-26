import { kegScaleBatteryPercent } from "./model.js";

// Keg scales sit under a taproom keg or gas cylinder. Connect sends their weight to Batchlogg,
// which works out how much is left from the container's empty weight. A flow meter such as a
// Kegtron says how many litres are left instead.
const PREVIEW_LINKS = [{ externalId: "kegscale-preview", containerName: "Keg 1", hasTare: true }];
const PREVIEW_SCALES = [
  {
    externalId: "kegscale-preview",
    name: "KegScale 8366",
    latest: { weightKg: 17.432, temperatureC: 4.2, batteryV: 3.97, rssi: -68, atMs: Date.now() },
  },
];

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function createKegScales({ root, t, invoke, desktop, locale, formatTemperature, formatAge, openTaproom }) {
  const list = root.querySelector("#keg-scales");
  const count = root.querySelector("#keg-scales-count");
  const empty = root.querySelector("#keg-scales-empty");
  let scales = desktop ? [] : PREVIEW_SCALES;
  let links = desktop ? [] : PREVIEW_LINKS;
  let linksKnown = !desktop;
  let taproomAvailable = !desktop;

  const linkOf = (scale) => links.find((link) => link.externalId === scale.externalId);
  const formatWeight = (kg) =>
    `${new Intl.NumberFormat(locale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(kg)} kg`;

  async function load() {
    if (!desktop) return render();
    links = [];
    linksKnown = false;
    try {
      scales = await invoke("connect_scales");
    } catch {
      // Keep the scales already shown.
    }
    render();
    await loadLinks();
  }

  // The keg on each scale is chosen in the Taproom, possibly from another computer.
  async function loadLinks() {
    try {
      const taproom = await invoke("connect_taproom");
      taproomAvailable = taproom.available;
      links = taproom.scales ?? [];
      linksKnown = true;
    } catch {
      // Keep the kegs already shown.
      return;
    }
    showSection();
    update();
  }

  const measuresLitres = (scale) => typeof scale.latest.remainingL === "number";
  const formatLitres = (litres) =>
    `${new Intl.NumberFormat(locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(litres)} L`;

  function showSection() {
    root.hidden = !taproomAvailable && scales.length === 0;
  }

  function show(records) {
    const same = records.length === scales.length && records.every((record, index) => {
      const current = scales[index];
      return current.externalId === record.externalId && current.name === record.name;
    });
    scales = records;
    if (same) update();
    else render();
  }

  const refs = new Map();

  // Updates readings in place so a name being edited is not lost to a new broadcast.
  function update() {
    const now = Date.now();
    const missing = t("valueMissing");
    for (const scale of scales) {
      const ref = refs.get(scale.externalId);
      if (!ref) continue;
      const { latest } = scale;
      const link = linkOf(scale);
      ref.item.classList.toggle("is-unassigned", linksKnown && !link);
      ref.upload.classList.toggle("sync-error", Boolean(link && !link.hasTare && !measuresLitres(scale)));
      const status = statusText(scale);
      if (ref.upload.textContent !== status) ref.upload.textContent = status;
      ref.weight.textContent = measuresLitres(scale) ? formatLitres(latest.remainingL) : formatWeight(latest.weightKg);
      ref.temperature.textContent = typeof latest.temperatureC === "number" ? formatTemperature(latest.temperatureC) : missing;
      const batteryPercent = kegScaleBatteryPercent(latest.batteryV);
      ref.battery.textContent = batteryPercent === null
        ? missing
        : new Intl.NumberFormat(locale(), { style: "percent", maximumFractionDigits: 0 }).format(batteryPercent / 100);
      ref.lastSeen.textContent = formatAge(Math.max(0, (now - latest.atMs) / 1000));
    }
  }

  function statusText(scale) {
    const link = linkOf(scale);
    if (!link) return linksKnown ? t("kegScaleNotSending") : "";
    return t(link.hasTare || measuresLitres(scale) ? "kegScaleSending" : "kegScaleNeedsTare", { name: link.containerName });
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
    showSection();
    count.textContent = t("kegScalesCount", { count: scales.length });
    empty.hidden = scales.length !== 0;
    list.hidden = scales.length === 0;
    list.replaceChildren();
    refs.clear();
    for (const scale of scales) {
      const item = element("li", "card device");
      const head = element("div", "card-head");
      const title = element("div");
      title.append(nameInput(scale), element("p", "muted device-model", measuresLitres(scale) ? "Kegtron Gen 1" : "KegMaster KegScale KS-1"));
      head.append(title, element("span", "badge badge-bluetooth", t("bluetoothTitle")));

      const weight = stat(measuresLitres(scale) ? "kegScaleRemaining" : "kegScaleWeight");
      const temperature = stat("temperature");
      const battery = stat("kegScaleBatteryEstimate");
      const lastSeen = stat("lastSeen");
      const stats = element("dl", "stats");
      stats.append(weight.wrapper);
      // A flow meter only reports litres.
      if (!measuresLitres(scale)) stats.append(temperature.wrapper, battery.wrapper);
      stats.append(lastSeen.wrapper);

      const upload = element("p", "upload-state");
      refs.set(scale.externalId, {
        item,
        upload,
        weight: weight.value,
        temperature: temperature.value,
        battery: battery.value,
        lastSeen: lastSeen.value,
      });

      const choose = element("button", "text-button", t("kegScaleChoose"));
      choose.type = "button";
      choose.setAttribute("aria-label", `${t("kegScaleChoose")}: ${scale.name}`);
      choose.addEventListener("click", openTaproom);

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

      item.append(head, stats, upload, choose, forget);
      list.append(item);
    }
    update();
  }

  return { load, loadLinks, show, render, update, count: () => scales.length };
}
