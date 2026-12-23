"use strict";

const KC = "https://gismaps.kingcounty.gov/arcgis/rest/services/RoadAlerts/";
const REDMOND = "https://gis.redmond.gov/arcgis/rest/services/Traffic/";
const REDMOND_SNOW = "https://gis.redmond.gov/arcgis/rest/services/SnowPlow/SnowRoutes/MapServer/";
const WSDOT = "https://data.wsdot.wa.gov/arcgis/rest/services/TravelInformation/";
const regionalEnvelope = "-122.55,47.05,-121.05,47.83";
const HOUR = 3600000;
const REFRESH_INTERVAL = 5 * 60000;
const $ = id => document.getElementById(id);
const css = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const plowAnimation = $("pixel-plow");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

function pausePixelPlow(paused) {
  plowAnimation.setAttribute("aria-pressed", String(paused));
  plowAnimation.title = paused ? "Click to resume the plow" : "Click to pause the plow";
}

pausePixelPlow(reducedMotion.matches);
plowAnimation.addEventListener("click", () => pausePixelPlow(plowAnimation.getAttribute("aria-pressed") !== "true"));
reducedMotion.addEventListener("change", event => pausePixelPlow(event.matches));

const colors = {
  plow: css("--cp-plow-track"), spreader: css("--cp-spreader-track"),
  alert: css("--cp-warning"), closure: css("--cp-danger"),
  closureWhite: css("--cp-closure-white"), closureOutline: css("--cp-closure-outline"),
  reopened: css("--cp-success")
};

const SIDEBAR_VISIBILITY_KEY = "eastside-winter-roads-sidebar-visible-v1";
let sidebarVisible = true;
try {
  sidebarVisible = localStorage.getItem(SIDEBAR_VISIBILITY_KEY) !== "false";
} catch {
  // Default to the visible sidebar when storage is unavailable.
}

function updateSidebarVisibility() {
  $("sidebar").hidden = !sidebarVisible;
  document.body.classList.toggle("sidebar-hidden", !sidebarVisible);
  const toggle = $("sidebar-toggle");
  const label = sidebarVisible ? "Hide pane" : "Show pane";
  toggle.setAttribute("aria-expanded", String(sidebarVisible));
  toggle.setAttribute("aria-label", label);
  toggle.title = label;
  $("sidebar-toggle-icon").textContent = sidebarVisible ? "◀" : "▶";
  $("sidebar-toggle-label").textContent = label;
}
updateSidebarVisibility();

const map = L.map("map", { zoomControl: true, preferCanvas: true });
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
const basemaps = { street, aerial, hybrid: L.layerGroup([aerial, labels]), terrain: L.layerGroup([terrain, labels]) };
const BASEMAP_KEY = "eastside-winter-roads-basemap-v1";
const basemapButtons = [...document.querySelectorAll("[data-basemap]")];
let activeBasemap;

function setBasemap(name) {
  const selected = Object.hasOwn(basemaps, name) ? name : "street";
  if (activeBasemap) map.removeLayer(activeBasemap);
  activeBasemap = basemaps[selected];
  activeBasemap.addTo(map);
  for (const button of basemapButtons) {
    const active = button.dataset.basemap === selected;
    button.setAttribute("aria-pressed", String(active));
    if (active) $("basemap-current").textContent = button.textContent;
  }
}

try { setBasemap(localStorage.getItem(BASEMAP_KEY)); } catch { setBasemap("street"); }
for (const button of basemapButtons) button.addEventListener("click", () => {
  setBasemap(button.dataset.basemap);
  try { localStorage.setItem(BASEMAP_KEY, button.dataset.basemap); } catch { /* Keep the selected view for this session. */ }
  $("basemap-panel").open = false;
  $("basemap-panel").querySelector("summary").focus();
});

const legendDisclosures = { "legend-panel": "eastside-winter-roads-legend-panel-v1", "legend-options": "eastside-winter-roads-legend-options-v1" };
for (const [id, key] of Object.entries(legendDisclosures)) {
  const panel = $(id);
  try {
    const saved = localStorage.getItem(key);
    if (saved !== null) panel.open = saved === "open";
  } catch { /* Use the default disclosure state. */ }
  panel.addEventListener("toggle", () => {
    try { localStorage.setItem(key, panel.open ? "open" : "closed"); } catch { /* Keep the state for this session. */ }
  });
}

const panes = { cityTracks: 405, tracks: 410, alerts: 440, outages: 450, units: 500, weather: 510, cameras: 520, outageMarkers: 540, incidentMarkers: 550 };
for (const [name, z] of Object.entries(panes)) {
  map.createPane(name);
  map.getPane(name).style.zIndex = z;
}
// Individual SVG paths allow polygon hover targets to pass through the spaces between them.
const outageRenderer = L.svg({ pane: "outages" });
const defaults = {
  plows: true, spreaders: true, units: true, cameras: true,
  closed: true, reopened: true, alerts: true, weather: false,
  pseOutages: true, tannerOutages: true,
  ageHour: true, ageRecent: true, ageOlder: true
};
const VISIBILITY_KEY = "eastside-winter-roads-layer-visibility-v1";
const groups = Object.fromEntries(["plows", "spreaders", "units", "cameras", "closed", "reopened", "alerts", "weather", "pseOutages", "tannerOutages"]
  .map(key => [key, L.layerGroup()]));
const OUTAGE_COLORS_KEY = "eastside-winter-roads-outage-colors-v1";
const outageColorControls = {
  pseOutages: { property: "--cp-pse-outage", input: "pse-outage-color" },
  tannerOutages: { property: "--cp-tanner-outage", input: "tanner-outage-color" }
};
const defaultOutageColors = Object.fromEntries(Object.entries(outageColorControls).map(([id, control]) => [id, css(control.property)]));
const outageColors = { ...defaultOutageColors };
let savedOutageColors;
try { savedOutageColors = JSON.parse(localStorage.getItem(OUTAGE_COLORS_KEY)); } catch { /* Use the defaults. */ }

