const { test } = require('node:test');
const assert = require('node:assert/strict');
const engine = import('../src/racing.js');

test('cups keep four drivers in control of their own cars across reordered grids', async () => {
  const {cups, startRace, ranking, championship} = await engine;
  assert.deepEqual(cups.map(c=>c.name), ['Evergreen Cup','Sound Cup','Midnight Cup','Cascade Cup','Interchange Cup']);
  assert.equal(new Set(cups.flatMap(c=>c.tracks)).size,20);
  for (const cup of cups) {
    assert.equal(new Set(cup.tracks).size,4);
    const race = startRace(cup.tracks[0], ['golf','golf'], ['wrx','bronco']);
    race.cars[0].finish=42;
    race.cars[1].finish=39;
    race.cars[2].progress=230;
    race.cars[3].progress=350;
    const grid = ranking(race).map(c=>c.index);
    assert.deepEqual(grid,[1,0,3,2]);
    const next = startRace(cup.tracks[1], ['golf','golf'], ['wrx','bronco'],grid);
    assert.deepEqual(ranking(next).map(c=>c.index), grid);
    assert.deepEqual(next.cars.map(c=>c.id),['golf','golf','wrx','bronco']);
    assert.deepEqual(next.cars.map(c=>c.cpu), [false,false,true,true]);
    assert.deepEqual(next.cars.map(c=>[c.progress,c.lane]),[[-4,16],[-4,-16],[-12,16],[-12,-16]]);
    assert.deepEqual(championship([grid]).map(d=>[d.index,d.total]),[[1,5],[0,3],[3,2],[2,1]]);
  }
});

test('the last human finishing freezes CPU positions before the next step', async () => {
  const {tracks,startRace,step,lapCount} = await engine;
  const race = startRace(tracks[0],['skyline'],['wrx','bronco','evo']);
  const driver = race.cars[0];
  Object.assign(driver, race.track.at(0), {progress:lapCount*race.track.line.length-1, laps:[10,10], lastLap:20});
  race.time=31;
  step(race,[]);
  assert.ok(driver.finish);
  const end = structuredClone(race.cars);
  for(let i=0;i<17;i++) step(race,[]);
  assert.equal(race.time,driver.finish);
  assert.deepEqual(race.cars,end);
});

test('cup ties use wins first, then the most recent finish', async () => {
  const {championship} = await engine;
  const wins = championship([[0,2,1,3],[2,3,1,0],[2,3,1,0],[2,3,1,0]]);
  assert.deepEqual(wins.map(d=>d.index),[2,3,0,1]);
  const tied = championship([[0,1,2,3],[1,0,3,2],[0,1,2,3],[1,0,3,2]]);
  assert.deepEqual(tied.map(d=>d.index),[1,0,3,2]);
  assert.deepEqual(tied[0].points,[3,5,3,5]);
  assert.equal(tied[0].total,16);
});

test('season wrenches are independent, human-only and banked only after a race', async () => {
  const { tracks,startRace,step,newGarage,tuneSeason,buyUpgrade }=await engine;
  const garages=[newGarage(),newGarage()];
  for (const track of tracks) {
    const race=startRace(track,['golf','golf'],['wrx','bronco']);
    tuneSeason(race,garages,0);
    assert.equal(race.tools.length,2);
    assert.equal(race.tools[0].lap,1);
    assert.ok([2,3].includes(race.tools[1].lap));
    for (const tool of race.tools) {
      for (const car of race.cars) {
        Object.assign(car,{x:tool.x,y:tool.y,progress:tool.progress+(tool.lap-1)*track.line.length,laps:Array(tool.lap-1).fill(40)});
        step(race,[]);
        step(race,[]);
        assert.equal(car.rough,false);
        car.x=400; car.y=500; car.progress=0;
      }
    }
    assert.deepEqual(race.cars.map(c=>c.collected?.size??0),[2,2,0,0]);
    assert.equal(garages[0].wrenches,0);
  }
  const g=garages[0];
  assert.equal(buyUpgrade(g,'tires'),false);
  g.wrenches=12;
  for(let i=0;i<5;i++) assert.equal(buyUpgrade(g,'tires'),true);
  assert.equal(buyUpgrade(g,'tires'),false);
  assert.equal(g.wrenches,2);
  const first=startRace(tracks[0],['golf','golf'],['wrx','bronco']);
  const last=startRace(tracks[0],['golf','golf'],['wrx','bronco']);
  tuneSeason(first,garages,0);
  tuneSeason(last,garages,19);
  assert.ok(first.cars[0].stats.traction>first.cars[1].stats.traction);
  assert.ok(first.style.pace<last.style.pace);
  assert.equal(startRace(tracks[0],['golf'],[]).cars[0].stats.traction,first.cars[1].stats.traction);
});

