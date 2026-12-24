// Cameras that cannot be found on the network can be opened by brand, or by their own address.
const BRANDS = {
  tapo: { name: "Tapo", path: "/stream1", hint: "brewcamWifiHintTapo" },
  reolink: { name: "Reolink", path: "/Preview_01_main", hint: "brewcamWifiHintReolink" },
  imou: { name: "Imou", path: "/cam/realmonitor?channel=1&subtype=0", hint: "brewcamWifiHintImou" },
};
const OTHER = "other";

function element(tag, className) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  return node;
}

function labelled(id, type) {
  const label = element("label", "address-label");
  const input = element(type === "select" ? "select" : "input");
  if (type !== "select") input.type = type;
  input.id = id;
  label.htmlFor = id;
  return [label, input];
}

/** The fields for adding a Wi-Fi camera: find it on the network and log in to it. */
export function createWifiFields({ id, t, invoke }) {
  let cameras = [];
  let searching = false;
  let statusKey = "";
  let disabled = false;

  const root = element("div", "wifi-camera");
  const notice = element("p", "hint");
  const find = element("button", "button-secondary");
  find.type = "button";
  const status = element("p", "hint");
  status.setAttribute("role", "status");
  const [cameraLabel, camera] = labelled(`wifi-camera-${id}`, "select");
  const [addressLabel, address] = labelled(`wifi-address-${id}`, "text");
  address.autocomplete = "off";
  address.spellcheck = false;
  const hint = element("p", "hint");
  const [userLabel, user] = labelled(`wifi-user-${id}`, "text");
  user.autocomplete = "off";
  user.spellcheck = false;
  const [passwordLabel, password] = labelled(`wifi-password-${id}`, "password");
  password.autocomplete = "new-password";
  const rememberToggle = element("label", "setting-toggle");
  const remember = element("input");
  remember.type = "checkbox";
  const rememberLabel = element("span");
  rememberToggle.append(remember, rememberLabel);
  const rememberHint = element("p", "hint");
  rememberHint.id = `wifi-remember-hint-${id}`;
  remember.setAttribute("aria-describedby", rememberHint.id);
  root.append(
    notice, find, status, cameraLabel, camera, addressLabel, address, hint,
    userLabel, user, passwordLabel, password, rememberToggle, rememberHint,
  );

  const foundCamera = () => cameras.find((item) => `found:${item.id}` === camera.value);

  function brand() {
    const found = foundCamera();
    if (!found) return BRANDS[camera.value];
    const name = found.name.toLowerCase();
    return Object.values(BRANDS).find((item) => name.includes(item.name.toLowerCase()));
  }

  function render(isDisabled = disabled) {
    disabled = isDisabled;
    const value = camera.value;
    camera.replaceChildren(new Option(t("brewcamWifiChoose"), ""));
    for (const item of cameras) {
      camera.add(new Option(`${item.name || t("brewcamWifiUnnamed")} (${item.ip})`, `found:${item.id}`));
    }
    for (const [key, item] of Object.entries(BRANDS)) {
      camera.add(new Option(t("brewcamWifiByIp", { brand: item.name }), key));
    }
    camera.add(new Option(t("brewcamWifiByAddress"), OTHER));
    const known = value === OTHER || value in BRANDS || cameras.some((item) => `found:${item.id}` === value);
    camera.value = known ? value : "";

    notice.textContent = t("brewcamNetworkNotice");
    find.textContent = t(searching ? "brewcamWifiSearching" : "brewcamWifiFind");
    status.textContent = statusKey ? t(statusKey, { count: cameras.length }) : "";
    cameraLabel.textContent = t("brewcamWifiWhich");
    const byBrand = camera.value in BRANDS;
    const byAddress = camera.value === OTHER;
    addressLabel.hidden = address.hidden = !byBrand && !byAddress;
    addressLabel.textContent = t(byBrand ? "brewcamWifiIp" : "brewcamNetworkAddress");
    address.placeholder = byBrand ? "192.168.1.50" : "rtsp://192.168.1.50:554/live";
    const hintKey = brand()?.hint;
    hint.hidden = !hintKey;
    hint.textContent = hintKey ? t(hintKey) : "";
    userLabel.textContent = t("brewcamNetworkUsername");
    passwordLabel.textContent = t("brewcamNetworkPassword");
    rememberLabel.textContent = t("brewcamWifiRemember");
    rememberHint.textContent = t("brewcamWifiRememberHint");
    const chosen = Boolean(camera.value);
    for (const node of [userLabel, user, passwordLabel, password, rememberToggle, rememberHint]) node.hidden = !chosen;
    find.disabled = disabled || searching;
    for (const node of [camera, address, user, password, remember]) node.disabled = disabled;
  }

  async function search() {
    if (searching) return;
    searching = true;
    statusKey = "";
    render();
    try {
      cameras = await invoke("find_cameras");
      statusKey = cameras.length === 1 ? "brewcamWifiFoundOne" : cameras.length ? "brewcamWifiFound" : "brewcamWifiNone";
    } catch (error) {
      cameras = [];
      statusKey = error === "signedOut" ? "errorSignedOut" : "brewcamWifiSearchFailed";
    }
    searching = false;
    render();
    if (cameras.length === 1 && !camera.value) {
      camera.value = `found:${cameras[0].id}`;
      render();
    }
  }

  /** The camera to open, or null when none is chosen. */
  function choice() {
    const found = foundCamera();
    const chosenBrand = BRANDS[camera.value];
    const text = address.value.trim();
    let source;
    if (found) source = { kind: "found", id: found.id, service: found.service };
    else if (chosenBrand) source = { kind: "address", address: `rtsp://${text}:554${chosenBrand.path}` };
    else if (camera.value === OTHER) source = { kind: "address", address: text };
    else return null;
    return {
      camera: { kind: "new", source, username: user.value, password: password.value },
      name: found?.name || chosenBrand?.name || "",
      remember: remember.checked,
    };
  }

  /** Nothing about a camera is left for the next person who signs in. */
  function reset() {
    cameras = [];
    statusKey = "";
    camera.value = address.value = user.value = password.value = "";
    remember.checked = false;
    render();
  }

  find.addEventListener("click", search);
  camera.addEventListener("change", () => render());
  return {
    root,
    render,
    search,
    choice,
    reset,
    clearPassword() { password.value = ""; },
    /** False until the network has been searched once. */
    get searched() { return searching || Boolean(statusKey); },
    fields: { find, status, camera, address, user, password, remember, hint },
  };
}
