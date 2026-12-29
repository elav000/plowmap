import { unexpiredNotices } from "./rail.js?v=3";
import { $, stamp, safeLink } from "./ui.js";
import { disabledOutageFeeds } from "./runtime-config.js?v=2";

const outageProviders = [
  { id: "pseOutages", name: "PSE", url: "https://www.pse.com/en/outage/outage-map/" },
  { id: "tannerOutages", name: "Tanner Electric", url: "https://tannerelectric.outagemap.coop/#/" }
];
const alertProviders = [
  { id: "nwsAlerts", name: "National Weather Service" },
  { id: "countyAlerts", name: "King County" },
  { id: "redmondAlerts", name: "Redmond" },
  { id: "stateAlerts", name: "WSDOT" }
];
const NEARBY_METERS = 10 * 1609.344;
const PAGE_SIZE = 15;

function appendText(parent, tag, value, className) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.textContent = value;
  parent.append(element);
  return element;
}

function outageGeometry(item) {
  const coordinates = item.boundary.map(([lat, lng]) => [lng, lat]);
  if (coordinates.length < 3) return { type: "Point", coordinates: [item.center[1], item.center[0]] };
  coordinates.push(coordinates[0]);
  return { type: "Polygon", coordinates: [coordinates] };
}

export function createLowDataView({ reports, layers, locationControls, forecastEnabled, onOutageSelect }) {
  let outageLimit = PAGE_SIZE;
  let alertLimit = PAGE_SIZE;

  function sourceStatus(provider) {
    const fetchedAt = reports.feedFetchedAt.get(provider.id);
    if (disabledOutageFeeds.includes(provider.id)) return provider.name + " · Official site only";
    if (!fetchedAt) {
      return provider.name + (reports.failures.has(provider.id) || !navigator.onLine
        ? " · Unavailable (no cached report)" : " · Waiting for report");
    }
    const cached = !navigator.onLine || reports.failures.has(provider.id) || Date.now() - fetchedAt > 5 * 60000;
    return provider.name + (cached ? " · Cached " : " · Fetched ") + stamp(fetchedAt);
  }

  function addRow(list, title, detail, extra, url) {
    const item = document.createElement("li");
    appendText(item, "strong", title);
    appendText(item, "p", detail);
    if (extra) appendText(item, "p", extra, "note");
    if (url) item.append(safeLink(url, "Official report"));
    list.append(item);
    return item;
  }

  function render() {
    const selected = new Set(reports.activeFeedIds);
    const { view, place } = locationControls.nearbyLocation;
    $("low-data-context").textContent = place + " · " + view.lat.toFixed(3) + ", " + view.lng.toFixed(3);
    $("low-data-status").textContent = !navigator.onLine ? "Offline · showing stored reports"
      : reports.refreshing ? "Refreshing priority feeds…" : "Selected sources · priority reports";

    const outageStatuses = $("low-outage-status");
    outageStatuses.replaceChildren();
    const outages = [];
    for (const provider of outageProviders) {
      if (!selected.has(provider.id)) continue;
      const report = reports.data[provider.id]?.[0];
      const source = reports.sources.find(feed => feed.id === provider.id);
      const status = appendText(outageStatuses, "div", sourceStatus(source || provider) +
        (report ? " · Provider report " + stamp(report.updatedAt) : ""));
      status.append(" · ", safeLink(provider.url, "Official map"));
      for (const item of report?.outages || []) {
        const distance = layers.distanceToAlert({ features: [{ geometry: outageGeometry(item) }] }, view);
        if (distance <= NEARBY_METERS) outages.push({ item, provider, distance, updatedAt: report.updatedAt });
      }
    }
    outages.sort((a, b) => a.distance - b.distance);
    const outageList = $("low-outage-list");
    outageList.replaceChildren();
    for (const { item, provider, distance, updatedAt } of outages.slice(0, outageLimit)) {
      const count = Number.isFinite(item.customers) ? item.customers.toLocaleString() + " customers affected" : "Customer count unavailable";
      const estimate = item.estimatedAt ? stamp(item.estimatedAt) : item.estimated;
      const row = addRow(outageList, item.name.startsWith(provider.name) ? item.name : provider.name + " · " + item.name,
        [count, layers.formatDistance(distance), item.status].filter(Boolean).join(" · "),
        [item.cause, estimate ? "Estimated restoration " + estimate : ""].filter(Boolean).join(" · "));
      const button = appendText(row, "button", "View on map");
      button.type = "button";
      button.className = "low-data-map-link";
      button.setAttribute("aria-label", "View " + item.name + " on map");
      button.addEventListener("click", () => onOutageSelect(provider.id, item, updatedAt));
    }
    const availableOutages = outageProviders.filter(provider => selected.has(provider.id) && reports.feedFetchedAt.has(provider.id)).length;
    $("low-outage-summary").textContent = !outageProviders.some(provider => selected.has(provider.id))
      ? "No outage sources selected." : availableOutages
        ? outages.length + " reported outages within 10 miles in available feeds"
        : "Nearby outage information unavailable until a report is fetched.";
    $("low-outage-more").hidden = outages.length <= outageLimit;

    const alertStatuses = $("low-alert-status");
    alertStatuses.replaceChildren();
    for (const provider of alertProviders) if (selected.has(provider.id)) appendText(alertStatuses, "div", sourceStatus(provider));
    const alerts = layers.alertItems.filter(item => selected.has(item.providerId))
      .map(item => ({ item, distance: layers.distanceToAlert(item, view) }))
      .sort((a, b) => a.distance - b.distance);
    const alertList = $("low-alert-list");
    alertList.replaceChildren();
    for (const { item, distance } of alerts.slice(0, alertLimit)) {
      addRow(alertList, item.name, [item.source, item.status, layers.alertDistanceLabel(item, distance)].filter(Boolean).join(" · "),
        item.details.filter(Boolean).slice(0, 2).join(" · "), item.url);
    }
    $("low-alert-summary").textContent = !alertProviders.some(provider => selected.has(provider.id)) ? "No alert sources selected."
      : alertProviders.some(provider => selected.has(provider.id) && reports.feedFetchedAt.has(provider.id))
        ? alerts.length + " regional alerts in available feeds · nearest first"
        : "Alerts unavailable until a report is fetched.";
    $("low-alert-more").hidden = alerts.length <= alertLimit;
    const fireSources = reports.sources.filter(source => source.domain === "fire" && selected.has(source.id));
    $("low-fire").hidden = !fireSources.length;
    $("low-fire-status").replaceChildren();
    for (const source of fireSources) appendText($("low-fire-status"), "div", source.name + " · " + layers.fire.coverage(source.id));
    $("low-fire-list").replaceChildren();
    for (const row of layers.fire.rows) {
      if (selected.has(row.id)) addRow($("low-fire-list"), row.name, (row.stale ? "Stale or undated · " : "") + row.detail,
        row.source + " " + stamp(row.time), row.url);
    }
    const waterList = $("low-water-list");
    waterList.replaceChildren();
    for (const row of layers.water.rows) {
      if (selected.has(row.id)) addRow(waterList, row.name, row.detail, "King County · " + stamp(row.time));
    }
    $("low-water").hidden = !waterList.childElementCount;
    const otherSources = reports.sources.filter(source => selected.has(source.id) && !["outages", "alerts", "fire"].includes(source.domain));
    $("low-other-heading").hidden = !otherSources.length && !forecastEnabled();
    const otherList = $("low-other-status");
    otherList.replaceChildren();
    for (const source of otherSources) {
      const report = reports.data[source.id];
      const count = source.id === "railAlerts" ? report ? unexpiredNotices(report[0]).length : null : report?.length;
      appendText(otherList, "div", sourceStatus(source) + (count != null ? " · " + count.toLocaleString() + " records" : ""));
    }
    if (forecastEnabled()) appendText(otherList, "div", "Open-Meteo · " + $("forecast-current").textContent +
      " · " + $("forecast-status").textContent);
  }

  $("low-outage-more").addEventListener("click", () => { outageLimit += PAGE_SIZE; render(); });
  $("low-data-alerts-jump").addEventListener("click", () => $("low-alert-heading").scrollIntoView({ block: "start" }));
  $("low-alert-more").addEventListener("click", () => { alertLimit += PAGE_SIZE; render(); });
  return { render };
}
