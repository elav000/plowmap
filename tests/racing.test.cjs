const { test } = require('node:test');
const assert = require('node:assert/strict');
const engine = import('../src/racing.js');

test('both computer drivers can complete three laps of every circuit with traffic', async () => {
  const { tracks, startRace, step, dt } = await engine;
  assert.equal(tracks.length, 7);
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
