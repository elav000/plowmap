import { loadNwsAlerts, validateNwsAlerts } from "./nws-alerts.js";
import { fireIds, validateFireFeature } from "./fire.js";
import { waterReading } from "./water.js";
import { linkStations } from "./link-stops.js";
import { httpError } from "./retry.js";
import { regionView } from "./cities.js?v=3";
import { powerOutageFeeds } from "./outages.js?v=3";

const KC = "https://gismaps.kingcounty.gov/arcgis/rest/services/RoadAlerts/";
const REDMOND = "https://gis.redmond.gov/arcgis/rest/services/Traffic/";
const REDMOND_SNOW = "https://gis.redmond.gov/arcgis/rest/services/SnowPlow/SnowRoutes/MapServer/";
const WSDOT = "https://data.wsdot.wa.gov/arcgis/rest/services/TravelInformation/";
const [[regionSouth, regionWest], [regionNorth, regionEast]] = regionView.bounds;
const regionalEnvelope = [regionWest, regionSouth, regionEast, regionNorth].join(",");
export const HOUR = 3600000;

async function query(layer, fields, options = {}, signal) {
  const features = [];
  const pageSize = 1000;
  let offset = 0;
  let previousPage;
  for (let page = 0; page < 100; page++) {
    const params = new URLSearchParams({
      f: "geojson", where: options.where || "1=1", outFields: fields, outSR: "4326",
      returnGeometry: "true", resultRecordCount: String(pageSize), resultOffset: String(offset)
    });
    if (options.water) {
      // These joined county layers reject pagination. Never accept a truncated report.
      params.delete("resultRecordCount");
      params.delete("resultOffset");
      if (options.water === "phases") params.set("maxAllowableOffset","0.0001");
    }
    if (options.summary) params.set("returnGeometry", "false");
    if (options.simplify) params.set("maxAllowableOffset", "0.001");
    if (options.regional) {
      params.set("geometry", regionalEnvelope);
      params.set("geometryType", "esriGeometryEnvelope");
      params.set("inSR", "4326");
      params.set("spatialRel", "esriSpatialRelIntersects");
    }
    if (options.order) params.set("orderByFields", options.order);
    const response = await fetch(layer + "/query?" + params, {
      cache: "no-cache", signal
    });
    if (!response.ok) throw httpError(response);
    const data = await response.json();
    if (data.error) throw new Error(data.error.message);
    if (data.type !== "FeatureCollection" || !Array.isArray(data.features)) throw new Error("Unexpected data response");
    if (options.water && (data.exceededTransferLimit || data.properties?.exceededTransferLimit)) throw new Error("Incomplete water report");
    if (options.fire && (data.exceededTransferLimit || data.properties?.exceededTransferLimit)) throw new Error("Incomplete fire or air report");
    if (options.summary) for (const feature of data.features) feature.geometry = null;
    validateGeoJSON(data.features);
    // Some ArcGIS services silently repeat the last page when pagination is unsupported.
    if (offset && data.features.length && JSON.stringify(data.features) === previousPage) {
      throw new Error("ArcGIS repeated a page");
    }
    previousPage = JSON.stringify(data.features);
    features.push(...data.features);
    if (data.features.length < pageSize && !data.exceededTransferLimit && !data.properties?.exceededTransferLimit) return features;
    if (!data.features.length) return features;
    offset += data.features.length;
  }
  throw new Error("ArcGIS pagination limit exceeded");
}

export function latestRedmondPositions(features) {
  const latest = new Map();
  for (const feature of features) {
    const p = feature.properties;
    if (!p.VehicleId || !Number.isFinite(p.ReportTime) || feature.geometry?.type !== "Point") continue;
    const previous = latest.get(p.VehicleId);
    if (!previous || p.ReportTime > previous.properties.ReportTime) latest.set(p.VehicleId, feature);
  }
  return [...latest.values()];
}

export const countyAlertPrefix = "roads.CurrentClosures_View.";
const countyAlertFieldNames = ["ClosureID", "ClosureName", "LocationLimits", "StatusID", "ClosureReason", "StatusOther", "ActualClosedDate", "ActualOpenDate", "PlannedOpenDate", "DBModDate", "Comment"];
const redmondAlertFields = "AlertID,AlertName,LocationDescription,TrafficImpactDescription,AlertStatus,AlertStartDate,AlertEndDate";
const stateAlertFields = "OBJECTID,Road,HeadlineMessage,LastModifiedDate,RoadClosedFlag";

