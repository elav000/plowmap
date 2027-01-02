class RouteError extends Error {
  constructor(status, code) { super(code); this.status = status; }
}

function check(valid) {
  if (!valid) throw new RouteError(502, 'unavailable');
}

// Valhalla polyline6 deltas are lat first; GeoJSON is longitude first.
function decode(shape) {
  check(typeof shape === 'string');
  let i = 0, lat = 0, lon = 0;
  function delta() {
    let value = 0;
    for (let shift = 0; shift <= 25; shift += 5) {
      const byte = shape.charCodeAt(i++) - 63;
      check(byte >= 0 && byte <= 63);
      value |= (byte & 31) << shift;
      if (byte < 32) return (value >>> 1) ^ -(value & 1);
    }
    check(false);
  }
  const points = [];
  while (i < shape.length) {
    lat += delta(); lon += delta();
    check(Math.abs(lat) <= 90e6 && Math.abs(lon) <= 180e6 && points.length < 100000);
    points.push([lon / 1e6, lat / 1e6]);
  }
  check(points.length >= 2);
  return points;
}

function normalize(trip, id) {
  check(trip?.units === 'kilometers' && trip.legs?.length === 1);
  const { length, time } = trip.summary;
  check(Number.isFinite(length) && Number.isFinite(length * 1000) && length >= 0 && Number.isFinite(time) && time >= 0);
  const { shape, maneuvers } = trip.legs[0];
  const coordinates = decode(shape);
  check(Array.isArray(maneuvers) && maneuvers.length > 0 && maneuvers.length <= 5000);
  let cursor = 0;
  const steps = maneuvers.map(({ instruction, begin_shape_index: begin, end_shape_index: end }) => {
    check(typeof instruction === 'string' && instruction.trim() && Number.isInteger(begin) && Number.isInteger(end)
      && begin === cursor && begin <= end && end < coordinates.length);
    cursor = end;
    return { instruction, begin, end };
  });
  check(cursor === coordinates.length - 1);
  return { id, geometry: { type: 'LineString', coordinates }, snapped: [coordinates[0], coordinates.at(-1)],
    distanceMeters: Math.round(length * 1000), durationSeconds: time, steps };
}

export function createRouter(baseURL, fetchImpl = fetch) {
  const url = new URL('/route', baseURL);
  return async ({ from, to }, signal) => {
    const response = await fetchImpl(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, redirect: 'error', signal,
      body: JSON.stringify({ locations: [from, to], costing: 'auto', units: 'kilometers', shape_format: 'polyline6', alternates: 2 })
    });
    const chunks = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.length;
      check(size <= 4 * 1024 * 1024);
      chunks.push(chunk);
    }
    const data = JSON.parse(Buffer.concat(chunks).toString());
    if ([171, 442, 443].includes(data.error_code)) throw new RouteError(422, 'no_route');
    check(response.ok);
    const alternatives = data.alternates ?? [];
    check(Array.isArray(alternatives) && alternatives.length <= 2);
    return { routes: [data.trip, ...alternatives.map(item => item.trip)].map(normalize) };
  };
}

function point(value) {
  const { lat, lon } = value ?? {};
  if (!(Number.isFinite(lat) && lat >= 47.05 && lat <= 47.83 && Number.isFinite(lon) && lon >= -122.55 && lon <= -121.05)) {
    throw new RouteError(400, 'bad_input');
  }
  return { lat, lon };
}

async function readPoints(request) {
  if (!/^application\/json(?:;|$)/i.test(request.headers['content-type'] || '')) throw new RouteError(400, 'bad_input');
  const chunks = [];
  let size = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > 2048) throw new RouteError(413, 'too_large');
    chunks.push(chunk);
  }
  let input;
  try { input = JSON.parse(Buffer.concat(chunks).toString()); }
  catch { throw new RouteError(400, 'bad_input'); }
  return { from: point(input?.from), to: point(input?.to) };
}

export function routeHandler(router) {
  let active = 0;
  return async (request, response) => {
    const send = (status, data) => response.writeHead(status, {
      'Content-Type': 'application/json', 'Cache-Control': 'no-store'
    }).end(JSON.stringify(data));
    if (request.method !== 'POST') return response.writeHead(405, { Allow: 'POST' }).end();
    if (!router) return send(503, { error: 'disabled' });
    const controller = new AbortController();
    response.once('close', () => controller.abort());
    try {
      const points = await readPoints(request);
      if (active >= 4) return send(429, { error: 'busy' });
      active++;
      try {
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]);
        send(200, await router(points, signal));
      } finally { active--; }
    } catch (error) {
      if (response.destroyed) return;
      if (error instanceof RouteError) return send(error.status, { error: error.message });
      if (error.name === 'TimeoutError') return send(504, { error: 'timeout' });
      send(502, { error: 'unavailable' });
    }
  };
}
