import { $, popup, safeLink, stamp } from './ui.js';

const hour = 3600000;
export const fireIds = ['wildfires', 'burns', 'smoke', 'airQuality'];
const names = { wildfires: 'Wildfires', burns: 'Prescribed burns', smoke: 'Satellite smoke', airQuality: 'PM2.5 AQI' };
const bands = [
  [50, 'Good', '#00e400'], [100, 'Moderate', '#ffff00'],
  [150, 'Unhealthy for sensitive groups', '#ff7e00'], [200, 'Unhealthy', '#ff0000'],
  [300, 'Very unhealthy', '#8f3f97'], [Infinity, 'Hazardous', '#7e0023']
];
const densities = { Light: .13, Medium: .26, Heavy: .43 };

// NOAA HMS reports the UTC year, ordinal day and HHMM, not a local date.
function smokeTime(value) {
  const parts = /^(\d{4})(\d{3}) (\d{2})(\d{2})$/.exec(value);
  if (!parts) return null;
  const [, year, day, h, m] = parts.map(Number);
  const time = Date.UTC(year, 0, day, h, m);
  return h < 24 && m < 60 && new Date(time).getUTCFullYear() === year ? time : null;
}

export function fireReading(id, p, now = Date.now()) {
  const air = id === 'airQuality';
  const smoke = id === 'smoke' || id === 'smokeText';
  const raw = air ? p.ValidTime : smoke ? smokeTime(p.End_) : p.ModifiedOnDateTime_dt;
  const time = Number.isFinite(raw) && raw > 0 && raw <= now + 300000 ? raw : null;
  const expires = time + (air ? 3 : 24) * hour;
  const base = { id, time, expires, stale: !time || expires <= now };
  if (air) {
    const aqi = p.PM25_AQI;
    const measured = p.Status === 'Active' && p.PM25_Measured === 1 && Number.isInteger(aqi) && aqi >= 0;
    const [, category, color] = measured ? bands.find(([max]) => aqi <= max) : [];
    const concentration = measured && Number.isFinite(p.PM25) && p.PM25 >= 0 ? ` · ${p.PM25} µg/m³` : '';
    return { ...base, name: p.SiteName, category, color, symbol: measured ? String(aqi) : '—',
      detail: measured ? `PM2.5 AQI ${aqi} · ${category}${concentration}` : 'PM2.5 AQI unavailable',
      source: 'EPA AirNow · Observed', note: 'Preliminary station reading for fine particles only. Not all particles come from smoke.',
      url: 'https://www.airnow.gov/' };
  }
  if (smoke) {
    return { ...base, name: `${p.Density} smoke aloft`, detail: 'Satellite detection · not ground-level air quality',
      source: 'NOAA HMS · Observation ended', note: 'Clouds and darkness can hide plumes. Check local air monitors for exposure.',
      url: 'https://www.ospo.noaa.gov/products/land/hms.html' };
  }
  const burn = id === 'burns';
  if (p.FireOutDateTime != null || p.IncidentTypeCategory !== (burn ? 'RX' : 'WF')) return null;
  const acres = Number.isFinite(p.IncidentSize) && p.IncidentSize >= 0 ? ` · ${p.IncidentSize.toLocaleString()} acres` : '';
  const contained = !burn && Number.isFinite(p.PercentContained) && p.PercentContained >= 0 && p.PercentContained <= 100
    ? ` · ${p.PercentContained}% contained` : '';
  return { ...base, name: p.IncidentName || names[id], symbol: burn ? 'RX' : '🔥', color: burn ? '#995600' : '#a52513',
    detail: (burn ? 'Prescribed burn record' : 'Reported wildfire') + acres + contained,
    source: 'NIFC WFIGS · Record updated', note: 'Reported location only. Not proof of current burning, a perimeter or an evacuation zone.',
    url: 'https://www.nifc.gov/fire-information/maps' };
}

export function validateFireFeature(id, { geometry, properties: p }) {
  if (id === 'smoke' || id === 'smokeText') {
    if (!Object.hasOwn(densities, p.Density)) return false;
    if (id === 'smokeText') return geometry === null;
    const polygons = geometry?.type === 'Polygon' ? [geometry.coordinates] : geometry?.type === 'MultiPolygon' ? geometry.coordinates : [];
    return polygons.length && polygons.every(poly => poly.length && poly.every(ring => ring.length >= 4 &&
      ring[0][0] === ring.at(-1)[0] && ring[0][1] === ring.at(-1)[1]));
  }
  if (geometry?.type !== 'Point') return false;
  if (id === 'airQuality') return typeof p.SiteName === 'string' && p.SiteName.trim() && Object.hasOwn(p, 'PM25_AQI');
  return (!p.IncidentName || typeof p.IncidentName === 'string') && p.IncidentTypeCategory === (id === 'burns' ? 'RX' : 'WF');
}

function description(row) {
  return (row.stale ? 'Stale or undated · ' : '') + row.detail + ' · ' + row.source + ' ' + stamp(row.time);
}