function setOutageColor(id, color) {
  if (typeof color !== "string" || !/^#[0-9a-f]{6}$/i.test(color)) color = defaultOutageColors[id];
  outageColors[id] = color.toLowerCase();
  const control = outageColorControls[id];
  document.documentElement.style.setProperty(control.property, outageColors[id]);
  $(control.input).value = outageColors[id];
  groups[id].eachLayer(layer => {
    if (layer instanceof L.Polygon) layer.setStyle({ color: outageColors[id], fillColor: outageColors[id] });
  });
}

function saveOutageColors() {
  try { localStorage.setItem(OUTAGE_COLORS_KEY, JSON.stringify(outageColors)); } catch { /* Keep these colors for this session. */ }
}

for (const [id, control] of Object.entries(outageColorControls)) {
  setOutageColor(id, savedOutageColors?.[id]);
  $(control.input).addEventListener("input", event => {
    setOutageColor(id, event.target.value);
    saveOutageColors();
  });
}
$("reset-outage-colors").addEventListener("click", () => {
  for (const id of Object.keys(outageColorControls)) setOutageColor(id, defaultOutageColors[id]);
  saveOutageColors();
});
const ageKeys = ["ageHour", "ageRecent", "ageOlder"];
const trackAgeGroups = Object.fromEntries(["plows", "spreaders"].map(category => [
  category, Object.fromEntries(ageKeys.map(key => [key, L.layerGroup()]))
]));
const redmondUnits = L.layerGroup();
const alertCategories = ["closed", "reopened", "alerts"];
const checkboxKeys = ["plows", "spreaders", "units", "cameras", "weather", "pseOutages", "tannerOutages"];

function loadVisibility() {
  const initial = { ...defaults };
  try {
    const saved = JSON.parse(localStorage.getItem(VISIBILITY_KEY));
    for (const key of Object.keys(initial)) {
      if (typeof saved?.[key] === "boolean") initial[key] = saved[key];
    }
  } catch {
    // Visibility controls work even when browser storage is unavailable.
  }
  return initial;
}
const layerVisibility = loadVisibility();

function applyLayerVisibility(persist = false) {
  for (const [key, group] of Object.entries(groups)) {
    if (layerVisibility[key]) group.addTo(map);
    else group.remove();
  }
  for (const [category, ages] of Object.entries(trackAgeGroups)) {
    for (const [key, group] of Object.entries(ages)) {
      if (layerVisibility[key]) groups[category].addLayer(group);
      else groups[category].removeLayer(group);
    }
  }
  for (const key of checkboxKeys) $("show-" + key).checked = layerVisibility[key];
  const enabledAlerts = alertCategories.filter(key => layerVisibility[key]).length;
  $("show-alerts").checked = enabledAlerts === alertCategories.length;
  $("show-alerts").indeterminate = enabledAlerts > 0 && enabledAlerts < alertCategories.length;
  document.querySelectorAll(".legend-toggle").forEach(button => {
    button.setAttribute("aria-pressed", String(layerVisibility[button.dataset.layer]));
  });
  $("legend-all").textContent = Object.values(layerVisibility).some(Boolean) ? "Hide all" : "Show all";
  if (persist) {
    try {
      localStorage.setItem(VISIBILITY_KEY, JSON.stringify(layerVisibility));
    } catch {
      // Keep the current session's settings if storage is blocked.
    }
  }
}
for (const key of checkboxKeys) {
  $("show-" + key).addEventListener("change", event => {
    layerVisibility[key] = event.target.checked;
    applyLayerVisibility(true);
  });
}
$("show-alerts").addEventListener("change", event => {
  for (const key of alertCategories) layerVisibility[key] = event.target.checked;
  applyLayerVisibility(true);
});
document.querySelectorAll(".legend-toggle").forEach(button => button.addEventListener("click", () => {
  const key = button.dataset.layer;
  layerVisibility[key] = !layerVisibility[key];
  applyLayerVisibility(true);
}));
$("legend-all").addEventListener("click", () => {
  const visible = !Object.values(layerVisibility).some(Boolean);
  for (const key of Object.keys(layerVisibility)) layerVisibility[key] = visible;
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
  return item.closed ? "closed" : item.reopened ? "reopened" : "alerts";
}

let selectedPlace = "King County";
const SIDEBAR_SCROLL_KEY = "eastside-winter-roads-sidebar-scroll-v1";
let pendingSidebarView = null;
try { pendingSidebarView = JSON.parse(sessionStorage.getItem(SIDEBAR_SCROLL_KEY)); } catch { /* Start at the top. */ }
let activeTab = ["cameras", "alerts", "weather"].includes(pendingSidebarView?.tab) ? pendingSidebarView.tab : "cameras";
function restoreSidebarScroll() {
  if (!pendingSidebarView) return;
  $("sidebar").scrollTop = Number(pendingSidebarView.top) || 0;
  if (window.matchMedia("(max-width: 760px)").matches) window.scrollTo(0, Number(pendingSidebarView.pageY) || 0);
  pendingSidebarView = null;
}
window.addEventListener("pagehide", () => {
  try {
    sessionStorage.setItem(SIDEBAR_SCROLL_KEY, JSON.stringify(pendingSidebarView || {
      tab: activeTab, top: $("sidebar").scrollTop, pageY: window.scrollY
    }));
  } catch { /* The sidebar still works without storage. */ }
});
// A user interaction takes precedence over a scroll restoration awaiting the first reports.
for (const event of ["wheel", "touchstart", "pointerdown", "keydown"]) {
  $("sidebar").addEventListener(event, () => { pendingSidebarView = null; }, { passive: true });
}
// Preserve the independently selected state of every sidebar disclosure.
const sidebarPanels = {
  "location-panel": "eastside-winter-roads-location-panel-v1",
  "winter-panel": "eastside-winter-roads-winter-panel-v1",
  "layer-settings": "eastside-winter-roads-layer-settings-panel-v1",
  "local-data-panel": "eastside-winter-roads-local-panel-v1",
  "outages-panel": "eastside-winter-roads-outages-panel-v1",
  "resources-panel": "eastside-winter-roads-resources-panel-v1",
  "resource-api-panel": "eastside-winter-roads-resource-api-panel-v1"
};
function savePanelState(id) {
  try {
    localStorage.setItem(sidebarPanels[id], $(id).open ? "open" : "closed");
  } catch {
    // Keep the current panel state for this session.
  }
}

function updateSidebarAll() {
  const anyOpen = [...document.querySelectorAll(".sidebar-panel")].some(panel => panel.open);
  $("sidebar-all").textContent = anyOpen ? "Collapse all" : "Expand all";
}

for (const [id, key] of Object.entries(sidebarPanels)) {
  const panel = $(id);
  try {
    const saved = localStorage.getItem(key) ?? (id === "location-panel"
      ? localStorage.getItem("eastside-winter-roads-commute-panel-v1") : null);
    if (saved !== null) panel.open = saved === "open";
  } catch {
    // The panel state is still usable when browser storage is unavailable.
  }
  panel.addEventListener("toggle", event => {
    if (event.target !== panel) return;
    savePanelState(id);
    updateSidebarAll();
    if (id === "local-data-panel" && panel.open) renderList();
  });
}
$("sidebar-toggle").addEventListener("click", () => {
  const center = map.getCenter();
  const zoom = map.getZoom();
  sidebarVisible = !sidebarVisible;
  updateSidebarVisibility();
  try {
    localStorage.setItem(SIDEBAR_VISIBILITY_KEY, String(sidebarVisible));
  } catch {
    // Keep the selected pane visibility for this session.
  }
  map.invalidateSize({ pan: false, animate: false });
  map.setView(center, zoom, { animate: false, reset: true });
});
$("sidebar-all").addEventListener("click", () => {
  const expand = ![...document.querySelectorAll(".sidebar-panel")].some(panel => panel.open);
  for (const id of Object.keys(sidebarPanels)) {
    $(id).open = expand;
    savePanelState(id);
  }
  updateSidebarAll();
});
updateSidebarAll();
let tracks = [], cameraItems = [], alertItems = [], weatherItems = [];
let refreshing = false;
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

function updatePlace(name, namedPlace = true) {
  selectedPlace = name;
  $("place-summary").textContent = name;
  $("city-input").value = namedPlace ? name : "";
}

function centerOnCity(name, updateForecast = true) {
  cancelLocationRequest();
  updatePlace(name);
  map.closePopup();
  map.fitBounds(cityViews[name], { padding: [18, 18], maxZoom: 14, animate: false });
  if (updateForecast && name !== "King County") {
    const center = map.getCenter();
    weatherForecast.setLocation(center.lat, center.lng, name);
  }
  $("location-status").textContent = "Centered on " + name + ".";
  rememberLastView();
}

for (const name of Object.keys(cityViews)) {
  const option = document.createElement("option");
  option.value = name;
  $("city-list").append(option);
}

async function searchCity(event) {
  event.preventDefault();
  const term = $("city-input").value.trim().replace(/,?\s+(?:WA|Washington)$/i, "").trim();
  if (!term) return;
  const names = Object.keys(cityViews);
  const exact = names.find(name => name.toLowerCase() === term.toLowerCase());
  const matches = names.filter(name => name.toLowerCase().startsWith(term.toLowerCase()));
  if (exact || matches.length === 1) {
    centerOnCity(exact || matches[0]);
    return;
  }
  if (matches.length > 1) {
    $("location-status").textContent = "Choose a matching city from the suggestions.";
    return;
  }
  cancelLocationRequest();
  const request = ++locationRequest;
  $("city-go").disabled = true;
  $("location-status").textContent = "Looking up " + term + "…";
  try {
    const params = new URLSearchParams({ name: term + ", Washington", count: "25", language: "en", countryCode: "US" });
    const response = await fetch("https://geocoding-api.open-meteo.com/v1/search?" + params, { signal: AbortSignal.timeout(12000) });
    if (!response.ok) throw new Error("HTTP " + response.status);
    const result = await response.json();
    if (request !== locationRequest) return;
    const places = (result.results || []).filter(place => place.admin1 === "Washington" &&
      place.admin2 === "King" && place.feature_code?.startsWith("PPL") &&
      Number.isFinite(place.latitude) && Number.isFinite(place.longitude));
    const place = places.find(candidate => candidate.name.toLowerCase() === term.toLowerCase()) ||
      (places.length === 1 ? places[0] : null);
    if (!place) {
      $("location-status").textContent = places.length > 1
        ? "Enter a more specific city or community name."
        : "No matching King County city or community found.";
      return;
    }
    map.closePopup();
    updatePlace(place.name);
    map.setView([place.latitude, place.longitude], 13, { animate: false });
    weatherForecast.setLocation(place.latitude, place.longitude, place.name);
    $("location-status").textContent = "Centered on " + place.name + ".";
    rememberLastView();
  } catch {
    if (request === locationRequest) $("location-status").textContent = "Place lookup unavailable. Try a city from the suggestions.";
  } finally {
    if (request === locationRequest) $("city-go").disabled = false;
  }
}
$("city-form").addEventListener("submit", searchCity);
document.querySelectorAll(".tab").forEach(button => {
  button.setAttribute("aria-pressed", String(button.dataset.tab === activeTab));
  button.addEventListener("click", () => {
    activeTab = button.dataset.tab;
    document.querySelectorAll(".tab").forEach(tab => tab.setAttribute("aria-pressed", String(tab === button)));
    renderList();
  });
});

function stamp(value) {
  if (!Number.isFinite(Number(value)) || value === null || value === "") return "Unknown";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short"
  }).format(new Date(Number(value)));
}
function age(value) {
  const minutes = Math.max(0, Math.floor((Date.now() - value) / 60000));
  return minutes < 60 ? minutes + " min ago" : Math.floor(minutes / 60) + "h " + minutes % 60 + "m ago";
}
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
function cleanText(value) {
  return String(value ?? "").replace(/<br\s*\/?\s*>/gi, "\n").replace(/<[^>]+>/g, "").trim();
}
function popup(title, lines = []) {
  const div = document.createElement("div");
  const heading = document.createElement("h3");
  heading.textContent = title;
  div.append(heading);
  for (const line of lines.filter(Boolean)) {
    const p = document.createElement("p");
    p.textContent = line;
    div.append(p);
  }
  return div;
}
function safeLink(url, label) {
  const a = document.createElement("a");
  a.href = url;
  a.textContent = label;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  return a;
}
function httpsImage(value) {
  try {
    const url = new URL(String(value).trim());
    if (!["https:", "http:"].includes(url.protocol)) return null;
    url.protocol = "https:";
    return url.href;
  } catch { return null; }
}

