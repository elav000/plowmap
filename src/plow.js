import { $ } from "./ui.js";
import { collections } from "./vehicles.js";

const key = "eastside-winter-roads-plow-v1";
const defaults = { style: "plow", followers: [], image: "", count: 0, snow: 0, speed: 0 };

// Original pixel-art train, on the same 42 by 18 grid as the plow.
const train = "data:image/svg+xml," + encodeURIComponent(`
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 42 18" shape-rendering="crispEdges">
    <path fill="#91b1c9" d="M11 0h12v1h-5v1h2v2h-2V3h-2V1h-5zM5 3h25v2H5z"/>
    <path fill="#14213b" d="M1 4h33v2h2v2h2v3h2v5h-4v2h-6v-2H11v2H5v-2H1z"/>
    <path fill="#edf7ff" d="M2 4h31v2h2v2h2v3h2v4H2z"/>
    <path fill="#1b405d" d="M3 6h26v5H3zM31 6h4v2h2v3h-6z"/>
    <path fill="#79daf7" d="M4 7h5v3H4zM11 7h4v3h-4zM17 7h4v3h-4zM23 7h5v3h-5zM32 7h3v2h1v1h-4z"/>
    <path fill="#008da0" d="M2 12h37v3H2z"/><path fill="#ffc94e" d="M2 11h37v1H2zM37 12h2v2h-2z"/>
    <path fill="#597593" d="M15 6h1v9h-1zM21 6h1v9h-1zM7 16h2v1H7zM32 16h2v1h-2z"/>
  </svg>`);

const presets = new Map([
  ["train", { image: train, ascii: "  __/\\_____  \n |[] [] [] \\_\n O========O>" }]
]);
for (const [, vehicles] of collections) {
  for (const [id, , ascii, image] of vehicles) presets.set(id, { image, ascii });
}

function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    if (saved && typeof saved.image === "string" && /^(?:$|https?:\/\/|data:image\/png;base64,)/i.test(saved.image) &&
        [saved.count, saved.snow].every(value => Number.isInteger(value) && value >= 0 && value <= 5) &&
        Number.isFinite(saved.speed) && saved.speed >= 0 && saved.speed <= 3) {
      if (saved.style !== "custom" && saved.style !== "plow" && !presets.has(saved.style)) {
        saved.style = saved.image ? "custom" : "plow";
      }
      saved.followers = Array.isArray(saved.followers) ? saved.followers.slice(0, 5).map(id =>
        id === "plow" || id === "custom" || presets.has(id) ? id : "follow") : [];
      return saved;
    }
  } catch { /* Use the original truck. */ }
  return defaults;
}

