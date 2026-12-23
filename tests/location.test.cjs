const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { createServer } = require('node:http');
const path = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright-core');

const root = path.resolve(__dirname, '..');
const staticFiles = new Map([
  ['index.html', 'text/html'],
  ['app.js', 'text/javascript'],
  ['cache.js', 'text/javascript'],
  ['cities.js', 'text/javascript'],
  ['forecast.js', 'text/javascript'],
  ['outages.js', 'text/javascript'],
  ...['feeds', 'reports', 'runtime-config', 'map-layers', 'location', 'ui'].map(name => [name + '.js', 'text/javascript']),
  ['snowplow.png', 'image/png']
]);

async function startTestServer({ pages = false } = {}) {
  const server = createServer(async (request, response) => {
    const pathname = new URL(request.url, 'http://localhost').pathname;
    const filename = (pages ? pathname.replace(/^\/plowmap\//, '') : pathname.slice(1)) || 'index.html';
    if (!staticFiles.has(filename)) {
      response.writeHead(404).end();
      return;
    }
    try {
      const source = pages && filename === 'runtime-config.js' ? 'pages-config.js' : filename;
      const body = await readFile(path.join(root, source));
      response.writeHead(200, { 'Content-Type': staticFiles.get(filename) }).end(body);
    } catch {
      response.writeHead(500).end();
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return { server, origin: `http://127.0.0.1:${server.address().port}` };
}

function forecastFixture() {
  const now = Math.floor(Date.now() / 1000);
  const nextHour = Math.floor(now / 3600) * 3600 + 3600;
  const day = Math.floor((now - 28800) / 86400) * 86400 + 28800;
  const values = (length, value) => Array(length).fill(value);
  return {
    utc_offset_seconds: -28800,
    current: { temperature_2m: 35, weather_code: 3 },
    hourly: {
      time: Array.from({ length: 24 }, (_, i) => nextHour + i * 3600),
      precipitation_probability: values(24, 10),
      precipitation: values(24, 0),
      snowfall: values(24, 0)
    },
    daily: {
      time: Array.from({ length: 10 }, (_, i) => day + i * 86400),
      precipitation_probability_max: values(10, 10),
      precipitation_sum: values(10, 0),
      snowfall_sum: values(10, 0),
      temperature_2m_max: values(10, 40),
      temperature_2m_min: values(10, 30)
    }
  };
}

async function mockPublicServices(context, origin, forecastRequests) {
  const json = (route, data) => route.fulfill({
    contentType: 'application/json',
    headers: { 'access-control-allow-origin': '*' },
    body: JSON.stringify(data)
  });
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return route.continue();
    if (url.hostname === 'unpkg.com' && url.pathname.endsWith('/leaflet.js')) {
      return route.fulfill({ path: require.resolve('leaflet/dist/leaflet.js'), contentType: 'text/javascript' });
    }
    if (url.hostname === 'unpkg.com' && url.pathname.endsWith('/leaflet.css')) {
      return route.fulfill({ path: require.resolve('leaflet/dist/leaflet.css'), contentType: 'text/css' });
    }
    if (url.pathname.endsWith('/query')) return json(route, { type: 'FeatureCollection', features: [] });
    if (url.hostname === 'raw.githubusercontent.com') {
      return json(route, { LastUpdated: new Date().toISOString(), PseMap: [] });
    }
    if (url.hostname === 'outagemap-data.cloud.coop') {
      if (url.pathname.endsWith('/config.json')) {
        return json(route, { mapSettings: { boundaryExtent: [-13600000, 5900000, -13500000, 6100000] } });
      }
      if (url.pathname.endsWith('/summary.json')) return json(route, { outages: [], lastUpdate: Date.now() });
      return json(route, { outageBoundaries: [] });
    }
    if (url.hostname === 'api.open-meteo.com' && url.pathname === '/v1/forecast') {
      forecastRequests.push([url.searchParams.get('latitude'), url.searchParams.get('longitude')]);
      return json(route, forecastFixture());
    }
    // Map tiles are irrelevant to the location policy and require no live network requests.
    return route.abort();
  });
}

test('the map and weather share the selected startup location', { timeout: 60000 }, async t => {
  const { server, origin } = await startTestServer();
  t.after(() => new Promise(resolve => server.close(resolve)));
  const browser = await chromium.launch({ executablePath: process.env.PLOWMAP_BROWSER || undefined, headless: true });
  t.after(() => browser.close());
  const context = await browser.newContext({
    viewport: { width: 1440, height: 950 },
    geolocation: { latitude: 47.52, longitude: -122.21 },
    permissions: ['geolocation']
  });
  const forecastRequests = [];
  await mockPublicServices(context, origin, forecastRequests);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));

  async function verifyForecast(label) {
    await page.waitForFunction(expected => {
      return document.querySelector('#forecast-location').textContent === expected &&
        document.querySelector('#forecast-status').textContent.startsWith('Fetched');
    }, label);
    const center = await page.evaluate(async () => {
      const { map } = await import(document.querySelector('script[type=module]').src);
      const point = map.wrapLatLng(map.getCenter());
      return [point.lat.toFixed(2), point.lng.toFixed(2)];
    });
    assert.deepEqual(forecastRequests.at(-1), center);
  }

  await page.goto(origin, { waitUntil: 'domcontentloaded' });
  await verifyForecast('King County map center');
  assert.equal(await page.locator('#startup-mode').inputValue(), 'last');
  assert.deepEqual(forecastRequests.at(-1), ['47.44', '-121.80']);

  await page.locator('#city-input').fill('Bellevue');
  await page.locator('#city-go').click();
  await verifyForecast('Bellevue');
  await page.locator('#save-view').click();
  await verifyForecast('Saved view');

  // A retained saved view must not override an explicit county overview.
  await page.locator('#startup-mode').selectOption('county');
  await verifyForecast('King County map center');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await verifyForecast('King County map center');
  assert.equal(await page.locator('#startup-mode').inputValue(), 'county');

  await page.locator('#restore-view').click();
  await verifyForecast('Saved view');
  await page.locator('#startup-mode').selectOption('last');
  await verifyForecast('Last map view');
  await page.evaluate(async () => {
    const { map } = await import(document.querySelector('script[type=module]').src);
    map.setView([47.61, -122.33], 14, { animate: false });
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await verifyForecast('Last map view');
  assert.deepEqual(forecastRequests.at(-1), ['47.61', '-122.33']);

  await page.locator('#startup-mode').selectOption('location');
  await verifyForecast('Your location');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await verifyForecast('Your location');
  assert.deepEqual(forecastRequests.at(-1), ['47.52', '-122.21']);

  // The weather panel can deliberately request a different location.
  await page.locator('#startup-mode').selectOption('county');
  await verifyForecast('King County map center');
  const mapCenter = await page.evaluate(async () => (await import(document.querySelector('script[type=module]').src)).map.getCenter());
  await page.locator('#forecast-locate').click();
  await page.waitForFunction(() => document.querySelector('#forecast-location').textContent === 'Your location' &&
    document.querySelector('#forecast-status').textContent.startsWith('Fetched'));
  assert.deepEqual(forecastRequests.at(-1), ['47.52', '-122.21']);
  assert.deepEqual(await page.evaluate(async () => (await import(document.querySelector('script[type=module]').src)).map.getCenter()), mapCenter);
  assert.deepEqual(errors, []);
});

test('a failed feed retains its previous report while other feeds update, and tabs reuse fresh data', { timeout: 60000 }, async t => {
  const { server, origin } = await startTestServer();
  t.after(() => new Promise(resolve => server.close(resolve)));
  const browser = await chromium.launch({ executablePath: process.env.PLOWMAP_BROWSER || undefined, headless: true });
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 1440, height: 950 } });
  await mockPublicServices(context, origin, []);
  const camera = (properties) => ({
    type: 'Feature', properties, geometry: { type: 'Point', coordinates: [-122.1, 47.6] }
  });
  let phase = 'initial';
  let countyRequests = 0;
  let releaseCounty;
  const blocked = new Promise(resolve => { releaseCounty = resolve; });
  t.after(releaseCounty);
  const json = (route, features) => route.fulfill({
    contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
    body: JSON.stringify({ type: 'FeatureCollection', features })
  });
  await context.route('**/KingCo_Road_Alerts/MapServer/3/query?*', async route => {
    countyRequests++;
    if (phase === 'failure') {
      await blocked;
      return json(route, [camera(null)]);
    }
    return json(route, [camera({ Location: 'County camera', ImageURL: 'https://example.com/county.jpg' })]);
  });
  await context.route('**/Traffic/Cameras/MapServer/0/query?*', route => json(route, [
    camera({ Description: 'Redmond camera', ImagePath: 'https://example.com/redmond.jpg' }),
    ...(phase === 'failure' ? [camera({ Description: 'New city camera', ImagePath: 'https://example.com/new.jpg' })] : [])
  ]));
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(origin, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelector('#last-check').textContent.startsWith('Checked'));
  assert.equal(await page.locator('#camera-count').textContent(), '(2)');
  assert.equal(countyRequests, 1);

  const second = await context.newPage();
  await second.goto(origin, { waitUntil: 'domcontentloaded' });
  await second.waitForFunction(() => document.querySelector('#last-check').textContent.startsWith('Checked'));
  assert.equal(await second.locator('#camera-count').textContent(), '(2)');
  assert.equal(countyRequests, 1);
  await second.close();

  phase = 'failure';
  await page.locator('#refresh').click();
  await page.waitForFunction(() => document.querySelector('#camera-count').textContent === '(3)');
  assert.match(await page.locator('#last-check').textContent(), /Refreshing/);
  releaseCounty();
  await page.waitForFunction(() => document.querySelector('#last-check').textContent.startsWith('Partial update'));
  assert.match(await page.locator('#feed-issues').textContent(), /County cameras \(previous report from/);
  assert.equal(await page.locator('#camera-count').textContent(), '(3)');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelector('#last-check').textContent.startsWith('Partial update'));
  assert.equal(await page.locator('#camera-count').textContent(), '(3)');
  assert.match(await page.locator('#feed-issues').textContent(), /County cameras/);
  assert.deepEqual(errors, []);
});