async function query(layer, fields, options = {}) {
  const features = [];
  const pageSize = 1000;
  let offset = 0;
  while (true) {
    const params = new URLSearchParams({
      f: "geojson", where: options.where || "1=1", outFields: fields, outSR: "4326",
      returnGeometry: "true", resultRecordCount: String(pageSize), resultOffset: String(offset)
    });
    if (options.regional) {
      params.set("geometry", regionalEnvelope);
      params.set("geometryType", "esriGeometryEnvelope");
      params.set("inSR", "4326");
      params.set("spatialRel", "esriSpatialRelIntersects");
    }
    if (options.order) params.set("orderByFields", options.order);
    const response = await fetch(layer + "/query?" + params, {
      cache: "no-store", signal: AbortSignal.timeout(25000)
    });
    if (!response.ok) throw new Error("HTTP " + response.status);
    const data = await response.json();
    if (data.error) throw new Error(data.error.message);
    if (data.type !== "FeatureCollection" || !Array.isArray(data.features)) throw new Error("Unexpected data response");
    features.push(...data.features);
    if (data.features.length < pageSize && !data.exceededTransferLimit && !data.properties?.exceededTransferLimit) return features;
    if (!data.features.length) return features;
    offset += data.features.length;
  }
}

function latestRedmondPositions(features) {
  const latest = new Map();
  for (const feature of features) {
    const p = feature.properties;
    if (!p.VehicleId || !Number.isFinite(p.ReportTime) || feature.geometry?.type !== "Point") continue;
    const previous = latest.get(p.VehicleId);
    if (!previous || p.ReportTime > previous.properties.ReportTime) latest.set(p.VehicleId, feature);
  }
  return [...latest.values()];
}

