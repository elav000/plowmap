import { $, css, stamp, age, cleanText, popup, safeLink, httpsImage } from "./ui.js";
import { createFireLayers, fireIds } from "./fire.js";
import { createWaterLayers, floodRoad } from "./water.js";
import { createWindLayer } from "./wind.js";
import { createTrainLayer } from "./trains.js";
import { createRailLayer } from "./rail.js?v=4";
import { HOUR, countyAlertPrefix } from "./feeds.js?v=4";
import { disabledOutageFeeds, disabledBasemaps } from "./runtime-config.js?v=2";

function setupColors(key, controls, resetId, onChange) {
  const colors = {};
  const defaults = {};
  let saved;
  try { saved = JSON.parse(localStorage.getItem(key)); } catch { /* Use theme defaults. */ }

  function apply(id, color) {
    const { property, input } = controls[id];
    colors[id] = typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color) ? color.toLowerCase() : defaults[id];
    document.documentElement.style.setProperty(property, colors[id]);
    $(input).value = colors[id];
    $(resetId).hidden = Object.keys(colors).every(key => colors[key] === defaults[key]);
    onChange?.(id, colors[id]);
  }
  function save() {
    try { localStorage.setItem(key, JSON.stringify(colors)); } catch { /* Keep session colors. */ }
  }
  for (const [id, control] of Object.entries(controls)) {
    defaults[id] = css(control.property);
    apply(id, saved?.[id]);
    $(control.input).addEventListener("input", event => {
      apply(id, event.target.value);
      save();
    });
  }
  $(resetId).addEventListener("click", () => {
    for (const id of Object.keys(controls)) apply(id, defaults[id]);
    save();
  });
  return colors;
}

