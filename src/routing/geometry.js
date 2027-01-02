// Local equirectangular projection for the King County routing area. All distances in meters.
const DEGREE = Math.PI * 6371000 / 180;
const CELL = 300;
const OFFSET = 3;
const MIN_RUN = 60;
const MAX_SINE = Math.sin(8 * Math.PI / 180);
const minus = (a,b) => [a[0]-b[0], a[1]-b[1]];
const dot = (a,b) => a[0]*b[0] + a[1]*b[1];
const cross = (a,b) => a[0]*b[1] - a[1]*b[0];
const length = v => Math.hypot(...v);

function pointDistance(p,a,b) {
  const v = minus(b,a), w = minus(p,a);
  const t = Math.max(0, Math.min(1, dot(v,w) / (dot(v,v) || 1)));
  return Math.hypot(w[0]-t*v[0], w[1]-t*v[1]);
}

function separation(a,b,c,d) {
  const u = minus(b,a), v = minus(d,c), delta = minus(c,a);
  const det = cross(u,v);
  if (det) {
    const s = cross(delta,v)/det, t = cross(delta,u)/det;
    if (s >= 0 && s <= 1 && t >= 0 && t <= 1) return 0;
  }
  return Math.min(pointDistance(a,c,d), pointDistance(b,c,d), pointDistance(c,a,b), pointDistance(d,a,b));
}

function inside([x,y], ring) {
  let hit = false;
  for (let i=0, j=ring.length-1; i<ring.length; j=i++) {
    const [ax,ay] = ring[i], [bx,by] = ring[j];
    if ((ay>y) !== (by>y) && x < ax+(y-ay)*(bx-ax)/(by-ay)) hit = !hit;
  }
  return hit;
}

function union(intervals) {
  const result = [];
  for (const [start,end] of intervals.sort((a,b)=>a[0]-b[0])) {
    const last = result.at(-1);
    if (last && start <= last[1]+1e-6) last[1] = Math.max(end,last[1]);
    else result.push([start,end]);
  }
  return result;
}

export function unionMeters(intervals) {
  return union(intervals).reduce((total,[a,b])=>total+b-a,0);
}

function cells(a,b,r,visit) {
  const low = i => Math.floor((Math.min(a[i],b[i])-r)/CELL);
  const high = i => Math.floor((Math.max(a[i],b[i])+r)/CELL);
  const x1=low(0), x2=high(0), y1=low(1), y2=high(1);
  // Very long segments and regional warning boundaries use a linear scan instead.
  if ((x2-x1+1)*(y2-y1+1)>512) return false;
  for (let x=x1; x<=x2; x++) for (let y=y1; y<=y2; y++) visit(`${x}:${y}`);
  return true;
}

