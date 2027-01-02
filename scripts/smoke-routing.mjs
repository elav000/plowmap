import assert from 'node:assert/strict';

const from = { lat: 47.6062, lon: -122.3321 };
const to = { lat: 47.6101, lon: -122.2015 };
const app = process.argv[2];
const response = await fetch(app ? new URL('/api/route', app) : 'http://127.0.0.1:8002/route', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(20000),
  body: JSON.stringify(app ? { from, to } : { locations: [from, to], costing: 'auto', units: 'kilometers' })
});
assert.equal(response.status, 200);
const data = await response.json();
if (app) {
  const route = data.routes[0];
  assert.ok(route.geometry.coordinates.length > 2 && route.steps.length && route.distanceMeters > 5000);
  console.log(route.distanceMeters, 'meters;', route.steps.length, 'steps');
} else {
  assert.ok(data.trip.summary.length > 5 && data.trip.legs[0].shape && data.trip.legs[0].maneuvers.length);
  console.log(data.trip.summary.length, 'km;', data.trip.legs[0].maneuvers.length, 'steps');
}
