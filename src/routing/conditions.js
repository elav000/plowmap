import { indexRoute, unionMeters } from './geometry.js';

const HOUR = 3600000;
const winter = ['tracks', 'redmondRoutes'];
const relevant = new Set([...winter, 'countyAlerts', 'stateAlerts', 'redmondAlerts', 'nwsAlerts',
  'weather', 'countyCameras', 'redmondCameras', 'stateCameras']);

function sourcesFor(snapshot, now) {
  return snapshot.sources.filter(({id}) => relevant.has(id)).map(({id,name}) => {
    const at = snapshot.fetched.get(id);
    const state = !snapshot.active.includes(id) ? 'off' : snapshot.paused(id) ? 'paused' :
      snapshot.failures.has(id) ? 'failed' :
      !Number.isFinite(at) || at > now || !Array.isArray(snapshot.data[id]) ? 'missing' :
      now-at > HOUR/4 ? 'stale' : 'current';
    return { id, name, at, state };
  });
}

function activity(id, properties, fetchedAt) {
  if (id === 'redmondRoutes') {
    const age = properties.HoursSincePlowed;
    if (!Number.isFinite(age) || age < 0) return null;
    return { time: fetchedAt-age*HOUR, label: properties.StreetName || 'Redmond plowing', approximate: true };
  }
  const label = properties.Label;
  if (!/plow|spread|sand|liquid/i.test(label)) return null;
  return { time: properties.EndTime, label };
}

function winterTracks(path, snapshot, byId, now, ageLimit) {
  const maintenance = [], intervals = [], seen = new Set();
  let reliable = false;
  for (const id of winter) {
    const source = byId.get(id);
    if (source?.state !== 'current') continue;
    reliable = true;
    for (const {geometry,properties} of snapshot.data[id]) {
      const report = activity(id,properties,source.at);
      if (!report || !Number.isFinite(report.time) || report.time > now || now-report.time > ageLimit*HOUR) continue;
      const matches = path.match(geometry);
      if (!matches.length && !Number.isFinite(path.distance(geometry,30))) continue;
      const key = JSON.stringify([id,properties.UserID,report.time,report.label,geometry]);
      if (seen.has(key)) continue;
      seen.add(key);
      intervals.push(...matches);
      maintenance.push({ ...report, source, meters: unionMeters(matches) });
    }
  }
  maintenance.sort((a,b)=>b.time-a.time);

  return { maintenance, matchedMeters:reliable ? unionMeters(intervals) : null };
}

export function winterEvidence(route, snapshot, now, freshness) {
  const byId = new Map(sourcesFor(snapshot,now).map(source=>[source.id,source]));
  const path = indexRoute(route.geometry.coordinates);
  const {routeMeters} = path;
  const {maintenance,matchedMeters} = winterTracks(path,snapshot,byId,now,freshness);
  const oldest = maintenance.findLast(row=>row.meters > 0);
  const reason = winter.some(id=>byId.get(id)?.state !== 'current') ? 'Maintenance feeds incomplete or stale.' :
    !oldest || !routeMeters ? 'Not enough recent matching tracks.' : null;
  return {routeMeters,matchedMeters,fraction:reason ? null : matchedMeters/routeMeters,
    oldestMatchAgeMs:oldest ? now-oldest.time : null,reason};
}

export function summarizeRoute(route, snapshot, now) {
  const path = indexRoute(route.geometry.coordinates);
  const sources = sourcesFor(snapshot, now);
  const byId = new Map(sources.map(source => [source.id,source]));
  const tracks = winterTracks(path,snapshot,byId,now,12);
  let unlocatedWarnings = 0;
  function nearby(items, radius) {
    const result = [];
    for (const item of items) {
      const source = byId.get(item.providerId);
      if (!source || source.state === 'off' || source.state === 'missing') continue;
      if (Number.isFinite(item.validUntil) && item.validUntil <= now) continue;
      const warning = item.providerId === 'nwsAlerts';
      if (warning && !item.features.length) unlocatedWarnings++;
      let distance = Infinity;
      for (const feature of item.features ?? [item.feature]) {
        distance = Math.min(distance, path.distance(feature.geometry, warning ? 0 : radius));
      }
      if (Number.isFinite(distance)) result.push({item,source,distance});
    }
    return result;
  }
  const closest = (a,b) => a.distance-b.distance;
  return {
    ...tracks, sources, unlocatedWarnings,
    alerts: nearby(snapshot.alerts,100),
    stations: nearby(snapshot.stations,3000).sort(closest),
    cameras: nearby(snapshot.cameras,400).sort(closest)
  };
}
