import { $ } from '../ui.js';
import { lookupAddresses } from '../location.js?v=7';
import { regionView } from '../cities.js?v=3';

const messages = {
  bad_input: 'Choose both points in the King County map area.',
  no_route: 'No driving route found. Try points closer to roads.',
  busy: 'Routing is busy. Try again shortly.',
  timeout: 'Routing timed out. Try again.'
};

function button(label, select) {
  const element = document.createElement('button');
  element.textContent = label;
  element.onclick = select;
  return element;
}

export function createDirections(map, onRoute, preferences) {
  const status = $('route-status'), choices = $('route-choices'), go = $('route-go');
  const options = $('route-options'), steps = $('route-steps');
  const from = $('route-from'), to = $('route-to');
  const points = { from: null, to: null };
  const pins = L.layerGroup().addTo(map), lines = L.layerGroup().addTo(map);
  const pane = map.getPane('directions') || map.createPane('directions');
  pane.style.zIndex = '430';
  pane.style.pointerEvents = 'none';
  const renderer = L.svg({ pane: 'directions' });
  let pending, picking;

  function close() {
    pending?.abort();
    pending = null;
    picking = null;
    map.off('click', pick);
    map.getContainer().classList.remove('route-picking');
    for (const key of Object.keys(points)) $('pick-' + key).setAttribute('aria-pressed', 'false');
    choices.replaceChildren();
    status.textContent = '';
    go.disabled = !points.from || !points.to;
  }

  function resetResults() {
    close();
    onRoute(null);
    lines.clearLayers();
    options.replaceChildren();
    steps.replaceChildren();
    pins.clearLayers();
    for (const [key, point] of Object.entries(points)) {
      if (!point) continue;
      const icon = L.divIcon({ className: 'route-pin', html: key === 'from' ? 'A' : 'B', iconSize: [26,26] });
      L.marker([point.lat, point.lon], { icon, interactive: false, keyboard: false }).addTo(pins);
    }
  }

  function clear() {
    from.value = to.value = '';
    points.from = points.to = null;
    preferences.resetTrip();
  }

  function setPoint(key, lat, lon, label) {
    if (!L.latLngBounds(regionView.bounds).contains([lat, lon])) {
      close();
      status.textContent = messages.bad_input;
      return;
    }
    points[key] = { lat, lon };
    $('route-' + key).value = label || `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
    resetResults();
  }

  function pick({ latlng }) { setPoint(picking, latlng.lat, latlng.lng); }

  function start(message) {
    close();
    status.textContent = message;
    go.disabled = true;
    pending = new AbortController();
    return pending.signal;
  }

  for (const key of Object.keys(points)) {
    const input = $('route-' + key);
    input.oninput = () => {
      points[key] = null;
      resetResults();
    };
    $('pick-' + key).onclick = () => {
      if (picking === key) return close();
      start(`Tap the map to set your ${key === 'from' ? 'start' : 'destination'}.`);
      map.closePopup();
      picking = key;
      $('pick-' + key).setAttribute('aria-pressed', 'true');
      map.getContainer().classList.add('route-picking');
      map.on('click', pick);
    };
    $(key + '-form').onsubmit = async event => {
      event.preventDefault();
      const signal = start('Looking up address…');
      try {
        const results = await lookupAddresses(input.value.trim(), AbortSignal.any([signal, AbortSignal.timeout(12000)]));
        if (signal.aborted) return;
        const choose = item => setPoint(key, item.location.y, item.location.x, item.address);
        if (results.length === 1 && results[0].score >= 98) return choose(results[0]);
        status.textContent = results.length ? 'Choose an address.' : 'No matching address. Try a map point.';
        choices.replaceChildren(...results.map(item => button(item.address, () => choose(item))));
      } catch {
        if (!signal.aborted) status.textContent = 'Address search unavailable. Try a map point.';
      } finally {
        if (!signal.aborted) go.disabled = !points.from || !points.to;
      }
    };
  }

  $('route-locate').onclick = () => {
    const signal = start('Finding your location…');
    const failed = () => {
      if (signal.aborted) return;
      close();
      status.textContent = 'Location unavailable. Choose a map point or address.';
    };
    if (!navigator.geolocation) return failed();
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      if (!signal.aborted) setPoint('from', coords.latitude, coords.longitude, 'My location');
    }, failed, { timeout: 12000 });
  };
  $('route-swap').onclick = () => {
    [points.from, points.to] = [points.to, points.from];
    [from.value, to.value] = [to.value, from.value];
    resetResults();
  };
  $('route-clear').onclick = clear;

  function show(routes) {
    const paths = routes.map(route => L.geoJSON(route.geometry, { renderer, interactive: false }).addTo(lines));
    function select(index) {
      paths.forEach((path, i) => {
        const selected = index === i;
        options.children[i].setAttribute('aria-pressed', String(selected));
        path.setStyle(selected ? { color: '#1265ea', weight: 6, opacity: 1, dashArray: null }
          : { color: '#bd50aa', weight: 5, opacity: 0.85, dashArray: '8 6' });
      });
      paths[index].bringToFront();
      onRoute(routes[index]);
      steps.replaceChildren(...routes[index].steps.map(step => {
        const li = document.createElement('li');
        li.textContent = step.instruction;
        return li;
      }));
    }
    options.replaceChildren(...routes.map((route, i) => {
      const miles = (route.distanceMeters / 1609.344).toFixed(1);
      return button(`Route ${i + 1} · ${miles} mi · ${Math.ceil(route.durationSeconds / 60)} min`, () => select(i));
    }));
    select(0);
    map.fitBounds(lines.getLayers().reduce((bounds, path) => bounds.extend(path.getBounds()), L.latLngBounds([])),
      { paddingTopLeft: [38, 28], paddingBottomRight: [96, 32], maxZoom: 17, animate: false });
    status.textContent = 'Driving directions';
  }

  go.onclick = async () => {
    resetResults();
    const signal = start('Finding routes…');
    try {
      const response = await fetch('/api/route', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(points), signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]) });
      const data = await response.json();
      if (signal.aborted) return;
      if (response.ok && data.routes?.length) show(data.routes);
      else status.textContent = messages[data.error] || 'Routing unavailable. Try again.';
    } catch {
      if (!signal.aborted) status.textContent = 'Routing unavailable. Try again.';
    } finally {
      if (!signal.aborted) go.disabled = false;
    }
  };
  function destroy() {
    clear();
    pins.remove(); lines.remove(); renderer.remove();
  }
  return { close, clear, destroy, resetResults, get picking() { return Boolean(picking); } };
}
