import { $ } from "./ui.js";

const key = "eastside-winter-roads-plow-v1";
const defaults = { style: "plow", image: "", count: 0, snow: 0, speed: 0 };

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

// Original pixel-art Mk4 Golf: lowered hatchback, rear wing, and neon underglow.
const golf = "data:image/svg+xml," + encodeURIComponent(`
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 42 18" shape-rendering="crispEdges">
    <path fill="#11e9c2" opacity=".55" d="M5 16h32v1H5zM9 17h26v1H9z"/>
    <path fill="#14213b" d="M2 4h8V3h14v1h3v1h2v2h2v1h5v1h3v2h2v4h-5v2h-5v-2H13v2H8v-2H3v-2H2V8h3V6H2z"/>
    <path fill="#a5e632" d="M6 8h1V6h3V4h14v1h3v1h2v2h2v1h5v1h3v2h1v2h-3v-2h-2v-1h-4v1h-2v2H14v-2h-2v-1H8v1H6v2H4v-2H3V9h3z"/>
    <path fill="#243950" d="M10 6h4v3H8V8h1V7h1zM15 5h8v1h3v1h2v2H15z"/>
    <path fill="#64b5b9" d="M11 6h3v1h-3zM16 5h7v1h3v1H16z"/>
    <path fill="#eaff83" d="M5 9h3v1H5zM16 10h12v1H16zM31 9h5v1h-5z"/>
    <path fill="#629d23" d="M15 12h13v2H15zM37 13h3v1h-3z"/>
    <path fill="#ff5371" d="M3 9h3v2H3z"/><path fill="#fff8cd" d="M36 10h3v2h-3z"/>
    <path fill="#a8b5c5" d="M9 13h3v3H9zM32 13h3v3h-3z"/>
    <path fill="#465870" d="M10 14h1v1h-1zM33 14h1v1h-1z"/>
  </svg>`);

const presets = new Map([
  ["train", { image: train, ascii: "  __/\\_____  \n |[] [] [] \\_\n O========O>" }],
  ["golf", { image: golf, ascii: "   ______\n _/[]___\\__\n|_o______o_|" }]
]);

function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    if (saved && typeof saved.image === "string" && /^(?:$|https?:\/\/|data:image\/png;base64,)/i.test(saved.image) &&
        [saved.count, saved.snow].every(value => Number.isInteger(value) && value >= 0 && value <= 5) &&
        Number.isFinite(saved.speed) && saved.speed >= 0 && saved.speed <= 3) {
      if (saved.style !== "custom" && saved.style !== "plow" && !presets.has(saved.style)) {
        saved.style = saved.image ? "custom" : "plow";
      }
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
  const file = $("plow-file");
  const url = $("plow-url");
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  let settings = loadSettings();
  let draftImage;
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
    const preset = presets.get(settings.style);
    // Don't send a separate favicon request to a custom image host.
    const localImage = settings.style === "custom" && settings.image.startsWith("data:image/");
    document.querySelector('link[rel="icon"]').setAttribute("href", preset?.image || (localImage ? settings.image : "snowplow.png"));
    for (let i = 0; i <= settings.count; i++) {
      const copy = unit.cloneNode(true);
      const img = copy.querySelector("img");
      if (preset) {
        img.src = preset.image;
        copy.querySelector(".ascii-plow").textContent = preset.ascii;
      } else if (settings.style === "custom" && settings.image && !document.body.classList.contains("low-data")) {
        img.addEventListener("error", () => { img.src = "snowplow.png"; }, { once: true });
        img.src = settings.image;
      }
      truck.append(copy);
    }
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

  function fill(values) {
    style.value = values.style;
    draftImage = values.image;
    file.value = "";
    url.value = draftImage.startsWith("data:") ? "" : draftImage;
    for (const name of ["count", "snow", "speed"]) $("plow-" + name).value = values[name];
    $("plow-status").textContent = draftImage.startsWith("data:") ? "Using your saved local image." : "";
    updateLabels();
  }

  function openGarage(event) {
    if (truck.getAttribute("aria-pressed") !== "true") return;
    event.preventDefault();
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
  file.addEventListener("change", () => {
    if (file.files.length) {
      style.value = "custom";
      url.value = "";
      $("plow-status").textContent = "";
    }
  });
  url.addEventListener("input", () => {
    file.value = "";
    style.value = "custom";
    draftImage = "";
    $("plow-status").textContent = "";
  });
  $("plow-reset").addEventListener("click", () => { revision++; fill(defaults); });
  $("plow-cancel").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => { revision++; });
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const request = ++revision;
    $("plow-status").textContent = "Saving…";
    try {
      let image = draftImage;
      if (style.value === "custom" && (file.files.length || !image)) {
        image = await readImage(file.files[0], url.value.trim());
        if (!image) throw new Error("Choose an image or enter its URL.");
      }
      if (!dialog.open || request !== revision) return;
      const next = { style: style.value, image, count: $("plow-count").valueAsNumber,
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
