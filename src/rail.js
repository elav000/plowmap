import { $, popup, safeLink, stamp } from "./ui.js";

// Seattle GIS retains several construction-era station names.
const stationNames = new Map([
  ["Airport / SeaTac", "SeaTac/Airport"], ["South 200th Street", "Angle Lake"],
  ["South 272nd Street", "Star Lake"], ["Federal Way Transit Center", "Federal Way Downtown"],
  ["Shoreline South/145th", "Shoreline South/148th"], ["Kent/Des Moines", "Kent Des Moines"],
  ["Spring District/120th", "Spring District"], ["Bel-Red/130th", "BelRed"], ["SE Redmond", "Marymoor Village"]
]);
const downtown = ["Westlake", "Symphony", "Pioneer Square", "Int'l Dist / Chinatown"];

function stationLines(type, name) {
  if ([3, 6, 8].includes(type) || downtown.includes(name)) return [1, 2];
  return [7, 10].includes(type) ? [2] : [1];
}

export function createRailLayer(map, group, reports, feedData) {
  const stations = new Map();
  const select = $("rail-station");
  const linesByStation = new Map();
  const lineButtons = document.querySelectorAll("[data-rail-line]");
  let displayed;

  const stopPane = map.getPane("railStops");
  function sizeStations() {
    stopPane.classList.toggle("rail-close", map.getZoom() >= 14);
    stopPane.classList.toggle("rail-overview", map.getZoom() < 11);
  }
  map.on("zoomend", sizeStations);
  sizeStations();

  function draw(features) {
    group.clearLayers();
    stations.clear();
    linesByStation.clear();
    for (const { geometry, properties } of features) {
      if (!geometry) continue;
      if (geometry.type === "Point") {
        const raw = properties.NAME.replace(/ Station$/, "");
        const name = stationNames.get(raw) || raw;
        const lines = stationLines(properties.LINK_TYPE, name);
        linesByStation.set(name, lines);
        const point = L.GeoJSON.coordsToLatLng(geometry.coordinates);
        const label = document.createElement("span");
        label.textContent = name;
        const marker = L.marker(point, {
          pane: "railStops", title: name + " Station", riseOnHover: true,
          icon: L.divIcon({ className: "link-station", html: label, iconSize: [22, 22], popupAnchor: [0, -9] })
        });
        marker.bindPopup(() => {
          const content = popup(name + " Station", ["Link light rail"]);
          for (const line of lines) {
            const row = document.createElement("p");
            row.append(safeLink("https://www.soundtransit.org/" + line, line + " Line schedule"));
            content.append(row);
          }
          return content;
        }).addTo(group);
        stations.set(name, marker);
      } else {
        const route = L.geoJSON({ type: "Feature", geometry, properties }, {
          pane: "rail", style: { color: "#7941ad", weight: 4, opacity: .9 }
        });
        route.bindPopup(() => popup("Link light rail", [properties.DESCRIPTION, "Sound Transit · Seattle GIS"])).addTo(group);
      }
    }
    select.replaceChildren(new Option("Show station on map…", ""));
    for (const name of [...stations.keys()].sort()) {
      select.add(new Option(name + " · " + linesByStation.get(name).join(" & "), name));
    }
    for (const button of lineButtons) {
      button.disabled = ![...linesByStation.values()].some(lines => lines.includes(Number(button.dataset.railLine)));
    }
    select.disabled = !stations.size;
  }

  function render() {
    const features = feedData("railMap");
    if (displayed !== features || !select.options.length) {
      draw(features || []);
      displayed = features;
    }
    const report = feedData("railAlerts")?.[0];
    const now = Date.now() / 1000;
    const notices = (report?.notices || []).filter(item =>
      !item.periods.length || item.periods.some(period => !period.end || period.end > now));
    const status = [];
    const counts = [];
    for (const [id, label] of [["railMap", "Routes"], ["railAlerts", "Alerts"]]) {
      if (!reports.activeFeedIds.includes(id)) status.push(label + " disabled in Providers");
      else if (reports.paused(id)) status.push(label + " paused while hidden");
      else if (reports.failures.has(id)) status.push(label + (feedData(id) ? " cached" : " unavailable"));
      else if (!feedData(id)) status.push("Loading " + label.toLowerCase() + "…");
    }
    if (features) counts.push(stations.size + " stations");
    if (report) {
      counts.push(notices.length + (notices.length === 1 ? " alert" : " alerts"));
      status.push("Sound Transit report " + stamp(report.updatedAt));
    }
    $("rail-summary").textContent = counts.join(" · ") || status[0];
    $("rail-status").textContent = status.join(" · ");
    const list = $("rail-notices");
    const expanded = new Set([...list.querySelectorAll("details[open] summary")].map(node => node.textContent));
    list.replaceChildren();
    for (const item of notices) {
      const notice = document.createElement("details");
      const summary = document.createElement("summary");
      const upcoming = item.periods.length && item.periods.every(period => period.start > now);
      summary.textContent = item.lines + (upcoming ? " · Upcoming" : "") + " · " + item.title;
      notice.open = expanded.has(summary.textContent);
      const body = document.createElement("p");
      body.textContent = item.detail;
      notice.append(summary, body);
      list.append(notice);
    }
    list.append(safeLink("https://www.soundtransit.org/ride-with-us/service-alerts", "Sound Transit service alerts"));
  }

  function showLine(line) {
    const bounds = L.latLngBounds([]);
    for (const [name, lines] of linesByStation) {
      if (lines.includes(line)) bounds.extend(stations.get(name).getLatLng());
    }
    if (bounds.isValid()) {
      map.closePopup();
      map.fitBounds(bounds, { padding: [40, 50], maxZoom: 14, animate: false });
    }
  }

  function showStation(name) {
    const marker = stations.get(name);
    if (!marker) return;
    map.setView(marker.getLatLng(), 15, { animate: false });
    marker.openPopup();
  }

  return { render, showStation, showLine };
}