const countyAlertPrefix = "roads.CurrentClosures_View.";
const countyAlertFieldNames = ["ClosureID", "ClosureName", "LocationLimits", "StatusID", "ClosureReason", "StatusOther", "ActualClosedDate", "ActualOpenDate", "PlannedOpenDate", "DBModDate", "Comment"];
const redmondAlertFields = "AlertID,AlertName,LocationDescription,TrafficImpactDescription,AlertStatus,AlertStartDate,AlertEndDate";
const stateAlertFields = "OBJECTID,Road,HeadlineMessage,LastModifiedDate,RoadClosedFlag";

const feeds = [
  { id: "pseOutages", name: "PSE outages", load: () => powerOutageFeeds.loadPse(L.latLngBounds(cityViews["King County"])) },
  { id: "tannerOutages", name: "Tanner Electric outages", load: () => powerOutageFeeds.loadTanner(L.latLngBounds(cityViews["King County"])) },
  {
    id: "tracks", name: "County winter tracks",
    load: async () => (await Promise.all([0, 2, 3, 4].map(id => query(KC + "AVL_LiGOplowdata/MapServer/" + id,
      "OBJECTID,UserID,StartTime,EndTime,Label", { order: "OBJECTID ASC" })))).flat()
  },
  {
    id: "redmondRoutes", name: "Redmond snow routes",
    load: () => query(REDMOND_SNOW + "1", "OBJECTID,StreetName,HoursSincePlowed,d_Priority,VehicleNickName",
      { order: "OBJECTID ASC" })
  },
  {
    id: "redmondPositions", name: "Redmond plow positions",
    load: async () => {
      const since = new Date(Date.now() - 12 * HOUR).toISOString().slice(0, 19).replace("T", " ");
      const features = await query(REDMOND_SNOW + "0", "OBJECTID,VehicleId,ReportTime,SpreaderStatus",
        { where: "ReportTime >= timestamp '" + since + "'", order: "OBJECTID ASC" });
      return latestRedmondPositions(features);
    }
  },
  {
    id: "countyCameras", name: "County cameras",
    load: () => query(KC + "KingCo_Road_Alerts/MapServer/3", "Location,ImageURL,Owner,CurrentStatus,TrafficCameraID",
      { where: "CurrentStatus = 'Active' AND Owner = 'King County'" })
  },
  {
    id: "redmondCameras", name: "Redmond cameras",
    load: () => query(REDMOND + "Cameras/MapServer/0", "Description,ImagePath,d_Jurisdiction,TCID",
      { where: "d_Published = 'Yes' AND d_CameraStatus = 'Enabled'" })
  },
  {
    id: "stateCameras", name: "WSDOT cameras",
    load: () => query(WSDOT + "TravelInfoCamerasWeather/FeatureServer/0", "CameraTitle,ImageURL,CompassDirection", { regional: true })
  },
  {
    id: "countyAlerts", name: "County alerts",
    load: () => query(KC + "KingCo_Road_Alerts/MapServer/0", countyAlertFieldNames.map(f => countyAlertPrefix + f).join(","),
      { where: countyAlertPrefix + "StatusID IN (1,2,3)" })
  },
  {
    id: "redmondAlerts", name: "Redmond alerts",
    load: async () => (await Promise.all([0, 1, 2].map(id => query(REDMOND + "Alerts/FeatureServer/" + id,
      redmondAlertFields, { where: "AlertStatus = 'ACT'" })))).flat()
  },
  {
    id: "stateAlerts", name: "WSDOT alerts",
    load: async () => (await Promise.all([0, 1, 2].map(id => query(WSDOT + "TravelInfoRoadAlerts/FeatureServer/" + id,
      stateAlertFields, { regional: true })))).flat()
  },
  {
    id: "weather", name: "WSDOT weather",
    load: () => query(WSDOT + "TravelInfoCamerasWeather/FeatureServer/1",
      "WeatherStationDescription,WeatherReportDateTime,TemperatureFarhenheit,SurfaceTemperature,WindSpeed,Visibility", { regional: true })
  }
];
const data = {};
const feedFetchedAt = new Map();
const failures = new Map();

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
  tracks = currentTracks(data.tracks || []);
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
  $("track-count").textContent = data.tracks ? tracks.length.toLocaleString() : "—";
  $("unit-count").textContent = data.tracks ? units.size : "—";
  const latest = tracks.at(-1)?.properties.EndTime;
  $("plow-time").textContent = latest ? "Latest reported treatment " + stamp(latest) + " · " + age(latest) :
    data.tracks ? "No treatment tracks reported in the past 12 hours." : "County track data unavailable.";
}

