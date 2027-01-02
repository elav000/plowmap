import { stamp } from '../ui.js';

function text(parent, tag, value) {
  const node = document.createElement(tag);
  node.textContent = value;
  parent.append(node);
  return node;
}

function miles(meters) {
  return meters < 80.47 ? '<0.1 mi' : `${(meters/1609.344).toFixed(1)} mi`;
}

function describeStation(item, now) {
  const { SurfaceTemperature, Visibility, WeatherReportDateTime: at } = item.feature.properties;
  const observed = Number.isFinite(at) && at <= now ? `${stamp(at)}${now-at > 3600000 ? ' (older than 1 h)' : ''}` : 'Observation time unknown';
  const parts = [item.source];
  if (SurfaceTemperature != null && SurfaceTemperature !== 'N/A') parts.push(`Surface: ${SurfaceTemperature}`);
  if (Visibility != null && Visibility !== 'N/A') parts.push(`Visibility: ${Visibility}`);
  return parts.concat(observed).join(' · ');
}

function render(root, report, inspect, now) {
  const open = new Set([...root.querySelectorAll('details[open]')].map(node=>node.id));
  const focus = root.contains(document.activeElement) ? document.activeElement : null;
  let replacement;
  const body = document.createDocumentFragment();
  const { maintenance, matchedMeters, stations, cameras, alerts, sources, unlocatedWarnings } = report;
  function group(key, title) {
    const section = document.createElement('details');
    section.id = 'route-' + key;
    text(section,'summary',title).id = section.id + '-toggle';
    section.open = open.has(section.id);
    body.append(section);
    return section;
  }
  function inspectRow(parent, {item, source, distance}, groupName, description) {
    const location = item.providerId === 'nwsAlerts' ? 'Intersects route' : `${Math.round(distance)} m from route`;
    const button = text(parent,'button',`${item.name} · ${location}`);
    button.dataset.report = JSON.stringify([source.id, item.name, item.url, item.feature?.geometry.coordinates]);
    if (focus?.dataset.report === button.dataset.report) replacement = button;
    button.onclick = () => inspect(item,groupName);
    text(parent,'p',`${description} · ${source.name} · ${source.state === 'current' ? 'checked' : source.state} ${stamp(source.at)}`);
  }

  text(body,'h3','Conditions along route');
  text(body,'strong',matchedMeters === null ? 'Maintenance reports unavailable' : matchedMeters ?
    `${miles(matchedMeters)} of estimated track overlap · last 12 h` : 'No matching recent tracks reported');
  text(body,'p','Other stretches are unknown. Reports do not confirm lane conditions or safe travel.');
  const closed = alerts.filter(row=>row.item.closed).length;
  if (closed) text(body,'strong',`${closed} nearby closure report${closed === 1 ? '' : 's'} · check direction and status`);
  if (unlocatedWarnings) text(body,'p',`${unlocatedWarnings} weather alert(s) without boundaries. Check Reports.`);
  const incomplete = sources.filter(s=>s.state !== 'current');
  if (incomplete.length) text(body,'p',`Incomplete data · ${incomplete.length} sources off, missing, paused or out of date. See sources below.`);

  const winter = group('maintenance',`Winter maintenance (${maintenance.length})`);
  text(winter,'p','Matching tracks can overlap. Nearby activity alone does not count toward mileage.');
  for (const row of maintenance.slice(0,30)) {
    text(winter,'p',`${row.label} · ${row.meters ? miles(row.meters)+' overlap' : 'nearby only'} · ${row.source.name} · ${row.approximate ? 'around ' : ''}${stamp(row.time)}`);
  }
  if (maintenance.length>30) text(winter,'p','Showing the 30 most recent reports.');
  const incidents = group('incidents',`Closures and alerts (${alerts.length})`);
  text(incidents,'p','Road reports within 100 m may be on other roads. Weather areas intersect the route.');
  for (const row of alerts) {
    const {item} = row;
    const lastUpdate = item.details?.find(detail=>detail?.startsWith('Updated '));
    inspectRow(incidents,row,'alerts',[item.status,lastUpdate].filter(Boolean).join(' · '));
  }
  const local = group('local',`Weather and cameras (${stations.length} stations · ${cameras.length} cameras)`);
  text(local,'p','Station readings within 3 km describe one location. Cameras are within 400 m.');
  for (const row of stations) inspectRow(local,row,'weather',describeStation(row.item,now));
  for (const row of cameras) inspectRow(local,row,'cameras','Camera');
  const status = group('sources','Sources and freshness');
  for (const source of sources) text(status,'p',`${source.name} · ${source.state}${source.at ? ' · fetched '+stamp(source.at) : ''}`);
  root.replaceChildren(body);
  if (focus) (replacement || document.getElementById(focus.id))?.focus({preventScroll:true});
}

export function createConditionsView(root, readReports, inspect) {
  let route, timer, pending;
  async function update() {
    const current = route;
    if (!current) return;
    try {
      const { summarizeRoute } = await import('./conditions.js');
      if (current !== route) return;
      const now = Date.now();
      render(root, summarizeRoute(current,readReports(),now),inspect,now);
    } catch {
      if (current === route) root.textContent = 'Conditions unavailable. Check Reports.';
    }
  }
  function refresh() {
    if (!route || pending) return;
    pending = setTimeout(() => { pending = null; update(); }, 150);
  }
  function select(next) {
    clearTimeout(pending);
    pending = null;
    clearInterval(timer);
    route = next;
    root.hidden = !route;
    root.textContent = route ? 'Checking conditions…' : '';
    if (!route) return;
    update();
    timer = setInterval(refresh,60000);
  }
  return { select, refresh };
}