test('each crossing isolates traffic on different levels without breaking same-road contact',async()=>{
  const {cups,startRace,step}=await engine;
  const tracks=cups.find(c=>c.id==='interchange').tracks;
  assert.deepEqual(tracks.map(t=>t.bridges.length),[1,1,1,2]);
  for (const track of tracks) for (const {upper,lower} of track.bridges) {
    const race=startRace(track,['golf','golf'],[]);
    const [a,b]=race.cars;
    for(const [car,i] of [[a,upper],[b,lower]]) {
      const p=track.at(i);
      Object.assign(car,{...p,progress:i,heading:p.angle,speed:90});
    }
    assert.ok(Math.hypot(a.x-b.x,a.y-b.y)<10);
    step(race,[]);
    assert.ok(Math.hypot(a.x-b.x,a.y-b.y)<12);
    assert.equal(a.progress,upper);
    assert.equal(b.progress,lower);
    Object.assign(b,{x:a.x+1,y:a.y,progress:upper});
    step(race,[]);
    assert.ok(Math.hypot(a.x-b.x,a.y-b.y)>22);
  }
});

test('wrenches use per-player laps, expire, and shuffle only between seasons', async()=>{
  const {tracks,startRace,tuneSeason,newGarage,toolAvailable}=await engine;
  for(const track of tracks) {
    const make=seed=>{
      const race=startRace(track,['golf','golf'],['wrx','bronco']);
      tuneSeason(race,[newGarage(),newGarage()],0,seed);
      return race;
    };
    const r=make(123);
    assert.deepEqual(r.tools,make(123).tools);
    const [first,second]=r.tools;
    const [a,b,c]=r.cars;
    assert.ok(toolAvailable(a,first) && !toolAvailable(a,second) && !toolAvailable(c,first));
    a.laps=Array(second.lap-1).fill(35);
    assert.ok(!toolAvailable(a,first) && toolAvailable(a,second) && toolAvailable(b,first));
    a.laps=Array(3).fill(35);
    assert.ok(!toolAvailable(a,second));
    const pairs=Array.from({length:20},(_,i)=>make(i).tools);
    assert.equal(new Set(pairs.map(p=>p[1].lap)).size,2);
    assert.ok(new Set(pairs.map(p=>p[0].progress)).size>=3);
    for(const pair of pairs) for(const tool of pair) {
      assert.ok(!track.at(tool.progress).crossing);
      assert.ok(Math.hypot(tool.x-track.at(tool.progress).x,tool.y-track.at(tool.progress).y)<35);
    }
  }
});

test('head-on drivers bump once, escape under throttle and can collide again', async () => {
  const { tracks, startRace, step } = await engine;
  const race = startRace(tracks[0], ['skyline','skyline'], []);
  const [a,b] = race.cars;
  const inputs = [{gas:1},{gas:1}];
  for (let encounter=0; encounter<2; encounter++) {
    Object.assign(a,{x:462,y:512,angle:0,heading:0,speed:150,progress:0});
    Object.assign(b,{x:486,y:512,angle:Math.PI,heading:Math.PI,speed:150,progress:3});
    const solo = startRace(tracks[0], ['skyline'], []);
    solo.cars[0].speed = 150;
    step(solo,inputs);
    step(race,inputs);
    assert.ok(b.x-a.x>=23);
    for (const car of race.cars) assert.ok(car.speed>=solo.cars[0].speed*.4 && car.speed<=solo.cars[0].speed*.6);
    for (let i=0;i<65;i++) step(race,inputs);
    assert.ok(a.x>b.x+28 && a.speed>150 && b.speed>150, 'both cars should drive clear');
  }
});

test('rear impacts transfer speed and heavy vehicles resist lateral shoves', async () => {
  const { tracks, startRace, step } = await engine;
  function hit(id,side) {
    const race = startRace(tracks[0],['skyline',id],[]);
    const [a,b] = race.cars;
    Object.assign(a,{x:462,y:512,progress:0,angle:0,heading:0,speed:170});
    const angle=side?Math.PI/2:0;
    Object.assign(b,{x:485,y:512,progress:3,angle,heading:angle,speed:side?0:70});
    step(race,[]);
    return race;
  }
  const [rear,front]=hit('skyline',false).cars;
  assert.ok(rear.speed<150 && front.speed>90);
  const distance=id=>{
    const race=hit(id,true);
    for(let i=0;i<15;i++) step(race,[]);
    return race.cars[1].x-485;
  };
  assert.ok(distance('unimog')>2 && distance('golf')>distance('unimog'));
});

