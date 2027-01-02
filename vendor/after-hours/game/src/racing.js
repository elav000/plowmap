// World coordinates are pixels on a 1000 × 620 circuit. Simulation time is seconds.
export const dt = 1 / 120;
export const lapCount = 3;
export const halfRoad = 43;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const wrap = (i,n) => ((i % n) + n) % n;
const angleDiff = a => Math.atan2(Math.sin(a), Math.cos(a));

// Sample a closed Catmull-Rom spline at roughly equal distances. Rendering,
// lap scoring and computer steering all use this same ordered centerline.
function circuit(name, theme, description, grip, nodes, crossings=[]) {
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
  // Each crossing is a shared waypoint visited twice, far apart in route
  // order. Mark both approaches so even the CPU's lookahead stays local.
  const bridges=crossings.map(([x,y,overFirst])=>{
    const passes=[];
    const distance=p=>Math.hypot(p.x-x,p.y-y);
    line.forEach((p,i)=>{
      if (distance(p)<10 && distance(p)<distance(at(i-1)) && distance(p)<=distance(at(i+1))) passes.push(i);
    });
    if (passes.length!==2) throw new Error('Invalid crossing on '+name);
    const [upper,lower]=overFirst ? passes : passes.reverse();
    const bridge={upper,lower};
    for (const center of [upper,lower]) {
      for(let j=-30;j<=30;j++) {
        const p=at(center+j);
        p.crossing=bridge;
        p.under=center===lower;
      }
    }
    return bridge;
  });
  return {name, theme, description, grip, line, at, overlaps, bridges};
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
    [[467,521],[648,505],[766,394],[902,374],[889,174],[720,89],[595,211],[469,94],[354,234],[173,185],[91,341],[215,499],[334,429]]),
  circuit('Evergreen Eight','eight','Forest figure eight · timber bridge',1,
    [[720,523],[875,472],[915,308],[861,133],[697,107],[500,310],[303,513],[139,487],[85,312],[125,148],[280,97],[500,310]],
    [[500,310,true]]),
  circuit('Tacoma Interchange','tacoma','Port freeway · elevated express lanes',1.04,
    [[684,527],[882,463],[903,238],[792,143],[684,200],[621,333],[524,488],[304,510],[114,453],[98,247],[232,100],[461,93],[558,180],[621,333]],
    [[621,333,false]]),
  circuit('Cascade Tunnel','tunnel','Snow sheds · mountain underpass',.81,
    [[701,521],[872,482],[910,323],[809,197],[681,263],[508,325],[299,379],[125,343],[101,178],[280,95],[422,154],[508,325]],
    [[508,325,true]]),
  circuit('Seattle Spaghetti','spaghetti','Night freeway · twin flyovers',.92,
    [[490,310],[674,310],[855,310],[915,413],[818,522],[692,490],[674,310],[646,115],[485,90],[339,129],[320,310],[305,487],[172,518],[81,412],[144,310],[320,310]],
    [[674,310,true],[320,310,true]])
];

function cup(id, name, themes) {
  return {id, name, tracks:themes.map(theme => tracks.find(track=>track.theme===theme))};
}

