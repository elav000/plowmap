// World coordinates are pixels on a 1000 × 620 circuit. Simulation time is seconds.
export const dt = 1 / 120;
export const lapCount = 3;
export const halfRoad = 43;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const wrap = (i,n) => ((i % n) + n) % n;
const angleDiff = a => Math.atan2(Math.sin(a), Math.cos(a));

// Sample a closed Catmull-Rom spline at roughly equal distances. Rendering,
// lap scoring and computer steering all use this same ordered centerline.
function circuit(name, theme, description, grip, nodes) {
  const samples = [];
  for (let i=0; i<nodes.length; i++) {
    const [a,b,c,d] = [-1,0,1,2].map(k => nodes[wrap(i+k,nodes.length)]);
    for (let j=0; j<60; j++) {
      const t = j/60;
      const coord = k => b[k] + 0.5*t*((c[k]-a[k]) + t*((2*a[k]-5*b[k]+4*c[k]-d[k]) + t*(3*(b[k]-c[k])+d[k]-a[k])));
      samples.push({x:coord(0),y:coord(1)});
    }
  }
  const spacing = 5;
  const line = [samples[0]];
  for (const p of samples) {
    const last = line.at(-1);
    if (Math.hypot(last.x-p.x,last.y-p.y) >= spacing) line.push(p);
  }
  if (Math.hypot(line[0].x-line.at(-1).x,line[0].y-line.at(-1).y)<3) line.pop();
  const at = i => line[wrap(i,line.length)];
  line.forEach((p,i) => { p.angle = Math.atan2(at(i+1).y-at(i-1).y,at(i+1).x-at(i-1).x); });
  // On an inside bend, one pixel of travel can move the nearest centerline
  // point around the whole turn. Cache overlapping road samples within
  // two road widths of travel, not unrelated stretches across the infield.
  const reach = Math.ceil(4*halfRoad/spacing);
  const overlaps = line.map((p,i)=>{
    const offsets = [];
    for (let j=-reach;j<=reach;j++) {
      const q = at(i+j);
      if (Math.abs(j)>6 && Math.hypot(p.x-q.x,p.y-q.y)<=2*halfRoad) offsets.push(j);
    }
    return offsets;
  });
  return {name, theme, description, grip, line, at, overlaps};
}

export const tracks = [
  circuit('Snoqualmie Valley','valley','River crossings · farmland',1,
    [[462,512],[695,512],[879,468],[902,314],[779,256],[730,107],[536,103],[405,216],[239,125],[100,192],[124,379],[258,506]]),
  circuit('Snoqualmie Summit','summit','Icy switchbacks · low grip',.67,
    [[488,530],[786,524],[923,409],[866,248],[747,109],[591,114],[636,287],[505,351],[393,254],[360,103],[180,106],[79,246],[142,384],[290,515]]),
  circuit('Redmond Midnight','neon','Rain slicks · neon streets',.82,
    [[464,523],[750,522],[888,486],[904,337],[843,274],[689,261],[671,118],[556,85],[222,87],[95,155],[123,286],[321,301],[337,478]]),
  circuit('North Bend Run','forest','Gravel bends · dense pines',.88,
    [[412,518],[628,520],[825,445],[910,309],[788,135],[660,105],[503,243],[378,123],[222,97],[101,214],[160,363],[303,378]]),
  circuit('Seattle Express','city','Dry asphalt · long straights',1.05,
    [[492,512],[804,508],[908,427],[890,321],[752,282],[591,279],[413,252],[498,109],[324,86],[132,114],[90,245],[147,465],[292,515]]),
  circuit('The Outage','outage','Blackouts · fallen branches',.79,
    [[500,524],[758,522],[879,416],[907,175],[788,88],[653,170],[504,100],[330,134],[155,92],[85,247],[172,375],[359,377]]),
  circuit('Alki Beach','alki','Waterfront sprint · Alki Point hairpin',1.02,
    [[465,526],[705,527],[893,480],[897,335],[770,313],[624,390],[544,316],[657,224],[858,190],[895,101],[760,83],[469,168],[224,249],[164,390],[258,511]]),
  circuit('Carnation Farms','farms','Pumpkin fields · sweeping corners',1,
    [[478,506],[762,510],[906,416],[878,243],[715,221],[560,92],[289,98],[114,179],[100,338],[206,469]]),
  circuit('Lake Sammamish','lake','Lakeside loop · fast shoreline',.97,
    [[494,520],[716,472],[903,329],[829,123],[665,94],[466,158],[247,98],[84,249],[146,463],[282,506]]),
  circuit('Bainbridge Ferry','ferry','Terminal dash · tight turnaround',.96,
    [[452,500],[709,518],[885,458],[866,319],[619,301],[438,299],[400,157],[280,88],[114,169],[147,358],[285,498]]),
  circuit('Ballard Locks','locks','Ship canal · twin bridges',.94,
    [[485,520],[749,520],[885,430],[897,201],[769,91],[646,156],[503,100],[306,119],[129,94],[93,229],[106,415],[244,488],[347,418]]),
  circuit('Tacoma Narrows','narrows','Over the Sound · long straights',1.05,
    [[486,517],[751,516],[889,396],[797,276],[862,109],[638,104],[332,118],[134,108],[87,267],[209,305],[179,469],[308,520]]),
  circuit('Pioneer Square','square','Brick streets · stadium lights',.89,
    [[486,523],[694,517],[895,472],[902,305],[756,266],[704,106],[480,100],[371,213],[229,108],[98,184],[115,460],[251,448],[343,351]]),
  circuit('Rattlesnake Ridge','ridge','Loose gravel · lakeside switchbacks',.84,
    [[461,512],[723,521],[904,422],[770,351],[641,250],[801,214],[783,79],[478,101],[311,86],[130,153],[95,344],[237,497],[333,395]]),
  circuit('Stevens Pass','stevens','Snow flurries · hairpin climb',.74,
    [[467,524],[769,510],[910,375],[877,118],[740,102],[716,301],[566,336],[486,152],[323,174],[174,95],[89,246],[261,327],[295,491]]),
  circuit('Crystal Mountain','crystal','Alpine slalom · frozen bends',.7,
    [[467,521],[648,505],[766,394],[902,374],[889,174],[720,89],[595,211],[469,94],[354,234],[173,185],[91,341],[215,499],[334,429]])
];

