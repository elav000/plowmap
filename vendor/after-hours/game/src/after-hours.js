import { collections } from './vehicles.js';
import { tracks, cups, stats, startRace, resetCar, step, dt, lapCount, ranking, championship, parts, newGarage, buyUpgrade, tuneSeason } from './racing.js';
import { scenery, paint, paintBay, markers } from './race-art.js';

const $ = id => document.getElementById(id);
// Plowmap serves the unmodified distribution in this reserved directory.
if (location.pathname.endsWith('/vendor/after-hours/game/index.html')) {
  const backToMap = $('back-to-map');
  backToMap.href = '../../../';
  backToMap.hidden = false;
}
const context = document.querySelector('canvas').getContext('2d');
const cars = new Map(collections.flatMap(([,entries]) => entries.map(([id,name,,image]) => [id,{name,image}])));
const controls = [
  ['KeyW','KeyS','KeyA','KeyD','Space','KeyQ'],
  ['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Enter','Slash']
];
const keys = new Set();
const selectors = [$('car1'),$('car2')];
const difficultyKey = 'plowmap-after-hours-difficulty-v1';
const difficulty = $('difficulty');
const recordKey = track => 'plowmap-after-hours-lap-v1:' + track.theme;
let race, background, labels, previous, accumulator, countdown, frame, best, newRecord;
let phase = 'setup';
let cup, quickBots = null;
const season = {id:'season-20', name:'Season', tracks:cups.flatMap(c=>c.tracks)};
const seasonKey = 'plowmap-after-hours-season-v1';
let garages = [], workshopPlayer=0, seasonSeed=0;
const results = []; // Previous finish orders; restarting a live race leaves these alone.

function format(seconds) {
  const ms=Math.round(seconds*1000);
  const two = value => String(value).padStart(2,'0');
  return `${two(Math.floor(ms/60000))}:${two(Math.floor(ms/1000)%60)}.${String(ms%1000).padStart(3,'0')}`;
}

function showBest() {
  if (cup) {
    $('best').textContent = (newRecord ? (cup===season ? 'New season record' : 'New cup record') : 'Best human finish') + ' · ' +
      (best ? '#' + best.place + ' · ' + best.total + ' pts' : '—');
  } else {
    $('best').textContent = (newRecord ? 'New record' : 'Best solo lap') + ' · ' + (best ? format(best) : '—');
  }
}

function cupKey() {
  // Keep existing cup records on Normal.
  const suffix = difficulty.value==='normal' ? '' : ':'+difficulty.value;
  return 'plowmap-after-hours-cup-v1:' + cup.id + suffix;
}

const sessionRecords = new Map();
function saveRecord(key,value) {
  try { localStorage.setItem(key,JSON.stringify(value)); }
  catch {
    let baseline;
    try { baseline=localStorage.getItem(key); } catch { /* Storage blocked. */ }
    sessionRecords.set(key,{value,baseline});
    return;
  }
  sessionRecords.delete(key);
}

function readRecord(key) {
  const fallback=sessionRecords.get(key);
  let raw;
  try { raw=localStorage.getItem(key); }
  catch { return fallback?.value??null; }
  // A failed write is authoritative only until another tab updates the key.
  if (fallback && raw===fallback.baseline) return fallback.value;
  sessionRecords.delete(key);
  try { return JSON.parse(raw); }
  catch { return null; }
}

function cupRecord() {
  const saved=readRecord(cupKey());
  const valid=Number.isInteger(saved?.place) && saved.place>=1 && saved.place<=4 &&
    Number.isInteger(saved.total) && saved.total>=cup.tracks.length && saved.total<=5*cup.tracks.length;
  return valid ? saved : null;
}

function savedSeason() {
  const saved=readRecord(seasonKey);
  if (!saved) return null;
  const {players,results:rounds,garages:shops,difficulty:level}=saved;
  const integer=(n,max)=>Number.isInteger(n) && n>=0 && n<=max;
  if (saved.seed!==undefined && !integer(saved.seed,0xffffffff)) return null;
  if (!Array.isArray(players) || ![1,2].includes(players.length) || !players.every(id=>cars.has(id)) ||
      !['easy','normal','hard'].includes(level) || !Array.isArray(rounds) || rounds.length>=season.tracks.length ||
      !rounds.every(order=>Array.isArray(order) && order.length===4 && new Set(order).size===4 && order.every(i=>integer(i,3))) ||
      !Array.isArray(shops) || shops.length!==players.length || !shops.every(g=>{
        if (!integer(g?.wrenches,2*season.tracks.length)) return false;
        const levels=Object.keys(parts).map(key=>g.levels?.[key]);
        return levels.every(n=>integer(n,5)) && g.wrenches+2*levels.reduce((a,b)=>a+b,0)<=2*rounds.length;
      })) return null;
  return saved;
}

