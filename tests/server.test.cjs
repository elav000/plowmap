const assert = require('node:assert/strict');
const { test } = require('node:test');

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