test('an uneven head-on hit does not force the slower driver into reverse', async () => {
  const {tracks,startRace,step}=await engine;
  const race=startRace(tracks[0],['skyline','skyline'],[]);
  const [a,b]=race.cars;
  Object.assign(a,{x:462,y:512,progress:0,angle:0,heading:0,speed:200});
  Object.assign(b,{x:486,y:512,progress:3,angle:Math.PI,heading:Math.PI,speed:20});
  step(race,[{gas:1},{gas:1}]);
  assert.ok(b.speed>=0 && b.speed<20 && a.speed<190);
  const stopped=startRace(tracks[0],['skyline','skyline'],[]);
  Object.assign(stopped.cars[0],{x:462,y:512,progress:0,angle:0,heading:0,speed:200});
  Object.assign(stopped.cars[1],{x:486,y:512,progress:3,angle:Math.PI,heading:Math.PI});
  step(stopped,[]);
  assert.ok(stopped.cars[1].speed>=0);
});

test('a lateral shove carries into the next driver and registers at a wall', async () => {
  const {tracks,startRace,step,offset}=await engine;
  const race=startRace(tracks[0],['skyline','skyline'],[]);
  const [a,b]=race.cars;
  Object.assign(a,{x:462,y:501,progress:0,angle:0,heading:0,shoveY:100});
  Object.assign(b,{x:462,y:524,progress:0,angle:0,heading:0});
  step(race,[]);
  assert.ok(b.shoveY>30 && a.shoveY<70);
  const solo=startRace(tracks[0],['skyline'],[]);
  const car=solo.cars[0],p=solo.track.at(0);
  Object.assign(car,offset(p,48.9),{progress:0,angle:p.angle,heading:p.angle,shoveY:100});
  step(solo,[]);
  assert.ok(car.sparks>0 && car.shoveY<=0);
});

test('a glancing sideswipe costs little speed and pushes the cars apart', async () => {
  const { tracks,startRace,step } = await engine;
  const race=startRace(tracks[0],['skyline','skyline'],[]);
  const [a,b]=race.cars;
  Object.assign(a,{x:462,y:501,progress:0,angle:.08,heading:.08,speed:170});
  Object.assign(b,{x:462,y:523,progress:0,angle:-.08,heading:-.08,speed:170});
  step(race,[{gas:1},{gas:1}]);
  assert.ok(a.speed>161 && a.speed<168 && b.speed>161 && b.speed<168);
  assert.ok(a.shoveY<0 && b.shoveY>0);
});

test('wall scrapes deflect; hard impacts spin and opposite steering recovers sooner', async () => {
  const { tracks,startRace,step,resetCar,offset } = await engine;
  function strike(angle) {
    const race=startRace(tracks[0],['skyline'],[]);
    const p=race.track.at(0),car=race.cars[0];
    Object.assign(car,offset(p,48.9),{progress:0,angle:p.angle+angle,heading:p.angle+angle,speed:210});
    step(race,[{gas:1}]);
    return race;
  }
  const scrape=strike(.22).cars[0];
  assert.ok(scrape.speed>180 && !scrape.spin);
  assert.ok(Math.sin(scrape.heading-tracks[0].at(0).angle)<0);
  const normal=strike(1.4),quick=strike(1.4);
  const car=normal.cars[0],other=quick.cars[0];
  assert.ok(car.spin && car.speed<110);
  const steer=-Math.sign(car.spin);
  for(let i=0;i<50;i++) {
    step(normal,[{gas:1}]);
    step(quick,[{gas:1,steer}]);
  }
  assert.ok(car.spin && !other.spin && other.speed>car.speed);
  resetCar(normal,car);
  assert.ok(!car.spin && !car.sliding && !car.speed);
});

test('a third driver can bump a car already in contact', async () => {
  const { tracks, startRace, step } = await engine;
  const race = startRace(tracks[0], ['golf','golf'], ['golf']);
  const [a,b,c] = race.cars;
  Object.assign(a,{x:462,y:512,progress:0});
  Object.assign(b,{x:484,y:512,progress:3});
  Object.assign(c,{x:437,y:512,progress:-3,angle:0,heading:0,speed:150});
  step(race,[]);
  step(race,[]);
  assert.ok(c.speed<150 && a.x-c.x>=22.99);
});

test('three CPUs finish every circuit and field pace increases with difficulty', async () => {
  const { tracks, startRace, step, dt } = await engine;
  for (const track of tracks) {
    const times = ['easy','normal','hard'].map(level=>{
      const race = startRace(track, ['skyline'], ['wrx','bronco','evo'], undefined, level);
      for(let i=0; i<150/dt && race.cars.some(c=>c.cpu&&!c.finish); i++) step(race,[]);
      const bots = race.cars.slice(1);
      assert.ok(bots.every(c=>c.finish && c.laps.length===3), track.name+' '+level);
      return bots.reduce((sum,c)=>sum+c.finish,0);
    });
    assert.ok(times[0]>times[1] && times[1]>times[2], track.name+' '+times);
  }
});