export const cups = [
  cup('evergreen','Evergreen Cup',['valley','farms','lake','forest']),
  cup('sound','Sound Cup',['alki','ferry','locks','narrows']),
  cup('midnight','Midnight Cup',['city','square','neon','outage']),
  cup('cascade','Cascade Cup',['ridge','stevens','crystal','summit']),
  cup('interchange','Interchange Cup',['eight','tacoma','tunnel','spaghetti'])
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
  if (['unimog','snowcat','plow','train'].includes(id)) return {mass:1.65, speed:195, power:143, handling:3.1, traction:1.4};
  if (['cruiser','outback','bronco','cherokee','hilux','sr5'].includes(id)) return {mass:1.3, speed:221, power:170, handling:3.35, traction:1.23};
  if (['wrx','evo','golf'].includes(id)) return {mass:1, speed:244, power:189, handling:3.65, traction:1.08};
  return {mass:1, speed:266, power:177, handling:3.48, traction:1};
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

const clearImpact = {spin:0, shoveX:0, shoveY:0, sparks:0, sliding:false};

export function startRace(track, players, bots, grid, difficulty='normal') {
  const cars = [...players,...bots].map((id,i) => {
    const slot = grid ? grid.indexOf(i) : i;
    const progress = -4 - Math.floor(slot/2)*8;
    const lane = slot%2 ? 16 : -16;
    const p = track.at(progress);
    return {id, index:i, slot, contacts:new Set(), cpu:i>=players.length, lane, progress, ...offset(p,lane),
      angle:p.angle, heading:p.angle, speed:0, stats:stats(id), laps:[], lastLap:0, finish:0, ...clearImpact};
  });
  return {track, cars, style:drivingStyles[difficulty], time:0, trial:cars.length === 1, finished:false};
}

export const parts = {
  tires:'Performance tires', turbo:'Turbocharger', engine:'Engine tuning',
  chassis:'Reinforced chassis', suspension:'Suspension'
};

export function newGarage() {
  return {wrenches:0,levels:Object.fromEntries(Object.keys(parts).map(key=>[key,0]))};
}

export function buyUpgrade(garage,key) {
  if (!Object.hasOwn(parts,key) || garage.wrenches<2 || garage.levels[key]>=5) return false;
  garage.wrenches-=2;
  garage.levels[key]++;
  return true;
}

// Apply once to a fresh grid. A restart discards this race's pickups.
export function tuneSeason(race,garages,round,seed=0) {
  const {track,style}=race;
  const progressRatio=round/(tracks.length-1);
  race.style={...style,pace:style.pace+.06*progressRatio,
    corner:style.corner-8*progressRatio,minimum:style.minimum+10*progressRatio};
  // The season seed keeps a restart from rerolling the pickups.
  let state=Math.imul(seed+round*7919,2654435761)>>>0;
  const random=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296);
  const later=random()<.5 ? 2 : 3;
  const candidates=[];
  for (let i=25;i<track.line.length-25;i+=5) {
    const p=track.at(i);
    if (p.crossing || Math.abs(angleDiff(track.at(i-5).angle-track.at(i+5).angle))>.45) continue;
    if (track.theme==='outage' && branches(track).some(b=>Math.hypot(b.x-p.x,b.y-p.y)<55)) continue;
    candidates.push(i);
  }
  race.tools=[1,later].map((lap,i)=>{
    const progress=candidates[Math.floor(random()*candidates.length)];
    return {...offset(track.at(progress),i ? 23 : -23),progress,lap};
  });
  for (const [i,garage] of garages.entries()) {
    const car=race.cars[i], spec=car.stats;
    const {tires,turbo,engine,chassis,suspension}=garage.levels;
    car.collected=new Set();
    spec.traction*=1+.035*tires;
    spec.handling*=1+.015*tires;
    spec.power*=1+.04*turbo;
    spec.speed*=1+.02*engine;
    spec.mass*=1+.07*chassis;
    spec.protection=1-.06*chassis;
    spec.resistance=1-.09*suspension;
  }
}

export function resetCar(race,car) {
  const p = race.track.at(car.progress);
  Object.assign(car,offset(p,car.lane),{angle:p.angle,heading:p.angle,speed:0,...clearImpact});
  car.contacts.clear();
  for (const other of race.cars) other.contacts.delete(car.index);
}

export function toolAvailable(car,tool) {
  return !!car.collected && !car.finish && car.laps.length+1===tool.lap && !car.collected.has(tool);
}

function differentLevels(track,a,b) {
  const p=track.at(a.progress), q=track.at(b.progress);
  return p.crossing && p.crossing===q.crossing && p.under!==q.under;
}

