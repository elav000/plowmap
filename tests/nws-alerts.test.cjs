const test = require('node:test');
const assert = require('node:assert/strict');
const now = Date.now();
const iso = ms => new Date(now + ms).toISOString();
const zone = 'https://api.weather.gov/zones/forecast/WAZ314';
const polygon = { type: 'Polygon', coordinates: [[[-122,47.3],[-122,47.5],[-122.2,47.5],[-122,47.3]]] };
function feature(id, overrides = {}, geometry = null) {
  return { id: 'https://api.weather.gov/alerts/urn:oid:' + id, geometry, properties: {
    status: 'Actual', messageType: 'Update', event: 'Wind Advisory', areaDesc: 'Eastside',
    affectedZones: [zone], ends: iso(60000), expires: iso(30000), ...overrides
  }};
}
async function load(features, lookup) {
  const { loadNwsAlerts } = await import('../src/nws-alerts.js');
  return loadNwsAlerts(undefined, { now: () => now, fetcher: async url => {
    if (url === 'https://api.weather.gov/alerts/active?zone=WAC033') return Response.json({ features });
    return lookup(url);
  }});
}
test('one record per local alert; fetch shared zones once and omit distant polygons', async () => {
  const calls = [];
  const other = zone.replace('314','321');
  const distant = { ...polygon, coordinates: [[[-118,46],[-118,45],[-117,45],[-118,46]]] };
  const rows = await load([feature(1), feature(1), feature(2, { event: 'High Wind Warning', affectedZones: [zone,other] }),
    feature(3, { event:'High Wind Watch' }, polygon), feature(4, {}, distant)], url => {
    calls.push(url); return Response.json({geometry: url === zone ? polygon : distant});
  });
  assert.deepEqual(calls.sort(), [zone,other]);
  assert.equal(rows.length, 3);
  for (const row of rows) {
    assert.equal(row.validUntil, now + 30000);
    assert.deepEqual(row.geometries, [polygon]);
  }
  const { feeds, fetchFeedRecord, validateFeedData } = await import('../src/feeds.js');
  const feed = feeds.find(f => f.id === 'nwsAlerts');
  assert.equal(feed.name, 'National Weather Service');
  assert.deepEqual((await fetchFeedRecord({...feed, load: () => rows})).data, rows);
  assert.throws(() => validateFeedData(feed.id, [{...rows[0], validUntil: null}]));
});
test('failed or untrusted zones preserve county-scoped text without a partial outline', async () => {
  const calls = [];
  const rows = await load([feature(1, { affectedZones: [zone,'https://example.com/bad'] }), feature(2)], url => {
    calls.push(url); return new Response('', { status: 503 });
  });
  assert.deepEqual(calls,[zone]);
  assert.deepEqual(rows.map(row => row.geometries), [[],[]]);
});
test('expired, cancelled, non-wind and test events are excluded; malformed data fails closed', async () => {
  assert.deepEqual(await load([{ends:iso(-1)}, {expires:iso(0)}, {status:'Test'}, {messageType:'Cancel'}, {event:'Flood Watch'}].map((p,i) => feature(i,p))), []);
  await assert.rejects(load([feature(1,{ends:null,expires:null})]));
  await assert.rejects(load(null));
  const [row] = await load([feature(1,{ends:iso(1)},polygon)]);
  assert.equal(row.validUntil,now + 1);
});
