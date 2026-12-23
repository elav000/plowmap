import { httpError } from "./retry.js";

export const powerOutageFeeds = (() => {
  const tannerBase = "https://outagemap-data.cloud.coop/tannerelectric/Hosted_Outage_Map/";
  const pseSnapshot = "https://raw.githubusercontent.com/richardsondev/pse-outages/main/outages.json";

  async function fetchJSON(url, signal) {
    const response = await fetch(url, { signal, cache: "no-cache" });
    if (!response.ok) throw httpError(response);
    return response.json();
  }

  function coordinates(latitude, longitude) {
    if (latitude == null || longitude == null || latitude === "" || longitude === "") return null;
    const point = [Number(latitude), Number(longitude)];
    return point.every(Number.isFinite) && Math.abs(point[0]) <= 90 && Math.abs(point[1]) <= 180 ? point : null;
  }

  function contains(bounds, point) {
    const [[south, west], [north, east]] = bounds;
    return point[0] >= south && point[0] <= north && point[1] >= west && point[1] <= east;
  }

  async function loadTanner(region, signal) {
    const [config, summary, boundaries] = await Promise.all([
      fetchJSON(tannerBase + "config.json", signal), fetchJSON(tannerBase + "summary.json", signal), fetchJSON(tannerBase + "outage.bounds.json", signal)
    ]);
    const origin = config.mapSettings?.boundaryExtent;
    if (!Array.isArray(origin) || !origin.slice(0, 2).every(Number.isFinite) || origin.length < 2 ||
        !Array.isArray(summary.outages) || !Number.isFinite(summary.lastUpdate) || !Array.isArray(boundaries.outageBoundaries)) {
      throw new Error("Invalid Tanner outage response");
    }
    // Tanner encodes Web Mercator coordinates relative to the lower-left boundary extent.
    const unproject = (x, y) => {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
      const radius = 6378137;
      const longitude = (origin[0] + x) / radius * 180 / Math.PI;
      const latitude = Math.atan(Math.sinh((origin[1] + y) / radius)) * 180 / Math.PI;
      return coordinates(latitude, longitude);
    };
    const geometryById = new Map(boundaries.outageBoundaries.map(item => [String(item.outageId), item.outageGeometry]));
    const outages = [];
    for (const item of summary.outages) {
      const center = unproject(item.x, item.y);
      if (!center || !contains(region, center)) continue;
      const boundary = (geometryById.get(String(item.id)) || []).map(point => unproject(point[0], point[1])).filter(Boolean);
      outages.push({
        id: String(item.id), name: "Tanner Electric outage", center, boundary, customers: item.nbrOut,
        status: item.planned ? "Planned outage" : "Reported outage", cause: item.cause, comment: item.comment,
        startedAt: item.timeOff, estimatedAt: item.estimateTime
      });
    }
    return [{ updatedAt: summary.lastUpdate, outages }];
  }

  async function loadPse(region, signal) {
    // The utility's own anonymous API does not allow browser cross-origin requests.
    // This public archive mirrors its outage map and provides the utility's report timestamp.
    const snapshot = await fetchJSON(pseSnapshot, signal);
    const updatedAt = Date.parse(snapshot.LastUpdated);
    if (!Array.isArray(snapshot.PseMap) || !Number.isFinite(updatedAt)) throw new Error("Invalid PSE outage snapshot");
    const outages = [];
    for (const item of snapshot.PseMap) {
      const provider = item.DataProvider;
      const pin = provider?.PointOfInterest;
      const center = coordinates(pin?.Latitude, pin?.Longitude);
      if (pin?.MapType !== "Outage" || !center || !contains(region, center)) continue;
      const fields = Object.fromEntries((provider.Attributes || []).filter(field => !field.NoDisplay).map(field => [field.RefName, field.Value]));
      const boundary = (item.Polygon || []).map(point => coordinates(point.Latitude, point.Longitude)).filter(Boolean);
      const count = Number(String(fields["Customers impacted"] ?? "").replace(/,/g, ""));
      outages.push({
        id: String(pin.Id), name: pin.Title || "PSE outage", center, boundary,
        customers: Number.isFinite(count) && fields["Customers impacted"] ? count : null,
        status: fields.Status || "Reported outage", cause: fields.Cause,
        started: fields.StartDate, estimated: fields["Est. Restoration time"], updated: fields.LastUpdated
      });
    }
    return [{ updatedAt, outages }];
  }

  return { loadTanner, loadPse };
})();