const railGIS = "https://services.arcgis.com/ZOyb2t4B0UYuYNYH/arcgis/rest/services/Sound_Transit_Link_Light_";
async function loadRailMap(signal) {
  const options = { where: "STATUS='COMPLETE' AND LINK_TYPE NOT IN (2,9)" };
  const [routes, stations] = await Promise.all([
    query(railGIS + "Rail_Alignment_Simplified/FeatureServer/0", "LINK_TYPE,DESCRIPTION", options, signal),
    query(railGIS + "Station_Point/FeatureServer/0", "LINK_TYPE,NAME", options, signal)
  ]);
  if (!routes.length || !stations.length) throw new Error("Incomplete rail map");
  return [...routes, ...stations];
}

async function loadRailAlerts(signal) {
  const response = await fetch("https://s3.amazonaws.com/st-service-alerts-prod/alerts_pb.json", { signal, cache: "no-cache" });
  if (!response.ok) throw httpError(response);
  const feed = await response.json();
  if (!Array.isArray(feed.entity) || !Number.isFinite(Number(feed.header?.timestamp))) throw new Error("Invalid Link alerts");
  const notices = [];
  for (const { alert } of feed.entity) {
    const lines = new Set();
    const lineWide = new Set();
    const stations = new Set();
    for (const target of alert?.informed_entity || []) {
      const station = linkStations.get(target.stop_id);
      const route = target.route_id || target.trip?.route_id;
      const targets = route === "100479" ? [1] : route === "2LINE" ? [2] : !route && station ? station.lines : [];
      for (const line of targets) {
        lines.add(line);
        if (station?.lines.includes(line)) stations.add(station.name);
        else if (!target.stop_id && !target.trip) lineWide.add(line);
      }
    }
    if (!lines.size) continue;
    const english = field => field?.translation?.find(item => item.language === "en")?.text || "";
    const title = english(alert.header_text);
    if (!title) continue;
    notices.push({ title, detail: english(alert.description_text), lines: [...lines].sort().map(n => n + " Line").join(" · "),
      stations: [...stations], lineWide: [...lineWide], periods: alert.active_period || [] });
  }
  return [{ updatedAt: Number(feed.header.timestamp) * 1000, notices }];
}

