import { labels } from './preferences.js';

export function requested(prefs) {
  return [...new Set([prefs.primary, ...(prefs.alternatives ? prefs.enabled : [])])];
}

export async function loadProfiles(points, prefs, signal, progress) {
  const names = requested(prefs);
  const compare = names.includes('winter');
  const queue = [...new Set(names.map(name => name === 'winter' ? 'fastest' : name))];
  const deadline = AbortSignal.timeout(15000);
  const combined = AbortSignal.any([signal,deadline]);
  const routes = [], failures = [];
  while (queue.length && !signal.aborted) {
    const profiles = queue.splice(0,2);
    try {
      combined.throwIfAborted();
      const response = await fetch('/api/route', {
        method:'POST', headers:{'Content-Type':'application/json'}, signal:combined,
        body:JSON.stringify({...points,profiles,paved:prefs.paved,compare})
      });
      const data = await response.json();
      if (signal.aborted) return;
      if (!response.ok) throw new Error(data.error);
      routes.push(...data.routes);
      failures.push(...(data.failures || []));
    } catch (error) {
      if (signal.aborted) return;
      const reason = deadline.aborted ? 'timeout' : error.message;
      for (const profile of profiles) failures.push({profile,error:reason});
    }
    progress(routes,failures,queue.length === 0);
  }
}

// Preserve the first candidate ID even when several profiles take the same road.
export function chooseRoutes(candidates,prefs) {
  const unique = new Map(), byProfile = new Map();
  for (const route of candidates) {
    const key = JSON.stringify(route.geometry.coordinates);
    if (!unique.has(key)) unique.set(key,route);
    if (!byProfile.has(route.profile)) byProfile.set(route.profile,unique.get(key));
  }
  const all = [...unique.values()];
  const choices = new Map();
  const best = metric => all.reduce((a,b)=>a[metric] <= b[metric] ? a : b);
  for (const name of requested(prefs)) {
    if (!byProfile.has(name)) continue;
    const route = name === 'fastest' ? best('durationSeconds') : name === 'shortest' ? best('distanceMeters') : byProfile.get(name);
    if (!choices.has(route)) choices.set(route,[]);
    choices.get(route).push(labels[name]);
  }
  return {choices,all};
}