async function readImage(file, url) {
  if (!file && !url) return "";
  if (!file && !/^https?:\/\//i.test(url)) throw new Error("Enter an HTTP or HTTPS image URL.");
  const image = new Image();
  image.referrerPolicy = "no-referrer";
  image.src = file ? URL.createObjectURL(file) : url;
  try {
    await image.decode();
    if (!file) return url;
    // Keep only a small local copy, even when the original is a phone photo.
    const scale = Math.min(1, 336 / image.naturalWidth, 144 / image.naturalHeight);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL();
  } catch {
    throw new Error("Couldn’t load that image. Try another file or a direct image URL.");
  } finally {
    if (file) URL.revokeObjectURL(image.src);
  }
}

export function setupPlow() {
  const truck = $("pixel-plow");
  const unit = truck.querySelector(".plow-unit").cloneNode(true);
  const snow = truck.querySelector(".snow-bank");
  const dialog = $("plow-dialog");
  const form = $("plow-form");
  const style = $("plow-style");
  const followers = $("plow-followers");
  const count = $("plow-count");
  for (const [label, vehicles] of collections) {
    const group = document.createElement("optgroup");
    group.label = label;
    for (const [id, name] of vehicles) group.append(new Option(name, id));
    style.insertBefore(group, style.lastElementChild);
  }
  const file = $("plow-file");
  const url = $("plow-url");
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  let settings = loadSettings();
  let draftImage, draftFollowers, filePreview;
  let revision = 0;

  function updateSpeed() {
    const animation = truck.getAnimations()[0];
    if (animation) animation.playbackRate = settings.speed || (truck.getAttribute("aria-pressed") === "true" ? 0 : 1);
  }

  function pause(paused) {
    truck.setAttribute("aria-pressed", String(paused));
    updateSpeed();
    truck.title = paused ? "Click to start or right-click to customize" : "Click to pause the vehicle";
    truck.setAttribute("aria-label", truck.title);
  }

  function render(initial = false) {
    const animation = truck.getAnimations()[0];
    const previousFront = truck.getBoundingClientRect().right;
    truck.replaceChildren();
    const leader = presets.get(settings.style);
    // Don't send a separate favicon request to a custom image host.
    const localImage = settings.style === "custom" && settings.image.startsWith("data:image/");
    document.querySelector('link[rel="icon"]').setAttribute("href", leader?.image || (localImage ? settings.image : "snowplow.png"));
    // Slot 1 is immediately behind the right-facing leader, last in the DOM.
    for (let i = settings.count; i >= 0; i--) {
      const slot = settings.followers[i - 1];
      const id = slot && slot !== "follow" ? slot : settings.style;
      const preset = presets.get(id);
      const copy = unit.cloneNode(true);
      const img = copy.querySelector("img");
      if (preset) {
        img.src = preset.image;
        copy.querySelector(".ascii-plow").textContent = preset.ascii;
      } else if (id === "custom" && settings.image && !document.body.classList.contains("low-data")) {
        img.addEventListener("error", () => { img.src = "snowplow.png"; }, { once: true });
        img.src = settings.image;
      }
      truck.append(copy);
    }
    // Reserve room for the snow bank as well as each car on narrow phones.
    truck.style.setProperty("--convoy-width", 1 + settings.count + .12 * settings.snow);
    snow.style.setProperty("--snow", settings.snow);
    truck.append(snow);
    if (animation) {
      const width = truck.offsetWidth;
      const timing = animation.effect.getTiming();
      const front = Math.min(innerWidth - 4, Math.max(width, previousFront));
      // The CSS delay places time zero at the center, including after a resize.
      animation.currentTime = initial ? 0 : timing.delay + timing.duration * front / (innerWidth + width);
      updateSpeed();
    }
  }

  function updateLabels() {
    for (const name of ["count", "snow", "speed"]) {
      $(name + "-value").value = $("plow-" + name).value + (name === "speed" ? "×" : "");
    }
  }

  function setPreview(img, id) {
    const custom = filePreview || (draftImage.startsWith("data:") ? draftImage : "");
    const src = id === "custom" ? custom : presets.get(id)?.image || "snowplow.png";
    img.hidden = !src;
    if (src) img.src = src;
    else img.removeAttribute("src");
  }

  function preview() {
    setPreview($("plow-preview"), style.value);
    $("preview-note").hidden = !$("plow-preview").hidden;
    for (const [i, row] of [...followers.children].entries()) {
      const slot = draftFollowers[i];
      setPreview(row.querySelector("img"), !slot || slot === "follow" ? style.value : slot);
    }
  }

  function showFollowers() {
    followers.replaceChildren();
    for (let i = 0; i < count.valueAsNumber; i++) {
      const row = document.createElement("label");
      const img = document.createElement("img");
      img.alt = "";
      const select = style.cloneNode(true);
      select.removeAttribute("id");
      select.setAttribute("aria-label", "Vehicle " + (i + 1) + " behind leader");
      select.prepend(new Option("Follow leader", "follow"));
      select.value = draftFollowers[i] || "follow";
      select.addEventListener("change", () => {
        draftFollowers[i] = select.value;
        preview();
      });
      row.append(String(i + 1), img, select);
      followers.append(row);
    }
    preview();
  }

  function clearFilePreview() {
    if (filePreview) URL.revokeObjectURL(filePreview);
    filePreview = "";
  }

  function usesCustom() {
    return style.value === "custom" || draftFollowers.slice(0, count.valueAsNumber).includes("custom");
  }

  function fill(values) {
    clearFilePreview();
    draftFollowers = [...values.followers];
    style.value = values.style;
    draftImage = values.image;
    file.value = "";
    url.value = draftImage.startsWith("data:") ? "" : draftImage;
    for (const name of ["count", "snow", "speed"]) $("plow-" + name).value = values[name];
    $("plow-status").textContent = draftImage.startsWith("data:") ? "Using your saved local image." : "";
    updateLabels();
    showFollowers();
  }

  // A plain link keeps the race engine and artwork off the map's load path.
  const raceLink = $("after-hours");
  const secret = ["ArrowUp","ArrowUp","ArrowDown","ArrowDown","ArrowLeft","ArrowRight","ArrowLeft","ArrowRight","b","a"];
  let clicks = 0, matched = 0;
  function unlock() {
    raceLink.hidden = false;
    raceLink.focus();
  }
  $("plow-title").addEventListener("click", () => {
    if (++clicks === 5) unlock();
  });
  dialog.addEventListener("keydown", event => {
    if (!dialog.open || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.target.closest("input,select,textarea,[contenteditable]")) {
      matched = 0;
      return;
    }
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    matched = key === secret[matched] ? matched + 1 : Number(key === secret[0]);
    if (matched === secret.length) unlock();
  });

  function openGarage(event) {
    if (truck.getAttribute("aria-pressed") !== "true") return;
    event.preventDefault();
    clicks = matched = 0;
    fill(settings);
    dialog.showModal();
  }

  truck.addEventListener("click", () => pause(truck.getAttribute("aria-pressed") !== "true"));
  truck.addEventListener("contextmenu", openGarage);
  truck.addEventListener("keydown", event => {
    if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) openGarage(event);
  });
  motion.addEventListener("change", () => { if (motion.matches) pause(true); });
  form.addEventListener("input", () => { revision++; updateLabels(); });
  style.addEventListener("change", preview);
  count.addEventListener("input", showFollowers);
  file.addEventListener("change", () => {
    clearFilePreview();
    if (file.files.length) {
      if (!usesCustom()) style.value = "custom";
      filePreview = URL.createObjectURL(file.files[0]);
      preview();
      url.value = "";
      $("plow-status").textContent = "";
    }
  });
  url.addEventListener("input", () => {
    clearFilePreview();
    file.value = "";
    if (!usesCustom()) style.value = "custom";
    draftImage = "";
    preview();
    $("plow-status").textContent = "";
  });
  $("plow-reset").addEventListener("click", () => { revision++; fill(defaults); });
  $("plow-cancel").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => {
    if (dialog.open) return;
    revision++;
    clearFilePreview();
    file.value = "";
    $("plow-preview").removeAttribute("src");
    followers.replaceChildren();
  });
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const request = ++revision;
    $("plow-status").textContent = "Saving…";
    try {
      let image = draftImage;
      // A newly supplied image also belongs to temporarily hidden convoy slots.
      const pendingCustom = draftFollowers.includes("custom") && (file.files.length || url.value.trim());
      if ((usesCustom() || pendingCustom) && (file.files.length || !image)) {
        if (!file.files.length && url.value && document.body.classList.contains("low-data")) {
          throw new Error("Leave Low data to load an image URL, or choose a local file.");
        }
        image = await readImage(file.files[0], url.value.trim());
        if (!image) throw new Error("Choose an image or enter its URL.");
      }
      if (!dialog.open || request !== revision) return;
      const next = { style: style.value, image, followers: draftFollowers, count: count.valueAsNumber,
        snow: $("plow-snow").valueAsNumber, speed: $("plow-speed").valueAsNumber };
      try { localStorage.setItem(key, JSON.stringify(next)); }
      catch { throw new Error("Browser storage is full or disabled. Couldn’t save garage settings."); }
      settings = next;
      render(settings.speed === 0);
      dialog.close();
    } catch (error) {
      if (request === revision) $("plow-status").textContent = error.message;
    }
  });
  pause(true);
  render(true);
  return { render };
}
