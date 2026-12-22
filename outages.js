"use strict";

const powerOutageFeeds = (() => {
  const tannerBase = "https://outagemap-data.cloud.coop/tannerelectric/Hosted_Outage_Map/";
  const pseSnapshot = "https://raw.githubusercontent.com/richardsondev/pse-outages/main/outages.json";

  async function fetchJSON(url) {
    const response = await fetch(url, { signal: AbortSignal.timeout(25000), cache: "no-cache" });
    if (!response.ok) throw new Error("HTTP " + response.status);
    return response.json();
  }

  function coordinates(latitude, longitude) {
    if (latitude == null || longitude == null || latitude === "" || longitude === "") return null;
    const point = [Number(latitude), Number(longitude)];
    return point.every(Number.isFinite) && Math.abs(point[0]) <= 90 && Math.abs(point[1]) <= 180 ? point : null;
  }

  async function loadTanner(region) {
    const [config, summary, boundaries] = await Promise.all([
      fetchJSON(tannerBase + "config.json"), fetchJSON(tannerBase + "summary.json"), fetchJSON(tannerBase + "outage.bounds.json")
    ]);
    const origin = config.mapSettings?.boundaryExtent;
    if (!Array.isArray(origin) || !origin.slice(0, 2).every(Number.isFinite) || origin.length < 2 ||
        !Array.isArray(summary.outages) || !Number.isFinite(summary.lastUpdate) || !Array.isArray(boundaries.outageBoundaries)) {
      throw new Error("Invalid Tanner outage response");
    }
    // Tanner encodes Web Mercator coordinates relative to the lower-left boundary extent.
    const unproject = (x, y) => {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
      const point = L.CRS.EPSG3857.unproject(L.point(origin[0] + x, origin[1] + y));
      return coordinates(point.lat, point.lng);
    };
    const geometryById = new Map(boundaries.outageBoundaries.map(item => [String(item.outageId), item.outageGeometry]));
    const outages = [];
    for (const item of summary.outages) {
      const center = unproject(item.x, item.y);
      if (!center || !region.contains(center)) continue;
      const boundary = (geometryById.get(String(item.id)) || []).map(point => unproject(point[0], point[1])).filter(Boolean);
      outages.push({
        id: String(item.id), name: "Tanner Electric outage", center, boundary, customers: item.nbrOut,
        status: item.planned ? "Planned outage" : "Reported outage", cause: item.cause, comment: item.comment,
        startedAt: item.timeOff, estimatedAt: item.estimateTime
      });
    }
    return [{ updatedAt: summary.lastUpdate, outages }];
  }

  async function loadPse(region) {
    // The utility's own anonymous API does not allow browser cross-origin requests.
    // This public archive mirrors its outage map and provides the utility's report timestamp.
    const snapshot = await fetchJSON(pseSnapshot);
    const updatedAt = Date.parse(snapshot.LastUpdated);
    if (!Array.isArray(snapshot.PseMap) || !Number.isFinite(updatedAt)) throw new Error("Invalid PSE outage snapshot");
    const outages = [];
    for (const item of snapshot.PseMap) {
      const provider = item.DataProvider;
      const pin = provider?.PointOfInterest;
      const center = coordinates(pin?.Latitude, pin?.Longitude);
      if (pin?.MapType !== "Outage" || !center || !region.contains(center)) continue;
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
