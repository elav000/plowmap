import { $ } from "./ui.js";

const key = "eastside-winter-roads-plow-v1";
const defaults = { image: "", count: 0, snow: 0, speed: 1 };

function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    if (saved && typeof saved.image === "string" && /^(?:$|https?:\/\/|data:image\/png;base64,)/i.test(saved.image) &&
        [saved.count, saved.snow].every(value => Number.isInteger(value) && value >= 0 && value <= 5) &&
        Number.isFinite(saved.speed) && saved.speed >= .25 && saved.speed <= 3) return saved;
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
  const file = $("plow-file");
  const url = $("plow-url");
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  let settings = loadSettings();
  let draftImage;
  let revision = 0;

  function pause(paused) {
    truck.setAttribute("aria-pressed", String(paused));
    truck.title = paused ? "Click to resume or right-click to customize" : "Click to pause the plow";
    truck.setAttribute("aria-label", truck.title);
  }

  function render(initial = false) {
    const animation = truck.getAnimations()[0];
    const previousFront = initial ? innerWidth * .32 : truck.getBoundingClientRect().right;
    truck.replaceChildren();
    for (let i = 0; i <= settings.count; i++) {
      const copy = unit.cloneNode(true);
      const img = copy.querySelector("img");
      if (settings.image && !document.body.classList.contains("low-data")) {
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
      animation.currentTime = timing.delay + timing.duration * front / (innerWidth + width);
      animation.playbackRate = settings.speed;
    }
  }

  function updateLabels() {
    for (const name of ["count", "snow", "speed"]) {
      $(name + "-value").value = $("plow-" + name).value + (name === "speed" ? "×" : "");
    }
  }

  function fill(values) {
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
  motion.addEventListener("change", () => pause(motion.matches));
  form.addEventListener("input", () => { revision++; updateLabels(); });
  file.addEventListener("change", () => {
    if (file.files.length) {
      url.value = "";
      $("plow-status").textContent = "";
    }
  });
  url.addEventListener("input", () => {
    file.value = "";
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
      const image = !file.files.length && draftImage && (draftImage.startsWith("data:") || url.value === draftImage)
        ? draftImage : await readImage(file.files[0], url.value.trim());
      if (!dialog.open || request !== revision) return;
      const next = { image, count: $("plow-count").valueAsNumber,
        snow: $("plow-snow").valueAsNumber, speed: $("plow-speed").valueAsNumber };
      try { localStorage.setItem(key, JSON.stringify(next)); }
      catch { throw new Error("Browser storage is full or disabled. Couldn’t save plow settings."); }
      settings = next;
      render();
      dialog.close();
    } catch (error) {
      if (request === revision) $("plow-status").textContent = error.message;
    }
  });
  pause(motion.matches);
  render(true);
  return { render };
}
