import { cityViews } from './cities.js?v=3';
import { $, popup, stamp } from './ui.js';
import { httpError, nextRetry } from './retry.js';

export const windFields = 'wind_speed_10m,wind_direction_10m,wind_gusts_10m';
export const windSpeed = value => Number.isFinite(value) && value >= 0 ? Math.round(value) : null;
export function windFrom(degrees) {
  if (!Number.isFinite(degrees) || degrees < 0 || degrees > 360) return '';
  return ['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSW','SW','WSW','W','WNW','NW','NNW'][Math.round(degrees / 22.5) % 16];
}

// Prioritize regional reference points, then fill space with city bounds centers.
// These are model requests, not station coordinates.
const places = [
  ['Seattle', 47.606, -122.332], ['North Bend', 47.495, -121.786],
  ['Snoqualmie Pass', 47.423, -121.413], ['Kent', 47.381, -122.235],
  ['Redmond', 47.674, -122.121], ['Bellevue', 47.61, -122.201],
  ['Issaquah', 47.53, -122.032], ['Enumclaw', 47.204, -121.991],
  ...['Skykomish', 'Shoreline', 'Duvall', 'Federal Way', 'Renton', 'Kirkland', 'Sammamish',
    'Auburn', 'SeaTac', 'Bothell', 'Maple Valley', 'Carnation', 'Snoqualmie', 'Mercer Island',
    'Burien', 'Woodinville', 'Black Diamond', 'Covington', 'Newcastle', 'Tukwila'].map(name => {
    const [[s, w], [n, e]] = cityViews[name];
    return [name, (s + n) / 2, (w + e) / 2];
  })
].map(([name, lat, lng]) => ({ name, lat: +lat.toFixed(4), lng: +lng.toFixed(4) }));

function samples(map) {
  const bounds = map.getBounds();
  const selected = [];
  // Resolve collisions at this zoom before clipping so panning never swaps labels.
  return places.filter(place => {
    const point = map.project(place);
    if (selected.some(p => Math.abs(p.x - point.x) < 116 && Math.abs(p.y - point.y) < 50)) return false;
    selected.push(point);
    return bounds.contains(place);
  });
}

function windMarker(place, current) {
  const speed = windSpeed(current.wind_speed_10m);
  const gust = windSpeed(current.wind_gusts_10m);
  const direction = current.wind_direction_10m;
  const badge = document.createElement('span');
  badge.className = 'wind-reading ' + (speed >= 30 ? 'wind-strong' : speed >= 15 ? 'wind-brisk' : 'wind-light');
  if (speed && windFrom(direction)) {
    const arrow = document.createElement('span');
    arrow.className = 'wind-arrow';
    // Weather directions are where wind comes FROM. The arrow points downwind.
    arrow.style.transform = `rotate(${(direction + 180) % 360}deg)`;
    arrow.textContent = '↑';
    badge.append(arrow);
  }
  badge.append(String(speed));
  if (gust !== null) {
    const peak = document.createElement('small');
    peak.textContent = 'G' + gust;
    badge.append(peak);
  }
  const label = document.createElement('span');
  label.textContent = place.name;
  badge.append(label);
  const icon = L.divIcon({ html:badge, className:'wind-marker', iconSize:[110,44], popupAnchor:[0,-22] });
  const title = place.name + ' · modeled wind';
  const from = windFrom(direction);
  return L.marker(place, { pane:'wind', title, icon }).bindPopup(popup(title, [
    speed + ' mph' + (speed && from ? ' from ' + from : ''),
    gust === null ? 'Gusts unavailable' : 'Gusts to ' + gust + ' mph',
    'Open-Meteo model · ' + stamp(current.time * 1000)
  ]));
}

export function createWindLayer(map, group) {
  const status = $('wind-status');
  const interval = 15 * 60000;
  const cache = new Map();
  let enabled = false, pending, timer, retry;
  const active = () => enabled && map.hasLayer(group) && !document.hidden && navigator.onLine;

  function draw(points) {
    const visible = new Set();
    const missing = [];
    for (const place of points) {
      const entry = cache.get(place);
      if (entry && Date.now() - entry.at < interval) visible.add(entry.marker);
      else missing.push(place);
    }
    // Keep existing markers (and their open popups) during a pan.
    group.eachLayer(marker => { if (!visible.has(marker)) group.removeLayer(marker); });
    for (const marker of visible) if (!group.hasLayer(marker)) group.addLayer(marker);
    status.textContent = visible.size ? 'Open-Meteo model' : missing.length ? 'Checking modeled wind…' : 'No wind locations in view';
    return missing;
  }

  async function refresh(force = false) {
    if (!active()) return;
    const points = samples(map);
    const missing = draw(points);
    const requested = force ? points : missing;
    if (!requested.length || retry?.retryAt > Date.now()) {
      schedule();
      return;
    }
    pending?.abort();
    const request = pending = new AbortController();
    const params = new URLSearchParams({
      latitude:requested.map(p => p.lat).join(','), longitude:requested.map(p => p.lng).join(','),
      current:windFields, wind_speed_unit:'mph', timeformat:'unixtime'
    });
    try {
      const response = await fetch('https://api.open-meteo.com/v1/forecast?' + params,
        {signal:AbortSignal.any([request.signal, AbortSignal.timeout(12000)])});
      if (!response.ok) throw httpError(response);
      const result = await response.json();
      if (request.signal.aborted || !active()) return;
      const data = Array.isArray(result) ? result : [result];
      if (data.length !== requested.length) throw new Error('Incomplete wind response');
      const readings = data.map(({ current }, i) => {
        if (windSpeed(current?.wind_speed_10m) === null || !Number.isFinite(current.time)) throw new Error('Invalid wind reading');
        return windMarker(requested[i], current);
      });
      readings.forEach((marker, i) => cache.set(requested[i], {marker, at:Date.now()}));
      retry = null;
    } catch (error) {
      if (request.signal.aborted) return;
      retry = nextRetry(retry, error, {initialDelay:60000});
    }
    pending = null;
    schedule();
  }

  function schedule() {
    clearTimeout(timer);
    pending?.abort();
    if (!active()) group.clearLayers();
    $('wind-key').hidden = !map.hasLayer(group);
    status.textContent = !enabled ? 'Enable Open-Meteo in Providers' : !navigator.onLine ? 'Wind offline' : 'Checking modeled wind…';
    if (!active()) return;
    const points = samples(map);
    if (draw(points).length) {
      const wait = (retry?.retryAt || 0) - Date.now();
      if (wait > 0) status.textContent = 'Wind refresh delayed · retrying later';
      timer = setTimeout(refresh, Math.min(2147483647, Math.max(450, wait)));
    } else if (points.length) {
      const oldest = Math.min(...points.map(place => cache.get(place).at));
      timer = setTimeout(refresh, Math.max(0, oldest + interval - Date.now()));
    }
  }
  group.on('add remove', schedule);
  map.on('moveend', schedule);
  window.addEventListener('online', schedule);
  window.addEventListener('offline', schedule);
  document.addEventListener('visibilitychange', schedule);
  return {
    setEnabled(value) { enabled = value; schedule(); },
    refresh() { clearTimeout(timer); return refresh(true); }
  };
}