test('the Pages configuration works at a repository subpath with public-use restrictions', { timeout: 60000 }, async t => {
  const { server, origin } = await startTestServer({ pages: true });
  t.after(() => new Promise(resolve => server.close(resolve)));
  const browser = await chromium.launch({ executablePath: process.env.PLOWMAP_BROWSER || undefined, headless: true });
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 1440, height: 950 } });
  await mockPublicServices(context, origin, []);
  const page = await context.newPage();
  const errors = [];
  const restrictedRequests = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => {
    const url = request.url();
    if (/outagemap-data\.cloud\.coop|richardsondev\/pse-outages|KingCo_Aerial_2025/.test(url)) {
      restrictedRequests.push(url);
    }
  });
  await page.addInitScript(() => {
    localStorage.setItem('eastside-winter-roads-basemap-v1', 'aerial');
    localStorage.setItem('eastside-winter-roads-layer-visibility-v1', JSON.stringify({ pseOutages: true, tannerOutages: true }));
  });
  await page.goto(origin + '/plowmap/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelector('#last-check').textContent.startsWith('Checked'));
  assert.equal(await page.locator('#basemap-current').textContent(), 'Street');
  assert.equal(await page.locator('[data-basemap="aerial"]').evaluate(button => button.hidden), true);
  assert.equal(await page.locator('[data-basemap="hybrid"]').evaluate(button => button.hidden), true);
  assert.equal(await page.locator('#show-pseOutages').isDisabled(), true);
  assert.equal(await page.locator('#show-tannerOutages').isDisabled(), true);
  assert.equal(await page.locator('#outages-summary').textContent(), 'Official maps');
  await page.locator('#legend-panel').evaluate(panel => { panel.open = true; });
  await page.locator('#legend-all').click();
  await page.locator('#legend-all').click();
  assert.equal(await page.locator('#show-pseOutages').isChecked(), false);
  assert.equal(await page.locator('#show-tannerOutages').isChecked(), false);
  assert.deepEqual(restrictedRequests, []);
  assert.deepEqual(errors, []);
});
