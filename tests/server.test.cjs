const assert = require('node:assert/strict');
const { test } = require('node:test');

test('dashboard starts without routing files and never serves the private adapter',async t=>{
  const fs=require('node:fs/promises'), path=require('node:path');
  const dir=await fs.mkdtemp(path.join(require('node:os').tmpdir(),'dashboard-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  await fs.cp(path.resolve(__dirname,'../src'),dir,{recursive:true,filter:file=>!/^routing(\.js)?$/.test(path.basename(file))});
  await fs.writeFile(path.join(dir,'package.json'),'{"type":"module"}');
  for(const source of ['../src/server.js',require('node:url').pathToFileURL(path.join(dir,'server.js')).href]) {
    const {createServer}=await import(source);
    const server=createServer().listen(0,'127.0.0.1');
    t.after(()=>{server.close();server.closeAllConnections();});
    await require('node:events').once(server,'listening');
    const origin='http://127.0.0.1:'+server.address().port;
    assert.equal((await fetch(origin+'/src/routing/server.js')).status,404);
    assert.match(await (await fetch(origin+'/src/runtime-config.js')).text(),/routingEnabled = false/);
    assert.equal((await fetch(origin+'/api/route',{method:'POST'})).status,503);
    const get=await fetch(origin+'/api/route');
    assert.equal(get.status,405);
    assert.equal(get.headers.get('allow'),'POST');
  }
});

test('shared caching coalesces requests, preserves stale data, and retries after cooldown', async () => {
  const { createSharedFeedCache } = await import('../src/server.js');
  let now = 1000;
  let calls = 0;
  let failing = false;
  const feed = { id: 'weather', name: 'Test weather' };
  const cache = createSharedFeedCache([feed], {
    now: () => now, ttl: 100, retryDelay: 10, random: () => 0,
    load: async () => {
      calls++;
      if (failing) throw new Error('test outage');
      return { id: feed.id, fetchedAt: now, data: [] };
    }
  });
  const records = await Promise.all(Array.from({ length: 20 }, () => cache.get(feed.id)));
  assert.equal(calls, 1);
  assert.deepEqual(records[0], records[19]);
  now += 99;
  await cache.get(feed.id);
  assert.equal(calls, 1);
  now += 1;
  failing = true;
  const stale = await cache.get(feed.id);
  assert.equal(stale.record.fetchedAt, 1000);
  assert.match(stale.error, /failed/);
  await cache.get(feed.id);
  assert.equal(calls, 2);
  now += 10;
  failing = false;
  assert.equal((await cache.get(feed.id)).record.fetchedAt, now);
  assert.equal(calls, 3);
  assert.equal(await cache.get('unknown'), null);
});

test('the optional server exposes only explicitly enabled shared feeds', async t => {
  const { createServer } = await import('../src/server.js');
  const server = createServer({
    feedIds: ['weather'],
    load: async feed => ({ id: feed.id, fetchedAt: Date.now(), data: [] })
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = 'http://127.0.0.1:' + server.address().port;
  assert.match(await (await fetch(origin + '/src/runtime-config.js')).text(), /\["weather"\]/);
  assert.equal((await fetch(origin + '/api/reports/weather')).status, 200);
  assert.equal((await fetch(origin + '/api/reports/pseOutages')).status, 404);
  assert.equal((await fetch(origin + '/package.json')).status, 404);
  assert.equal((await fetch(origin + '/')).status, 200);
});

test('retry intervals grow, have a maximum, and honor a provider Retry-After', async () => {
  const { nextRetry, httpError } = await import('../src/retry.js');
  let state = null;
  for (const [index, expected] of [100, 200, 400, 500, 500].entries()) {
    state = nextRetry(state, null, { now: 1000, initialDelay: 100, maxDelay: 500, random: () => 0 });
    assert.equal(state.failureCount, index + 1);
    assert.equal(state.retryAt, 1000 + expected);
  }
  const error = httpError(new Response('', { status: 429, headers: { 'Retry-After': '120' } }));
  assert.ok(error.retryAt >= Date.now() + 119000);
  assert.equal(nextRetry(null, error, { initialDelay: 100, maxDelay: 500 }).retryAt, error.retryAt);
  const jittered = nextRetry(null, null, { now: 1000, initialDelay: 100, random: () => 0.5 });
  assert.ok(Math.abs(jittered.retryAt - 1110) < 1e-8);
});

test('shared cache backs off cold failures and resets the delay after recovery', async () => {
  const { createSharedFeedCache } = await import('../src/server.js');
  let now = 1000;
  let calls = 0;
  let failing = true;
  const cache = createSharedFeedCache([{ id: 'weather', name: 'Test weather' }], {
    now: () => now, retryDelay: 100, maxRetryDelay: 500, random: () => 0,
    load: async feed => {
      calls++;
      if (failing) throw new Error('test outage');
      return { id: feed.id, fetchedAt: now, data: [] };
    }
  });
  assert.equal((await cache.get('weather')).retryAt, 1100);
  now = 1099;
  assert.equal((await cache.get('weather')).record, undefined);
  assert.equal(calls, 1);
  now = 1100;
  assert.equal((await cache.get('weather')).retryAt, 1300);
  now = 1300;
  failing = false;
  assert.equal((await cache.get('weather')).record.fetchedAt, 1300);
  now += 5 * 60000;
  failing = true;
  assert.equal((await cache.get('weather')).retryAt, now + 100);
});

test('Link endpoint shares a short cache and returns the raw feed', async t => {
  const { createServer } = await import('../src/server.js');
  let time = 0, calls = 0;
  const server = createServer({ now: () => time, positionLoader: async () => ({
    data: { entity: [], generation: ++calls }, fetchedAt: time
  }) });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = 'http://127.0.0.1:' + server.address().port + '/api/link-positions.json';
  assert.deepEqual(await (await fetch(url)).json(), { entity: [], generation: 1 });
  time = 14999;
  assert.equal((await (await fetch(url)).json()).generation, 1);
  time++;
  assert.equal((await (await fetch(url)).json()).generation, 2);
  assert.equal((await fetch(url, { method: 'POST' })).status, 405);
});

test('Link markers use the latest recent position per train on lines 1 and 2', async () => {
  const { linkTrains } = await import('../src/trains.js');
  const at = (id, route, timestamp, latitude = 47.6) => ({ vehicle: {
    vehicle: { id }, trip: { route_id: route }, timestamp, position: { latitude, longitude: -122.3 }
  } });
  const trains = linkTrains({ entity: [
    at('a', '100479', '990'), at('a', '100479', '900'), at('b', '2LINE', '980'),
    at('c', 'TLINE', '990'), at('d', '2LINE', '880'), at('e', '2LINE', '990', null),
    at('f', '2LINE', '1200'), at('g', '2LINE', undefined), {}
  ] }, 1000000);
  assert.deepEqual([...trains.values()].map(t => [t.line, t.time]), [[1, 990000], [2, 980000]]);
});

test('Link arrows change at the junction on arrival and stay steady through bends', async () => {
  const { trainDirection } = await import('../src/trains.js');
  const arrow = (direction, stop, stopped = false, line = 2) =>
    trainDirection({ line, direction, stop, stopped }).arrow;
  assert.equal(arrow(0, '623'), '↓');
  assert.equal(arrow(0, '623', true), '→');
  assert.equal(arrow(1, '621'), '←');
  assert.equal(arrow(1, '621', true), '↑');
  assert.equal(arrow(0, 'E09-T2', true), '→');
  assert.equal(arrow(1, 'E11-T1'), '←');
  assert.equal(arrow(0, '623', true, 1), '↓');
  assert.equal(arrow(1, '99240', false, 1), '↑');
  assert.equal(arrow(0, 'E31-T1', true), undefined);
  assert.equal(arrow(1, 'unknown'), undefined);
});

test('After Hours entry and snapshot are served by the real Plowmap server', async t => {
  const { createServer } = await import('../src/server.js');
  const server = createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.close(); server.closeAllConnections(); });
  const origin = `http://127.0.0.1:${server.address().port}`;
  const base = '/vendor/after-hours/game/';
  const expected = {
    '/after-hours.html': 'text/html',
    [base + 'index.html']: 'text/html',
    [base + 'snowplow.png']: 'image/png',
    ...Object.fromEntries(['after-hours', 'race-art', 'racing', 'vehicles'].map(name => [base + `src/${name}.js`, 'text/javascript']))
  };
  for (const [path, type] of Object.entries(expected)) {
    const response = await fetch(origin + path);
    assert.equal(response.status, 200, path);
    assert.equal(response.headers.get('content-type'), type, path);
    await response.arrayBuffer();
  }
  assert.equal((await fetch(origin + base + 'README.md')).status, 404);
});