export function createMapLayers(map, reports, { tilesEnabled = true, onAlertChange = () => {}, picking = () => false } = {}) {
  const { data, feedFetchedAt, failures } = reports;
  function feedData(id) {
    return reports.activeFeedIds.includes(id) ? data[id] : undefined;
  }
  const colors = {
    plow: css("--cp-plow-track"), spreader: css("--cp-spreader-track"),
    alert: css("--cp-warning"), closure: css("--cp-danger"),
    closureWhite: css("--cp-closure-white"), closureOutline: css("--cp-closure-outline"),
    reopened: css("--cp-success")
  };

  const basemapURL = "https://gismaps.kingcounty.gov/ArcGIS/rest/services/BaseMaps/";
  const countyAttribution = 'Basemap &copy; <a href="https://kingcounty.gov/gis">King County</a>';
  const aerialAttribution = 'Aerial &copy; <a href="https://kingcounty.gov/gis">King County</a>, EagleView (2025)';
  const basemapTile = (name, attribution, zIndex = 1) => L.tileLayer(basemapURL + name + "/MapServer/tile/{z}/{y}/{x}", {
    maxZoom: 19, attribution, zIndex
  });
  const street = basemapTile("KingCo_GenericBase", countyAttribution);
  const aerial = basemapTile("KingCo_Aerial_2025", aerialAttribution);
  const labels = basemapTile("KingCo_Aerial_Overlay", "", 2);
  const terrain = basemapTile("KingCo_Hillshade", countyAttribution);
  const osm = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19, referrerPolicy: "strict-origin-when-cross-origin",
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
  });
  const basemaps = { street, osm, aerial, hybrid: L.layerGroup([aerial, labels]), terrain: L.layerGroup([terrain, labels]) };
  for (const name of disabledBasemaps) delete basemaps[name];
  const defaultBasemap = basemaps.osm ? "osm" : "street";
  const BASEMAP_KEY = "eastside-winter-roads-basemap-v1";
  const basemapSelect = $("basemap-select");
  for (const option of [...basemapSelect.options]) {
    if (!Object.hasOwn(basemaps, option.value)) option.remove();
  }
  let activeBasemap;

  function setBasemap(name) {
    const selected = Object.hasOwn(basemaps, name) ? name : defaultBasemap;
    if (activeBasemap) map.removeLayer(activeBasemap);
    activeBasemap = basemaps[selected];
    if (tilesEnabled) activeBasemap.addTo(map);
    basemapSelect.value = selected;
  }

  try { setBasemap(localStorage.getItem(BASEMAP_KEY)); } catch { setBasemap(defaultBasemap); }
  basemapSelect.addEventListener("change", () => {
    setBasemap(basemapSelect.value);
    try { localStorage.setItem(BASEMAP_KEY, basemapSelect.value); }
    catch { /* Keep the selected view for this session. */ }
  });

  function setTilesEnabled(enabled) {
    if (tilesEnabled === enabled) return;
    tilesEnabled = enabled;
    if (enabled) activeBasemap.addTo(map);
    else map.removeLayer(activeBasemap);
  }

  const panes = { smoke: 402, firePoints: 545, riverPhases: 445, riverGauges: 515, wind: 535, weatherAlerts: 401, rail: 420, railStops: 530, trains: 560, cityTracks: 405, tracks: 410, alerts: 440, outages: 450, units: 500, weather: 510, cameras: 520, outageMarkers: 540, incidentMarkers: 550 };
  for (const [name, z] of Object.entries(panes)) {
    map.createPane(name);
    map.getPane(name).style.zIndex = z;
  }
  // Individual SVG paths allow polygon hover targets to pass through the spaces between them.
  const outageRenderer = L.svg({ pane: "outages" });
  const defaults = {
    plows: true, spreaders: true, units: true, cameras: true,
    wildfires: false, burns: false, smoke: false, airQuality: false, fireWeather: false,
    floodAlerts: true, riverPhases: false, riverGauges: false,
    closed: true, reopened: true, alerts: true, weatherAlerts: true, wind: false, weather: false,
    pseOutages: true, tannerOutages: true, rail: true,
    ageHour: true, ageRecent: true, ageOlder: true
  };
  const VISIBILITY_KEY = "eastside-winter-roads-layer-visibility-v1";
  const groups = Object.fromEntries([...fireIds, "fireWeather", "rail", "plows", "spreaders", "units", "cameras", "closed", "reopened", "alerts", "weatherAlerts", "floodAlerts", "riverPhases", "riverGauges", "wind", "weather", "pseOutages", "tannerOutages"]
    .map(key => [key, L.layerGroup()]));
  const wind = createWindLayer(map, groups.wind);
  const fire = createFireLayers(map, groups, reports, feedData, onAlertChange);
  const water = createWaterLayers(map, groups, reports, feedData, onAlertChange);
  const OUTAGE_COLORS_KEY = "eastside-winter-roads-outage-colors-v1";
  const outageColorControls = {
    pseOutages: { property: "--cp-pse-outage", input: "pse-outage-color" },
    tannerOutages: { property: "--cp-tanner-outage", input: "tanner-outage-color" }
  };
  const outageColors = setupColors(OUTAGE_COLORS_KEY, outageColorControls, "reset-outage-colors", (id, color) => {
    groups[id].eachLayer(layer => {
      if (layer instanceof L.Polygon) layer.setStyle({ color, fillColor: color });
    });
  });
  setupColors("eastside-winter-roads-train-colors-v1", {
    route: { property: "--cp-rail", input: "rail-color" },
    line1: { property: "--cp-train-1", input: "train-1-color" },
    line2: { property: "--cp-train-2", input: "train-2-color" }
  }, "reset-train-colors", (id, color) => {
    if (id === "route") groups.rail.eachLayer(layer => {
      if (layer instanceof L.GeoJSON) layer.setStyle({ color });
    });
  });
  // Keep right-click as a shortcut, with a separate native picker for touch and keyboard.
  const colorInputs = { rail: "rail-color", pseOutages: "pse-outage-color", tannerOutages: "tanner-outage-color" };
  for (const [key, id] of Object.entries(colorInputs)) {
    const layer = document.querySelector('[data-layer="' + key + '"]');
    const chip = document.createElement("i");
    chip.className = "color-chip";
    chip.style.background = "var(" + (outageColorControls[key]?.property || "--cp-rail") + ")";
    layer.prepend(chip);
    layer.addEventListener("contextmenu", event => {
      event.preventDefault();
      document.querySelector('[data-tool="settings"]').click();
      $(id).focus();
      try { $(id).showPicker?.(); } catch { /* Use the focused native color input. */ }
    });
  }
  const ageKeys = ["ageHour", "ageRecent", "ageOlder"];
  const trackAgeGroups = Object.fromEntries(["plows", "spreaders"].map(category => [
    category, Object.fromEntries(ageKeys.map(key => [key, L.layerGroup()]))
  ]));
  const redmondUnits = L.layerGroup();
  const alertCategories = ["closed", "reopened", "alerts"];


  // Keep the last nonempty selection for each group alongside the visibility
  // flags so a section can be restored even after a reload or global Hide all.
  const selections = {};
  const legendSections = [...document.querySelectorAll("[data-toggle-group]")].map(button => {
    const id = button.dataset.toggleGroup;
    const section = $("legend-" + id);
    const keys = [...section.querySelectorAll("[data-layer]")].map(item => item.dataset.layer)
      .filter(key => !disabledOutageFeeds.includes(key));
    section.parentElement.hidden = !keys.length;
    const note = document.createElement("p");
    note.className = "source-note";
    section.append(note);
    return { id, button, keys, note, count: section.querySelector(".group-count"),
      name: section.querySelector(".group-name").textContent };
  });

  function loadVisibility() {
    const initial = { ...defaults };
    try {
      const saved = JSON.parse(localStorage.getItem(VISIBILITY_KEY));
      if (saved && typeof saved.floodAlerts !== "boolean" && saved.weatherAlerts === false) initial.floodAlerts = false;
      if (Array.isArray(saved?.selections?.ages)) {
        selections.ages = ageKeys.filter(key => saved.selections.ages.includes(key));
      }
      for (const { id, keys } of legendSections) {
        const selected = saved?.selections?.[id];
        if (Array.isArray(selected)) selections[id] = keys.filter(key => selected.includes(key));
      }
      for (const key of Object.keys(initial)) {
        if (typeof saved?.[key] === "boolean") initial[key] = saved[key];
      }
    } catch {
      // Visibility controls work even when browser storage is unavailable.
    }
    return initial;
  }
  const layerVisibility = loadVisibility();
  for (const id of disabledOutageFeeds) {
    layerVisibility[id] = false;
    document.querySelector('[data-layer="' + id + '"]').hidden = true;
    $(id + "-summary").textContent = "Live data available on the official map.";
    $(outageColorControls[id].input).closest("label").hidden = true;
  }
  const allOutagesDisabled = Object.keys(outageColorControls).every(id => disabledOutageFeeds.includes(id));
  if (allOutagesDisabled) {
    $("outages-summary").textContent = "Official maps";
  }

  // The key shares the existing live scales, never the interactive buttons.
  const scales = { local: ["wind-key"], water: ["phase-key"], fire: ["aqi-key", "smoke-key"] };
  const scaleNodes = new Map(Object.values(scales).flat().map(id => [id, $(id)]));
  const roads = ["countyAlerts", "redmondAlerts", "stateAlerts"];
  const sources = {
    closed: roads, reopened: roads, alerts: roads, cameras: ["countyCameras", "redmondCameras", "stateCameras"],
    weatherAlerts: ["nwsAlerts"], fireWeather: ["nwsAlerts"], floodAlerts: ["nwsAlerts"],
    rail: ["railMap", "railAlerts"], plows: ["tracks", "redmondRoutes"], spreaders: ["tracks"],
    units: ["tracks", "redmondPositions"]
  };
  let sourceNotes = new Map();
  function updateSourceNotes(notes) {
    sourceNotes = notes;
    for (const { id, keys, note } of legendSections) {
      const keyNote = $("key-" + id);
      const ids = new Set(keys.filter(key => layerVisibility[key]).flatMap(key => sources[key] || [key]));
      const messages = [...ids].map(source => notes.get(source)).filter(Boolean);
      // Routine empty results belong in the key, not between visibility controls.
      note.textContent = messages.filter(message => !message.endsWith(" · 0 reported")).join(" · ");
      if (keyNote) keyNote.textContent = messages.join(" · ");
    }
  }
  function renderKey() {
    const content = document.createDocumentFragment();
    for (const { id, keys, name } of legendSections) {
      const visible = keys.filter(key => layerVisibility[key] &&
        (!ageKeys.includes(key) || layerVisibility.plows || layerVisibility.spreaders));
      if (!visible.length) continue;
      const heading = document.createElement("h3");
      heading.textContent = name;
      content.append(heading);
      for (const key of visible) {
        const row = document.createElement("div");
        row.className = "key-row";
        const button = document.querySelector('[data-layer="' + key + '"]');
        for (const node of button.childNodes) row.append(node.cloneNode(true));
        if (key === "rail") for (const line of [1, 2]) {
          const badge = document.createElement("b");
          badge.style.borderBottom = "4px solid var(--cp-train-" + line + ")";
          badge.textContent = line + " Line";
          row.append(badge);
        }
        content.append(row);
      }
      for (const scale of scales[id] || []) content.append(scaleNodes.get(scale));
      const note = document.createElement("p");
      note.className = "source-note";
      note.id = "key-" + id;
      content.append(note);
    }
    if (!content.childNodes.length) content.append("No map layers enabled. Open Layers to turn them on.");
    // Retain scales for disabled groups so their data can update while hidden.
    for (const node of scaleNodes.values()) if (!content.contains(node)) content.append(node);
    $("map-key").replaceChildren(content);
    updateSourceNotes(sourceNotes);
  }

  function applyLayerVisibility(persist = false) {
    $("phase-key").hidden = !layerVisibility.riverPhases;
    $("aqi-key").hidden = !layerVisibility.airQuality;
    $("smoke-key").hidden = !layerVisibility.smoke;
    const hidden = [...fireIds, "riverPhases", "riverGauges", "pseOutages", "tannerOutages"].filter(id => !layerVisibility[id]);
    if (!layerVisibility.rail) hidden.push("railMap", "railAlerts");
    for (const [key, group] of Object.entries(groups)) {
      if (layerVisibility[key] && !disabledOutageFeeds.includes(key)) group.addTo(map);
      else group.remove();
    }
    // Report callbacks synchronously read map membership.
    reports.setHiddenFeeds(hidden);
    for (const [category, ages] of Object.entries(trackAgeGroups)) {
      for (const [key, group] of Object.entries(ages)) {
        if (layerVisibility[key]) groups[category].addLayer(group);
        else groups[category].removeLayer(group);
      }
    }
    renderKey();
    document.querySelectorAll("[data-layer]").forEach(button => {
      button.setAttribute("aria-pressed", String(layerVisibility[button.dataset.layer]));
    });
    const selectedAges = ageKeys.filter(key => layerVisibility[key]);
    if (selectedAges.length) selections.ages = selectedAges;
    for (const { id, button, keys, count, name } of legendSections) {
      const selected = keys.filter(key => layerVisibility[key]);
      if (selected.length) selections[id] = selected;
      count.textContent = selected.length + " of " + keys.length + " on";
      button.textContent = selected.length ? "Hide" : "Show";
      button.setAttribute("aria-label", button.textContent + " " + name + " layers");
    }
    $("legend-all").textContent = Object.values(layerVisibility).some(Boolean) ? "Hide all" : "Show all";
    if (persist) {
      // NWS shading and disabled providers don't trigger a feed visibility callback.
      onAlertChange();
      try {
        localStorage.setItem(VISIBILITY_KEY, JSON.stringify({ ...layerVisibility, selections }));
      } catch {
        // Keep the current session's settings if storage is blocked.
      }
    }
  }
  function setLayer(key, visible) {
    layerVisibility[key] = visible;
    // Turning a track layer back on alone must also make its time ranges visible.
    if (visible && trackAgeGroups[key] && !ageKeys.some(age => layerVisibility[age])) {
      const restore = selections.ages?.length ? selections.ages : ageKeys;
      for (const age of restore) layerVisibility[age] = true;
    }
    applyLayerVisibility(true);
  }

  document.querySelectorAll(".legend-toggle").forEach(button => button.addEventListener("click", () => {
    const key = button.dataset.layer;
    setLayer(key, !layerVisibility[key]);
  }));
  for (const { id, button, keys } of legendSections) {
    button.addEventListener("click", () => {
      const hide = keys.some(key => layerVisibility[key]);
      const restore = selections[id]?.length ? selections[id] : keys;
      for (const key of keys) layerVisibility[key] = !hide && restore.includes(key);
      applyLayerVisibility(true);
    });
  }
  $("legend-all").addEventListener("click", () => {
    const visible = !Object.values(layerVisibility).some(Boolean);
    for (const key of Object.keys(layerVisibility)) layerVisibility[key] = visible && !disabledOutageFeeds.includes(key);
    applyLayerVisibility(true);
  });
  applyLayerVisibility();

  function ageCategory(hours) {
    return hours < 1 ? "ageHour" : hours < 3 ? "ageRecent" : "ageOlder";
  }

  function clearTrackLayers(category) {
    for (const group of Object.values(trackAgeGroups[category])) group.clearLayers();
  }

  function alertCategory(item) {
    if (item.fireWeather) return "fireWeather";
    if (item.providerId === "nwsAlerts") return item.flood ? "floodAlerts" : "weatherAlerts";
    return item.closed ? "closed" : item.reopened ? "reopened" : "alerts";
  }

  let tracks = [], cameraItems = [], alertItems = [], weatherItems = [];
  const MARKER_SIZE_KEY = "eastside-winter-roads-marker-size-v1";
  const DEFAULT_MARKER_SIZE = 80;
  const resizableMarkers = new Map();

  function loadMarkerSize() {
    try {
      const size = Number(localStorage.getItem(MARKER_SIZE_KEY));
      if (Number.isFinite(size) && size >= 60 && size <= 150) return Math.round(size);
    } catch {
      // Storage may be blocked in some browser contexts.
    }
    return DEFAULT_MARKER_SIZE;
  }

  let markerSize = loadMarkerSize();

  function trackType(feature) {
    const label = String(feature.properties.Label || "").toLowerCase();
    if (label.includes("plow")) return "plow";
    if (label.includes("spread") || label.includes("sand") || label.includes("liquid")) return "spreader";
    return null;
  }
  function lineParts(geometry) {
    if (geometry?.type === "LineString") return [geometry.coordinates];
    if (geometry?.type === "MultiLineString") return geometry.coordinates;
    return [];
  }
  function endpoint(geometry) {
    const last = lineParts(geometry).at(-1)?.at(-1);
    return Array.isArray(last) && Number.isFinite(last[0]) && Number.isFinite(last[1]) ? [last[1], last[0]] : null;
  }
  function currentTracks(features) {
    const now = Date.now();
    const seen = new Set();
    return features.filter(feature => {
      const p = feature.properties;
      const end = p.EndTime;
      if (!Number.isFinite(end) || end < now - 12 * HOUR || end > now || !trackType(feature) || !endpoint(feature.geometry)) return false;
      const key = [p.UserID, p.StartTime, end, p.Label, JSON.stringify(feature.geometry)].join("|");
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }
  function trackPopup(feature, isUnit = false) {
    const p = feature.properties;
    const type = trackType(feature) === "plow" ? "Plowing" : "Sanding / treatment";
    return popup(isUnit ? "Last recorded track endpoint" : type, [
      isUnit ? "Last reported activity · " + type : "King County winter treatment",
      "Recorded " + stamp(p.EndTime) + " (" + age(p.EndTime) + ")",
      isUnit ? "Estimated from the last coordinate of the most recent track for this reporting unit." : ""
    ]);
  }
  function trackStyle(hours, color) {
    return {
      color, weight: hours < 1 ? 5 : hours < 3 ? 4 : 3,
      opacity: hours < 1 ? 1 : hours < 3 ? .9 : .7,
      dashArray: hours < 1 ? null : hours < 3 ? "10 6" : "3 5",
      lineCap: "butt"
    };
  }

  function renderTracks() {
    clearTrackLayers("plows");
    clearTrackLayers("spreaders");
    groups.units.clearLayers();
    tracks = currentTracks(feedData("tracks") || []);
    const units = new Map();
    tracks.sort((a, b) => a.properties.EndTime - b.properties.EndTime);
    for (const feature of tracks) {
      const p = feature.properties;
      const type = trackType(feature);
      const hours = (Date.now() - p.EndTime) / HOUR;
      const line = L.geoJSON(feature, { pane: "tracks", style: trackStyle(hours, colors[type]) });
      line.bindPopup(() => trackPopup(feature));
      line.addTo(trackAgeGroups[type === "plow" ? "plows" : "spreaders"][ageCategory(hours)]);
      if (p.UserID !== null && p.UserID !== undefined && p.UserID !== 0) units.set(p.UserID, feature);
    }
    for (const feature of units.values()) {
      const p = feature.properties;
      emojiMarker(endpoint(feature.geometry), "units", trackType(feature) === "plow" ? "plow-end" : "spreader-end",
        "Last recorded track endpoint")
        .setOpacity(Date.now() - p.EndTime < 3 * HOUR ? 1 : .5)
        .bindPopup(() => trackPopup(feature, true)).addTo(groups.units);
    }
    $("track-count").textContent = feedData("tracks") ? tracks.length.toLocaleString() : "—";
    $("unit-count").textContent = feedData("tracks") ? units.size : "—";
    const latest = tracks.at(-1)?.properties.EndTime;
    $("plow-time").textContent = latest ? "Latest reported treatment " + stamp(latest) + " · " + age(latest) :
      feedData("tracks") ? "No treatment tracks reported in the past 12 hours." : "County track data unavailable.";
  }

  function renderRedmondSnow() {
    redmondUnits.clearLayers();
    const now = Date.now();
    const checkedAt = feedFetchedAt.get("redmondRoutes");
    let routeCount = 0;
    for (const feature of feedData("redmondRoutes") || []) {
      const p = feature.properties;
      if (!Number.isFinite(p.HoursSincePlowed) || p.HoursSincePlowed < 0 || !checkedAt || !lineParts(feature.geometry).length) continue;
      const hours = p.HoursSincePlowed + Math.max(0, now - checkedAt) / HOUR;
      if (hours >= 12) continue;
      routeCount++;
      L.geoJSON(feature, { pane: "cityTracks", style: trackStyle(hours, colors.plow) })
        .bindPopup(() => popup(p.StreetName || "Redmond snow route", [
          "City of Redmond · Plowed route",
          p.HoursSincePlowed === 0 ? "Reported plowed within the last hour at " + stamp(checkedAt) :
            "Approx. plowed around " + stamp(Math.floor((checkedAt - p.HoursSincePlowed * HOUR) / HOUR) * HOUR),
          "Reported " + p.HoursSincePlowed + (p.HoursSincePlowed === 1 ? " hour" : " hours") + " since plowed when checked " + stamp(checkedAt),
          p.VehicleNickName ? "Last reported plow: " + p.VehicleNickName : "",
          p.d_Priority ? "Priority " + p.d_Priority : ""
        ])).addTo(trackAgeGroups.plows[ageCategory(hours)]);
    }
    const positions = (feedData("redmondPositions") || []).filter(feature =>
      feature.properties.ReportTime >= now - 12 * HOUR && feature.properties.ReportTime <= now);
    for (const feature of positions) {
      const p = feature.properties;
      const marker = pointMarker(feature.geometry, "units", "redmond-end", "Redmond last GPS report");
      if (!marker) continue;
      marker.setOpacity(now - p.ReportTime < 3 * HOUR ? 1 : .5)
        .bindPopup(() => popup("Redmond last GPS report", [
          "City of Redmond · Vehicle " + p.VehicleId,
          "Reported " + stamp(p.ReportTime) + " (" + age(p.ReportTime) + ")",
          p.SpreaderStatus ? "Spreader: " + p.SpreaderStatus : "",
          "Last reported vehicle position."
        ])).addTo(redmondUnits);
    }
    const latest = Math.max(...positions.map(feature => feature.properties.ReportTime));
    const routesSummary = feedData("redmondRoutes") ? routeCount + " recent city routes" : "City route data unavailable";
    const positionsSummary = feedData("redmondPositions") ? positions.length + " reporting vehicles" : "GPS data unavailable";
    $("redmond-plow-time").textContent = "Redmond: " + routesSummary + " · " + positionsSummary +
      (Number.isFinite(latest) ? " · latest GPS " + stamp(latest) : "");
    $("winter-summary").textContent = (feedData("tracks") ? tracks.length.toLocaleString() : "—") + " tracks · " +
      (feedData("redmondRoutes") ? routeCount : "—") + " city routes";
    groups.units.addLayer(redmondUnits);
  }

  const markerSymbols = {
    "camera-pin": "📷",
    "weather": "🌡️",
    "alert-pin": "⚠️",
    "flood-pin": "🌊",
    "closed-pin": "⛔",
    "reopened-pin": "✅",
    "plow-end": "🚚",
    "spreader-end": "🚚",
    "redmond-end": "🚚"
  };

  function emojiIcon(className) {
    const size = Math.round(26 * markerSize / 100);
    return L.divIcon({
      className: "", html: '<span class="map-pin ' + className + '" aria-hidden="true">' + markerSymbols[className] + "</span>",
      iconSize: [size, size], iconAnchor: [size / 2, size / 2], popupAnchor: [0, -size / 2]
    });
  }

  function resizableMarker(latlng, pane, label, makeIcon, options = {}) {
    const marker = L.marker(latlng, { pane, title: label, alt: label, icon: makeIcon(), ...options });
    marker.on("add", () => marker.getElement()?.setAttribute("aria-label", label));
    if (pane === "trains") marker.once("remove", () => resizableMarkers.delete(marker));
    resizableMarkers.set(marker, makeIcon);
    return marker;
  }

  function emojiMarker(latlng, pane, className, label) {
    return resizableMarker(latlng, pane, label, () => emojiIcon(className));
  }

  const compactCustomerCount = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

  function outageCountLabel(count) {
    if (!Number.isFinite(count) || count < 0) return "?";
    return count < 1000 ? String(Math.round(count)) : compactCustomerCount.format(count).replace(/K$/, "k");
  }

  function outageFootprint(item) {
    const origin = map.project(item.center, 0);
    const points = item.boundary.map(point => map.project(point, 0).subtract(origin));
    const fallback = { center: item.center, area: 0, clearance: 0 };
    if (points.length < 3) return fallback;

    // Measure the polygon in zoom-zero map pixels and scale it for the current zoom.
    let doubleArea = 0, centroidX = 0, centroidY = 0;
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const a = points[j], b = points[i];
      const cross = a.x * b.y - b.x * a.y;
      doubleArea += cross;
      centroidX += (a.x + b.x) * cross;
      centroidY += (a.y + b.y) * cross;
    }
    if (!Number.isFinite(doubleArea) || Math.abs(doubleArea) < 1e-15) return fallback;

    function clearance(point) {
      let inside = false, nearest = Infinity;
      for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        const a = points[i], b = points[j];
        if ((a.y > point.y) !== (b.y > point.y) && point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
        nearest = Math.min(nearest, L.LineUtil.pointToSegmentDistance(point, a, b));
      }
      return inside ? nearest : 0;
    }

    const centroid = L.point(centroidX / (3 * doubleArea), centroidY / (3 * doubleArea));
    const reported = L.point(0, 0);
    const reportedClearance = clearance(reported);
    const centroidClearance = clearance(centroid);
    const best = centroidClearance > reportedClearance ? centroid : reported;
    return {
      center: map.unproject(origin.add(best), 0),
      area: Math.abs(doubleArea) / 2,
      clearance: Math.max(reportedClearance, centroidClearance)
    };
  }

  function makeOutageIcon(footprint, providerId, countLabel) {
    let previousKey, previousIcon;
    return () => {
      const zoomScale = map.getZoomScale(map.getZoom(), 0);
      const sizeScale = markerSize / 100;
      const labelWidth = Math.ceil((countLabel.length * 10 + 8) * sizeScale);
      const labelHeight = Math.ceil(22 * sizeScale);
      // The label's entire bounding box must fit inside the affected area.
      const showCount = countLabel !== "?" && footprint.clearance * zoomScale >= Math.hypot(labelWidth, labelHeight) / 2 + 2;
      const diameter = Math.max(10, Math.round(14 * sizeScale));
      const hitSize = 32;
      // Keep the dot for footprints smaller than it or too thin to have a visible fill.
      const polygonOnly = !showCount && footprint.clearance * zoomScale >= 1 &&
        footprint.area * zoomScale ** 2 >= Math.PI * (diameter / 2) ** 2;
      const width = showCount ? labelWidth : hitSize;
      const height = showCount ? labelHeight : hitSize;
      const key = polygonOnly ? "polygon-only" : showCount ? `label-${width}-${height}` : `dot-${diameter}`;
      if (key === previousKey) return previousIcon;
      if (polygonOnly) {
        // A readable polygon is its own interactive target until a count fits.
        previousKey = key;
        previousIcon = L.divIcon({ className: "outage-marker-hidden", html: "", iconSize: [0, 0], iconAnchor: [0, 0] });
        return previousIcon;
      }

      const span = document.createElement("span");
      span.className = "outage-marker " + (showCount ? "outage-count" : "outage-point");
      span.dataset.provider = providerId;
      span.setAttribute("aria-hidden", "true");
      if (showCount) span.textContent = countLabel;
      else span.style.setProperty("--outage-dot-size", diameter + "px");
      previousKey = key;
      previousIcon = L.divIcon({ className: "", html: span, iconSize: [width, height], iconAnchor: [width / 2, height / 2], popupAnchor: [0, -height / 2] });
      return previousIcon;
    };
  }

  function updateResizableMarker(marker, makeIcon, { preserveView = false } = {}) {
    const icon = makeIcon();
    if (marker.options.icon === icon) return;
    marker.setIcon(icon);
    marker.getElement()?.setAttribute("aria-label", marker.options.alt);
    if (!marker.isPopupOpen()) return;
    const popup = marker.getPopup();
    if (!preserveView) return popup.update();
    // Refresh the anchor without undoing the user's zoom target.
    const autoPan = popup.options.autoPan;
    popup.options.autoPan = false;
    try {
      popup.update();
    } finally {
      popup.options.autoPan = autoPan;
    }
  }

  function updateMarkerSize(size, persist = false) {
    markerSize = Math.max(60, Math.min(150, Math.round(Number(size) || DEFAULT_MARKER_SIZE)));
    document.documentElement.style.setProperty("--cp-marker-scale", String(markerSize / 100));
    $("marker-size").value = markerSize;
    $("marker-size-value").textContent = markerSize + "%";
    for (const [marker, makeIcon] of resizableMarkers) {
      updateResizableMarker(marker, makeIcon);
    }
    if (persist) {
      try {
        localStorage.setItem(MARKER_SIZE_KEY, String(markerSize));
      } catch {
        // The slider still works without persistent storage.
      }
    }
  }

  function pointMarker(geometry, pane, className, label) {
    const c = geometry?.coordinates;
    if (geometry?.type !== "Point" || !c || !Number.isFinite(c[0]) || !Number.isFinite(c[1])) return null;
    return emojiMarker([c[1], c[0]], pane, className, label);
  }
  function cameraPopup(item) {
    const content = popup(item.name, [item.source === "WSDOT" ? "Camera image provided by WSDOT" : "Camera image provided by " + item.source]);
    const image = document.createElement("img");
    image.alt = "Traffic camera at " + item.name;
    image.referrerPolicy = "no-referrer";
    const state = document.createElement("p");
    state.setAttribute("role", "status");
    const reload = () => {
      state.textContent = "Loading camera image…";
      const url = new URL(item.url);
      url.searchParams.set("_t", Date.now());
      image.src = url.href;
    };
    function finish(message) {
      state.textContent = message;
      // Only remeasure the current popup, not a late response from a previous opening.
      if (content.isConnected && item.layer.isPopupOpen()) item.layer.getPopup().update();
    }
    image.addEventListener("load", () => finish("Image fetched " + stamp(Date.now()) + ". Check any timestamp on the image."));
    image.addEventListener("error", () => finish("Camera image currently unavailable."));
    const buttons = document.createElement("div");
    buttons.className = "popup-actions";
    const button = document.createElement("button");
    button.textContent = "Refresh image";
    button.addEventListener("click", reload);
    buttons.append(button, safeLink(item.url, "Open image"));
    content.append(image, state, buttons);
    reload();
    return content;
  }
  function renderCameras() {
    groups.cameras.clearLayers();
    const seen = new Set();
    cameraItems = [];
    for (const [id, source, title, url] of [
      ["countyCameras", "King County", "Location", "ImageURL"],
      ["redmondCameras", "City of Redmond", "Description", "ImagePath"],
      ["stateCameras", "WSDOT", "CameraTitle", "ImageURL"]
    ]) {
      for (const feature of feedData(id) || []) {
        const p = feature.properties;
        const image = httpsImage(p[url]);
        if (!image || seen.has(image) || !p[title]) continue;
        const marker = pointMarker(feature.geometry, "cameras", "camera-pin", p[title]);
        if (!marker) continue;
        seen.add(image);
        const item = { name: p[title], source, url: image, layer: marker, providerId: id, feature };
        // Leaflet calls the content factory again on update. Reuse the image until close.
        let content;
        marker.bindPopup(() => content ??= cameraPopup(item), {
          maxWidth: 350, minWidth: 245, autoPanPaddingTopLeft: [48, 24], autoPanPaddingBottomRight: [18, 18]
        });
        marker.on("popupclose", () => { content = null; });
        cameraItems.push(item);
        marker.addTo(groups.cameras);
      }
    }
    cameraItems.sort((a, b) => a.name.localeCompare(b.name));
  }

  let expiryTimer, nextExpiry = Infinity;
  function scheduleExpiry(at) {
    clearTimeout(expiryTimer);
    nextExpiry = at;
    if (!Number.isFinite(at)) return;
    expiryTimer = setTimeout(() => {
      renderDomain("alerts");
      onAlertChange();
    }, Math.min(2147483647, Math.max(0, at - Date.now())));
  }
  let openAlert;
  map.on("popupopen", ({ popup }) => {
    const key = popup.getElement().querySelector("[data-alert-key]")?.dataset.alertKey;
    openAlert = key ? { key, popup } : null;
  });
  map.on("popupclose", () => { openAlert = null; });

  // Transparent pixels in a higher Leaflet canvas still intercept pointer events.
  // Only handle background clicks, never clicks on roads, trains or other features.
  map.on("click", event => {
    if (event.sourceTarget !== map || event.layer || picking()) return;
    const hit = alertItems.find(item => item.providerId === "nwsAlerts" && item.layer && layerVisibility[alertCategory(item)] &&
      distanceToAlert(item, event.latlng) === 0);
    if (hit) L.popup().setLatLng(event.latlng).setContent(hit.popup()).openOn(map);
    else fire.openSmoke(event.latlng, distanceToAlert);
  });

  function renderAlerts() {
    const now = Date.now();
    let next = Infinity;
    // Leaflet closes road popups when their bound layers are replaced.
    const selection = openAlert;
    for (const category of [...alertCategories, "weatherAlerts", "floodAlerts", "fireWeather"]) groups[category].clearLayers();
    const records = new Map();
    for (const notice of feedData("nwsAlerts") || []) {
      if (notice.validUntil <= now) continue;
      next = Math.min(next, notice.validUntil);
      records.set(notice.id, {
        flood: notice.event.includes("Flood"),
        fireWeather: notice.event === "Red Flag Warning" || notice.event === "Fire Weather Watch",
        providerId: "nwsAlerts", validUntil: notice.validUntil, name: notice.event + " · " + notice.area, source: "National Weather Service",
        status: "Until " + stamp(notice.endAt), url: notice.url,
        details: [notice.headline, notice.description, notice.instruction],
        features: notice.geometries.map(geometry => ({ type: "Feature", properties: {}, geometry }))
      });
    }
    for (const [id, agency] of [["countyAlerts", "King County"], ["redmondAlerts", "City of Redmond"], ["stateAlerts", "WSDOT"]]) {
      for (const feature of feedData(id) || []) {
        if (!feature.geometry) continue;
        const p = feature.properties;
        let item, key;
        if (id === "countyAlerts") {
          const get = field => p[countyAlertPrefix + field];
          const closed = get("StatusID") === 1;
          const reopened = get("StatusID") === 2;
          const openedAt = get("ActualOpenDate");
          const closedAt = get("ActualClosedDate");
          const plannedOpen = get("PlannedOpenDate");
          const name = get("ClosureName") || get("LocationLimits");
          const location = cleanText(get("LocationLimits"));
          const reason = cleanText(get("ClosureReason"));
          const description = cleanText(get("StatusOther"));
          const comment = cleanText(get("Comment"));
          // My Commute uses StatusOther for the detailed explanation of an "Other" reason,
          // and as supplemental information when a standard reason is selected.
          const reasons = [...new Set([reason.toLowerCase() !== "other" ? reason : "", description, comment].filter(Boolean))];
          item = {
            name, source: agency,
            status: closed ? "Reported closed" : reopened ? "Reported open" : "Reported restriction",
            details: [
              location && location !== cleanText(name) ? location : "",
              reasons.length ? (reopened ? "Original reason: " : "Reason: ") + reasons.join("\n") : "Detailed reason unavailable",
              closedAt ? (closed || reopened ? "Closed " : "Effective ") + stamp(closedAt) : "",
              reopened && openedAt ? "Reopened " + stamp(openedAt) : "",
              !reopened && plannedOpen ? "Expected reopening " + stamp(plannedOpen) : "",
              "Updated " + stamp(get("DBModDate"))
            ],
            url: "https://gismaps.kingcounty.gov/mycommute/default.aspx?clid=" + get("ClosureID"), closed, reopened
          };
          key = id + get("ClosureID");
        } else if (id === "redmondAlerts") {
          if (Number.isFinite(p.AlertEndDate)) {
            if (p.AlertEndDate <= now) continue;
            next = Math.min(next, p.AlertEndDate);
          }
          item = { validUntil: p.AlertEndDate, name: p.LocationDescription || p.AlertName, source: agency, status: "Active alert",
            details: [p.AlertName, p.TrafficImpactDescription, "Effective " + stamp(p.AlertStartDate) + " to " + stamp(p.AlertEndDate)],
            url: "https://gis.redmond.gov/traffic/" };
          key = id + p.AlertID;
        } else {
          const headline = cleanText(p.HeadlineMessage).replace(/\s+/g, " ");
          const summary = headline.length > 105 ? headline.slice(0, 102).trimEnd() + "…" : headline;
          item = { name: p.Road + " · " + summary, source: agency,
            status: p.RoadClosedFlag === 1 ? "Reported closed" : "Travel alert", closed: p.RoadClosedFlag === 1,
            details: [p.HeadlineMessage, "Updated " + stamp(p.LastModifiedDate)], url: "https://wsdot.com/travel/real-time/map/" };
          key = id + p.Road + p.HeadlineMessage;
        }
        if (!item.name) continue;
        item.flood = floodRoad(item);
        if (item.flood) item.status += " · Flood-related";
        const existing = records.get(key);
        if (existing) existing.features.push(feature);
        else records.set(key, { ...item, providerId: id, features: [feature] });
      }
    }
    scheduleExpiry(next);
    if (openAlert && !records.has(openAlert.key)) map.closePopup(openAlert.popup);
    alertItems = [];
    for (const [key, item] of records) {
      const alertGroup = groups[alertCategory(item)];
      const alertPopup = () => {
        const content = popup(item.name, [item.source + " · " + item.status, ...item.details.map(cleanText)]);
        content.dataset.alertKey = key;
        if (item.providerId === "nwsAlerts") {
          content.className = item.flood ? "wind-details flood-details" : "wind-details";
          if (!item.features.length) content.prepend("Map boundary unavailable");
        }
        content.append(safeLink(item.url, "View official alert"));
        return content;
      };
      if (selection?.key === key) {
        if (openAlert) openAlert.popup.setContent(alertPopup());
        else L.popup().setLatLng(selection.popup.getLatLng()).setContent(alertPopup()).openOn(map);
      }
      if (item.providerId === "nwsAlerts") {
        const layer = item.features.length ? L.geoJSON(item.features, {
          pane: "weatherAlerts", interactive: false, style: { color: item.fireWeather ? "#bf3a12" : item.flood ? "#007a99" : "#8560c0", weight: 2, dashArray: "6 4", fillOpacity: .12 }
        }).addTo(alertGroup) : null;
        alertItems.push({ ...item, layer, popup: alertPopup });
        continue;
      }
      const isLine = feature => lineParts(feature.geometry).length > 0;
      if (item.closed) {
        const closedLines = item.features.filter(isLine);
        for (const [color, weight] of [[colors.closureOutline, 8], [colors.closureWhite, 6]]) {
          L.geoJSON(closedLines, {
            pane: "alerts", interactive: false,
            style: { color, weight, lineCap: "butt", lineJoin: "round" }
          }).addTo(alertGroup);
        }
      }
      const layer = L.geoJSON(item.features, {
        pane: "alerts",
        style: feature => item.closed && isLine(feature)
          ? { color: colors.closure, weight: 6, dashArray: "10 8", lineCap: "butt", lineJoin: "round" }
          : { color: item.closed ? colors.closure : item.reopened ? colors.reopened : colors.alert,
            weight: item.reopened ? 4 : 5, dashArray: item.reopened ? null : "7 5", fillOpacity: .15 },
        pointToLayer: (feature, latlng) => emojiMarker(latlng, "incidentMarkers", item.closed ? "closed-pin" : item.reopened ? "reopened-pin" : item.flood ? "flood-pin" : "alert-pin", item.name)
      });
      layer.bindPopup(alertPopup).addTo(alertGroup);
      if (item.reopened || item.closed || item.flood) {
        const parts = item.features.flatMap(feature => lineParts(feature.geometry));
        const longest = parts.reduce((best, part) => part.length > best.length ? part : best, []);
        const midpoint = longest[Math.floor(longest.length / 2)];
        if (midpoint) {
          emojiMarker([midpoint[1], midpoint[0]], "incidentMarkers", item.reopened ? "reopened-pin" : item.closed ? "closed-pin" : "flood-pin",
            item.status + ": " + item.name).bindPopup(alertPopup).addTo(alertGroup);
        }
      }
      alertItems.push({ ...item, layer, popup: alertPopup });
    }
    alertItems.sort((a, b) => Number(Boolean(b.closed)) - Number(Boolean(a.closed)) || a.name.localeCompare(b.name));
  }

  function renderWeather() {
    groups.weather.clearLayers();
    weatherItems = [];
    for (const feature of feedData("weather") || []) {
      const p = feature.properties;
      const name = p.WeatherStationDescription || "Weather station";
      const marker = pointMarker(feature.geometry, "weather", "weather", name);
      if (!marker) continue;
      const temp = p.TemperatureFarhenheit;
      const road = p.SurfaceTemperature;
      const reading = temp && temp !== "N/A" ? temp + "°F air" : "Air temperature unavailable";
      const speed = String(p.WindSpeed ?? "").trim();
      const observation = /^\d+(\.\d+)?(\s*mph)?$/i.test(speed) ? "Observed wind " + parseFloat(speed) + " mph" : "";
      const item = { name, providerId: 'weather', feature, source: [reading, observation, "WSDOT"].filter(Boolean).join(" · "), layer: marker };
      marker.bindPopup(() => popup(name, [
        reading, road && road !== "N/A" ? "Reported surface temperature " + road : "Road surface temperature unavailable",
        observation || "Wind unavailable", "Visibility: " + (p.Visibility || "N/A"),
        "Report " + stamp(p.WeatherReportDateTime), "Data provided by WSDOT"
      ])).addTo(groups.weather);
      weatherItems.push(item);
    }
    weatherItems.sort((a, b) => a.name.localeCompare(b.name));
  }

  const outageProviders = [
    { id: "pseOutages", name: "Puget Sound Energy", short: "PSE", url: "https://www.pse.com/en/outage/outage-map/" },
    { id: "tannerOutages", name: "Tanner Electric", short: "Tanner", url: "https://tannerelectric.outagemap.coop/#/" }
  ];

  function outageTitle(provider, item) {
    return provider.id === "pseOutages" ? provider.short + " · " + item.name : item.name;
  }

  function outageReportTime(updatedAt) {
    return (Date.now() - updatedAt > 30 * 60000 ? "Older report · " : "Reported ") + stamp(updatedAt);
  }

  function outagePopup(provider, item, updatedAt) {
    const content = popup(outageTitle(provider, item), [
      provider.name + " · " + item.status,
      Number.isFinite(item.customers) ? item.customers.toLocaleString() + " customers affected" : "Customer count unavailable",
      item.cause ? "Cause: " + item.cause : "", item.comment || "",
      item.startedAt ? "Started " + stamp(item.startedAt) : item.started ? "Started " + item.started + " (Pacific time)" : "",
      item.estimatedAt ? "Estimated restoration " + stamp(item.estimatedAt) : item.estimated ? "Estimated restoration: " + item.estimated : "Estimated restoration unavailable",
      item.updated ? "Outage updated " + item.updated + " (Pacific time)" : "",
      outageReportTime(updatedAt) + (provider.id === "pseOutages" ? " · Via public PSE archive" : "")
    ]);
    content.append(safeLink(provider.url, "View official outage map"));
    return content;
  }

  function showOutage(providerId, item, updatedAt) {
    const provider = outageProviders.find(provider => provider.id === providerId);
    if (!provider) return;
    const footprint = outageFootprint(item);
    if (reports.activeFeedIds.includes(providerId) && !layerVisibility[providerId]) {
      layerVisibility[providerId] = true;
      applyLayerVisibility(true);
    }
    map.closePopup();
    if (footprint.area > 0) {
      map.fitBounds(L.latLngBounds(item.boundary), { padding: [45, 45], maxZoom: 15, animate: false });
    } else {
      map.setView(footprint.center, Math.max(14, map.getZoom()), { animate: false });
    }
    // Keep the selected report open even if the background refresh rebuilds the overlays.
    L.popup().setLatLng(footprint.center).setContent(outagePopup(provider, item, updatedAt)).openOn(map);
  }

  function renderPowerOutages() {
    const counts = [];
    for (const provider of outageProviders) {
      if (disabledOutageFeeds.includes(provider.id)) continue;
      const group = groups[provider.id];
      group.clearLayers();
      const report = feedData(provider.id)?.[0];
      const summary = $(provider.id + "-summary");
      if (reports.paused(provider.id) && reports.activeFeedIds.includes(provider.id)) {
        summary.textContent = "Updates paused while hidden";
        counts.push(provider.short + " paused");
        continue;
      }
      if (!report) {
        summary.textContent = !reports.activeFeedIds.includes(provider.id) ? "Disabled in Providers" : failures.has(provider.id) ? "Feed unavailable" : "Checking outage feed…";
        counts.push(provider.short + (!reports.activeFeedIds.includes(provider.id) ? " off" : failures.has(provider.id) ? " unavailable" : " pending"));
        continue;
      }
      const reportTime = outageReportTime(report.updatedAt);
      const customers = report.outages.reduce((sum, item) => sum + (Number.isFinite(item.customers) ? item.customers : 0), 0);
      const completeCounts = report.outages.every(item => Number.isFinite(item.customers));
      counts.push(provider.short + " " + report.outages.length);
      summary.textContent = report.outages.length.toLocaleString() + " reported outages in region · " +
        (completeCounts ? customers.toLocaleString() + " customers affected · " : "") + reportTime +
        (provider.id === "pseOutages" ? " · Third-party mirror" : "") + (failures.has(provider.id) ? " · Cached" : "");
      for (const item of report.outages) {
        const title = outageTitle(provider, item);
        const details = () => outagePopup(provider, item, report.updatedAt);
        const countLabel = outageCountLabel(item.customers);
        const customersLabel = Number.isFinite(item.customers) ? item.customers.toLocaleString() + " customers affected" : "Customer count unavailable";
        const label = title + " · " + customersLabel;
        const tooltip = () => {
          const content = document.createElement("span");
          for (const [className, text] of [
            ["outage-tooltip-title", title], ["outage-tooltip-separator", " · "], ["outage-tooltip-count", customersLabel]
          ]) {
            const part = document.createElement("span");
            part.className = className;
            part.textContent = text;
            content.append(part);
          }
          return content;
        };
        const tooltipClass = "outage-tooltip " + provider.id;
        const footprint = outageFootprint(item);
        if (footprint.area > 0) L.polygon(item.boundary, {
          pane: "outages", renderer: outageRenderer, color: outageColors[provider.id], fillColor: outageColors[provider.id], weight: 2, fillOpacity: .2, opacity: .85
        }).bindTooltip(tooltip, { sticky: true, className: tooltipClass }).bindPopup(details).addTo(group);
        resizableMarker(footprint.center, "outageMarkers", label, makeOutageIcon(footprint, provider.id, countLabel), { title: "" })
          .bindTooltip(tooltip, { direction: "top", className: tooltipClass }).bindPopup(details).addTo(group);
      }
    }
    $("outages-summary").textContent = counts.join(" · ");
  }

  const compactTooltip = window.matchMedia("(max-width: 760px)");
  let activeOutageTooltip;
  function keepOutageTooltipInView() {
    const element = activeOutageTooltip?.getElement();
    if (!element) return;
    element.style.removeProperty("translate");
    if (!compactTooltip.matches) return;
    const frame = map.getContainer().getBoundingClientRect();
    const box = element.getBoundingClientRect();
    const inset = 6;
    const x = Math.max(0, frame.left + inset - box.left) - Math.max(0, box.right - frame.right + inset);
    const y = Math.max(0, frame.top + inset - box.top) - Math.max(0, box.bottom - frame.bottom + inset);
    if (x || y) element.style.translate = x + "px " + y + "px";
  }
  map.on("tooltipopen", event => {
    if (!event.tooltip.getElement()?.classList.contains("outage-tooltip")) return;
    activeOutageTooltip = event.tooltip;
    keepOutageTooltipInView();
  });
  map.on("tooltipclose", event => {
    if (activeOutageTooltip === event.tooltip) activeOutageTooltip = null;
  });
  map.on("mousemove resize moveend", keepOutageTooltipInView);

  function showItem(item, group) {
    map.closePopup();
    // Switching out of Low data may have removed this provider's expiry timer.
    if (group === "alerts" && Number.isFinite(item.validUntil)) {
      if (item.validUntil <= Date.now()) return;
      if (item.validUntil < nextExpiry) scheduleExpiry(item.validUntil);
    }
    if (!item.layer) {
      // This is an information popup, not an inferred position.
      L.popup().setLatLng(map.getCenter()).setContent(item.popup()).openOn(map);
      return;
    }
    const category = group === "alerts" ? alertCategory(item) : group;
    if (!layerVisibility[category]) {
      layerVisibility[category] = true;
      applyLayerVisibility(true);
    }
    if (item.layer.getLatLng) {
      map.setView(item.layer.getLatLng(), Math.max(14, map.getZoom()), { animate: false });
      if (map.hasLayer(item.layer)) item.layer.openPopup();
      else {
        const content = item.layer.getPopup()?.getContent();
        if (content) L.popup().setLatLng(item.layer.getLatLng())
          .setContent(typeof content === "function" ? content(item.layer) : content).openOn(map);
      }
    } else {
      const bounds = item.layer.getBounds();
      if (!bounds.isValid()) return;
      map.fitBounds(bounds, { padding: [55, 55], maxZoom: 15, animate: false });
      if (group === "riverPhases" || group === "smoke") item.layer.getLayers()[0].openPopup(bounds.getCenter());
      else L.popup().setLatLng(bounds.getCenter()).setContent(item.popup()).openOn(map);
    }
  }
  // Measure to the nearest part of an alert rather than to its map marker.
  function distanceToAlert(item, view) {
    const origin = L.latLng(view.lat, view.lng);
    const projection = L.CRS.EPSG3857;
    const point = projection.project(origin);
    const project = coordinate => projection.project(L.GeoJSON.coordsToLatLng(coordinate));

    function contains(ring) {
      let inside = false;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const a = project(ring[i]);
        const b = project(ring[j]);
        if ((a.y > point.y) !== (b.y > point.y) &&
          point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
      }
      return inside;
    }

    function distanceToLine(line) {
      if (!line.length) return Infinity;
      let nearest = map.distance(origin, L.GeoJSON.coordsToLatLng(line[0]));
      for (let i = 1; i < line.length; i++) {
        const closest = L.LineUtil.closestPointOnSegment(point, project(line[i - 1]), project(line[i]));
        nearest = Math.min(nearest, map.distance(origin, projection.unproject(closest)));
      }
      return nearest;
    }

    function distanceToPolygon(rings) {
      if (rings.length && contains(rings[0]) && !rings.slice(1).some(contains)) return 0;
      return Math.min(...rings.map(distanceToLine));
    }

    function geometryDistance(geometry) {
      const coordinates = geometry.coordinates;
      switch (geometry.type) {
        case "Point": return distanceToLine([coordinates]);
        case "MultiPoint": return Math.min(...coordinates.map(coordinate => distanceToLine([coordinate])));
        case "LineString": return distanceToLine(coordinates);
        case "MultiLineString": return Math.min(...coordinates.map(distanceToLine));
        case "Polygon": return distanceToPolygon(coordinates);
        case "MultiPolygon": return Math.min(...coordinates.map(distanceToPolygon));
        case "GeometryCollection": return Math.min(...geometry.geometries.map(geometryDistance));
        default: return Infinity;
      }
    }

    return Math.min(...item.features.map(feature => geometryDistance(feature.geometry)));
  }

  function formatDistance(meters) {
    if (!Number.isFinite(meters)) return "";
    const miles = meters / 1609.344;
    return miles < .1 ? "<0.1 mi away" : miles.toFixed(1) + " mi away";
  }

  function alertDistanceLabel(item, meters) {
    if (!item.features.length) return "Map boundary unavailable";
    if (item.providerId === "nwsAlerts" && meters === 0) return "In alert area";
    return formatDistance(meters);
  }

  const rail = createRailLayer(map, groups.rail, reports, feedData, onAlertChange);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
      if (Date.now() >= nextExpiry) renderDomain("alerts");
      renderDomain("rail");
      onAlertChange();
    }
  });
  function showRail({ station, line }) {
    if (!layerVisibility.rail) {
      layerVisibility.rail = true;
      applyLayerVisibility(true);
    }
    if (station) rail.showStation(station);
    else rail.showLine(line);
  }

  const domains = {
    fire: { panes: [], render: fire.render },
    water: { panes: [], render: water.render },
    rail: { panes: [], render: rail.render },
    winter: { panes: ["units"], render: () => { renderTracks(); renderRedmondSnow(); } },
    cameras: { panes: ["cameras"], render: renderCameras },
    alerts: { panes: ["incidentMarkers"], render: renderAlerts },
    weather: { panes: ["weather"], render: renderWeather },
    outages: { panes: ["outageMarkers"], render: renderPowerOutages }
  };
  function renderDomain(name) {
    const domain = domains[name];
    for (const marker of resizableMarkers.keys()) {
      if (domain.panes.includes(marker.options.pane)) resizableMarkers.delete(marker);
    }
    domain.render();
  }
  updateMarkerSize(markerSize);
  $("marker-size").addEventListener("input", event => updateMarkerSize(event.target.value, true));
  map.on("zoomend", () => {
    for (const [marker, makeIcon] of resizableMarkers) {
      if (marker.options.pane === "outageMarkers") updateResizableMarker(marker, makeIcon, { preserveView: true });
    }
  });
  return {
    wind, water, fire, updateSourceNotes,
    setTrainsEnabled: createTrainLayer(map, groups.rail, resizableMarker, () => markerSize / 100),
    renderDomain, showRail, showItem, showOutage, distanceToAlert, alertDistanceLabel, formatDistance, setTilesEnabled,
    get cameraItems() { return cameraItems; },
    get alertItems() { return alertItems; },
    get weatherItems() { return weatherItems; }
  };
}
