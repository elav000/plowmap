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
test('NWS fire weather notices use the same validation as wind and flood alerts', async () => {
  const events = ['Red Flag Warning','Fire Weather Watch'];
  const rows = await load(events.map((event,i) => feature(i,{event},polygon)));
  assert.deepEqual(rows.map(row => row.event),events);
});

test('NWS Washington fire zones shade local warnings and failed lookups keep the notice', async () => {
  const fire = 'https://api.weather.gov/zones/fire/WAZ657';
  const features = [feature(1,{event:'Red Flag Warning',affectedZones:[fire]})];
  const rows = await load(features, url => {
    assert.equal(url,fire);
    return Response.json({geometry:polygon});
  });
  assert.deepEqual(rows[0].geometries,[polygon]);
  const missing = await load(features, () => new Response(null,{status:503}));
  assert.equal(missing[0].event,'Red Flag Warning');
  assert.deepEqual(missing[0].geometries,[]);
});

test('actual flood products retain warning polygons and text independently of wind', async () => {
  const events=['Flood Watch','Flood Advisory','Flood Warning','Flash Flood Warning','Flash Flood Watch'];
  const rows=await load(events.map((event,i)=>feature(i,{event},polygon)));
  assert.deepEqual(rows.map(r=>r.event),events);
  assert.ok(rows.every(r=>r.geometries.length===1));
});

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
test('stalled zone retains county text alongside mapped alerts before outer deadline', async () => {
  const { loadNwsAlerts } = await import('../src/nws-alerts.js');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 500);
  try {
    const rows = await loadNwsAlerts(controller.signal, {zoneTimeoutMs: 20, fetcher: (url, {signal}) =>
      url === zone ? new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)))
        : Response.json({features:[feature(1),feature(2,{},polygon)]})});
    assert.deepEqual(rows.map(row => row.geometries.length), [0,1]);
    assert.equal(controller.signal.aborted, false);
  } finally { clearTimeout(timer); }
});

test('unclosed rings never generate a false local outline', async () => {
  const invalid = {type:'Polygon',coordinates:[[[-119,46],[-118,46],[-118,48],[-119,48]]]};
  const rows = await load([feature(1,{},invalid),feature(2)], () => Response.json({geometry:invalid}));
  assert.deepEqual(rows.map(row => row.geometries), [[],[]]);
});

test('expired, cancelled, unrelated and test events are excluded; malformed data fails closed', async () => {
  assert.deepEqual(await load([{ends:iso(-1)}, {expires:iso(0)}, {status:'Test'}, {messageType:'Cancel'}, {event:'Dense Fog Advisory'}].map((p,i) => feature(i,p))), []);
  await assert.rejects(load([feature(1,{ends:null,expires:null})]));
  await assert.rejects(load(null));
  const [row] = await load([feature(1,{ends:iso(1)},polygon)]);
  assert.equal(row.validUntil,now + 1);
});