function cup(id, name, themes) {
  return {id, name, tracks:themes.map(theme => tracks.find(track=>track.theme===theme))};
}

export const cups = [
  cup('evergreen','Evergreen Cup',['valley','farms','lake','forest']),
  cup('sound','Sound Cup',['alki','ferry','locks','narrows']),
  cup('midnight','Midnight Cup',['city','square','neon','outage']),
  cup('cascade','Cascade Cup',['ridge','stevens','crystal','summit'])
];

// Once the humans finish, classify any remaining CPUs by distance completed.
export function ranking(race) {
  return [...race.cars].sort((a,b) => (a.finish || Infinity)-(b.finish || Infinity) || b.progress-a.progress || a.slot-b.slot);
}

// Each result is an array of driver indices in finishing order. Car model
// isn't identity: both humans may choose the same vehicle.
export function championship(results) {
  const awards = [5,3,2,1];
  return awards.map((_,index) => {
    const points = results.map(order => awards[order.indexOf(index)]);
    const total = points.reduce((sum,value)=>sum+value,0);
    const wins = points.filter(value=>value===awards[0]).length;
    return {index,points,total,wins};
  }).sort((a,b)=> b.total-a.total || b.wins-a.wins || b.points.at(-1)-a.points.at(-1));
}

export function stats(id) {
  if (['unimog','snowcat','plow','train'].includes(id)) return {speed:195, power:143, handling:3.1, traction:1.4};
  if (['cruiser','outback','bronco','cherokee','hilux','sr5'].includes(id)) return {speed:221, power:170, handling:3.35, traction:1.23};
  if (['wrx','evo','golf'].includes(id)) return {speed:244, power:189, handling:3.65, traction:1.08};
  return {speed:266, power:177, handling:3.48, traction:1};
}

export function offset(p, lane) {
  return {x:p.x-Math.sin(p.angle)*lane, y:p.y+Math.cos(p.angle)*lane};
}

// Only change the pilot's decisions. CPU cars use the same grip, power
// and braking physics as players, even on icy tracks.
const drivingStyles = {
  easy:   {pace:.69, braking:23, corner:72, minimum:80},
  normal: {pace:.86, braking:20, corner:64, minimum:102},
  hard:   {pace:.97, braking:17, corner:58, minimum:114}
};

export function startRace(track, players, bots, grid, difficulty='normal') {
  const cars = [...players,...bots].map((id,i) => {
    const slot = grid ? grid.indexOf(i) : i;
    const progress = -4 - Math.floor(slot/2)*8;
    const lane = slot%2 ? 16 : -16;
    const p = track.at(progress);
    return {id, index:i, slot, contacts:new Set(), cpu:i>=players.length, lane, progress, ...offset(p,lane),
      angle:p.angle, heading:p.angle, speed:0, stats:stats(id), laps:[], lastLap:0, finish:0, sliding:false};
  });
  return {track, cars, style:drivingStyles[difficulty], time:0, trial:cars.length === 1, finished:false};
}

export function resetCar(race,car) {
  const p = race.track.at(car.progress);
  Object.assign(car,offset(p,car.lane),{angle:p.angle,heading:p.angle,speed:0,sliding:false});
}