// Never silently overwrite a different checkpoint from an older tab.
let revision;
function checkpoint(finished=false) {
  const current=readRecord(seasonKey);
  if (finished && current?.revision!==revision) return;
  if (current?.revision!==revision && !confirm('Season changed in another tab. Replace that save with this progress?')) {
    $('checkpoint').textContent='Not saved · another tab changed this season.';
    return;
  }
  if (finished) {
    saveRecord(seasonKey,null);
    return;
  }
  revision=Date.now()+'-'+Math.random();
  const players=selectors.slice(0,garages.length).map(s=>s.value);
  saveRecord(seasonKey,{revision,seed:seasonSeed,players,garages:structuredClone(garages),results:[...results],difficulty:difficulty.value});
  $('checkpoint').textContent=sessionRecords.has(seasonKey)
    ? 'Storage unavailable · progress lasts until you reload.' : 'Season saved on this device.';
}

function workshop(index) {
  workshopPlayer=index;
  const garage=garages[index];
  $('workshop').hidden=false;
  $('course').hidden=true;
  $('balance').textContent='P'+(index+1)+' · '+garage.wrenches+' 🔧';
  const image=document.querySelector('#bay img');
  const car=cars.get(selectors[index].value);
  image.src=car.image;
  image.alt=car.name;
  paintBay(document.querySelector('#bay canvas').getContext('2d'));
  for (const [i,select] of selectors.entries()) {
    const button=$('workshop-p'+(i+1));
    button.hidden=i>=garages.length;
    button.textContent='P'+(i+1)+' · '+cars.get(select.value).name;
    button.setAttribute('aria-pressed',String(index===i));
  }
  for (const button of $('parts').children) {
    const level=garage.levels[button.dataset.part];
    button.querySelector('b').textContent=level+'/5'+(level===5?' MAX':'');
    button.disabled=level===5 || garage.wrenches<2;
  }
}

const benefits={tires:'Grip and cornering', turbo:'Faster acceleration', engine:'Higher top speed',
  chassis:'Resist shoves and wall damage', suspension:'Less drag on rough ground'};
for (const [key,name] of Object.entries(parts)) {
  const button=document.createElement('button');
  button.dataset.part=key;
  button.innerHTML='<span>'+name+'<small>'+benefits[key]+'</small></span><b></b>';
  button.addEventListener('click',()=>{
    if (!buyUpgrade(garages[workshopPlayer],key)) return;
    checkpoint();
    workshop(workshopPlayer);
  });
  $('parts').append(button);
}
$('workshop-p1').onclick=()=>workshop(0);
$('workshop-p2').onclick=()=>workshop(1);

