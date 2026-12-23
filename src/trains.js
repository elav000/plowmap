import { $, popup } from "./ui.js";

const lifetime = 120000;
const clock = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Los_Angeles", timeStyle: "medium"
});

export function linkTrains(data, now = Date.now()) {
  if (!Array.isArray(data?.entity)) throw new Error("Missing vehicle positions");
  const trains = new Map();
  for (const { vehicle } of data.entity) {
    const route = vehicle?.trip?.route_id;
    const line = route === "100479" ? 1 : route === "2LINE" ? 2 : null;
    const id = vehicle?.vehicle?.id || vehicle?.trip?.trip_id;
    const time = Number(vehicle?.timestamp) * 1000;
    const { latitude, longitude } = vehicle?.position || {};
    if (!line || !id || !Number.isFinite(time) || time <= now - lifetime || time > now + 30000 ||
        !Number.isFinite(latitude) || !Number.isFinite(longitude) ||
        latitude < 47 || latitude > 48 || longitude < -123 || longitude > -121 ||
        trains.get(id)?.time >= time) continue;
    trains.set(id, { line, time, point: [latitude, longitude], label: vehicle.vehicle?.label,
      stopped: vehicle.current_status === "STOPPED_AT" });
  }
  return trains;
}

export function createTrainLayer(map, rail) {
  const status = $("train-status");
  const markers = new Map();
  let enabled = false;
  let request, timer, expiry;

  function draw(trains, message) {
    clearTimeout(expiry);
    for (const [id, marker] of markers) {
      if (!trains.has(id)) {
        marker.remove();
        markers.delete(id);
      }
    }
    for (const [id, train] of trains) {
      const title = train.line + " Line train";
      let marker = markers.get(id);
      if (!marker || marker.options.title !== title) {
        marker?.remove();
        const icon = L.divIcon({ className: "link-train line-" + train.line,
          html: "🚆" + train.line, iconSize: [32, 23] });
        marker = L.marker(train.point, { icon, title, pane: "trains" }).addTo(map);
        markers.set(id, marker);
      } else marker.setLatLng(train.point);
      const content = popup(title, [
        train.label && "Train " + train.label, train.stopped && "Stopped at station",
        "Sound Transit · Position at " + clock.format(train.time) + " PT"
      ]);
      if (marker.getPopup()) marker.setPopupContent(content);
      else marker.bindPopup(content);
    }
    status.textContent = message || (trains.size
      ? trains.size + " trains · Latest position " + clock.format(Math.max(...[...trains.values()].map(t => t.time))) + " PT"
      : "No recent train positions");
    if (trains.size) {
      const deadline = Math.min(...[...trains.values()].map(t => t.time)) + lifetime;
      expiry = setTimeout(() => {
        for (const [id, train] of trains) if (train.time + lifetime <= Date.now()) trains.delete(id);
        draw(trains);
      }, Math.max(0, deadline - Date.now()));
    }
  }

  async function poll() {
    const controller = request = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    let retry = true;
    try {
      const response = await fetch("./api/link-positions.json", { signal: controller.signal, cache: "no-store" });
      if (request !== controller) return;
      if (response.status === 404) {
        retry = false;
        return draw(new Map(), "Live trains require npm start or a configured server.");
      }
      if (!response.ok) throw new Error("Train feed unavailable");
      const trains = linkTrains(await response.json());
      if (request === controller) draw(trains);
    } catch {
      if (request === controller) draw(new Map(), "Train positions unavailable");
    } finally {
      clearTimeout(timeout);
      if (request === controller && retry) timer = setTimeout(poll, 20000);
    }
  }

  function sync() {
    clearTimeout(timer);
    request?.abort();
    request = null;
    if (!enabled || !map.hasLayer(rail) || document.hidden || !navigator.onLine) {
      draw(new Map(), !enabled ? "Live trains off" : !navigator.onLine ? "Train positions offline" : "Live trains paused");
    } else void poll();
  }
  rail.on("add remove", () => queueMicrotask(sync));
  document.addEventListener("visibilitychange", sync);
  window.addEventListener("online", sync);
  window.addEventListener("offline", sync);
  return value => { enabled = value; sync(); };
}