function renderRedmondSnow() {
  redmondUnits.clearLayers();
  const now = Date.now();
  const checkedAt = feedFetchedAt.get("redmondRoutes");
  let routeCount = 0;
  for (const feature of data.redmondRoutes || []) {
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
  const positions = (data.redmondPositions || []).filter(feature =>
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
  const routesSummary = data.redmondRoutes ? routeCount + " recent city routes" : "City route data unavailable";
  const positionsSummary = data.redmondPositions ? positions.length + " reporting vehicles" : "GPS data unavailable";
  $("redmond-plow-time").textContent = "Redmond: " + routesSummary + " · " + positionsSummary +
    (Number.isFinite(latest) ? " · latest GPS " + stamp(latest) : "");
  $("winter-summary").textContent = (data.tracks ? tracks.length.toLocaleString() : "—") + " tracks · " +
    (data.redmondRoutes ? routeCount : "—") + " city routes";
  groups.units.addLayer(redmondUnits);
}

const markerSymbols = {
  "camera-pin": "📷",
  "weather": "🌡️",
  "alert-pin": "⚠️",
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
    const polygonOnly = footprint.area > 0 && !showCount;
    const diameter = Math.round(3 * sizeScale * 2) / 2;
    const hitSize = Math.max(11, Math.ceil(diameter + 6));
    const width = showCount ? labelWidth : hitSize;
    const height = showCount ? labelHeight : hitSize;
    const key = polygonOnly ? "polygon-only" : showCount ? `label-${width}-${height}` : `dot-${diameter}-${hitSize}`;
    if (key === previousKey) return previousIcon;
    if (polygonOnly) {
      // A small polygon is its own interactive target. Hide the marker until a count fits.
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

function updateResizableMarker(marker, makeIcon) {
  const icon = makeIcon();
  if (marker.options.icon === icon) return;
  marker.setIcon(icon);
  marker.getElement()?.setAttribute("aria-label", marker.options.alt);
  if (marker.isPopupOpen()) marker.getPopup().update();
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
  image.addEventListener("load", () => { state.textContent = "Image fetched " + stamp(Date.now()) + ". Check any timestamp on the image."; });
  image.addEventListener("error", () => { state.textContent = "Camera image currently unavailable."; });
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
    for (const feature of data[id] || []) {
      const p = feature.properties;
      const image = httpsImage(p[url]);
      if (!image || seen.has(image) || !p[title]) continue;
      const marker = pointMarker(feature.geometry, "cameras", "camera-pin", p[title]);
      if (!marker) continue;
      seen.add(image);
      const item = { name: p[title], source, url: image, layer: marker };
      marker.bindPopup(() => cameraPopup(item), { maxWidth: 350, minWidth: 245, autoPanPaddingTopLeft: [48, 24], autoPanPaddingBottomRight: [18, 18] });
      cameraItems.push(item);
      marker.addTo(groups.cameras);
    }
  }
  cameraItems.sort((a, b) => a.name.localeCompare(b.name));
}

function renderAlerts() {
  for (const category of alertCategories) groups[category].clearLayers();
  const records = new Map();
  for (const [id, agency] of [["countyAlerts", "King County"], ["redmondAlerts", "City of Redmond"], ["stateAlerts", "WSDOT"]]) {
    for (const feature of data[id] || []) {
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
        item = { name: p.LocationDescription || p.AlertName, source: agency, status: "Active alert",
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
      const existing = records.get(key);
      if (existing) existing.features.push(feature);
      else records.set(key, { ...item, features: [feature] });
    }
  }
  alertItems = [];
  for (const item of records.values()) {
    const alertGroup = groups[alertCategory(item)];
    const alertPopup = () => {
      const content = popup(item.name, [item.source + " · " + item.status, ...item.details.map(cleanText)]);
      content.append(safeLink(item.url, "View official alert"));
      return content;
    };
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
      pointToLayer: feature => pointMarker(feature.geometry, "incidentMarkers", item.closed ? "closed-pin" : item.reopened ? "reopened-pin" : "alert-pin", item.name)
    });
    layer.bindPopup(alertPopup).addTo(alertGroup);
    if (item.reopened || item.closed) {
      const parts = item.features.flatMap(feature => lineParts(feature.geometry));
      const longest = parts.reduce((best, part) => part.length > best.length ? part : best, []);
      const midpoint = longest[Math.floor(longest.length / 2)];
      if (midpoint) {
        emojiMarker([midpoint[1], midpoint[0]], "incidentMarkers", item.reopened ? "reopened-pin" : "closed-pin",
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
  for (const feature of data.weather || []) {
    const p = feature.properties;
    const name = p.WeatherStationDescription;
    const marker = pointMarker(feature.geometry, "weather", "weather", name);
    if (!marker) continue;
    const temp = p.TemperatureFarhenheit;
    const road = p.SurfaceTemperature;
    const reading = temp && temp !== "N/A" ? temp + "°F air" : "Air temperature unavailable";
    const item = { name, source: reading + " · WSDOT", layer: marker };
    marker.bindPopup(() => popup(name, [
      reading, road && road !== "N/A" ? "Reported surface temperature " + road : "Road surface temperature unavailable",
      "Wind: " + (p.WindSpeed || "N/A"), "Visibility: " + (p.Visibility || "N/A"),
      "Report " + stamp(p.WeatherReportDateTime), "Data provided by WSDOT"
    ])).addTo(groups.weather);
    weatherItems.push(item);
  }
  weatherItems.sort((a, b) => a.name.localeCompare(b.name));
}

function renderPowerOutages() {
  const providers = [
    { id: "pseOutages", name: "Puget Sound Energy", short: "PSE", url: "https://www.pse.com/en/outage/outage-map/" },
    { id: "tannerOutages", name: "Tanner Electric", short: "Tanner", url: "https://tannerelectric.outagemap.coop/#/" }
  ];
  const counts = [];
  for (const provider of providers) {
    const group = groups[provider.id];
    group.clearLayers();
    const report = data[provider.id]?.[0];
    const summary = $(provider.id + "-summary");
    if (!report) {
      summary.textContent = failures.has(provider.id) ? "Feed unavailable" : "Checking outage feed…";
      counts.push(provider.short + " —");
      continue;
    }
    const stale = Date.now() - report.updatedAt > 30 * 60000;
    const reportTime = (stale ? "Older report · " : "Reported ") + stamp(report.updatedAt);
    const customers = report.outages.reduce((sum, item) => sum + (Number.isFinite(item.customers) ? item.customers : 0), 0);
    const completeCounts = report.outages.every(item => Number.isFinite(item.customers));
    counts.push(provider.short + " " + report.outages.length);
    summary.textContent = report.outages.length.toLocaleString() + " reported outages in region · " +
      (completeCounts ? customers.toLocaleString() + " customers affected · " : "") + reportTime +
      (provider.id === "pseOutages" ? " · Public mirror" : "") + (failures.has(provider.id) ? " · Cached" : "");
    for (const item of report.outages) {
      const title = provider.id === "pseOutages" ? provider.short + " · " + item.name : item.name;
      const details = () => {
        const content = popup(title, [
          provider.name + " · " + item.status,
          Number.isFinite(item.customers) ? item.customers.toLocaleString() + " customers affected" : "Customer count unavailable",
          item.cause ? "Cause: " + item.cause : "", item.comment || "",
          item.startedAt ? "Started " + stamp(item.startedAt) : item.started ? "Started " + item.started + " (Pacific time)" : "",
          item.estimatedAt ? "Estimated restoration " + stamp(item.estimatedAt) : item.estimated ? "Estimated restoration: " + item.estimated : "Estimated restoration unavailable",
          item.updated ? "Outage updated " + item.updated + " (Pacific time)" : "",
          reportTime + (provider.id === "pseOutages" ? " · Via public PSE archive" : "")
        ]);
        content.append(safeLink(provider.url, "View official outage map"));
        return content;
      };
      const countLabel = outageCountLabel(item.customers);
      const label = title + " · " + (Number.isFinite(item.customers) ? item.customers.toLocaleString() + " customers affected" : "Customer count unavailable");
      const tooltip = () => {
        const content = document.createElement("span");
        content.textContent = label;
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

function showItem(item, group) {
  map.closePopup();
  const category = group === "alerts" ? alertCategory(item) : group;
  if (!layerVisibility[category]) {
    layerVisibility[category] = true;
    applyLayerVisibility(true);
  }
  if (item.layer.getLatLng) {
    map.setView(item.layer.getLatLng(), Math.max(14, map.getZoom()), { animate: false });
    item.layer.openPopup();
  } else {
    const bounds = item.layer.getBounds();
    if (!bounds.isValid()) return;
    map.fitBounds(bounds, { padding: [55, 55], maxZoom: 15, animate: false });
    L.popup().setLatLng(bounds.getCenter()).setContent(item.popup()).openOn(map);
  }
  if (window.innerWidth <= 760) $("map").scrollIntoView({ behavior: "smooth", block: "start" });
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

function renderList() {
  const center = map.getCenter();
  const bounds = map.getBounds();
  const inView = item => bounds.contains(item.layer.getLatLng());
  const byMapDistance = (a, b) => map.distance(center, a.layer.getLatLng()) - map.distance(center, b.layer.getLatLng());
  const cameras = cameraItems.filter(inView);
  const weather = weatherItems.filter(inView);
  $("camera-count").textContent = "(" + cameras.length + ")";
  $("alert-count").textContent = "(" + alertItems.length + ")";
  $("weather-count").textContent = "(" + weather.length + ")";
  const counts = $("local-data-counts");
  counts.textContent = "📷 " + cameras.length + " · ⚠️ " + alertItems.length + " · 🌡️ " + weather.length;
  counts.setAttribute("aria-label", cameras.length + " cameras in view, " + alertItems.length + " regional alerts, " + weather.length + " weather stations in view");
  if (!$("local-data-panel").open) return;
  const sortedBySavedView = Boolean(viewSettings.saved);
  const alerts = activeTab === "alerts"
    ? alertItems.map(item => ({ ...item, distance: distanceToAlert(item, viewSettings.saved || center) }))
      .sort((a, b) => a.distance - b.distance)
    : alertItems;
  if (activeTab === "cameras") cameras.sort(byMapDistance);
  if (activeTab === "weather") weather.sort(byMapDistance);
  const items = { cameras, alerts, weather }[activeTab];
  const list = $("details");
  const content = document.createDocumentFragment();
  const scrollTop = $("sidebar").scrollTop;
  if (!items.length) {
    const empty = document.createElement("p");
    empty.className = "empty";
    empty.textContent = refreshing ? "Checking feeds…" : activeTab === "cameras" ? "No cameras in this map view. Try zooming out." :
      activeTab === "weather" ? "No weather stations in this map view. Try zooming out." : "No alerts returned by the regional feeds.";
    list.replaceChildren(empty);
    $("sidebar").scrollTop = scrollTop;
    return;
  }
  const sortNote = document.createElement("p");
  sortNote.className = "sort-note";
  sortNote.textContent = activeTab === "alerts"
    ? (sortedBySavedView ? "Nearest your saved view" : "Nearest map center") + " · straight-line distance"
    : "In the current map view · nearest first";
  content.append(sortNote);
  for (const item of items) {
    const button = document.createElement("button");
    button.className = "list-item";
    button.textContent = item.name;
    const sub = document.createElement("small");
    sub.textContent = [item.source, item.status, activeTab === "alerts" ? formatDistance(item.distance) : ""].filter(Boolean).join(" · ");
    button.append(sub);
    button.addEventListener("click", () => showItem(item, activeTab));
    content.append(button);
  }
  list.replaceChildren(content);
  $("sidebar").scrollTop = scrollTop;
}

function renderAll() {
  resizableMarkers.clear();
  renderTracks();
  renderRedmondSnow();
  renderCameras();
  renderAlerts();
  renderWeather();
  renderPowerOutages();
  renderList();
  restoreSidebarScroll();
}
async function refresh() {
  if (refreshing) return;
  refreshing = true;
  $("refresh").disabled = true;
  const previousFetches = [...feedFetchedAt.values()];
  $("last-check").textContent = previousFetches.length ? "Refreshing · previous reports" : "Checking public feeds…";
  $("cache-status").hidden = !previousFetches.length;
  $("winter-warning").hidden = false;
  $("winter-warning").textContent = previousFetches.length ? "Refreshing cached reports" : "Checking feeds";
  if (previousFetches.length) {
    $("cache-status").textContent = "Refreshing in the background · oldest displayed report fetched " + stamp(Math.min(...previousFetches));
  }
  const result = await Promise.allSettled(feeds.map(feed => feed.load()));
  const records = [];
  result.forEach((entry, index) => {
    const feed = feeds[index];
    if (entry.status === "fulfilled") {
      const fetchedAt = Date.now();
      // Position reports remain valid as last-known observations even if the city's query
      // temporarily omits a vehicle. Expire any retained report outside the 12-hour window.
      const value = feed.id === "redmondPositions"
        ? latestRedmondPositions([...(data[feed.id] || []), ...entry.value])
          .filter(feature => feature.properties.ReportTime >= fetchedAt - 12 * HOUR && feature.properties.ReportTime <= fetchedAt)
        : entry.value;
      data[feed.id] = value;
      feedFetchedAt.set(feed.id, fetchedAt);
      records.push({ id: feed.id, data: value, fetchedAt });
      failures.delete(feed.id);
    } else {
      const previous = feedFetchedAt.get(feed.id);
      failures.set(feed.id, feed.name + (previous ? " (previous report from " + stamp(previous) + ")" : " (unavailable)"));
      console.warn(feed.name, entry.reason);
    }
  });
  refreshing = false;
  $("refresh").disabled = false;
  $("last-check").textContent = (failures.size ? "Partial update · " : "Checked · ") + stamp(Date.now());
  $("cache-status").hidden = true;
  $("feed-issues").hidden = !failures.size;
  $("winter-warning").hidden = !failures.size;
  $("winter-warning").textContent = failures.size ? "Feed issue" : "";
  $("feed-issues").textContent = failures.size ? "Feed issue: " + [...failures.values()].join(", ") + "." : "";
  renderAll();
  void reportCache.write(records);
}

async function startReports() {
  $("refresh").disabled = true;
  const records = await reportCache.readAll();
  const feedIds = new Set(feeds.map(feed => feed.id));
  for (const record of records) {
    if (feedIds.has(record.id) && Array.isArray(record.data) && Number.isFinite(record.fetchedAt)) {
      data[record.id] = record.data;
      feedFetchedAt.set(record.id, record.fetchedAt);
    }
  }
  if (feedFetchedAt.size) {
    $("last-check").textContent = "Cached · " + stamp(Math.min(...feedFetchedAt.values()));
    renderAll();
  }
  weatherForecast.start(records.find(record => record.id === "forecast"), viewSettings.saved, viewSettings.startup);
  if (viewSettings.startup === "location") locate();
  void refresh();
  setInterval(refresh, REFRESH_INTERVAL);
}

const VIEW_STORAGE_KEY = "eastside-winter-roads-view-v1";
const startupModes = ["last", "county", "saved", "location"];
let locationRequest = 0;
let recordingView = false;

function validSavedView(view) {
  return view && Number.isFinite(view.lat) && Math.abs(view.lat) <= 85.05 &&
    Number.isFinite(view.lng) && Math.abs(view.lng) <= 180 &&
    Number.isInteger(view.zoom) && view.zoom >= 0 && view.zoom <= 19;
}

function loadViewSettings() {
  const defaults = { startup: "last", saved: null, last: null };
  try {
    const parsed = JSON.parse(localStorage.getItem(VIEW_STORAGE_KEY));
    if (!parsed || typeof parsed !== "object") return defaults;
    const saved = validSavedView(parsed.saved) ? parsed.saved : null;
    const last = validSavedView(parsed.last) ? parsed.last : null;
    const mode = parsed.startup === "commute" ? "county" : parsed.startup;
    const startup = startupModes.includes(mode) && (mode !== "saved" || saved) ? mode : "last";
    return { startup, saved, last };
  } catch {
    return defaults;
  }
}

let viewSettings = loadViewSettings();

function saveViewSettings() {
  try {
    localStorage.setItem(VIEW_STORAGE_KEY, JSON.stringify(viewSettings));
    return true;
  } catch {
    return false;
  }
}

function updateViewControls() {
  $("restore-view").disabled = !viewSettings.saved;
  $("startup-mode").querySelector('option[value="saved"]').disabled = !viewSettings.saved;
  $("startup-mode").value = viewSettings.startup;
  $("remember-view").checked = viewSettings.startup === "last";
}

function currentView() {
  const center = map.wrapLatLng(map.getCenter());
  return { lat: center.lat, lng: center.lng, zoom: map.getZoom(), placeName: selectedPlace };
}

function rememberLastView() {
  if (!recordingView) return;
  const view = currentView();
  if (!validSavedView(view)) return;
  viewSettings.last = view;
  saveViewSettings();
}

function cancelLocationRequest() {
  locationRequest++;
  $("city-go").disabled = false;
  if ($("locate").disabled) {
    $("locate").disabled = false;
    $("location-status").textContent = "Location request canceled.";
  }
}

function applyView(view) {
  cancelLocationRequest();
  map.closePopup();
  const place = typeof view.placeName === "string" && view.placeName.length <= 100 ? view.placeName : "Map view";
  updatePlace(place, !["Map view", "My location", "Saved view"].includes(place));
  map.setView([view.lat, view.lng], view.zoom, { animate: false });
}

function restoreView() {
  if (!viewSettings.saved) return;
  const view = viewSettings.saved;
  applyView(view);
  weatherForecast.setLocation(view.lat, view.lng, "Saved view");
  $("location-status").textContent = "Showing your saved map view.";
}

function locate() {
  cancelLocationRequest();
  if (!navigator.geolocation) {
    $("location-status").textContent = "This browser does not support location access.";
    return;
  }
  const request = ++locationRequest;
  $("locate").disabled = true;
  $("location-status").textContent = "Requesting your location…";
  navigator.geolocation.getCurrentPosition(position => {
    if (request !== locationRequest) return;
    $("locate").disabled = false;
    const { latitude, longitude, accuracy } = position.coords;
    map.closePopup();
    updatePlace("My location", false);
    map.setView([latitude, longitude], 14, { animate: false });
    weatherForecast.setLocation(latitude, longitude, "Your location");
    $("location-status").textContent = "Centered on your location" + (Number.isFinite(accuracy) ? " (accuracy about " + Math.round(accuracy) + " m)." : ".");
  }, error => {
    if (request !== locationRequest) return;
    $("locate").disabled = false;
    const messages = {
      1: "Location permission was denied. You can save a map view manually.",
      2: "Your location is unavailable. You can save a map view manually.",
      3: "Location lookup timed out. You can try again or save a view."
    };
    $("location-status").textContent = messages[error.code] || "Unable to locate you.";
  }, { enableHighAccuracy: false, timeout: 12000, maximumAge: 60000 });
}

$("locate").addEventListener("click", locate);
$("save-view").addEventListener("click", () => {
  cancelLocationRequest();
  const view = currentView();
  viewSettings.saved = view;
  viewSettings.startup = "saved";
  const persisted = saveViewSettings();
  updateViewControls();
  renderList();
  weatherForecast.setLocation(view.lat, view.lng, "Saved view");
  $("location-status").textContent = persisted ? "Saved. This view will open automatically on this browser." : "View saved for this session. Browser storage is unavailable.";
});
$("restore-view").addEventListener("click", restoreView);
$("startup-mode").addEventListener("change", event => {
  viewSettings.startup = event.target.value;
  const persisted = saveViewSettings();
  updateViewControls();
  if (viewSettings.startup === "saved") restoreView();
  else if (viewSettings.startup === "location") locate();
  else if (viewSettings.startup === "last") {
    rememberLastView();
    $("location-status").textContent = "The last viewed location will open automatically.";
  } else {
    centerOnCity("King County", false);
    $("location-status").textContent = "King County will open by default.";
  }
  if (!persisted) $("location-status").textContent = "Startup choice set for this session. Browser storage is unavailable.";
});

$("remember-view").addEventListener("change", event => {
  viewSettings.startup = event.target.checked ? "last" : viewSettings.saved ? "saved" : "county";
  updateViewControls();
  rememberLastView();
  $("location-status").textContent = event.target.checked ? "The last viewed location will open automatically." :
    viewSettings.saved ? "Your saved view will open by default." : "King County will open by default.";
});

updateMarkerSize(markerSize);
$("marker-size").addEventListener("input", event => updateMarkerSize(event.target.value, true));
centerOnCity("King County", false);
updateViewControls();
if (viewSettings.startup === "saved") restoreView();
else if (viewSettings.startup === "last" && viewSettings.last) {
  applyView(viewSettings.last);
  const view = viewSettings.last;
  if (view.placeName && !["Map view", "My location", "Saved view", "King County"].includes(view.placeName)) {
    const center = cityViews[view.placeName] ? L.latLngBounds(cityViews[view.placeName]).getCenter() : view;
    weatherForecast.setLocation(center.lat, center.lng, view.placeName);
  }
  $("location-status").textContent = "Restored your last map view.";
}
recordingView = true;
rememberLastView();
map.on("moveend", () => {
  rememberLastView();
  renderList();
});
map.on("zoomend", () => {
  for (const [marker, makeIcon] of resizableMarkers) {
    if (marker.options.pane === "outageMarkers") updateResizableMarker(marker, makeIcon);
  }
});
window.addEventListener("pagehide", rememberLastView);
$("refresh").addEventListener("click", () => {
  void refresh();
  void weatherForecast.refresh();
});
void startReports();