test('both computer drivers can complete three laps of every circuit with traffic', async () => {
  const { tracks, startRace, step, dt } = await engine;
  assert.equal(tracks.length, 20);
  assert.equal(new Set(tracks.map(track => track.theme)).size, tracks.length);
  for (const track of tracks) {
    const race = startRace(track, ['sr5','skyline'], ['snowcat','rx7']);
    for (let i=0; i < 150/dt && !race.cars.slice(2).every(c => c.finish); i++) step(race, []);
    for (const car of race.cars.slice(2)) {
      assert.ok(car.finish > 24 && car.finish < 150, track.name + ' ' + car.id + ' ' + car.progress);
      assert.equal(car.laps.length,3);
      assert.ok(car.laps.every(time => time > 7));
    }
    assert.equal(race.cars[0].laps.length,0);
  }
});

test('digital throttle and steering can finish solo on all tracks, with consistent lap timing', async () => {
  const { tracks, startRace, step, dt } = await engine;
  for (const track of tracks) {
    const race = startRace(track, ['skyline'], []);
    const car = race.cars[0];
    for (let frame=0; frame<90/dt && !car.finish; frame+=6) {
      const goal = track.at(car.progress+10);
      const delta = Math.atan2(goal.y-car.y,goal.x-car.x)-car.angle;
      const input = {gas:car.speed<180 ? 1 : 0, steer:Math.sign(Math.sin(delta))};
      for (let i=0;i<6;i++) step(race,[input]);
    }
    assert.equal(car.laps.length,3,track.name);
    assert.ok(Math.abs(car.laps.reduce((a,b)=>a+b)-car.finish)<.001);
    const finish = car.finish;
    step(race,[{gas:1}]);
    assert.equal(car.finish,finish);
  }
});

test('Rattlesnake Ridge inside hairpin follows the visible road in both directions', async () => {
  const { tracks, startRace, step } = await engine;
  const track = tracks.find(t=>t.theme==='ridge');
  // Drive across the inner apex along a strip entirely on the painted road.
  for (const direction of [1,-1]) {
    const race = startRace(track,['skyline'],[]);
    const car = race.cars[0];
    const angle = -direction*Math.PI/2;
    Object.assign(car,{x:716,y:direction===1?317:234,progress:direction===1?94:123,
      angle,heading:angle,speed:140});
    for (let i=0;i<60;i++) step(race,[{gas:1}]);
    assert.ok(direction===1 ? car.y<240 : car.y>311, 'car should cross the apex');
    assert.ok(direction===1 ? car.progress>=122 : car.progress<=95);
    assert.ok(car.speed>180 && !car.rough);
    assert.equal(car.laps.length,0);
  }
});

test('Rattlesnake Ridge still blocks a cut through the dirt beyond the apex', async () => {
  const { tracks, startRace, step } = await engine;
  const race = startRace(tracks.find(t=>t.theme==='ridge'),['skyline'],[]);
  const car = race.cars[0];
  Object.assign(car,{x:770,y:351,progress:84,angle:-Math.PI/2,heading:-Math.PI/2,speed:140});
  for (let i=0;i<60;i++) step(race,[{gas:1}]);
  assert.ok(car.y>280 && car.progress<110 && car.rough);
});

test('a stopped street car can drive off the shoulder in either direction', async () => {
  const { tracks, startRace, step, offset } = await engine;
  for (const track of tracks) for (const gas of [-1,1]) {
    const race = startRace(track,['skyline'],[]);
    const car = race.cars[0];
    const p = track.at(car.progress);
    const angle = p.angle - gas * Math.PI/2;
    Object.assign(car, offset(p,45), {angle,heading:angle});
    step(race,[]);
    assert.equal(car.rough,true);
    for (let i=0; i<70; i++) step(race,[{gas}]);
    assert.equal(car.rough,false,track.name);
  }
});

test('solo, head to head and mixed grids; reverse and start-line oscillation cannot earn laps', async () => {
  const { tracks, startRace, step, resetCar } = await engine;
  for (const players of [['golf'],['golf','bronco']]) {
    for (const bots of [[],['rx7'],['rx7','wrx']]) {
      const race = startRace(tracks[0], players, bots);
      assert.equal(race.cars.length, players.length + bots.length);
      assert.equal(race.trial, race.cars.length === 1);
    }
  }
  const race = startRace(tracks[0], ['golf'], []);
  const car = race.cars[0];
  for (let i=0; i<120; i++) step(race,[{gas:1}]);
  assert.ok(car.progress > 0);
  for (let i=0; i<360; i++) step(race,[{gas:-1}]);
  assert.equal(car.laps.length,0);
  const before = car.progress;
  resetCar(race,car);
  assert.equal(car.progress, before);
  assert.equal(car.speed,0);
  assert.ok(race.time >= 3.99);
});
