import { collections } from './vehicles.js';
import { tracks, stats, startRace, resetCar, step, dt, lapCount } from './racing.js';
import { scenery, paint, markers } from './race-art.js';

const $ = id => document.getElementById(id);
const context = document.querySelector('canvas').getContext('2d');
const cars = new Map(collections.flatMap(([,entries]) => entries.map(([id,name,,image]) => [id,{name,image}])));
const controls = [
  ['KeyW','KeyS','KeyA','KeyD','Space','KeyQ'],
  ['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Enter','Slash']
];
const keys = new Set();
const selectors = [$('car1'),$('car2')];
const recordKey = track => 'plowmap-after-hours-lap-v1:' + track.theme;
let race, background, labels, previous, accumulator, countdown, frame, best, newRecord;
let phase = 'setup';

function format(seconds) {
  const ms=Math.round(seconds*1000);
  const two = value => String(value).padStart(2,'0');
  return `${two(Math.floor(ms/60000))}:${two(Math.floor(ms/1000)%60)}.${String(ms%1000).padStart(3,'0')}`;
}

function showBest() {
  $('best').textContent = (newRecord ? 'New record' : 'Best solo lap') + ' · ' + (best ? format(best) : '—');
}

function roster() {
  const players = selectors.slice(0,Number($('players').value)).map(s=>s.value);
  const bots = ['wrx','bronco','evo','skyline'].filter(id=>!players.includes(id)).slice(0,Number($('bots').value));
  const track = tracks[Number($('circuit').value)];
  if (race?.track !== track) {
    background = scenery(track);
    best = 0;
    try {
      const saved = Number(localStorage.getItem(recordKey(track)));
      if (Number.isFinite(saved) && saved>0) best=saved;
    } catch { /* Records are optional. */ }
  }
  race = startRace(track,players,bots);
  labels = race.cars.map(c=>c.cpu ? 'C'+(c.index-players.length+1) : 'P'+(c.index+1));
  newRecord = false;
  $('course-name').textContent = track.name;
  $('conditions').textContent = track.description;
  $('clock').textContent = format(0);
  $('start').textContent = race.trial ? 'Start time trial →' : 'Start race →';
  selectors[1].closest('.player').hidden = players.length===1;
  for (const select of selectors) {
    const preview = select.closest('.player').querySelector('.preview');
    preview.querySelector('img').src = cars.get(select.value).image;
    const spec = stats(select.value);
    preview.querySelector('span').textContent = spec.traction>1.3 ? 'Heavy · maximum grip' : spec.traction>1.1 ? 'All-terrain · high grip' : spec.traction>1 ? 'Rally · quick turns' : 'Street · top speed';
  }
  showBest();
  paint(context,background,race,labels);
}

tracks.forEach((track,i)=>$('circuit').add(new Option(track.name,String(i))));
for (const [i,select] of selectors.entries()) {
  for (const [label,entries] of collections) {
    const group = document.createElement('optgroup');
    group.label = label;
    for (const [id,name] of entries) group.append(new Option(name,id));
    select.append(group);
  }
  select.value = i ? 'sr5' : 'skyline';
}
try {
  const garage = JSON.parse(localStorage.getItem('eastside-winter-roads-plow-v1'));
  if (cars.has(garage?.style)) selectors[0].value = garage.style;
  if (garage?.count && cars.has(garage.followers?.[0])) selectors[1].value = garage.followers[0];
} catch { /* Use the starting pair. */ }
$('setup').addEventListener('change',roster);
roster();

function ranking() {
  return [...race.cars].sort((a,b) => (a.finish || Infinity)-(b.finish || Infinity) || b.progress-a.progress);
}

function updateBoard() {
  const board = $('standings');
  const order = ranking();
  for (const [i,car] of order.entries()) {
    const row = board.children[i];
    const [badge,name,lap,detail] = row.children;
    badge.style.setProperty('--cp-driver',markers[car.index]);
    badge.textContent=labels[car.index];
    name.textContent=cars.get(car.id).name;
    row.dataset.moving=String(!car.finish && Math.abs(car.speed)>1);
    lap.textContent=car.finish ? 'Done' : `${car.laps.length+1}/${lapCount}`;
    const wrong = Math.cos(car.angle-race.track.at(car.progress).angle)*car.speed < -25;
    detail.textContent=car.finish ? format(car.finish) : wrong ? 'Wrong way' : car.laps.length ? 'Last lap '+format(car.laps.at(-1)) : car.cpu ? 'CPU' : 'Driver '+(car.index+1);
  }
}