export function createFireLayers(map, groups, reports, feedData, refreshList) {
  let rows = [], timer, deadline = Infinity;
  const renderer = L.svg({ pane: 'smoke' });
  bands.forEach(([max, label, color], i) => {
    const chip = document.createElement('span');
    chip.textContent = [0,51,101,151,201,301][i] + (max === Infinity ? '+' : '–' + max) + ' ' + label;
    chip.style.backgroundColor = color;
    chip.style.color = i <= 2 ? '#111' : '#fff';
    $('aqi-key').append(chip);
  });
  function refreshAge() {
    if (Date.now() >= deadline) {
      render();
      refreshList();
    }
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshAge(); });

  function render() {
    clearTimeout(timer);
    deadline = Infinity;
    rows = [];
    for (const id of [...fireIds, 'smokeText']) {
      groups[id]?.clearLayers();
      if (reports.paused(id)) continue;
      for (const feature of feedData(id) || []) {
        const row = fireReading(id, feature.properties);
        if (!row) continue;
        rows.push(row);
        if (!row.stale) deadline = Math.min(deadline, row.expires);
        if (id === 'smokeText') continue;
        const content = () => {
          const box = popup(row.name, [description(row), row.note, coverage(id)]);
          box.append(safeLink(row.url, 'Official source'));
          return box;
        };
        if (id === 'smoke') {
          row.features = [feature];
          row.layer = L.geoJSON(feature, { renderer, pane: 'smoke', interactive: false, style: {
            color: '#766458', weight: 2, dashArray: row.stale ? '4 6' : null,
            fillOpacity: row.stale ? 0 : densities[feature.properties.Density]
          }});
          row.layer.eachLayer(path => path.bindPopup(content));
        } else {
          const badge = document.createElement('span');
          badge.className = 'fire-badge';
          badge.textContent = row.stale ? '—' : row.symbol;
          badge.style.backgroundColor = row.stale || !row.color ? '#606975' : row.color;
          if (!row.stale && id === 'airQuality' && row.color && +row.symbol <= 150) badge.style.color = '#111';
          const icon = L.divIcon({ html: badge, className: '', iconSize: [30, 24], popupAnchor: [0, -12] });
          row.layer = L.marker(L.GeoJSON.coordsToLatLng(feature.geometry.coordinates), {
            icon, pane: 'firePoints', title: `${row.name} · ${description(row)}`
          }).bindPopup(content);
        }
        row.layer.addTo(groups[id]);
      }
    }
    if (Number.isFinite(deadline)) timer = setTimeout(refreshAge, Math.max(0, deadline - Date.now()) + 50);
  }

  function coverage(id) {
    if (!reports.activeFeedIds.includes(id)) return 'Source off in Providers';
    const data = feedData(id);
    const failed = reports.failures.has(id) || !navigator.onLine;
    if (!data) return !failed && reports.refreshing ? 'Checking…' : 'Unavailable';
    const minutes = id === 'nwsAlerts' ? 5 : ['wildfires','burns'].includes(id) ? 15 : 30;
    const cached = failed || Date.now() - reports.feedFetchedAt.get(id) >= minutes * 60000;
    const status = cached ? 'Cached' : 'Fetched';
    const fetched = status + ' ' + stamp(reports.feedFetchedAt.get(id));
    if (id === 'nwsAlerts') return 'NWS · ' + fetched;
    const count = rows.filter(row => row.id === id).length;
    return `${count || 'No'} regional report${count === 1 ? '' : 's'} · ${fetched}`;
  }

  function list(center, show) {
    const visible = fireIds.filter(id => map.hasLayer(groups[id]));
    const weather = map.hasLayer(groups.fireWeather);
    const count = visible.length + Number(weather);
    $('fire-count').textContent = count ? count + (count === 1 ? ' layer' : ' layers') : 'Layers off';
    if (!$('fire-panel').open) return;
    $('fire-status').replaceChildren(...visible.map(id => {
      const line = document.createElement('div');
      line.textContent = `${names[id]}: ${coverage(id)}`;
      return line;
    }));
    if (weather) {
      const status = document.createElement('div');
      status.textContent = 'Fire weather: ' + coverage('nwsAlerts');
      $('fire-status').append(status);
    }
    const distance = row => row.layer.getLatLng ? map.distance(center, row.layer.getLatLng()) : Infinity;
    const items = rows.filter(row => visible.includes(row.id)).sort((a,b) => distance(a) - distance(b));
    $('fire-list').replaceChildren(...items.map(row => {
      const button = document.createElement('button');
      button.className = 'list-item';
      button.textContent = row.name;
      const detail = document.createElement('small');
      detail.textContent = description(row);
      button.append(detail);
      button.onclick = () => show(row);
      return button;
    }));
  }
  function openSmoke(latlng, distance) {
    if (!map.hasLayer(groups.smoke)) return;
    const hit = rows.find(row => row.id === 'smoke' && distance(row, latlng) === 0);
    hit?.layer.getLayers()[0].openPopup(latlng);
  }
  return { render, list, openSmoke, coverage, get rows() { return rows; } };
}