function pilot(race,car) {
  const {at} = race.track;
  const ahead = at(car.progress + 8 + Math.round(car.speed/32));
  let lane = car.lane * .64;
  for (const other of race.cars) {
    if (other===car || other.finish || differentLevels(race.track,car,other)) continue;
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
  let {gas=0,steer=0,drift=false} = input;
  car.sparks = Math.max(0,car.sparks-dt);
  // The chassis spins over a sliding trajectory. Opposite lock catches
  // the slide sooner, without changing the direction of momentum.
  if (car.spin) {
    const rate = steer*car.spin<0 ? 18 : 9;
    car.spin = Math.sign(car.spin)*Math.max(0,Math.abs(car.spin)-rate*dt);
    gas=steer=0;
    drift=false;
  }
  const {traction,power,handling,speed} = car.stats;
  const grip = Math.min(1.1, race.track.grip*traction);
  const braking = gas*car.speed < 0;
  car.speed += gas * (braking ? 310 : power*grip) * dt;
  // Rolling resistance falls to zero at rest so cars can leave the shoulder.
  const resistance = car.rough ? Math.abs(car.speed)*2.1*(car.stats.resistance??1)/traction : 0;
  const drag = (gas ? 0 : 64) + (drift ? 90 : 0) + resistance;
  car.speed = clamp(Math.sign(car.speed)*Math.max(0,Math.abs(car.speed)-drag*dt),-88,speed*grip);
  car.angle += steer * handling * clamp(car.speed/65,-1,1) * (drift ? 1.28 : 1) * dt;
  const slip = angleDiff(car.angle-car.heading);
  car.sliding = !!car.spin || Math.abs(car.speed)>80 && (drift || Math.abs(slip)>.37);
  car.heading += slip * dt * grip * (drift ? 4 : 12);
  car.x += (car.speed*Math.cos(car.heading)+car.shoveX)*dt;
  car.y += (car.speed*Math.sin(car.heading)+car.shoveY)*dt;
  car.shoveX *= 1-9*dt;
  car.shoveY *= 1-9*dt;
}

function normalSpeed(car,x,y) {
  return x*(car.speed*Math.cos(car.heading)+car.shoveX)
       + y*(car.speed*Math.sin(car.heading)+car.shoveY);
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
  const va=normalSpeed(a,x,y), vb=normalSpeed(b,x,y);
  const closing = va-vb;
  if (closing<=0) return;
  // Head-on hits shed speed without reversing either driver. Otherwise
  // transfer momentum along the contact normal, not the car's nose.
  const opposed = va>0 && vb<0;
  const impulse = closing*(opposed ? .5 : .9)/(1/a.stats.mass+1/b.stats.mass);
  function bump(car,force) {
    const cos=Math.cos(car.heading), sin=Math.sin(car.heading);
    const forward=force*(x*cos+y*sin);
    const lateral = Math.abs(x*sin-y*cos);
    const next = car.speed+forward;
    const reverse = opposed && next*car.speed<0 || car.speed===0 && next<0;
    car.speed = reverse ? 0 : next*(1-.03*lateral*Math.min(1,closing/20));
    car.shoveX += force*x-forward*cos;
    car.shoveY += force*y-forward*sin;
    if (opposed) {
      car.x += x*Math.sign(force)*Math.min(2,closing/150);
      car.y += y*Math.sign(force)*Math.min(2,closing/150);
    }
  }
  bump(a,-impulse/a.stats.mass);
  bump(b,impulse/b.stats.mass);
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
    const side = Math.sign(lane);
    Object.assign(car,offset(p,side*(halfRoad+4)));
    const relative = car.heading-p.angle;
    const impact = side*normalSpeed(car,-Math.sin(p.angle),Math.cos(p.angle));
    car.shoveX=car.shoveY=0;
    if (impact>0) {
      const forward = Math.cos(relative)>=0 ? 1 : -1;
      const bounce = Math.min(.36,Math.abs(Math.sin(relative))*.6);
      car.angle=car.heading=p.angle+(forward<0 ? Math.PI : 0)-side*forward*Math.sign(car.speed)*bounce;
      car.speed *= 1-.7*Math.sin(relative)**2*(car.stats.protection??1);
      car.sparks=.16;
      if (impact>145 && !car.spin) {
        car.spin=side*forward*2*Math.PI;
        car.sliding=true;
      }
    }
  }
  if (car.collected) for (const tool of race.tools) {
    if (toolAvailable(car,tool) && Math.hypot(car.x-tool.x,car.y-tool.y)<17) car.collected.add(tool);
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
  for (let i=0;i<active.length;i++) for(let j=0;j<i;j++) {
    if (!differentLevels(race.track,active[i],active[j])) collide(active[i],active[j]);
  }
  for (const car of active) score(race,car);
  race.finished = race.cars.every(c=>c.cpu || c.finish);
}