const floodService = "https://gismaps.kingcounty.gov/arcgis/rest/services/Hydro/KingCo_flood_info/MapServer/";
const incidents = "https://services3.arcgis.com/T4QMspbfLg3qTGWY/arcgis/rest/services/WFIGS_Incident_Locations_Current/FeatureServer/0";
const smoke = "https://services2.arcgis.com/C8EMgrsFcRFL6LrL/arcgis/rest/services/NOAA_Satellite_Smoke_Detection_(v1)/FeatureServer/0";
const airNow = "https://services.arcgis.com/cJ9YHowT8TU7DUyn/arcgis/rest/services/Air_Now_Current_Monitors_PM25/FeatureServer/0";
function incidentFeed(id, name, category) {
  return { id, name, interval: 15 * 60000, load: signal => query(incidents,
    "IncidentName,IncidentTypeCategory,ModifiedOnDateTime_dt,FireOutDateTime,IncidentSize,PercentContained",
    { regional: true, fire: true, where: "IncidentTypeCategory = '" + category + "' AND FireOutDateTime IS NULL" }, signal) };
}
export const feeds = [
  incidentFeed("wildfires", "NIFC wildfires", "WF"),
  incidentFeed("burns", "NIFC prescribed burns", "RX"),
  ...["smoke", "smokeText"].map(id => ({ id, name: "NOAA satellite smoke", interval: 30 * 60000,
    load: signal => query(smoke, "Density,End_", { regional: true, fire: true, summary: id === "smokeText", simplify: id === "smoke" }, signal) })),
  { id: "airQuality", name: "EPA AirNow PM2.5 AQI", interval: 30 * 60000,
    load: signal => query(airNow, "SiteName,ValidTime,PM25_AQI,PM25_Measured,PM25,Status", { regional: true, fire: true }, signal) },
  { id: "riverPhases", name: "King County river phases", interval: 600000, load: signal => query(floodService+"7","*",{water:"phases"},signal) },
  { id: "riverGauges", name: "King County river gauges", interval: 600000, load: signal => query(floodService+"0","*",{water:"gauges"},signal) },
  { id: "railMap", name: "Link routes and stations", load: loadRailMap, interval: 24 * HOUR },
  { id: "nwsAlerts", name: "National Weather Service", load: loadNwsAlerts },
  { id: "railAlerts", name: "Sound Transit service alerts", load: loadRailAlerts },
  { id: "pseOutages", name: "PSE outages · third-party mirror", load: signal => powerOutageFeeds.loadPse(regionView.bounds, signal) },
  { id: "tannerOutages", name: "Tanner Electric outages", load: signal => powerOutageFeeds.loadTanner(regionView.bounds, signal) },
  {
    id: "tracks", name: "County winter tracks",
    load: async signal => (await Promise.all([0, 2, 3, 4].map(id => query(KC + "AVL_LiGOplowdata/MapServer/" + id,
      "OBJECTID,UserID,StartTime,EndTime,Label", { order: "OBJECTID ASC" }, signal)))).flat()
  },
  {
    id: "redmondRoutes", name: "Redmond snow routes",
    load: signal => query(REDMOND_SNOW + "1", "OBJECTID,StreetName,HoursSincePlowed,d_Priority,VehicleNickName",
      { order: "OBJECTID ASC" }, signal)
  },
  {
    id: "redmondPositions", name: "Redmond plow positions",
    load: async signal => {
      const since = new Date(Date.now() - 12 * HOUR).toISOString().slice(0, 19).replace("T", " ");
      const features = await query(REDMOND_SNOW + "0", "OBJECTID,VehicleId,ReportTime,SpreaderStatus",
        { where: "ReportTime >= timestamp '" + since + "'", order: "OBJECTID ASC" }, signal);
      return latestRedmondPositions(features);
    }
  },
  {
    id: "countyCameras", name: "County cameras",
    load: signal => query(KC + "KingCo_Road_Alerts/MapServer/3", "Location,ImageURL,Owner,CurrentStatus,TrafficCameraID",
      { where: "CurrentStatus = 'Active' AND Owner = 'King County'" }, signal)
  },
  {
    id: "redmondCameras", name: "Redmond cameras",
    load: signal => query(REDMOND + "Cameras/MapServer/0", "Description,ImagePath,d_Jurisdiction,TCID",
      { where: "d_Published = 'Yes' AND d_CameraStatus = 'Enabled'" }, signal)
  },
  {
    id: "stateCameras", name: "WSDOT cameras",
    load: signal => query(WSDOT + "TravelInfoCamerasWeather/FeatureServer/0", "CameraTitle,ImageURL,CompassDirection", { regional: true }, signal)
  },
  {
    id: "countyAlerts", name: "County alerts",
    load: signal => query(KC + "KingCo_Road_Alerts/MapServer/0", countyAlertFieldNames.map(f => countyAlertPrefix + f).join(","),
      { where: countyAlertPrefix + "StatusID IN (1,2,3)" }, signal)
  },
  {
    id: "redmondAlerts", name: "Redmond alerts",
    load: async signal => (await Promise.all([0, 1, 2].map(id => query(REDMOND + "Alerts/FeatureServer/" + id,
      redmondAlertFields, { where: "AlertStatus = 'ACT'" }, signal)))).flat()
  },
  {
    id: "stateAlerts", name: "WSDOT alerts",
    load: async signal => (await Promise.all([0, 1, 2].map(id => query(WSDOT + "TravelInfoRoadAlerts/FeatureServer/" + id,
      stateAlertFields, { regional: true }, signal)))).flat()
  },
  {
    id: "weather", name: "WSDOT weather",
    load: signal => query(WSDOT + "TravelInfoCamerasWeather/FeatureServer/1",
      "WeatherStationDescription,WeatherReportDateTime,TemperatureFarhenheit,SurfaceTemperature,WindSpeed,Visibility", { regional: true }, signal)
  }
];

