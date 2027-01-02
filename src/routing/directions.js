import { autocomplete } from './autocomplete.js';
import { loadProfiles, chooseRoutes, requested } from './choices.js';
import { labels } from './preferences.js';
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

export function createDirections(map, onRoute, preferences, readReports) {
  const status = $('route-status'), choices = $('route-choices'), go = $('route-go');
  const options = $('route-options'), steps = $('route-steps');
  const from = $('route-from'), to = $('route-to');
  const points = { from: null, to: null };
  const suggestions = new Map();
  const pins = L.layerGroup().addTo(map), lines = L.layerGroup().addTo(map);
  const pane = map.getPane('directions') || map.createPane('directions');
  pane.style.zIndex = '430';
  pane.style.pointerEvents = 'none';
  const renderer = L.svg({ pane: 'directions' });
  const winterNote = $('route-winter');
  let pending, picking, rerank, timer, scheduled;
  function refresh() {
    if (!rerank || scheduled) return;
    scheduled = setTimeout(()=>{ scheduled = null; rerank?.(); },180);
  }

  function close(editedKey) {
    for (const [key,field] of suggestions) {
      if (!editedKey || key === editedKey) field.cancel();
    }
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

  function resetResults(editedKey) {
    close(editedKey);
    onRoute(null);
    clearInterval(timer);
    clearTimeout(scheduled);
    scheduled = rerank = null;
    winterNote.textContent = '';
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
      close(key);
      status.textContent = messages.bad_input;
      return;
    }
    points[key] = { lat, lon };
    $('route-' + key).value = label || `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
    resetResults(key);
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
    const field = autocomplete(input,status,(...args)=>setPoint(key,...args));
    suggestions.set(key,field);
    input.oninput = event => {
      points[key] = null;
      resetResults(key);
      if (!event.isComposing && preferences.get().autocomplete) field.schedule();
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

  function tripView(prefs, winterEvidence) {
    const routes = [], paths = [];
    let selectedId, manual = false;
    function select(index) {
      paths.forEach((path, i) => {
        const selected = index === i;
        options.children[i].setAttribute('aria-pressed', String(selected));
        path.setStyle(selected ? { color: '#1265ea', weight: 6, opacity: 1, dashArray: null }
          : { color: '#bd50aa', weight: 5, opacity: 0.85, dashArray: '8 6' });
      });
      paths[index].bringToFront();
      selectedId = routes[index].id;
      if (prefs.conditions) onRoute(routes[index]);
      steps.replaceChildren(...routes[index].steps.map(step => {
        const li = document.createElement('li');
        li.textContent = step.instruction;
        return li;
      }));
    }
    function render(candidates,failures,done,refreshOnly=false) {
      const now = Date.now();
      const {choices,all,ranking} = chooseRoutes(candidates,prefs,route=>winterEvidence(route,readReports(),now,prefs.freshness));
      if (ranking) {
        const hiddenWinner = refreshOnly && ranking.winter && !routes.includes(ranking.winter);
        winterNote.textContent = hiddenWinner ? 'Winter comparison changed. Get directions again to compare.' :
          `Winter ${ranking.winter ? 'preferred' : 'unavailable'} (${prefs.freshness} h): ${ranking.reason}`;
      }
      const fastest = Math.min(...all.map(r=>r.durationSeconds));
      for (const route of choices.keys()) {
        if (refreshOnly || routes.includes(route)) continue;
        const index = routes.length;
        routes.push(route);
        paths.push(L.geoJSON(route.geometry, { renderer, interactive:false,
          style:{color:'#bd50aa',weight:5,opacity:0.85,dashArray:'8 6'} }).addTo(lines));
        const item = button('',()=>{ manual = true; select(index); });
        item.setAttribute('aria-pressed','false');
        options.append(item);
      }
      routes.forEach((route,i)=>{
        const name = choices.get(route)?.join(' / ') || 'Alternative';
        const miles = (route.distanceMeters/1609.344).toFixed(1);
        const extra = Math.ceil(route.durationSeconds/60)-Math.ceil(fastest/60);
        options.children[i].textContent = `${name} · ${miles} mi · ${Math.ceil(route.durationSeconds/60)} min${extra ? ` (+${extra} min)` : ''}`;
      });
      if (refreshOnly) return;
      const primary = choices.keys().next().value;
      if (primary && !manual && selectedId !== primary.id) {
        select(routes.indexOf(primary));
        map.fitBounds(paths.reduce((bounds,path)=>bounds.extend(path.getBounds()),L.latLngBounds([])),
          {paddingTopLeft:[38,28],paddingBottomRight:[96,32],maxZoom:17,animate:false});
      }
      if (ranking) {
        if (!rerank) timer = setInterval(refresh,60000);
        rerank = () => render(candidates,failures,true,true);
      }
      const notes = failures.map(({profile,error})=>`${labels[profile]}: ${messages[error] || 'Routing unavailable.'}`);
      status.textContent = [done ? (routes.length ? 'Driving directions' : 'Routing unavailable.') : 'Comparing routes…',...notes].join(' ');
    }
    return render;
  }

  go.onclick = async () => {
    resetResults();
    const signal = start('Finding routes…');
    try {
      const prefs = preferences.get();
      const analysis = requested(prefs).includes('winter') ? await import('./conditions.js').catch(()=>null) : null;
      if (!signal.aborted) await loadProfiles(points,prefs,signal,tripView(prefs,analysis?.winterEvidence));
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
  return { close, clear, destroy, resetResults, refresh, get picking() { return Boolean(picking); } };
}
