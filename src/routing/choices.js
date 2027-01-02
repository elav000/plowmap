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
    // Never hold a usable primary route behind a slower comparison.
    const profiles = queue.splice(0,routes.length || failures.length ? 2 : 1);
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

export function rankWinter(all, detour, evidence, hasBaseline = all.some(r=>r.profile === 'fastest')) {
  const unavailable = reason => ({winter:null,reason});
  if (!hasBaseline) return unavailable('Standard comparison unavailable.');
  const fastest = Math.min(...all.map(r=>r.durationSeconds));
  const eligible = all.filter(r=>r.durationSeconds*100 <= fastest*(100+detour));
  if (eligible.length < 2) return unavailable(`No distinct comparison within ${detour}% extra time.`);
  const scores = eligible.map(route=>({route,...evidence(route)}));
  const missing = scores.find(score=>score.reason || !Number.isFinite(score.fraction));
  if (missing) return unavailable(missing.reason || 'Insufficient maintenance evidence.');
  scores.sort((a,b)=>b.fraction-a.fraction || a.route.durationSeconds-b.route.durationSeconds);
  const [best,next] = scores;
  // A conservative display threshold, not a statistical confidence interval.
  if (best.fraction-next.fraction < .05) return unavailable('Track coverage differs by less than 5 percentage points.');
  const minutes = Math.ceil(best.route.durationSeconds/60)-Math.ceil(fastest/60);
  return {winter:best.route,reason:`${Math.round(best.fraction*100)}% estimated track overlap vs ${Math.round(next.fraction*100)}% next best · oldest match ~${Math.ceil(best.oldestMatchAgeMs/60000)} min · +${minutes} min vs fastest. Not a safety rating.`};
}

// Preserve the first candidate ID even when several profiles take the same road.
export function chooseRoutes(candidates,prefs,evidence) {
  const unique = new Map(), byProfile = new Map();
  for (const route of candidates) {
    const key = JSON.stringify(route.geometry.coordinates);
    if (!unique.has(key)) unique.set(key,route);
    if (!byProfile.has(route.profile)) byProfile.set(route.profile,unique.get(key));
  }
  const all = [...unique.values()];
  const choices = new Map();
  const best = metric => all.reduce((a,b)=>a[metric] <= b[metric] ? a : b);
  const names = requested(prefs);
  let ranking;
  if (names.includes('winter')) {
    try { ranking = rankWinter(all,prefs.detour,evidence,byProfile.has('fastest')); }
    catch { ranking = {winter:null,reason:'Analysis unavailable.'}; }
  }
  for (const name of names) {
    if (name === 'winter' ? !ranking.winter : !byProfile.has(name)) continue;
    const route = name === 'winter' ? ranking.winter : name === 'fastest' ? best('durationSeconds') : name === 'shortest' ? best('distanceMeters') : byProfile.get(name);
    if (!choices.has(route)) choices.set(route,[]);
    choices.get(route).push(labels[name]);
  }
  return {choices,all,ranking};
}