function roster() {
  const type = $('race-type').value;
  cup = type==='season' ? season : type==='cup' ? cups.find(entry=>entry.id===$('cup').value) : null;
  const savedRun=savedSeason();
  $('continue-season').hidden=!savedRun;
  if (savedRun) $('continue-season').textContent='Continue season · Race '+(savedRun.results.length+1)+'/'+season.tracks.length;
  const players = selectors.slice(0,type==='trial' ? 1 : Number($('players').value)).map(s=>s.value);
  const slots = 4-players.length;
  const count = type==='trial' ? 0 : cup ? slots : Math.min(slots,quickBots ?? slots);
  const bots = ['wrx','bronco','evo','skyline'].filter(id=>!players.includes(id)).slice(0,count);
  const track = cup ? cup.tracks[results.length] : tracks[Number($('circuit').value)];
  $('track-choice').hidden = !!cup;
  $('cup-choice').hidden = type!=='cup';
  $('grid-settings').hidden = type==='trial';
  $('difficulty-choice').hidden = count===0;
  $('bots').disabled = !!cup;
  $('bots').replaceChildren(...Array.from({length:slots+1},(_,i)=>new Option(String(i),String(i))));
  $('bots').value = String(count);
  $('cup-route').hidden = !cup;
  $('cup-route').textContent = cup===season ? cups.map(c=>c.name).join(' → ') : cup ? cup.tracks.map((t,i)=> (i+1)+'. '+t.name).join('  →  ') : '';
  if (race?.track !== track) background = scenery(track);
  const lap = cup ? null : readRecord(recordKey(track));
  best = cup ? cupRecord() : Number.isFinite(lap) && lap>0 ? lap : null;
  race = startRace(track,players,bots,results.at(-1),difficulty.value);
  if (cup===season) tuneSeason(race,garages.length ? garages : players.map(newGarage),results.length,seasonSeed);
  labels = race.cars.map(c=>c.cpu ? 'C'+(c.index-players.length+1) : 'P'+(c.index+1));
  newRecord = false;
  $('course-name').textContent = track.name;
  $('conditions').textContent = track.description;
  $('clock').textContent = format(0);
  $('start').textContent = cup===season ? 'Start new season →' : cup ? 'Start Grand Prix →' : race.trial ? 'Start time trial →' : 'Start race →';
  $('rules').textContent = cup===season ? season.tracks.length+' races · 3 laps each. Grab a wrench on lap 1 and another on lap 2 or 3. Each expires at lap end. Pickups are yours alone. CPUs get faster each round. Autosaves between races.' : cup ? '4 races · 3 laps each. Score 5 / 3 / 2 / 1 points. Ties favor more wins, then the last race finish.'
    : race.trial ? '3 laps · Set a personal best on this circuit.' : '3 laps · Reduce CPU drivers for a smaller grid.';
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

const savedDifficulty = readRecord(difficultyKey);
if ([...difficulty.options].some(option=>option.value===savedDifficulty)) difficulty.value=savedDifficulty;
difficulty.addEventListener('change',()=>saveRecord(difficultyKey,difficulty.value));
cups.forEach(entry=>$('cup').add(new Option(entry.name,entry.id)));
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
$('bots').addEventListener('change',()=>{
  // The maximum follows the number of players; explicit smaller fields stay smaller.
  quickBots = Number($('bots').value)===4-Number($('players').value) ? null : Number($('bots').value);
});
$('setup').addEventListener('change',roster);
roster();

function showPodium(order) {
  const podium = $('podium');
  podium.hidden = false;
  podium.replaceChildren();
  for (const place of [2,1,3]) {
    const {index,total} = order[place-1];
    const car = cars.get(race.cars[index].id);
    const column = document.createElement('div');
    const image = new Image();
    image.src = car.image;
    image.alt = car.name;
    const block = document.createElement('strong');
    block.textContent = '#' + place;
    block.style.height = (60-12*place)+'%';
    block.style.setProperty('--cp-driver',markers[index]);
    column.append(labels[index]+' · '+total+' pts',image,block);
    podium.append(column);
  }
}

function showScores(order) {
  const series=cup===season;
  $('cup-results').querySelector('caption').textContent=series ? 'Season standings · points by cup' : 'Cup standings';
  const columns=series ? cups.map(c=>c.name) : cup.tracks.map((_,i)=>'R'+(i+1));
  const header=$('cup-results').querySelector('thead tr');
  header.replaceChildren(...['Driver',...columns,'Total'].map(name=>{
    const th=document.createElement('th');
    th.textContent=name.endsWith(' Cup') ? name.slice(0,2).toUpperCase() : name;
    th.setAttribute('aria-label',name);
    th.title=name;
    return th;
  }));
  $('cup-results').hidden = false;
  $('scores').replaceChildren(...order.map(({index,points,total})=>{
    const tr = document.createElement('tr');
    const driver = document.createElement('th');
    driver.scope = 'row';
    driver.textContent = labels[index]+' · '+cars.get(race.cars[index].id).name;
    tr.append(driver);
    for (let i=0;i<columns.length;i++) {
      const group=points.slice(i*4,i*4+4);
      const value=series ? group.reduce((sum,n)=>sum+n,0) : points[i];
      tr.insertCell().textContent=value || '—';
    }
    tr.insertCell().textContent = total;
    return tr;
  }));
}

function finishRound() {
  results.push(ranking(race).map(c=>c.index));
  const order=championship(results);
  showScores(order);
  const next = cup.tracks[results.length];
  if (cup===season) {
    if (next) {
      garages.forEach((g,i)=>g.wrenches+=race.cars[i].collected.size);
      checkpoint();
      workshop(0);
    } else checkpoint(true);
  }
  if (next) {
    $('next-race').textContent = 'Next: '+next.name+' →';
    $('next-race').hidden = false;
    $('restart').hidden = true;
    $('next-race').focus({preventScroll:true});
    return;
  }
  showPodium(order);
  $('summary').textContent = labels[order[0].index]+(cup===season?' wins the season!':' wins the cup!');
  $('restart').textContent = cup===season ? 'New season' : 'Race cup again';
  const place = order.findIndex(d=>!race.cars[d.index].cpu)+1;
  const total = order[place-1].total;
  best=cupRecord()??best;
  showBest();
  if (!best || place<best.place || (place===best.place && total>best.total)) {
    best = {place,total};
    newRecord = true;
    saveRecord(cupKey(),best);
    showBest();
  }
}

function updateBoard() {
  const board = $('standings');
  const order = ranking(race);
  for (const [i,car] of order.entries()) {
    const row = board.children[i];
    const [badge,name,lap,detail] = row.children;
    badge.style.setProperty('--cp-driver',markers[car.index]);
    badge.textContent=labels[car.index];
    name.textContent=cars.get(car.id).name;
    row.dataset.moving=String(!car.finish && Math.abs(car.speed)>1);
    lap.textContent=race.finished ? '#'+(i+1) : car.finish ? 'Done' : `${car.laps.length+1}/${lapCount}`;
    const wrong = Math.cos(car.angle-race.track.at(car.progress).angle)*car.speed < -25;
    detail.textContent=car.finish ? format(car.finish) : race.finished ? 'Ranked by progress' : wrong ? 'Wrong way' : car.laps.length ? 'Last lap '+format(car.laps.at(-1)) : car.cpu ? 'CPU' : 'Driver '+(car.index+1);
    if (car.collected) detail.textContent+=' · 🔧 '+car.collected.size+'/2';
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
  $('next-race').hidden=true;
  $('restart').hidden=false;
  $('cup-results').hidden=true;
  $('workshop').hidden=true;
  $('course').hidden=false;
  $('standings').hidden=next==='workshop';
  $('podium').hidden=true;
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
    $('summary').textContent=race.trial ? 'Time trial complete' : labels[ranking(race)[0].index]+' wins!';
    $('restart').textContent='Race again';
    if (cup) finishRound();
    if (!$('restart').hidden) $('restart').focus({preventScroll:true});
  }
}

function begin() {
  roster();
  $('mode').textContent=cup===season ? cups[Math.floor(results.length/4)].name+' · '+(results.length+1)+'/'+season.tracks.length : cup ? `${cup.name} · ${results.length+1}/${cup.tracks.length}`
    : race.trial ? 'Time trial' : `Race · ${lapCount} laps`;
  if (race.cars.some(c=>c.cpu)) $('mode').textContent += ' · '+difficulty.selectedOptions[0].text;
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
  while (accumulator>=dt && !race.finished) {
    if (countdown>0) countdown-=dt;
    else step(race,inputs);
    accumulator-=dt;
  }
  if (race.trial && race.cars[0].laps.length>priorLaps) {
    const last = race.cars[0].laps.at(-1);
    if (!best || last<best) {
      best=last;
      newRecord=true;
      saveRecord(recordKey(race.track),best);
      showBest();
    }
  }
  $('callout').hidden = race.time>.55;
  $('callout').textContent = countdown>0 ? Math.ceil(countdown) : 'GO!';
  $('clock').textContent = format(race.time);
  if (race.time && Math.floor(race.time*10)!==Math.floor((race.time-elapsed)*10)) updateBoard();
  paint(context,background,race,labels);
  if (race.finished) {
    updateBoard();
    setPhase('finished');
  } else frame=requestAnimationFrame(tick);
}

$('setup').addEventListener('submit',e=>{
  e.preventDefault();
  if (cup===season) {
    const existing=savedSeason();
    if (existing && !confirm('Replace your saved season and its upgrades?')) return;
    revision=existing?.revision;
    seasonSeed=Math.floor(Math.random()*2**32);
    garages=Array.from({length:Number($('players').value)},newGarage);
    checkpoint();
  }
  begin();
});
$('continue-season').addEventListener('click',()=>{
  const saved=savedSeason();
  if (!saved) return;
  $('race-type').value='season';
  $('players').value=String(saved.players.length);
  saved.players.forEach((id,i)=>selectors[i].value=id);
  difficulty.value=saved.difficulty;
  revision=saved.revision;
  seasonSeed=saved.seed??0;
  garages=structuredClone(saved.garages);
  results.splice(0,results.length,...saved.results);
  if (!results.length) return begin();
  roster();
  setPhase('workshop');
  $('mode').textContent='Season · '+results.length+'/'+season.tracks.length+' complete';
  $('summary').textContent='Next: '+race.track.name;
  $('clock').textContent='';
  $('restart').hidden=true;
  $('next-race').hidden=false;
  $('next-race').textContent='Race '+(results.length+1)+' →';
  showScores(championship(results));
  $('checkpoint').textContent=sessionRecords.has(seasonKey)?'Saved for this session only.':'Season restored.';
  workshop(0);
  $('next-race').focus({preventScroll:true});
});
$('next-race').addEventListener('click',begin);
$('restart').addEventListener('click',()=>{
  if (phase==='finished') {
    results.length=0;
    if (cup===season) {
      revision=undefined;
      seasonSeed=Math.floor(Math.random()*2**32);
      garages=garages.map(newGarage);
      checkpoint();
    }
  }
  begin();
});
$('pause').addEventListener('click',()=>setPhase('paused'));
$('resume').addEventListener('click',()=>setPhase('driving'));
$('setup-again').addEventListener('click',()=>{
  results.length=0;
  garages=[];
  setPhase('setup');
  roster();
  $('race-type').focus();
});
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