export function indexRoute(coordinates) {
  const [lon,lat] = coordinates[0];
  const scale = DEGREE*Math.cos(lat*Math.PI/180);
  const project = ([x,y,z]) => [(x-lon)*scale,(y-lat)*DEGREE,z];
  const grid = new Map(), long = [], segments = [];
  let start = 0;
  for (let i=1; i<coordinates.length; i++) {
    const a=project(coordinates[i-1]), b=project(coordinates[i]);
    const v=minus(b,a), size=length(v);
    if (!size) continue;
    const segment = {a,b,start,size,unit:[v[0]/size,v[1]/size]};
    start += size;
    segments.push(segment);
    if (!cells(a,b,0,key=>{
      if (!grid.has(key)) grid.set(key,[]);
      grid.get(key).push(segment);
    })) long.push(segment);
  }
  function nearby(a,b,r) {
    const hits = new Set(long);
    return cells(a,b,r,key=>grid.get(key)?.forEach(s=>hits.add(s))) ? hits : segments;
  }

  function distance(geometry, limit) {
    if (!geometry) return Infinity;
    const {type,coordinates:c} = geometry;
    let best = Infinity;
    function check(a,b) {
      for (const s of nearby(a,b,limit)) {
        const d = separation(a,b,s.a,s.b);
        if (d <= limit) best = Math.min(best,d);
        if (!best) break;
      }
    }
    function line(points) {
      for (let i=1; i<points.length && best; i++) check(points[i-1],points[i]);
    }
    if (type === 'Point' || type === 'MultiPoint') {
      for (const p of type === 'Point' ? [c] : c) check(project(p),project(p));
    } else if (type === 'LineString' || type === 'MultiLineString') {
      for (const part of type === 'LineString' ? [c] : c) line(part.map(project));
    } else if (type === 'Polygon' || type === 'MultiPolygon') {
      for (const polygon of type === 'Polygon' ? [c] : c) {
        // A connected route is either wholly inside, outside, or crosses a ring.
        const rings = polygon.map(ring=>ring.map(project));
        if (rings.reduce((hit,ring)=>hit !== inside([0,0],ring),false)) return 0;
        rings.forEach(line);
      }
    }
    return best;
  }

  function match(geometry) {
    const parts = geometry?.type === 'LineString' ? [geometry.coordinates] :
      geometry?.type === 'MultiLineString' ? geometry.coordinates : [];
    const runs = [];
    for (const part of parts) {
      const points = part.map(project);
      // Track continuity in both coordinate systems before merging mileage. A
      // detour, reversal or new part cannot extend an earlier short run.
      let traveled = 0, run;
      const epsilon = 1e-5;
      function finish() {
        if (!run) return;
        // An observation moving from one side of the route to the other may
        // be a shallow crossing, even if every vertex is inside the corridor.
        const crosses = run.minOffset < -epsilon && run.maxOffset > epsilon;
        if (!crosses && Math.abs(run.end-run.start) >= MIN_RUN) {
          runs.push([Math.min(run.start,run.end),Math.max(run.start,run.end)]);
        }
        run = null;
      }
      for (let i=1; i<points.length; i++) {
        const p=points[i-1], q=points[i], v=minus(q,p), size=length(v);
        if (!size) continue;
        const hits = [];
        for (const {a,b,start,size:span,unit} of nearby(p,q,OFFSET)) {
          if (Math.abs(cross(unit,v)) > size*MAX_SINE) continue;
          if ([a,b,p,q].some(point=>Number.isFinite(point[2])) &&
              ![a,b,p,q].every(point=>Number.isFinite(point[2]) && Math.abs(point[2]-a[2])<2)) continue;
          const u=minus(p,a), w=minus(q,a);
          const x=dot(unit,u), y=dot(unit,w);
          const lo=Math.max(0,Math.min(x,y)), hi=Math.min(span,Math.max(x,y));
          if (hi <= lo) continue;
          const offset = t => cross(unit,u)+(t-x)*cross(unit,v)/(y-x);
          const left = offset(lo), right = offset(hi);
          if (Math.max(Math.abs(left),Math.abs(right))>OFFSET) continue;
          const forward = x < y;
          const first = forward ? lo : hi, last = forward ? hi : lo;
          hits.push({
            start:start+first, end:start+last, forward,
            low:traveled+size*(first-x)/(y-x), high:traveled+size*(last-x)/(y-x),
            minOffset:Math.min(left,right), maxOffset:Math.max(left,right)
          });
        }
        // One observation cannot identify two parallel legs of a divided or looping route.
        traveled += size;
        hits.sort((a,b)=>a.low-b.low);
        if (hits.some((hit,j)=>j && hits[j-1].high-hit.low>epsilon)) {
          finish();
          continue;
        }
        for (const hit of hits) {
          if (run && (Math.abs(run.high-hit.low)>epsilon || Math.abs(run.end-hit.start)>epsilon ||
              run.forward !== hit.forward)) finish();
          if (!run) run = hit;
          else {
            run.high = hit.high;
            run.end = hit.end;
            run.minOffset = Math.min(run.minOffset,hit.minOffset);
            run.maxOffset = Math.max(run.maxOffset,hit.maxOffset);
          }
        }
      }
      finish();
    }
    return union(runs);
  }
  return { distance, match, routeMeters:start };
}
