import { $, stamp } from "./ui.js";
import { reportCache } from "./cache.js?v=2";
import { weatherForecast } from "./forecast.js?v=8";
import { createMapLayers } from "./map-layers.js?v=13";
import { createLocationControls } from "./location.js?v=6";
import { createReportStore, reportSources } from "./reports.js?v=5";
import { createProviderControls } from "./providers.js?v=2";
import { createLowDataView } from "./low-data.js?v=4";
import { setupPlow } from "./plow.js?v=6";

const mobileLayout = window.matchMedia("(max-width: 760px)");
const LOW_DATA_KEY = "eastside-winter-roads-low-data-v1";
let lowDataMode = !navigator.onLine;
try { lowDataMode ||= localStorage.getItem(LOW_DATA_KEY) === "true"; }
catch { /* Keep the default for this session. */ }

function updateLowDataPresentation() {
  document.body.classList.toggle("low-data", lowDataMode);
  $("low-data-view").hidden = !lowDataMode;
  $("low-data-toggle").setAttribute("aria-pressed", String(lowDataMode));
}
updateLowDataPresentation();
const plow = setupPlow();
const SIDEBAR_VISIBILITY_KEY = "eastside-winter-roads-sidebar-visible-v1";
function layoutKey(key) {
  return key + (mobileLayout.matches ? "-mobile" : "");
}
function readSidebarVisibility() {
  try {
    const saved = localStorage.getItem(layoutKey(SIDEBAR_VISIBILITY_KEY));
    if (saved !== null) return saved === "true";
  } catch { /* Use the layout's default. */ }
  return !mobileLayout.matches;
}
let sidebarVisible = readSidebarVisibility();

function updateSidebarVisibility() {
  $("sidebar").hidden = !sidebarVisible;
  document.body.classList.toggle("sidebar-hidden", !sidebarVisible);
  document.querySelector(".map-wrap").inert = mobileLayout.matches && sidebarVisible;
  const toggle = $("sidebar-toggle");
  const label = mobileLayout.matches
    ? (sidebarVisible ? (lowDataMode ? "Low data" : "Maps") : "Reports")
    : (sidebarVisible ? "Hide pane" : "Show pane");
  toggle.setAttribute("aria-expanded", String(sidebarVisible));
  toggle.setAttribute("aria-label", label);
  toggle.title = label;
  $("sidebar-toggle-icon").textContent = mobileLayout.matches
    ? (sidebarVisible ? "←" : "☰")
    : (sidebarVisible ? "◀" : "▶");
  $("sidebar-toggle-label").textContent = label;
}
updateSidebarVisibility();

export const map = L.map("map", { zoomControl: true, preferCanvas: true });
const mapDisclosures = {
  "legend-panel": { key: "eastside-winter-roads-legend-panel-v1", desktopOpen: true },
  "forecast-panel": { key: "eastside-winter-roads-forecast-panel-v1", desktopOpen: true },
  "legend-options": { key: "eastside-winter-roads-legend-options-v1", desktopOpen: false }
};
for (const section of document.querySelectorAll(".legend-group details")) {
  mapDisclosures[section.id] = {
    key: "eastside-winter-roads-" + section.id + "-v1", desktopOpen: true, mobileOpen: true
  };
}
const mapPanels = ["legend-panel", "forecast-panel"];
function restoreMapDisclosures() {
  let opened = false;
  for (const [id, { key, desktopOpen, mobileOpen = false }] of Object.entries(mapDisclosures)) {
    let open = mobileLayout.matches ? mobileOpen : desktopOpen;
    try {
      const saved = localStorage.getItem(layoutKey(key));
      if (saved === "open" || saved === "closed") open = saved === "open";
    } catch { /* Use the layout's default. */ }
    if (mobileLayout.matches && mapPanels.includes(id) && open) {
      open = !opened;
      opened = true;
    }
    $(id).open = open;
  }
}
restoreMapDisclosures();
for (const [id, { key }] of Object.entries(mapDisclosures)) {
  const panel = $(id);
  // Save the attribute change before navigation, not on the deferred toggle event.
  new MutationObserver(() => {
    try { localStorage.setItem(layoutKey(key), panel.open ? "open" : "closed"); }
    catch { /* Keep the state for this session. */ }
  }).observe(panel, { attributes: true, attributeFilter: ["open"] });
}
for (const id of mapPanels) {
  $(id).addEventListener("toggle", () => {
    if (!mobileLayout.matches || !$(id).open) return;
    for (const other of mapPanels) if (other !== id) $(other).open = false;
  });
}
map.on("popupopen", () => {
  if (mobileLayout.matches) for (const id of mapPanels) $(id).open = false;
});