function pilot(race,car) {
  const {at} = race.track;
  const ahead = at(car.progress + 8 + Math.round(car.speed/32));
  let lane = car.lane * .64;
  for (const other of race.cars) {
    if (other===car || other.finish) continue;
    const dx=other.x-car.x, dy=other.y-car.y;
    const gap=dx*Math.cos(car.angle)+dy*Math.sin(car.angle);
    const side=dy*Math.cos(car.angle)-dx*Math.sin(car.angle);
    if (gap>0 && gap<68 && Math.abs(side)<22) lane=side>0 ? -23 : 23;
  }
  const target = offset(ahead,lane);
  const turn = angleDiff(Math.atan2(target.y-car.y,target.x-car.x)-car.angle);
  const {pace,braking,corner,minimum} = race.style;
  const bend = Math.abs(angleDiff(at(car.progress+braking).angle-at(car.progress).angle));
  const limit = Math.max(minimum, car.stats.speed * (pace + .03*(car.index%2)) - corner*bend);
  return {steer:clamp(turn*3,-1,1), gas:car.speed<limit ? 1 : car.speed>limit+12 ? -1 : 0};
}

function drive(race,car,input) {
  const {gas=0,steer=0,drift=false} = input;
  const {traction,power,handling,speed} = car.stats;
  const grip = Math.min(1.1, race.track.grip*traction);
  const braking = gas*car.speed < 0;
  car.speed += gas * (braking ? 310 : power*grip) * dt;
  // Rolling resistance falls to zero at rest so cars can leave the shoulder.
  const resistance = car.rough ? Math.abs(car.speed)*2.1/traction : 0;
  const drag = (gas ? 0 : 64) + (drift ? 90 : 0) + resistance;
  car.speed = clamp(Math.sign(car.speed)*Math.max(0,Math.abs(car.speed)-drag*dt),-88,speed*grip);
  car.angle += steer * handling * clamp(car.speed/65,-1,1) * (drift ? 1.28 : 1) * dt;
  const slip = angleDiff(car.angle-car.heading);
  car.sliding = Math.abs(car.speed)>80 && (drift || Math.abs(slip)>.37);
  car.heading += slip * dt * grip * (drift ? 4 : 12);
  car.x += car.speed * Math.cos(car.heading) * dt;
  car.y += car.speed * Math.sin(car.heading) * dt;
}

function collide(a,b) {
  const dx=b.x-a.x, dy=b.y-a.y;
  const distance = Math.hypot(dx,dy);
  // Each pair is visited in stable driver order. Bump once, then let
  // them drive through each other until there's a clear gap.
  if (a.contacts.has(b.index)) {
    if (distance>=28) a.contacts.delete(b.index);
    return;
  }
  if (distance>=23) return;
  a.contacts.add(b.index);
  const x=distance ? dx/distance : 1, y=distance ? dy/distance : 0;
  const push = (23-distance)/2;
  a.x-=x*push; a.y-=y*push; b.x+=x*push; b.y+=y*push;
  const along = c => c.speed*(x*Math.cos(c.heading)+y*Math.sin(c.heading));
  if (along(a)>along(b)) {
    a.speed*=.85;
    b.speed*=.85;
  }
}

function score(race,car) {
  const {line,at,theme} = race.track;
  // Keep progress unwrapped so crossing the stripe backwards undoes progress.
  let best = Infinity, next = car.progress;
  for (let i=car.progress-6;i<=car.progress+6;i++) {
    const p = at(i);
    const d = (p.x-car.x)**2 + (p.y-car.y)**2;
    if (d < best) { best=d; next=i; }
  }
  // Only switch to a farther section of the bend on actual pavement,
  // never because the other side's off-road shoulder is closer.
  const local = next;
  for (const delta of race.track.overlaps[wrap(local,line.length)]) {
    const p = at(local+delta);
    const d = (p.x-car.x)**2 + (p.y-car.y)**2;
    if (d < best && d <= halfRoad**2) { best=d; next=local+delta; }
  }
  car.progress = next;
  const p = at(next);
  const distance = Math.sqrt(best);
  const lane = (car.y-p.y)*Math.cos(p.angle)-(car.x-p.x)*Math.sin(p.angle);
  car.rough = distance>halfRoad-4 || (theme==='outage' && branches(race.track).some(b =>
    Math.hypot(car.x-b.x,car.y-b.y)<18));
  if (distance>halfRoad+6) {
    Object.assign(car,offset(p,Math.sign(lane)*(halfRoad+4)));
    car.speed *= .78;
  }
  if (car.progress >= (car.laps.length+1)*line.length) {
    car.laps.push(race.time-car.lastLap);
    car.lastLap = race.time;
    if (car.laps.length===lapCount) car.finish = race.time;
  }
}

export function branches(track) {
  return [.18,.46,.78].map((part,i)=>offset(track.at(Math.floor(track.line.length*part)),i%2 ? 25 : -25));
}

export function step(race,inputs) {
  if (race.finished) return;
  race.time+=dt;
  const active = race.cars.filter(car=>!car.finish);
  for (const car of active) drive(race,car,car.cpu ? pilot(race,car) : inputs[car.index] || {});
  for (let i=0;i<active.length;i++) for(let j=0;j<i;j++) collide(active[i],active[j]);
  for (const car of active) score(race,car);
  race.finished = race.cars.every(c=>c.cpu || c.finish);
}
