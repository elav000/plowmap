const assert = require('node:assert/strict');
const { test } = require('node:test');

test('shared caching coalesces requests, preserves stale data, and retries after cooldown', async () => {
  const { createSharedFeedCache } = await import('../server.js');
  let now = 1000;
  let calls = 0;
  let failing = false;
  const feed = { id: 'weather', name: 'Test weather' };
  const cache = createSharedFeedCache([feed], {
    now: () => now, ttl: 100, retryDelay: 10,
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
  const { createServer } = await import('../server.js');
  const server = createServer({
    feedIds: ['weather'],
    load: async feed => ({ id: feed.id, fetchedAt: Date.now(), data: [] })
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = 'http://127.0.0.1:' + server.address().port;
  assert.match(await (await fetch(origin + '/runtime-config.js')).text(), /\["weather"\]/);
  assert.equal((await fetch(origin + '/api/reports/weather')).status, 200);
  assert.equal((await fetch(origin + '/api/reports/pseOutages')).status, 404);
  assert.equal((await fetch(origin + '/package.json')).status, 404);
  assert.equal((await fetch(origin + '/')).status, 200);
});