const SIDEBAR_SCROLL_KEY = "eastside-winter-roads-sidebar-scroll-v1";
let pendingSidebarView = null;
try { pendingSidebarView = JSON.parse(sessionStorage.getItem(SIDEBAR_SCROLL_KEY)); } catch { /* Start at the top. */ }
let activeTab = ["cameras", "weather"].includes(pendingSidebarView?.tab) ? pendingSidebarView.tab : "cameras";
function restoreSidebarScroll() {
  if (!pendingSidebarView || !sidebarVisible) return;
  $("sidebar").scrollTop = Number(pendingSidebarView.top) || 0;
  pendingSidebarView = null;
}
window.addEventListener("pagehide", () => {
  try {
    sessionStorage.setItem(SIDEBAR_SCROLL_KEY, JSON.stringify(pendingSidebarView || {
      tab: activeTab, top: sidebarVisible ? $("sidebar").scrollTop : sidebarScrollTop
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
  "alerts-panel": "eastside-winter-roads-alerts-panel-v1",
  "fire-panel": "cascade-watch-fire-panel-v1",
  "water-panel": "eastside-winter-roads-water-panel-v1",
  "winter-panel": "eastside-winter-roads-winter-panel-v1",
  "layer-settings": "eastside-winter-roads-layer-settings-panel-v1",
  "local-data-panel": "eastside-winter-roads-local-panel-v1",
  "rail-panel": "eastside-winter-roads-rail-panel-v1",
  "outages-panel": "eastside-winter-roads-outages-panel-v1",
  "resources-panel": "eastside-winter-roads-resources-panel-v1",
  "resource-api-panel": "eastside-winter-roads-resource-api-panel-v1"
};
function savePanelState(id) {
  if (mobileLayout.matches && $(id).classList.contains("sidebar-panel")) return;
  try {
    localStorage.setItem(layoutKey(sidebarPanels[id]), $(id).open ? "open" : "closed");
  } catch {
    // Keep the current panel state for this session.
  }
}

function updateSidebarAll() {
  const anyOpen = [...document.querySelectorAll(".sidebar-panel")].some(panel => panel.open);
  $("sidebar-all").textContent = anyOpen ? "Collapse all" : "Expand all";
}

const sidebarPanelDefaults = Object.fromEntries(Object.keys(sidebarPanels).map(id => [id, $(id).open]));
const mobileReportIds = [...document.querySelectorAll("[data-mobile-report]")].map(button => button.dataset.mobileReport);
const MOBILE_REPORT_KEY = "eastside-winter-roads-mobile-report-v1";
let mobileReport = null;
try {
  const saved = sessionStorage.getItem(MOBILE_REPORT_KEY);
  if (mobileReportIds.includes(saved)) mobileReport = saved;
} catch { /* Start at the reports menu. */ }

function restoreSidebarPanels() {
  for (const [id, key] of Object.entries(sidebarPanels)) {
    if (mobileLayout.matches && mobileReportIds.includes(id)) continue;
    let open = sidebarPanelDefaults[id];
    try {
      const saved = localStorage.getItem(layoutKey(key)) ?? (!mobileLayout.matches && id === "location-panel"
        ? localStorage.getItem("eastside-winter-roads-commute-panel-v1") : null);
      if (saved !== null) open = saved === "open";
    } catch { /* Use the default panel state. */ }
    $(id).open = open;
  }
}

function syncMobileMenu() {
  for (const span of document.querySelectorAll("[data-mobile-info]")) {
    span.textContent = $(span.dataset.mobileInfo).textContent;
  }
}

function showMobileReport(id, resetScroll = true) {
  mobileReport = mobileReportIds.includes(id) ? id : null;
  $("mobile-reports-menu").hidden = !mobileLayout.matches || Boolean(mobileReport);
  $("mobile-report-back").hidden = !mobileLayout.matches || !mobileReport;
  for (const panelId of mobileReportIds) {
    const panel = $(panelId);
    panel.closest("section").classList.toggle("mobile-selected", mobileLayout.matches && panelId === mobileReport);
    panel.querySelector("summary").tabIndex = mobileLayout.matches ? -1 : 0;
    if (mobileLayout.matches && panelId === mobileReport) panel.open = true;
  }
  if (resetScroll) $("sidebar").scrollTop = 0;
  try { sessionStorage.setItem(MOBILE_REPORT_KEY, mobileReport || ""); }
  catch { /* Keep the current selection in this tab. */ }
  syncMobileMenu();
}

restoreSidebarPanels();
showMobileReport(mobileReport, false);
for (const [id] of Object.entries(sidebarPanels)) {
  const panel = $(id);
  if (mobileReportIds.includes(id)) {
    panel.querySelector("summary").addEventListener("click", event => {
      if (mobileLayout.matches) event.preventDefault();
    });
  }
  panel.addEventListener("toggle", event => {
    if (event.target !== panel) return;
    savePanelState(id);
    updateSidebarAll();
    if ((id === "local-data-panel" || id === "alerts-panel" || id === "water-panel" || id === "fire-panel") && panel.open) renderList();
  });
}
for (const button of document.querySelectorAll("[data-mobile-report]")) {
  button.addEventListener("click", () => {
    showMobileReport(button.dataset.mobileReport);
    $("mobile-report-back").focus({ preventScroll: true });
  });
}
$("mobile-report-back").addEventListener("click", () => {
  const previous = mobileReport;
  showMobileReport(null);
  document.querySelector('[data-mobile-report="' + previous + '"]')?.focus({ preventScroll: true });
});
let sidebarScrollTop = Number(pendingSidebarView?.top) || 0;
function toggleSidebar(visible, persist = true) {
  if (sidebarVisible) sidebarScrollTop = $("sidebar").scrollTop;
  if (mobileLayout.matches && persist && visible) {
    showMobileReport(null);
    sidebarScrollTop = 0;
    pendingSidebarView = null;
  }
  sidebarVisible = visible;
  updateSidebarVisibility();
  if (persist) {
    try { localStorage.setItem(layoutKey(SIDEBAR_VISIBILITY_KEY), String(sidebarVisible)); }
    catch { /* Keep the selected pane visibility for this session. */ }
  }
  if (sidebarVisible) {
    $("sidebar").scrollTop = sidebarScrollTop;
    restoreSidebarScroll();
  }
  map.invalidateSize({ pan: true, animate: false });
}
$("sidebar-toggle").addEventListener("click", () => toggleSidebar(!sidebarVisible));
mobileLayout.addEventListener("change", () => {
  restoreMapDisclosures();
  restoreSidebarPanels();
  showMobileReport(mobileReport, false);
  toggleSidebar(readSidebarVisibility(), false);
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && mobileLayout.matches && sidebarVisible && !document.querySelector("dialog[open]")) {
    toggleSidebar(false);
    $("sidebar-toggle").focus();
  }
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
// Keep third-party content out of the page until explicitly requested.
const updatesDialog = $("updates-dialog");
const networks = updatesDialog.querySelectorAll("[data-network]");
let socialProvider, activeNetwork;

function loadSocialFeed(network) {
  const { utility, facebook, x } = socialProvider;
  activeNetwork = network;
  for (const button of networks) button.setAttribute("aria-pressed", String(button.dataset.network === network));
  updatesDialog.querySelector("iframe")?.remove();
  const showX = network === "X";
  $("updates-x").hidden = !showX;
  $("updates-note").hidden = showX;
  $("updates-x-note").hidden = !showX;
  $("updates-link").hidden = showX;
  $("updates-refresh").hidden = showX;
  if (showX) {
    $("updates-handle").textContent = "@" + x;
    $("updates-profile").href = "https://x.com/" + x;
    return;
  }

  const link = $("updates-link");
  link.href = "https://www.facebook.com/" + facebook;
  const frame = document.createElement("iframe");
  frame.title = utility + " Facebook timeline";
  frame.referrerPolicy = "no-referrer";
  updatesDialog.append(frame);
  const params = new URLSearchParams({
    href: link.href, tabs: "timeline",
    width: frame.clientWidth, height: frame.clientHeight, adapt_container_width: "true"
  });
  frame.src = "https://www.facebook.com/plugins/page.php?" + params;
}

for (const button of document.querySelectorAll(".social-feeds")) {
  button.addEventListener("click", () => {
    socialProvider = button.dataset;
    $("updates-title").textContent = socialProvider.utility + " updates";
    updatesDialog.showModal();
    loadSocialFeed("Facebook");
  });
}
for (const button of networks) {
  button.addEventListener("click", () => {
    if (button.dataset.network !== activeNetwork) loadSocialFeed(button.dataset.network);
  });
}
$("updates-refresh").addEventListener("click", () => loadSocialFeed(activeNetwork));
updatesDialog.addEventListener("close", () => {
  if (!updatesDialog.open) updatesDialog.querySelector("iframe")?.remove();
});

let alertFilter = "all";
const alertFilters = document.querySelectorAll("[data-alert-filter]");
for (const button of alertFilters) {
  button.addEventListener("click", () => {
    alertFilter = button.dataset.alertFilter;
    for (const option of alertFilters) option.setAttribute("aria-pressed", String(option === button));
    renderList();
  });
}
function matchesAlertFilter(providerId, item) {
  if (alertFilter === "flood") return !item || item.flood;
  return alertFilter === "all" || (providerId === "nwsAlerts" ? "weather" : "road") === alertFilter;
}

document.querySelectorAll("[data-tab]").forEach(button => {
  button.setAttribute("aria-pressed", String(button.dataset.tab === activeTab));
  button.addEventListener("click", () => {
    activeTab = button.dataset.tab;
    document.querySelectorAll("[data-tab]").forEach(tab => tab.setAttribute("aria-pressed", String(tab === button)));
    renderList();
  });
});


const providerControls = createProviderControls(reportSources, () => lowDataMode, applyProviderSettings);
function forecastEnabled() {
  return providerControls.selected(lowDataMode).includes("forecast");
}

const reports = createReportStore({
  lowData: lowDataMode,
  feedIds: providerControls.selected(lowDataMode),
  onUpdate(domain) {
    layers.renderDomain(domain);
    if (["cameras", "alerts", "weather", "water", "fire"].includes(domain)) renderList();
    scheduleLowDataRender();
  },
  onStatus: updateReportStatus
});
const layers = createMapLayers(map, reports, { tilesEnabled: !lowDataMode, onAlertChange: renderList });
function updateWind() {
  layers.wind.setEnabled(!lowDataMode && forecastEnabled());
}
map.whenReady(updateWind);
function updateTrains() {
  layers.setTrainsEnabled(!lowDataMode && providerControls.selected(false).includes("railPositions"));
}
updateTrains();
function openRailMap(target) {
  if (mobileLayout.matches) toggleSidebar(false);
  for (const id of mapPanels) $(id).open = false;
  layers.showRail(target);
  if (lowDataMode) setLowDataMode(false);
  map.getContainer().focus({ preventScroll: true });
}
for (const button of document.querySelectorAll("[data-rail-line]")) {
  button.addEventListener("click", () => openRailMap({ line: Number(button.dataset.railLine) }));
}
$("rail-station").addEventListener("change", event => {
  if (event.target.value) openRailMap({ station: event.target.value });
  event.target.value = "";
});
const locationControls = createLocationControls(map, renderList, lowDataMode);
const lowDataView = createLowDataView({
  reports, layers, locationControls, forecastEnabled,
  onOutageSelect(providerId, item, updatedAt) {
    setLowDataMode(false);
    if (mobileLayout.matches && sidebarVisible) toggleSidebar(false);
    for (const id of mapPanels) $(id).open = false;
    layers.showOutage(providerId, item, updatedAt);
    map.getContainer().focus({ preventScroll: true });
  }
});
let lowDataRenderPending = false;
function scheduleLowDataRender() {
  if (!lowDataMode || lowDataRenderPending) return;
  lowDataRenderPending = true;
  requestAnimationFrame(() => {
    lowDataRenderPending = false;
    if (lowDataMode) lowDataView.render();
  });
}

let reportsStarted = false;
let forecastGeneration = 0;
function startOptionalForecast(afterReports) {
  const generation = ++forecastGeneration;
  if (!lowDataMode || !forecastEnabled()) return;
  void Promise.resolve(afterReports).then(() => {
    if (generation === forecastGeneration && lowDataMode && forecastEnabled()) weatherForecast.setPaused(false);
  });
}

function applyProviderSettings() {
  updateTrains();
  updateWind();
  weatherForecast.setPaused(!forecastEnabled() || lowDataMode);
  const refresh = reports.setMode(lowDataMode, providerControls.selected(lowDataMode));
  $("forecast-panel").hidden = !forecastEnabled();
  for (const domain of ["winter", "cameras", "alerts", "weather", "outages", "rail", "water", "fire"]) layers.renderDomain(domain);
  renderList();
  updateReportStatus();
  if (reportsStarted) startOptionalForecast(refresh || (lowDataMode && forecastEnabled() ? reports.refresh() : undefined));
}

function setLowDataMode(enabled, persist = true) {
  if (lowDataMode === enabled) return;
  lowDataMode = enabled;
  if (persist) {
    try { localStorage.setItem(LOW_DATA_KEY, String(enabled)); }
    catch { /* Keep the selection for this session. */ }
  }
  updateLowDataPresentation();
  updateSidebarVisibility();
  locationControls.setLowData(enabled);
  plow.render();
  layers.setTilesEnabled(!enabled);
  applyProviderSettings();
}

$("low-data-toggle").addEventListener("click", () => setLowDataMode(!lowDataMode));
$("low-data-full-map").addEventListener("click", () => setLowDataMode(false));
window.addEventListener("offline", () => {
  setLowDataMode(true, false);
  weatherForecast.setPaused(true);
});
window.addEventListener("online", () => {
  if (lowDataMode && forecastEnabled()) startOptionalForecast(reports.refresh());
});
const forecastObserver = new MutationObserver(scheduleLowDataRender);
for (const id of ["forecast-current", "forecast-status"]) {
  forecastObserver.observe($(id), { childList: true, characterData: true, subtree: true });
}
function renderList() {
  const { cameraItems, alertItems, weatherItems } = layers;
  const center = map.getCenter();
  const bounds = map.getBounds();
  const inView = item => bounds.contains(item.layer.getLatLng());
  const byMapDistance = (a, b) => map.distance(center, a.layer.getLatLng()) - map.distance(center, b.layer.getLatLng());
  const cameras = cameraItems.filter(inView);
  const weather = weatherItems.filter(inView);
  $("camera-count").textContent = "(" + cameras.length + ")";
  const weatherCount = alertItems.filter(item => item.providerId === "nwsAlerts").length;
  const alertSources = reports.sources.filter(source => source.domain === "alerts" && reports.activeFeedIds.includes(source.id));
  function countAlerts(isWeather, count) {
    const sources = alertSources.filter(source => (source.id === "nwsAlerts") === isWeather);
    if (!sources.length) return "Off";
    if (!sources.every(source => reports.feedFetchedAt.has(source.id))) return count ? count + "+" : "—";
    return count;
  }
  $("alert-count").textContent = countAlerts(true, weatherCount) + " weather · " +
    countAlerts(false, alertItems.length - weatherCount) + " road";
  const related = alertItems.filter(item => item.flood).length;
  $("water-count").textContent = related ? related + " flood-related" : "River conditions";
  $("fire-list").hidden = lowDataMode;
  if (!lowDataMode) layers.fire.list(center, item => {
    if (mobileLayout.matches) {
      toggleSidebar(false);
      for (const id of mapPanels) $(id).open = false;
      map.getContainer().focus({ preventScroll: true });
    }
    layers.showItem(item, item.id);
  });
  else {
    $("fire-count").textContent = "Low data";
    $("fire-status").textContent = "Select Low data sources in Providers. Layer switches apply to Maps.";
  }
  if ($("water-panel").open) layers.water.list(center, item => {
    if (lowDataMode) {
      setLowDataMode(false);
      // Switching providers replaces the Leaflet layers. Never open a detached reading.
      item = layers.water.rows.find(row => row.id === item.id && row.name === item.name);
      if (!item) return;
    }
    if (mobileLayout.matches) {
      toggleSidebar(false);
      for (const id of mapPanels) $(id).open = false;
      map.getContainer().focus({ preventScroll: true });
    }
    layers.showItem(item, item.id);
  });
  $("weather-count").textContent = "(" + weather.length + ")";
  const counts = $("local-data-counts");
  counts.textContent = "📷 " + cameras.length + " · 🌡️ " + weather.length;
  counts.setAttribute("aria-label", cameras.length + " cameras in view, " + weather.length + " weather stations in view");
  syncMobileMenu();
  scheduleLowDataRender();
  if ($("alerts-panel").open) {
    const alerts = alertItems.filter(item => matchesAlertFilter(item.providerId, item))
      .map(item => ({ ...item, distance: layers.distanceToAlert(item, center) }))
      .sort((a, b) => a.distance - b.distance);
    renderReportList($("alert-list"), "alerts", alerts, alertSources.filter(source => matchesAlertFilter(source.id)));
  }
  if ($("local-data-panel").open) {
    const items = activeTab === "cameras" ? cameras : weather;
    renderReportList($("details"), activeTab, items.sort(byMapDistance));
  }
}

function renderReportList(list, group, items, alertSources = []) {
  const content = document.createDocumentFragment();
  const scrollTop = $("sidebar").scrollTop;
  const unavailable = alertSources.filter(source => reports.failures.has(source.id) ||
    (!reports.refreshing && !reports.feedFetchedAt.has(source.id)));
  if (unavailable.length) {
    const note = document.createElement("p");
    note.className = "note";
    note.textContent = unavailable.map(source => source.name +
      (reports.feedFetchedAt.has(source.id) ? " · cached report" : " · unavailable")).join("; ");
    content.append(note);
  }
  if (!items.length) {
    const empty = document.createElement("p");
    empty.className = "empty";
    const kind = alertFilter === "all" ? "" : alertFilter + " ";
    if (reports.refreshing) empty.textContent = "Checking feeds…";
    else if (group === "cameras") empty.textContent = "No cameras in this map view. Try zooming out.";
    else if (group === "weather") empty.textContent = "No weather stations in this map view. Try zooming out.";
    else if (!alertSources.length) empty.textContent = "No " + kind + "alert sources selected.";
    else if (unavailable.length) empty.textContent = "Alert coverage incomplete.";
    else empty.textContent = "No " + kind + "alerts returned by the regional feeds.";
    list.replaceChildren(content, empty);
    $("sidebar").scrollTop = scrollTop;
    return;
  }
  const sortNote = document.createElement("p");
  sortNote.className = "sort-note";
  sortNote.textContent = group === "alerts"
    ? "Nearest map center · straight-line distance"
    : "In the current map view · nearest first";
  content.append(sortNote);
  for (const item of items) {
    const button = document.createElement("button");
    button.className = "list-item";
    button.textContent = (item.flood ? "🌊 " : "") + item.name;
    const sub = document.createElement("small");
    sub.textContent = [item.source, item.status, group === "alerts" ? layers.alertDistanceLabel(item, item.distance) : ""].filter(Boolean).join(" · ");
    button.append(sub);
    button.addEventListener("click", () => {
      if (lowDataMode) setLowDataMode(false);
      if (mobileLayout.matches) {
        toggleSidebar(false);
        for (const id of mapPanels) $(id).open = false;
        map.getContainer().focus({ preventScroll: true });
      }
      layers.showItem(item, group);
    });
    content.append(button);
  }
  list.replaceChildren(content);
  $("sidebar").scrollTop = scrollTop;
}


function updateReportStatus() {
  syncMobileMenu();
  const { refreshing, feedFetchedAt } = reports;
  const activeIds = new Set(reports.activeFeedIds.filter(id => !reports.paused(id)));
  const failures = new Map([...reports.failures].filter(([id]) => activeIds.has(id)));
  const times = [...feedFetchedAt].filter(([id]) => activeIds.has(id)).map(([, time]) => time);
  scheduleLowDataRender();
  $("refresh").disabled = refreshing;
  $("last-check").textContent = !navigator.onLine ? (times.length ? "Offline · cached reports" : "Offline · no cached reports") : refreshing ? (times.length ? "Refreshing · previous reports" : "Checking public feeds…") :
    (failures.size ? "Partial update · " : "Checked · ") + (times.length ? stamp(Math.max(...times)) : "No reports");
  $("cache-status").hidden = !refreshing || !times.length;
  if (refreshing && times.length) $("cache-status").textContent = "Refreshing in the background · oldest displayed report fetched " + stamp(Math.min(...times));
  $("winter-warning").hidden = !failures.size && !refreshing;
  $("winter-warning").textContent = refreshing ? "Refreshing reports" : "Feed issue";
  $("feed-issues").hidden = !failures.size;
  $("feed-issues").textContent = "Feed issue: " + [...failures].map(([id, name]) => name +
    (feedFetchedAt.has(id) ? " (previous report from " + stamp(feedFetchedAt.get(id)) + ")" : " (unavailable)")).join(", ") + ".";
  if (!refreshing) renderList();
}

async function startReports() {
  $("refresh").disabled = true;
  const records = await reportCache.readAll();
  reports.restore(records);
  layers.renderDomain("rail");
  syncMobileMenu();
  renderList();
  if (records.some(record => Array.isArray(record.data))) restoreSidebarScroll();
  $("forecast-panel").hidden = !forecastEnabled();
  weatherForecast.setPaused(!forecastEnabled() || lowDataMode);
  weatherForecast.start(records.find(record => record.id === "forecast"));
  reportsStarted = true;
  const initial = reports.start();
  startOptionalForecast(initial);
  initial.then(restoreSidebarScroll);
}
$("refresh").addEventListener("click", () => {
  void layers.wind.refresh();
  const refresh = reports.refresh(true);
  if (forecastEnabled()) {
    if (lowDataMode) void refresh.then(() => weatherForecast.refresh(true));
    else void weatherForecast.refresh(true);
  }
});
void startReports();
