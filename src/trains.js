import { junction, linkStops } from "./link-stops.js";
import { $, popup } from "./ui.js";

const lifetime = 120000;
const clock = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Los_Angeles", timeStyle: "medium"
});

export function trainDirection({ line, direction, stop, stopped }) {
  const stops = linkStops[line];
  const index = stops.findIndex(([a, b]) => stop === a || stop === b);
  const step = direction === 0 ? 1 : direction === 1 ? -1 : 0;
  const info = {};
  if (index >= 0) info.station = (stopped ? "At " : "Approaching ") + stops[index][2];
  if (!step || (index < 0 && line === 2)) return info;
  if (stopped && index >= 0) {
    const next = stops[index + step];
    if (!next) return info;
    info.next = "Next stop · " + next[2];
  }

  // In transit the feed identifies the upcoming stop. At a stop show the departing leg.
  const other = index + (stopped ? step : -step);
  const eastside = line === 2 && Math.max(index, other) > junction;
  const outbound = step === 1;
  info.arrow = eastside ? (outbound ? "→" : "←") : (outbound ? "↓" : "↑");
  info.description = eastside ? (outbound ? "Eastbound" : "Westbound") : (outbound ? "Southbound" : "Northbound");
  return info;
}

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
      stop: vehicle.stop_id, direction: vehicle.trip.direction_id,
      stopped: vehicle.current_status === "STOPPED_AT" });
  }
  return trains;
}

export function createTrainLayer(map, rail, resizableMarker, getScale) {
  const status = $("train-status");
  const markers = new Map();
  let ready = false;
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
      const travel = trainDirection(train);
      const title = train.line + " Line train";
      let marker = markers.get(id);
      if (!marker || marker.options.line !== train.line) {
        marker?.remove();
        const face = document.createElement("span");
        face.innerHTML = "<i></i><b></b>" + train.line;
        const makeIcon = () => {
          const scale = getScale();
          return L.divIcon({
            className: "link-train line-" + train.line, html: face,
            iconSize: [40 * scale, 28 * scale], iconAnchor: [20 * scale, 28 * scale + 10],
            popupAnchor: [0, -28 * scale - 10]
          });
        };
        marker = resizableMarker(train.point, "trains", title, makeIcon, { line: train.line }).addTo(map);
        markers.set(id, marker);
      } else marker.setLatLng(train.point);
      const badge = marker.getElement();
      const horizontal = travel.arrow === "←" || travel.arrow === "→";
      const emoji = badge.querySelector("i");
      emoji.textContent = horizontal ? "🚄" : "🚆";
      emoji.style.transform = travel.arrow === "→" ? "scaleX(-1)" : "";
      badge.querySelector("b").textContent = horizontal ? "" : travel.arrow || "";
      const description = [title, travel.description, travel.station].filter(Boolean).join(" · ");
      badge.title = marker.options.title = description;
      marker.options.alt = description;
      badge.setAttribute("aria-label", description);
      const content = popup(title, [
        train.label && "Train " + train.label, travel.description,
        travel.station || (train.stopped && "Stopped at station"), travel.next,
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
    const active = ready && enabled && map.hasLayer(rail) && !document.hidden && navigator.onLine;
    if (active && request) return;
    clearTimeout(timer);
    request?.abort();
    request = null;
    if (!active) {
      draw(new Map(), !enabled ? "Live trains off" : !navigator.onLine ? "Train positions offline" : "Live trains paused");
    } else void poll();
  }
  map.whenReady(() => { ready = true; sync(); });
  rail.on("add remove", () => queueMicrotask(sync));
  document.addEventListener("visibilitychange", sync);
  window.addEventListener("online", sync);
  window.addEventListener("offline", sync);
  return value => { enabled = value; sync(); };
}
