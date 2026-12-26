import { $, stamp } from './ui.js';
import { httpError, nextRetry } from './retry.js';

export const windFields = 'wind_speed_10m,wind_direction_10m,wind_gusts_10m';
export const windSpeed = value => Number.isFinite(value) && value >= 0 ? Math.round(value) : null;
export function windFrom(degrees) {
  if (!Number.isFinite(degrees) || degrees < 0 || degrees > 360) return '';
  return ['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSW','SW','WSW','W','WNW','NW','NNW'][Math.round(degrees / 22.5) % 16];
}

// Keep the sample grid sparse, especially when zoomed in past the model resolution.
function samples(map) {
  const { x, y } = map.getSize();
  const bounds = map.getBounds();
  const columns = Math.max(1, Math.min(5, Math.floor(x / 155), Math.ceil((bounds.getEast() - bounds.getWest()) * 10)));
  const rows = Math.max(1, Math.min(4, Math.floor(y / 130), Math.ceil((bounds.getNorth() - bounds.getSouth()) * 15)));
  const points = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < columns; col++) {
      const point = map.wrapLatLng(map.containerPointToLatLng([x * (col + .5) / columns, y * (row + .5) / rows]));
      points.push([point.lat, point.lng]);
    }
  }
  return points;
}

function windIcon(current) {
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
  return L.divIcon({ html: badge, className: 'wind-marker', iconSize: [80, 26] });
}

export function createWindLayer(map, group) {
  const status = $('wind-status');
  const interval = 15 * 60000;
  let enabled = false, pending, timer, last, retry;
  const active = () => enabled && map.hasLayer(group) && !document.hidden && navigator.onLine;

  function draw(points, reports) {
    group.clearLayers();
    let time;
    for (const [i, point] of points.entries()) {
      const current = reports[i]?.current;
      if (windSpeed(current?.wind_speed_10m) === null || !Number.isFinite(current.time)) continue;
      time = current.time;
      L.marker(point, {pane:'wind', icon:windIcon(current), interactive:false, keyboard:false}).addTo(group);
    }
    status.textContent = time ? 'Open-Meteo model · ' + stamp(time * 1000) : 'Wind unavailable in this view';
  }

  async function refresh(force = false) {
    if (!active()) return;
    const points = samples(map);
    // Match the forecast panel's location precision. Keep the on-screen marker
    // at its sample position even at street zoom, where rounding could hide it.
    const coordinates = points.map(point => point.map(value => value.toFixed(2)));
    const key = JSON.stringify(coordinates);
    if (!force && last?.key === key && Date.now() - last.at < interval) {
      draw(points, last.data);
      return;
    }
    if (retry?.retryAt > Date.now()) {
      status.textContent = 'Wind unavailable · retrying later';
      return;
    }
    pending?.abort();
    const request = pending = new AbortController();
    status.textContent = 'Checking modeled wind…';
    const params = new URLSearchParams({latitude:coordinates.map(p => p[0]).join(','), longitude:coordinates.map(p => p[1]).join(','),
      current:windFields, wind_speed_unit:'mph', timeformat:'unixtime'});
    try {
      const response = await fetch('https://api.open-meteo.com/v1/forecast?' + params,
        {signal:AbortSignal.any([request.signal, AbortSignal.timeout(12000)])});
      if (!response.ok) throw httpError(response);
      const result = await response.json();
      if (request.signal.aborted || !active()) return;
      const data = Array.isArray(result) ? result : [result];
      if (data.length !== points.length) throw new Error('Incomplete wind grid');
      last = {key, data, at:Date.now()};
      retry = null;
      draw(points, data);
    } catch (error) {
      if (request.signal.aborted) return;
      group.clearLayers();
      last = null;
      retry = nextRetry(retry, error, {initialDelay:60000});
      status.textContent = 'Wind unavailable · retrying later';
    }
  }

  function schedule() {
    clearTimeout(timer);
    pending?.abort();
    group.clearLayers();
    $('wind-key').hidden = !map.hasLayer(group);
    status.textContent = !enabled ? 'Enable Open-Meteo in Providers' : !navigator.onLine ? 'Wind offline' : 'Checking modeled wind…';
    if (active()) timer = setTimeout(refresh, 450);
  }
  group.on('add remove', schedule);
  map.on('moveend', schedule);
  window.addEventListener('online', schedule);
  window.addEventListener('offline', schedule);
  document.addEventListener('visibilitychange', schedule);
  setInterval(() => refresh(true), interval);
  return {
    setEnabled(value) { enabled = value; schedule(); },
    refresh() { clearTimeout(timer); return refresh(true); }
  };
}