function setPhase(next) {
  phase=next;
  keys.clear();
  cancelAnimationFrame(frame);
  $('setup').hidden=next!=='setup';
  $('live').hidden=next==='setup';
  $('pause').hidden=next!=='driving';
  $('resume').hidden=next!=='paused';
  $('callout').hidden=true;
  $('summary').textContent='';
  if (next==='driving') {
    document.activeElement.blur();
    previous=performance.now();
    frame=requestAnimationFrame(tick);
  } else if (next==='paused') {
    $('callout').textContent='Paused';
    $('callout').hidden=false;
    $('resume').focus({preventScroll:true});
  } else if (next==='finished') {
    $('summary').textContent=race.trial ? 'Time trial complete' : labels[ranking()[0].index]+' wins!';
    $('restart').textContent='Race again';
    $('restart').focus({preventScroll:true});
  }
}

function begin() {
  roster();
  $('mode').textContent=race.trial ? 'Time trial' : `Race · ${lapCount} laps`;
  $('restart').textContent='Restart';
  $('standings').replaceChildren(...race.cars.map(()=>{
    const li=document.createElement('li');
    li.innerHTML='<b></b><span></span><strong></strong><small></small>';
    return li;
  }));
  updateBoard();
  countdown=3;
  accumulator=0;
  setPhase('driving');
  window.scrollTo(0,0);
}

function tick(now) {
  const elapsed=Math.min(.15,Math.max(0,(now-previous)/1000));
  previous=now;
  const inputs=controls.map(([up,down,left,right,drift])=>({
    gas:Number(keys.has(up))-Number(keys.has(down)),
    steer:Number(keys.has(right))-Number(keys.has(left)),drift:keys.has(drift)
  }));
  accumulator+=elapsed;
  const priorLaps=race.cars[0].laps.length;
  while (accumulator>=dt) {
    if (countdown>0) countdown-=dt;
    else step(race,inputs);
    accumulator-=dt;
  }
  if (race.trial && race.cars[0].laps.length>priorLaps) {
    const last = race.cars[0].laps.at(-1);
    if (!best || last<best) {
      best=last;
      newRecord=true;
      try { localStorage.setItem(recordKey(race.track),String(best)); } catch { /* Session only. */ }
      showBest();
    }
  }
  $('callout').hidden = race.time>.55;
  $('callout').textContent = countdown>0 ? Math.ceil(countdown) : 'GO!';
  $('clock').textContent = format(race.time);
  if (race.time && Math.floor(race.time*10)!==Math.floor((race.time-elapsed)*10)) updateBoard();
  paint(context,background,race,labels);
  if (race.cars.every(c=>c.cpu||c.finish)) {
    $('clock').textContent = format(Math.max(...race.cars.filter(c=>!c.cpu).map(c=>c.finish)));
    updateBoard();
    setPhase('finished');
  } else frame=requestAnimationFrame(tick);
}

$('setup').addEventListener('submit',e=>{e.preventDefault(); begin();});
$('restart').addEventListener('click',begin);
$('pause').addEventListener('click',()=>setPhase('paused'));
$('resume').addEventListener('click',()=>setPhase('driving'));
$('setup-again').addEventListener('click',()=>{setPhase('setup');roster();$('circuit').focus();});
function autoPause() { if (phase==='driving') setPhase('paused'); }
window.addEventListener('blur',autoPause);
document.addEventListener('visibilitychange',()=>{if(document.hidden) autoPause();});
window.addEventListener('keyup',e=>keys.delete(e.code));
window.addEventListener('keydown',e=>{
  if (e.altKey||e.metaKey||e.ctrlKey) return;
  // A held drift key can outlive the race and land on Resume or Race again.
  if (e.repeat && (e.code==='Enter'||e.code==='Space')) {
    e.preventDefault();
    return;
  }
  if (e.code==='Escape' && !e.repeat && ['paused','driving'].includes(phase)) {
    setPhase(phase==='driving'?'paused':'driving');
    return;
  }
  if (phase!=='driving' || (e.target.closest('button,a') && ['Space','Enter'].includes(e.code))) return;
  const player=controls.findIndex(binding=>binding.includes(e.code));
  const car=race.cars[player];
  if (!car || car.cpu || car.finish) return;
  e.preventDefault();
  if (e.code===controls[player][5]) {
    if (!e.repeat && countdown<=0) resetCar(race,car);
  } else keys.add(e.code);
});
