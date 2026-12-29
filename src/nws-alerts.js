import { regionView } from './cities.js?v=3';
import { httpError } from './retry.js';

// County-scoped results establish relevance even when a forecast-zone lookup fails.
const countyAlerts = 'https://api.weather.gov/alerts/active?zone=WAC033';
const weatherEvents = new Set(['Red Flag Warning', 'Fire Weather Watch', 'Flood Advisory', 'Flood Watch', 'Flood Warning', 'Flash Flood Watch', 'Flash Flood Warning', 'Wind Advisory', 'High Wind Watch', 'High Wind Warning', 'Extreme Wind Warning']);
const officialAlert = /^https:\/\/api\.weather\.gov\/alerts\/urn:oid:[\w.:-]+$/;
const officialZone = /^https:\/\/api\.weather\.gov\/zones\/(?:(?:forecast|fire)\/WAZ|county\/WAC)\d{3}$/;
const [[south, west], [north, east]] = regionView.bounds;

function validPolygon(g) {
  return g?.type === 'Polygon' && Array.isArray(g.coordinates) && g.coordinates.length > 0 &&
    g.coordinates.every(ring => Array.isArray(ring) && ring.length >= 4 && ring.every(point =>
      Array.isArray(point) && Number.isFinite(point[0]) && Math.abs(point[0]) <= 180 &&
      Number.isFinite(point[1]) && Math.abs(point[1]) <= 90) &&
      ring[0][0] === ring.at(-1)[0] && ring[0][1] === ring.at(-1)[1]);
}

// Clip each segment to the region for intersection testing, not for drawing.
function intersects({ coordinates }) {
  let inside = false;
  for (const ring of coordinates) {
    for (let i = 1; i < ring.length; i++) {
      const [x,y] = ring[i-1], [u,v] = ring[i];
      if ((y > south) !== (v > south) && west < x + (u-x)*(south-y)/(v-y)) inside = !inside;
      let start = 0, end = 1;
      for (const [a,b,min,max] of [[x,u,west,east],[y,v,south,north]]) {
        if (a === b) {
          if (a < min || a > max) end = -1;
        } else {
          const t1 = (min-a)/(b-a), t2 = (max-a)/(b-a);
          start = Math.max(start, Math.min(t1,t2));
          end = Math.min(end, Math.max(t1,t2));
        }
      }
      if (start <= end) return true;
    }
  }
  return inside;
}

function polygons(g) {
  const parts = g?.type === 'MultiPolygon' && Array.isArray(g.coordinates)
    ? g.coordinates.map(coordinates => ({type:'Polygon', coordinates})) : [g];
  if (!parts.length || !parts.every(validPolygon)) return null;
  return parts.filter(intersects);
}

export function validateNwsAlerts(records) {
  if (!Array.isArray(records) || !records.every(row => row && officialAlert.test(row.id) && row.url === row.id &&
      weatherEvents.has(row.event) && ['area','headline','description','instruction'].every(key => typeof row[key] === 'string') &&
      Number.isFinite(row.validUntil) && Number.isFinite(row.endAt) && row.validUntil <= row.endAt &&
      Array.isArray(row.geometries) && row.geometries.every(validPolygon))) throw new Error('Invalid NWS alert report');
  return records;
}

export async function loadNwsAlerts(signal, { fetcher = fetch, now = Date.now, zoneTimeoutMs = 6000 } = {}) {
  async function get(url, cache, requestSignal) {
    const response = await fetcher(url, { signal: requestSignal, cache, redirect: 'error' });
    if (!response.ok) throw httpError(response);
    return response.json();
  }
  const { features } = await get(countyAlerts, 'no-cache', signal);
  if (!Array.isArray(features)) throw new Error('Invalid NWS response');
  // Optional outlines must not consume the whole feed's deadline.
  const timeout = AbortSignal.timeout(zoneTimeoutMs);
  const zoneSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const zones = new Map();
  function boundary(url) {
    if (typeof url !== 'string' || !officialZone.test(url)) return null;
    if (!zones.has(url)) zones.set(url, get(url, 'default', zoneSignal).then(zone => polygons(zone.geometry)).catch(error => {
      if (signal?.aborted) throw error;
      return null;
    }));
    return zones.get(url);
  }
  const seen = new Set();
  const rows = await Promise.all(features.map(async ({ id, properties: p, geometry }) => {
    if (!p || typeof p.event !== 'string') throw new Error('Invalid NWS feature');
    if (!weatherEvents.has(p.event)) return;
    if (!['Actual', 'Exercise', 'System', 'Test', 'Draft'].includes(p.status)) throw new Error('Invalid NWS weather alert status');
    if (p.status !== 'Actual' || p.messageType === 'Cancel' || seen.has(id)) return;
    seen.add(id);
    const ends = Date.parse(p.ends), expires = Date.parse(p.expires);
    const endAt = Number.isFinite(ends) ? ends : expires;
    const validUntil = Number.isFinite(expires) ? Math.min(endAt, expires) : endAt;
    if (validUntil <= now()) return;
    const parts = geometry ? [polygons(geometry)] : await Promise.all((p.affectedZones || []).map(boundary));
    const complete = parts.length && parts.every(Boolean);
    const geometries = complete ? parts.flat() : [];
    if (complete && !geometries.length) return;
    return { id, url: id, event: p.event, area: p.areaDesc || 'King County', headline: p.headline || '',
      description: p.description || '', instruction: p.instruction || '', endAt, validUntil, geometries };
  }));
  return validateNwsAlerts(rows.filter(Boolean));
}