const coordinateDepths = { Point: 0, MultiPoint: 1, LineString: 1, MultiLineString: 2, Polygon: 2, MultiPolygon: 3 };
function validCoordinates(value, depth) {
  if (!Array.isArray(value)) return false;
  if (depth) return value.every(point => validCoordinates(point, depth - 1));
  return value.length >= 2 && Number.isFinite(value[0]) && Number.isFinite(value[1]) &&
    Math.abs(value[0]) <= 180 && Math.abs(value[1]) <= 90;
}
function validGeometry(geometry) {
  if (geometry === null) return true;
  if (geometry?.type === "GeometryCollection") return Array.isArray(geometry.geometries) && geometry.geometries.every(validGeometry);
  return Object.hasOwn(coordinateDepths, geometry?.type) && validCoordinates(geometry.coordinates, coordinateDepths[geometry.type]);
}
function validateGeoJSON(features) {
  if (!Array.isArray(features) || !features.every(feature => feature?.type === "Feature" &&
      feature.properties && typeof feature.properties === "object" && !Array.isArray(feature.properties) && validGeometry(feature.geometry))) {
    throw new Error("Invalid GeoJSON feature");
  }
}
const textFields = {
  countyCameras: ["Location"], redmondCameras: ["Description"], stateCameras: ["CameraTitle"],
  countyAlerts: [countyAlertPrefix + "ClosureName", countyAlertPrefix + "LocationLimits"],
  redmondAlerts: ["LocationDescription", "AlertName"], stateAlerts: ["Road", "HeadlineMessage"],
  weather: ["WeatherStationDescription"]
};
function validLocation(point) {
  return Array.isArray(point) && point.length >= 2 && Number.isFinite(point[0]) && Number.isFinite(point[1]) &&
    Math.abs(point[0]) <= 90 && Math.abs(point[1]) <= 180;
}
export function validateFeedData(feedId, value) {
  if (feedId === "nwsAlerts") return validateNwsAlerts(value);
  if (feedId === "pseOutages" || feedId === "tannerOutages") {
    const report = value?.[0];
    if (!Array.isArray(value) || value.length !== 1 || !Number.isFinite(report?.updatedAt) || !Array.isArray(report.outages) ||
        !report.outages.every(item => typeof item?.name === "string" && validLocation(item.center) &&
          Array.isArray(item.boundary) && item.boundary.every(validLocation) &&
          (item.customers == null || Number.isFinite(item.customers) && item.customers >= 0))) {
      throw new Error("Invalid outage report");
    }
    return value;
  }
  if (feedId === "railAlerts") {
    const report = value?.[0];
    if (!Array.isArray(value) || value.length !== 1 || !Number.isFinite(report?.updatedAt) ||
        !Array.isArray(report.notices) || !report.notices.every(item => typeof item?.title === "string" &&
          typeof item.detail === "string" && typeof item.lines === "string" && Array.isArray(item.periods) &&
          (!item.stations || (Array.isArray(item.stations) && item.stations.every(name => typeof name === "string"))) &&
          (!item.lineWide || (Array.isArray(item.lineWide) && item.lineWide.every(line => line === 1 || line === 2))))) {
      throw new Error("Invalid rail alerts");
    }
    return value;
  }
  validateGeoJSON(value);
  if ((fireIds.includes(feedId) || feedId === "smokeText") && !value.every(feature => validateFireFeature(feedId, feature))) {
    throw new Error("Invalid fire or air report");
  }
  if (feedId === "riverPhases" || feedId === "riverGauges") {
    if (!value.length || !value.every(({geometry,properties})=>{
      const {name}=waterReading(feedId,properties);
      if (typeof name!=="string" || !name.trim()) return false;
      if (feedId==="riverGauges") return geometry?.type==="Point";
      const lines=geometry?.type==="MultiLineString" ? geometry.coordinates : geometry?.type==="LineString" ? [geometry.coordinates] : [];
      return lines.length && lines.every(line=>line.length>=2);
    })) throw new Error("Invalid county water report");
  }
  if (feedId === "railMap" && !value.every(feature => feature.geometry?.type === "Point"
    ? typeof feature.properties.NAME === "string" && Number.isInteger(feature.properties.LINK_TYPE)
    : ["LineString", "MultiLineString"].includes(feature.geometry?.type))) throw new Error("Invalid Link map");
  const fields = textFields[feedId] || [];
  if (!value.every(feature => fields.every(field => feature.properties[field] == null || typeof feature.properties[field] === "string"))) {
    throw new Error("Invalid report text field");
  }
  return value;
}

export const FEED_TIMEOUT = 40000;
export const REFRESH_INTERVAL = 5 * 60000;
export async function fetchFeedRecord(feed, previous, signal = AbortSignal.timeout(FEED_TIMEOUT)) {
  const incoming = validateFeedData(feed.id, await feed.load(signal));
  const fetchedAt = Date.now();
  const data = feed.id === "redmondPositions"
    ? latestRedmondPositions([...(previous?.data || []), ...incoming])
      .filter(feature => feature.properties.ReportTime >= fetchedAt - 12 * HOUR && feature.properties.ReportTime <= fetchedAt)
    : incoming;
  return { id: feed.id, fetchedAt, data };
}
