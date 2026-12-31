const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { createServer } = require('node:http');
const path = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright-core');

const root = path.resolve(__dirname, '..');
const staticFiles = new Map([
  ['index.html', 'text/html'], ['after-hours.html','text/html'],
  ['vendor/leaflet/leaflet.js', 'text/javascript'],
  ['vendor/leaflet/leaflet.css', 'text/css'],
  ...['layers-2x', 'layers', 'marker-icon-2x', 'marker-icon', 'marker-shadow'].map(name => ['vendor/leaflet/images/' + name + '.png', 'image/png']),
  ['src/styles.css', 'text/css'],
  ...['app', 'plow', 'vehicles', 'after-hours', 'racing', 'race-art', 'rail', 'trains', 'link-stops', 'cache', 'cities', 'forecast', 'outages', 'nws-alerts', 'wind', 'water', 'fire', 'feeds', 'reports', 'runtime-config',
    'map-layers', 'location', 'retry', 'ui', 'low-data', 'providers'].map(name => ['src/' + name + '.js', 'text/javascript']),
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
      const source = pages && filename === 'src/runtime-config.js' ? 'src/pages-config.js' : filename;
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
    current: { temperature_2m: 35, weather_code: 3, wind_speed_10m: 12, wind_direction_10m: 270, wind_gusts_10m: 28 },
    hourly: {
      time: Array.from({ length: 24 }, (_, i) => nextHour + i * 3600),
      wind_speed_10m: values(24, 14), wind_direction_10m: values(24, 90), wind_gusts_10m: values(24, 32),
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
    if (url.pathname.includes('Sound_Transit_Link_Light_')) {
      const station = url.pathname.includes('Station_Point');
      const properties = station ? { NAME: 'Westlake Station', LINK_TYPE: 1 } : { DESCRIPTION: 'Central Link' };
      const geometry = station ? { type: 'Point', coordinates: [-122.337, 47.611] }
        : { type: 'LineString', coordinates: [[-122.337, 47.611], [-122.335, 47.608]] };
      return json(route, { type: 'FeatureCollection', features: [{ type: 'Feature', properties, geometry }] });
    }
    if (url.pathname.endsWith('/query')) return json(route, { type: 'FeatureCollection', features: [] });
    if (url.hostname === 'api.weather.gov') return json(route, { features: [] });
    if (url.hostname === 's3.amazonaws.com') return json(route, { header: { timestamp: Date.now() / 1000 }, entity: [] });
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

async function tool(page, name) {
  const trigger = page.locator('[data-tool="' + name + '"]');
  if (await trigger.getAttribute('aria-expanded', {timeout:2000}) !== 'true') await trigger.click();
}

test('PurpleAir opens the current map center and zoom after the view changes', async t => {
  const {server, origin} = await startTestServer();
  t.after(() => { server.close(); server.closeAllConnections(); });
  const browser = await chromium.launch({executablePath:process.env.PLOWMAP_BROWSER || undefined});
  t.after(() => browser.close());
  const context = await browser.newContext();
  await mockPublicServices(context, origin, []);
  await context.route('https://map.purpleair.com/**', route => route.fulfill({body: 'PurpleAir map'}));
  const page = await context.newPage();
  await page.goto(origin);
  await tool(page, 'reports');
  await page.locator('#fire-panel summary').click();
  const link = page.getByRole('link', {name: /View this area on PurpleAir/});
  assert.equal(await link.count(), 1, 'The air quality panel should offer a PurpleAir link');
  const setView = (lat, lng, zoom) => page.evaluate(async ([lat, lng, zoom]) => {
    const {map} = await import('/src/app.js');
    map.setView([lat, lng], zoom, {animate: false});
  }, [lat, lng, zoom]);
  await setView(47.6062, -122.3321, 11);
  assert.equal(new URL(await link.getAttribute('href')).hash, '#11/47.6062/-122.3321');
  await setView(47.6588, -117.426, 9);
  const popup = page.waitForEvent('popup');
  await link.click();
  const purpleAir = await popup;
  await purpleAir.waitForLoadState('domcontentloaded');
  assert.equal(purpleAir.url(), 'https://map.purpleair.com/1/mAQI/a10/p604800/cC0#9/47.6588/-117.4260');
});

test('Map First has one square beveled tool rail, a read-only key and reachable zoom', async t => {
  const {server, origin} = await startTestServer();
  t.after(() => { server.close(); server.closeAllConnections(); });
  const browser = await chromium.launch({executablePath:process.env.PLOWMAP_BROWSER || undefined});
  t.after(() => browser.close());
  const context = await browser.newContext({viewport:{width:1200,height:580}});
  await mockPublicServices(context, origin, []);
  const page = await context.newPage();
  await page.goto(origin);
  assert.equal(await page.title(), 'Cascade Watch — King County, Washington');
  assert.equal(await page.locator('header h1').innerText(), 'Cascade Watch');
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.waitForFunction(() => !document.querySelector('#refresh').disabled, null, {timeout:4000});
  assert.deepEqual(errors, []);
  assert.deepEqual(await page.locator('#tools button').allTextContents(), ['Reports','Layers','Legend','Weather','Settings']);
  assert.ok(await page.isHidden('#dock'));
  const width = async () => (await page.locator('#map').boundingBox()).width;
  const full = await width();
  assert.ok(full > 1180);
  for (const size of [[1200,580],[320,568],[667,375]]) {
    await page.setViewportSize({width:size[0],height:size[1]});
    for (const name of ['reports','layers','legend','weather','settings']) {
      await tool(page,name);
      assert.equal(await page.locator('[data-tool][aria-expanded=true]').count(),1);
      assert.ok(await page.locator('#tools button').evaluateAll(nodes=>nodes.every(b=>{
        const box=b.getBoundingClientRect(), style=getComputedStyle(b);
        return box.width>=44 && box.height>=44 && style.borderRadius==='0px' &&
          document.elementFromPoint(box.x+22,box.y+22)?.closest('button')===b;
      })));
      if (size[0]===1200) assert.ok(await width() < full-300);
      await page.locator('.leaflet-control-zoom-in').click({trial:true,timeout:1500});
      if (name==='layers') {
        const layout = await page.locator('.legend-group:not([hidden])').evaluateAll(groups => groups.map(group => {
          const bounds = selector => group.querySelector(selector).getBoundingClientRect();
          const count = bounds('.group-count'), action = bounds('[data-toggle-group]');
          return {
            aligned: count.right <= action.left && Math.abs(count.top + count.height/2 - action.top - action.height/2) < 2,
            edges: [...group.querySelectorAll('[data-layer]')].map(b=>b.getBoundingClientRect().right)
          };
        }));
        assert.ok(layout.every(group => group.aligned), JSON.stringify(layout));
        const edges = layout.flatMap(group => group.edges);
        assert.ok(Math.max(...edges)-Math.min(...edges)<1, JSON.stringify(edges));
      }
      if (name==='legend') {
        assert.equal(await page.locator('#map-key :is(button,input,select)').count(),0);
        assert.match(await page.innerText('#map-key'), /Closed/);
      }
    }
    await page.keyboard.press('Escape');
    assert.ok(await page.isHidden('#dock'));
    assert.equal(await page.evaluate(()=>document.activeElement.dataset.tool),'settings');
  }
  await tool(page,'settings');
  await page.selectOption('#theme','dark');
  await page.reload();
  assert.equal(await page.getAttribute('html','data-theme'),'dark');
  await page.goto(origin+'/?scoutTheme=light');
  assert.equal(await page.getAttribute('html','data-theme'),'light');
});

test('Settings edits colors without toggling it', async t => {
  const {server, origin} = await startTestServer();
  t.after(() => { server.close(); server.closeAllConnections(); });
  const browser = await chromium.launch({executablePath:process.env.PLOWMAP_BROWSER || undefined});
  t.after(() => browser.close());
  const context = await browser.newContext();
  await mockPublicServices(context, origin, []);
  const page = await context.newPage();
  await page.goto(origin);
  assert.equal(await page.locator('#settings input[type=color]').count(), 5);
  assert.equal(await page.locator('.color-toggle').count(), 0);
  await page.evaluate(() => {
    // Observe real pointer targets without opening a native modal in the test.
    document.addEventListener('click', event => {
      if (event.target.type !== 'color') return;
      event.preventDefault();
      window.clickedColor = event.target.id;
    });
  });
  for (const [id, input] of [['pseOutages','pse-outage-color'],['tannerOutages','tanner-outage-color'],['rail','rail-color']]) {
    const layer = page.locator(`[data-layer=${id}]`);
    const picker = page.locator('#' + input);
    await tool(page,'settings');
    await picker.click();
    assert.equal(await page.evaluate(() => window.clickedColor), input);
    assert.equal(await layer.getAttribute('aria-pressed'), 'true');
    await tool(page,'layers');
    await layer.click();
    assert.equal(await layer.getAttribute('aria-pressed'), 'false');
    await tool(page,'settings');
    await picker.click();
    assert.equal(await layer.getAttribute('aria-pressed'), 'false');
    await tool(page,'layers');
    await layer.click();
  }
  await tool(page,'settings');
  assert.ok(await page.isVisible('#settings #train-1-color'));
  assert.ok(await page.isVisible('#settings #train-2-color'));
  assert.equal(await page.isVisible('#reset-outage-colors'), false);
  await page.locator('#pse-outage-color').evaluate(input => { input.value = '#114477'; input.dispatchEvent(new Event('input')); });
  await page.click('#reset-outage-colors');
  assert.equal(await page.inputValue('#pse-outage-color'), '#783ac7');
  await page.locator('#rail-color').evaluate(input => { input.value = '#775544'; input.dispatchEvent(new Event('input')); });
  assert.equal(await page.evaluate(async () => {
    const {map} = await import('/src/app.js');
    let color;
    map.eachLayer(layer => { if (layer instanceof L.Path && layer.options.pane === 'rail') color = layer.options.color; });
    return color;
  }), '#775544');
  assert.equal(await page.locator('#legend-rail .group-count').innerText(), '1 of 1 on');
  await tool(page,'layers');
  await page.click('#legend-rail summary');
  assert.equal(await page.isVisible('#train-1-color'), false);
  await page.reload();
  assert.equal(await page.locator('#legend-rail').evaluate(el => el.open), false);
  await tool(page,'layers');
  await page.click('#legend-rail summary');
  assert.equal(await page.getAttribute('[data-layer=rail]', 'aria-pressed'), 'true');
  await page.setViewportSize({width:390,height:844});

  assert.equal(await page.inputValue('#rail-color'), '#775544');
  await page.locator('[data-layer=tannerOutages]').press('Enter');
  assert.equal(await page.getAttribute('[data-layer=tannerOutages]', 'aria-pressed'), 'false');
  await tool(page,'settings');
  assert.ok(await page.isVisible('#tanner-outage-color'));
});

test('legend sections remember layout separately from layer selections and restore mixed choices', async t => {
  const {server, origin} = await startTestServer();
  t.after(() => { server.close(); server.closeAllConnections(); });
  const browser = await chromium.launch({executablePath:process.env.PLOWMAP_BROWSER || undefined});
  t.after(() => browser.close());
  const context = await browser.newContext();
  await mockPublicServices(context, origin, []);
  const page = await context.newPage();
  await page.goto(origin);
  await tool(page,'layers');
  const section = key => page.locator('#legend-' + key);
  const group = key => page.locator('[data-toggle-group="' + key + '"]');
  const isOpen = key => section(key).evaluate(el => el.open);
  const toggle = key => section(key).locator('summary').click();
  const pressed = key => page.locator('[data-layer="' + key + '"]').getAttribute('aria-pressed');
  assert.deepEqual(await page.locator('.legend-group details[open] summary .group-name').allTextContents(),
    ['Road alerts & cameras','Wind & weather','Wildfires & air quality','Link light rail','Power outages','Flooding & water','Winter activity']);

  const localLayout = () => section('local').evaluate(el => ({
    height: el.offsetHeight,
    actionWidth: el.querySelector('[data-toggle-group]').offsetWidth,
    rows: new Set([...el.querySelectorAll('[data-layer]')].map(button => button.offsetTop)).size
  }));
  const enabledLayout = await localLayout();
  await group('local').click();
  assert.deepEqual(await localLayout(), enabledLayout);
  assert.equal(enabledLayout.rows, 3);
  assert.equal(await pressed('weatherAlerts'),'false');
  assert.equal(await pressed('cameras'),'true');
  await group('local').click();
  await page.click('[data-layer=spreaders]');
  await page.click('[data-layer=ageOlder]');
  await toggle('winter');
  assert.equal(await pressed('plows'), 'true');
  assert.equal(await section('winter').locator('.group-count').innerText(), '4 of 6 on');
  assert.equal(await group('winter').isVisible(),false);
  assert.equal(await page.isVisible('#legend-all'),true);
  await toggle('winter');
  await group('winter').click();
  assert.equal(await isOpen('winter'),true);
  await toggle('winter');
  assert.equal((await page.getAttribute('[data-layer=plows]','aria-pressed')==='true'),false);
  assert.equal(await pressed('ageHour'),'false');
  assert.equal(await pressed('cameras'),'true');
  await page.reload();
  await tool(page,'layers');
  assert.equal(await isOpen('winter'),false);
  assert.equal(await group('winter').isVisible(),false);
  await toggle('winter');
  assert.equal(await group('winter').innerText(),'Show');
  await group('winter').click();
  assert.equal(await pressed('spreaders'),'false');
  assert.equal(await pressed('ageOlder'),'false');
  assert.equal(await pressed('ageHour'),'true');
  assert.equal((await page.getAttribute('[data-layer=plows]','aria-pressed')==='true'),true);
  await group('winter').click();

  await page.click('[data-layer=plows]');
  assert.equal(await pressed('ageHour'),'true');
  assert.equal(await pressed('ageRecent'),'true');
  assert.equal(await pressed('ageOlder'),'false');
  assert.equal(await pressed('spreaders'),'false');
  await group('winter').click();
  await page.click('[data-layer=units]');
  await page.click('[data-layer=spreaders]');
  assert.equal(await pressed('ageRecent'),'true');
  assert.equal(await pressed('ageOlder'),'false');
  await toggle('winter');
  await group('alerts').click();
  assert.equal(await pressed('weatherAlerts'),'true');
  assert.equal(await pressed('closed'),'false');
  assert.equal(await pressed('cameras'),'false');
  await group('local').click();
  await page.click('#legend-all');
  assert.equal(await isOpen('winter'),false);
  await group('local').click();
  assert.equal(await pressed('weatherAlerts'),'true');
  assert.equal(await pressed('cameras'),'false');
  assert.equal(await pressed('wind'),'false');
  assert.equal(await pressed('weather'),'false');
  await page.setViewportSize({width:375,height:800});
  await page.waitForFunction(() => document.querySelector('#legend-winter').open);
  assert.equal(await isOpen('winter'),true);
  await toggle('alerts');
  assert.equal(await group('alerts').isVisible(),false);
  await page.reload();
  assert.equal(await isOpen('alerts'),false);
  assert.equal(await isOpen('winter'),true);
  await page.setViewportSize({width:1280,height:800});
  await page.waitForFunction(() => !document.querySelector('#legend-winter').open);
  assert.equal(await isOpen('alerts'),true);
});

test('fire layers are opt-in, independent, persistent and use geometry-free Low data smoke', {timeout:25000}, async t => {
  const {server,origin} = await startTestServer();
  t.after(()=>{server.close();server.closeAllConnections();});
  const browser = await chromium.launch({executablePath:process.env.PLOWMAP_BROWSER || undefined});
  t.after(()=>browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(4500);
  await mockPublicServices(page.context(),origin,[]);
  const requests = [];
  const now = Date.now();
  const day = Math.floor((now - Date.UTC(new Date(now).getUTCFullYear(),0,1))/86400000)+1;
  const end = new Date(now).getUTCFullYear()+String(day).padStart(3,'0')+' '+new Date(now).toISOString().slice(11,16).replace(':','');
  await page.route(/(WFIGS_Incident|NOAA_Satellite_Smoke|Air_Now_Current)/, route => {
    const url = new URL(route.request().url());
    const smoke = url.pathname.includes('NOAA');
    const burn = url.searchParams.get('where').includes('RX');
    const air = url.pathname.includes('Air_Now');
    requests.push(url);
    const properties = air ? {SiteName:'Bellevue',PM25_AQI:42,PM25_Measured:1,Status:'Active',ValidTime:now} :
      smoke ? {Density:'Heavy',End_:end} : {IncidentName:burn?'Valley piles':'Ridge',IncidentTypeCategory:burn?'RX':'WF',ModifiedOnDateTime_dt:now};
    const geometry = smoke ? {type:'Polygon',coordinates:[[[-122,47.5],[-122,47.6],[-121.9,47.5],[-122,47.5]]]} :
      {type:'Point',coordinates:[air?-122.1:burn?-121.8:-122,47.6]};
    return route.fulfill({headers:{'access-control-allow-origin':'*'},json:{type:'FeatureCollection',features:[{type:'Feature',properties,geometry}]}});
  });
  await page.goto(origin);
  await tool(page,'reports');
  await page.click('#fire-panel summary');
  assert.equal(requests.length,0);
  await tool(page,'layers');
  await page.click('[data-layer=fireWeather]');
  assert.equal(await page.innerText('#fire-count'), '1 layer');
  await page.click('[data-layer=airQuality]');
  await tool(page,'reports');
  await page.locator('#fire-list button').filter({hasText:'Bellevue'}).click();
  assert.match(await page.innerText('.leaflet-popup'),/PM2.5 AQI 42 · Good/);
  assert.equal(requests.length,1);
  await tool(page,'layers');
  for (const id of ['smoke','burns','wildfires']) await page.click('[data-layer='+id+']');
  await tool(page,'reports');
  await page.locator('#fire-list button').nth(3).waitFor();
  assert.match(await page.innerText('#fire-list'),/Prescribed burn record/);
  assert.match(await page.innerText('#fire-list'),/Reported wildfire/);
  assert.equal(await page.locator('.fire-badge').count(),3);
  assert.equal(await page.innerText('#fire-count'), '5 layers');
  await page.locator('#fire-list button').filter({hasText:'Heavy smoke'}).click();
  await page.locator('.leaflet-popup').filter({hasText:'not ground-level'}).waitFor();
  await tool(page,'layers');
  await page.click('[data-layer=burns]');
  assert.doesNotMatch(await page.innerText('#fire-list'),/Valley piles/);
  await page.evaluate(()=>localStorage.setItem('eastside-winter-roads-providers-v1-low-v2','["smokeText"]'));
  await page.reload();
  assert.ok((await page.getAttribute('[data-layer=airQuality]','aria-pressed')==='true'));
  assert.ok(!(await page.getAttribute('[data-layer=burns]','aria-pressed')==='true'));
  await tool(page,'reports');
  await page.click('#low-data-toggle');
  await page.locator('#low-fire-list li').filter({hasText:'Heavy smoke'}).waitFor();
  assert.ok(requests.some(url => url.searchParams.get('returnGeometry')==='false'));
  await page.setViewportSize({width:375,height:800});
  await page.click('#low-data-full-map');
  if (!await page.isVisible('#mobile-reports-menu')) await page.click('#sidebar-toggle');
  await page.click('[data-mobile-report=fire-panel]');
  await page.locator('#fire-list button').filter({hasText:'Bellevue'}).click();
  assert.match(await page.innerText('.leaflet-popup'),/PM2.5 AQI 42/);
});

test('flood reports stay distinct from river conditions and modeled wind',async t=>{
  const {server,origin}=await startTestServer();
  t.after(()=>{server.close();server.closeAllConnections();});
  const browser=await chromium.launch({executablePath:process.env.PLOWMAP_BROWSER || undefined});
  t.after(()=>browser.close());
  const page=await browser.newPage();
  await mockPublicServices(page.context(),origin,[]);
  page.setDefaultTimeout(4500);
  const sent=[];
  const json=(route,body)=>route.fulfill({json:body,headers:{'access-control-allow-origin':'*'}});
  await page.route('**/KingCo_flood_info/**',route=>{
    const gauge=route.request().url().includes('/0/query');
    sent.push(gauge?'gauge':'phase');
    const time=new Date().toLocaleString('en-US',{timeZone:'America/Los_Angeles',month:'2-digit',day:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'}).replace(',','');
    const properties=gauge ? {GageLongName:'Lake Sammamish',GageDataDateTime:'at '+time,Flow:'n/a',Elevation:'27.43',Trend:'-0.01 ft/hr'} :
      {River_Name:'Tolt River',ReportedPhase:2,LastUpdateDateTime:time};
    const geometry=gauge ? {type:'Point',coordinates:[-122.12,47.67]} : {type:'LineString',coordinates:[[-122.12,47.67],[-122.09,47.69]]};
    return json(route,{type:'FeatureCollection',features:[{type:'Feature',properties,geometry}]});
  });
  await page.route('https://api.weather.gov/**',route=>json(route,{features:[{id:'https://api.weather.gov/alerts/urn:oid:123',properties:{event:'Flood Warning',status:'Actual',expires:new Date(Date.now()+600000).toISOString()}}]}));
  await page.goto(origin);
  assert.equal(await page.locator('#legend-local [data-layer=wind]').count(),1);
  assert.equal(await page.locator('[data-layer=wind]').count(),1);
  await tool(page,'reports');
  await page.click('#alerts-panel summary');
  await page.click('[data-alert-filter=flood]');
  await page.getByText(/Flood Warning · King County/).first().waitFor({timeout:4000});
  assert.deepEqual(sent,[]);
  await page.click('#water-panel summary');
  await tool(page,'layers');
  await page.click('[data-layer=riverPhases]');
  await page.click('[data-layer=riverGauges]');
  await tool(page,'reports');
  await page.locator('#water-list button').filter({hasText:'Lake Sammamish'}).waitFor({timeout:4000});
  assert.match(await page.innerText('#water-list'),/Phase 2/);
  await page.locator('#water-list button').filter({hasText:'Lake Sammamish'}).click();
  assert.match(await page.innerText('.leaflet-popup'),/27.43 ft/);
  assert.doesNotMatch(await page.innerText('.leaflet-popup'),/n\/a cfs/);
  await page.reload();
  assert.ok((await page.getAttribute('[data-layer=riverPhases]','aria-pressed')==='true'));
  assert.ok((await page.getAttribute('[data-layer=riverGauges]','aria-pressed')==='true'));
  await tool(page,'reports');
  await page.locator('#water-list button').filter({hasText:'Tolt River'}).click();
  assert.match(await page.innerText('.leaflet-popup'),/Phase 2/);
  await page.click('.leaflet-popup-close-button');
  await page.locator('.leaflet-riverPhases-pane path').first().click({timeout:1800});
  assert.match(await page.innerText('.leaflet-popup'),/Phase 2/);
  await page.locator('#water-list button').filter({hasText:'Tolt River'}).click();
  await tool(page,'layers');
  await page.click('[data-layer=riverPhases]');
  assert.doesNotMatch(await page.innerText('#water-list'),/Tolt River/);
  await page.locator('.leaflet-popup').waitFor({state:'detached'});
  await page.evaluate(()=>localStorage.setItem('eastside-winter-roads-providers-v1-low-v2','["riverGauges"]'));
  await page.reload();
  await tool(page,'reports');
  await page.click('#low-data-toggle');
  await page.locator('#low-water-list li').first().waitFor({timeout:4000});
  assert.match(await page.innerText('#low-water-list'),/27.43 ft/);
  assert.doesNotMatch(await page.innerText('#low-water-list'),/Tolt River/);
  await tool(page,'reports');
  assert.ok(await page.isVisible('#low-data-view'));
  await page.locator('#water-list button').filter({hasText:'Lake Sammamish'}).filter({hasText:'Show on full map'}).click();
  assert.equal(await page.isVisible('#map'),true);
  assert.match(await page.innerText('.leaflet-popup'),/27.43 ft/);
});

test('wind layer requests modeled mph only when visible, points downwind and distinguishes observations', async t => {
  const {server,origin} = await startTestServer();
  t.after(() => { server.close(); server.closeAllConnections(); });
  const browser = await chromium.launch({executablePath:process.env.PLOWMAP_BROWSER || undefined});
  t.after(() => browser.close());
  const context = await browser.newContext();
  await mockPublicServices(context,origin,[]);
  const page = await context.newPage();
  await page.clock.install();
  const requests = [];
  const reply = (route,json) => route.fulfill({json,headers:{'access-control-allow-origin':'*'}});
  await context.route('**/TravelInfoCamerasWeather/FeatureServer/1/query?*', route => reply(route, {type:'FeatureCollection',features:[
    {type:'Feature',geometry:{type:'Point',coordinates:[-122.23,47.61]},properties:{WeatherStationDescription:'Highway',WindSpeed:'0'}}
  ]}));
  await context.route('https://api.open-meteo.com/**', route => {
    const params = new URL(route.request().url()).searchParams;
    requests.push(params);
    if (params.has('hourly')) return reply(route,forecastFixture());
    return reply(route,params.get('latitude').split(',').map((_,i) => ({current:{time:Math.floor(Date.now()/1000),wind_speed_10m:i ? 12 : 35,wind_gusts_10m:i ? 28 : null,wind_direction_10m:270}})));
  });
  await page.goto(origin);
  await page.waitForFunction(() => document.querySelector('#forecast-status').textContent.startsWith('Fetched'));
  assert.equal(requests.length,1);
  assert.equal(requests[0].get('wind_speed_unit'),'mph');
  assert.match(requests[0].get('hourly'),/wind_gusts_10m/);
  await tool(page,'weather');
  assert.match(await page.locator('#forecast-wind').innerText(),/W.*12 mph.*28/);
  await page.click('[data-forecast-range=wind]');
  assert.equal(await page.locator('#forecast-rows tr').count(),6);
  assert.deepEqual((await page.locator('#forecast-rows tr').first().locator('td').allTextContents()).slice(1),['E','14','32']);
  await page.click('[data-forecast-range=hourly]');
  assert.match(await page.locator('.forecast-table thead').innerText(),/Precip/);
  await page.clock.fastForward(14 * 60000);
  await tool(page,'layers');
  await page.click('[data-layer=wind]');
  await page.locator('.wind-reading').first().waitFor({timeout:3000});
  assert.equal(requests.length,2);
  assert.equal(requests[1].get('wind_speed_unit'),'mph');
  assert.ok(await page.locator('.wind-reading').count() > 1);
  assert.equal(await page.locator('#wind-status').textContent(), 'Open-Meteo model');
  assert.match(await page.locator('.wind-reading').last().textContent(),/12.*G28/);
  assert.match(await page.locator('.wind-reading .wind-arrow').first().evaluate(el=>el.style.transform),/90deg/);
  assert.doesNotMatch(await page.locator('.wind-reading').first().innerText(),/G0/);
  const seattle = page.locator('.wind-marker').filter({hasText:'Seattle'});
  await seattle.waitFor({timeout:1800});
  const position = () => page.evaluate(async () => {
    const {map} = await import('/src/app.js');
    let position;
    map.eachLayer(layer => {
      if (layer.getElement?.()?.textContent.includes('Seattle') && layer instanceof L.Marker) position = layer.getLatLng();
    });
    return position;
  });
  const anchor = await position();
  assert.deepEqual(anchor, {lat:47.606,lng:-122.332});
  const places = await page.locator('.wind-marker').evaluateAll(nodes => nodes.map(n => n.title));
  await page.evaluate(async () => (await import('/src/app.js')).map.panBy([12,0], {animate:false}));
  await seattle.waitFor({timeout:2000});
  assert.deepEqual(await position(),anchor);
  assert.equal(requests.length,2);
  await page.evaluate(async () => (await import('/src/app.js')).map.setView([47.61,-122.23],11,{animate:false}));
  const bellevue = page.locator('.wind-marker').filter({hasText:'Bellevue'});
  await bellevue.click({timeout:3000});
  assert.ok((await page.locator('.wind-marker').evaluateAll(nodes => nodes.map(n => n.title))).some(name => !places.includes(name)));
  assert.equal(requests.filter(r => r.get('latitude').split(',').includes('47.606')).length,1);
  assert.match(await page.locator('.leaflet-popup-content').innerText(), /Bellevue[\s\S]*12 mph from W[\s\S]*28 mph[\s\S]*Open-Meteo model · .+\d/);
  await page.evaluate(() => {document.querySelector('#local-data-panel').open=true;document.querySelector('[data-tab=weather]').click();});
  assert.match(await page.locator('#details').innerText(),/Observed wind 0 mph/);
  await page.click('[data-layer=wind]');
  assert.equal(await page.locator('.wind-reading').count(),0);
  await page.click('[data-layer=wind]');
  await page.locator('.wind-reading').first().waitFor({timeout:3000});
  const windRequests = () => requests.filter(r => !r.has('hourly')).length;
  const before = windRequests();
  await page.clock.fastForward(2 * 60000);
  await page.waitForTimeout(150);
  assert.equal(windRequests(),before);
  await page.clock.fastForward(14 * 60000);
  await page.waitForFunction(() => document.querySelector('.wind-reading'));
  assert.ok(windRequests() > before);
  await page.reload();
  await page.locator('.wind-reading').first().waitFor({timeout:3000});
  await tool(page,'reports');
  await page.click('#low-data-toggle');
  assert.equal(await page.locator('.wind-reading').count(),0);
});

test('wind shading remains clickable below rail and road paths, and recovered boundaries update details', async t => {
  const {server,origin} = await startTestServer();
  t.after(() => { server.close(); server.closeAllConnections(); });
  const browser = await chromium.launch({executablePath:process.env.PLOWMAP_BROWSER || undefined});
  t.after(() => browser.close());
  const context = await browser.newContext();
  await mockPublicServices(context,origin,[]);
  const page = await context.newPage();
  const geometry = {type:'Polygon',coordinates:[[[-123,47],[-121,47],[-121,48],[-123,48],[-123,47]]]};
  const notice = {id:'https://api.weather.gov/alerts/urn:oid:99',properties:{status:'Actual',event:'Wind Advisory',
    areaDesc:'Eastside',expires:new Date(Date.now()+3600000).toISOString()},geometry:null};
  const reply = (route,json) => route.fulfill({json,headers:{'access-control-allow-origin':'*'}});
  await context.route('**/alerts/active?*',route => reply(route,{features:[notice]}));
  await context.route('**/Traffic/Alerts/FeatureServer/1/query?*',route => reply(route,{type:'FeatureCollection',features:[
    {type:'Feature',properties:{AlertID:7,AlertName:'Road work'},geometry:{type:'LineString',coordinates:[[-122.2,47.55],[-122.1,47.54]]}}
  ]}));
  await page.goto(origin);
  const idle = () => page.waitForFunction(() => !document.querySelector('#refresh').disabled);
  await idle();
  await tool(page,'reports');
  await page.click('#alerts-panel > summary',{timeout:1500});
  await page.locator('#alert-list button').filter({hasText:'Eastside'}).click();
  assert.match(await page.locator('.wind-details').innerText(), /boundary unavailable/);
  notice.geometry = geometry;
  await page.click('#refresh');
  await idle();
  await page.waitForTimeout(300);
  assert.equal(await page.locator('.wind-details').filter({hasText:'boundary unavailable'}).count(),0);
  if (await page.locator('.leaflet-popup-close-button').count()) await page.click('.leaflet-popup-close-button');
  await page.locator('.leaflet-popup-content').waitFor({state:'detached'});
  const box = await page.locator('#map').boundingBox();
  await page.mouse.click(box.x+box.width*0.6,box.y+box.height*0.4);
  await page.locator('.wind-details').waitFor({timeout:2000});
  assert.match(await page.locator('.wind-details').innerText(),/Eastside/);
  await page.click('.leaflet-popup-close-button');
  await page.locator('.leaflet-popup-content').waitFor({state:'detached'});
  const road = await page.evaluate(async () => {
    const {map} = await import('/src/app.js');
    return map.latLngToContainerPoint([47.545,-122.15]);
  });
  await page.mouse.click(box.x + road.x, box.y + road.y);
  await page.locator('.leaflet-popup-content').filter({hasText:'Road work'}).waitFor({timeout:2000});
  assert.equal(await page.locator('.wind-details').count(),0);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await idle();
  await page.waitForTimeout(300); // Leaflet fades removed popups out.
  const roadDetails = page.locator('.leaflet-popup-content').filter({hasText:'Road work'});
  assert.equal(await roadDetails.count(),1);
  // A longer absence also triggers a feed refresh when the tab becomes visible.
  await page.click('#refresh');
  await idle();
  await page.waitForTimeout(300);
  assert.equal(await roadDetails.count(),1);
});

test('a malformed wind refresh retains the cached advisory and a low-only popup expires offline', async t => {
  const {server, origin} = await startTestServer();
  t.after(() => { server.close(); server.closeAllConnections(); });
  const browser = await chromium.launch({executablePath:process.env.PLOWMAP_BROWSER || undefined});
  t.after(() => browser.close());
  const context = await browser.newContext();
  await mockPublicServices(context, origin, []);
  const page = await context.newPage();
  const now = Date.now();
  await page.clock.install({time:now});
  await page.addInitScript(() => {
    localStorage.setItem('eastside-winter-roads-providers-v1-full-v4','["redmondAlerts"]');
    localStorage.setItem('eastside-winter-roads-providers-v1-low-v2','["nwsAlerts"]');
  });
  const properties = {status:'Actual', event:'Wind Advisory', expires:new Date(now+60000).toISOString()};
  await context.route('**/alerts/active?*', route => route.fulfill({json:{features:[{
    id:'https://api.weather.gov/alerts/urn:oid:42', properties
  }]},headers:{'access-control-allow-origin':'*'}}));
  await page.goto(origin);
  await tool(page,'reports');
  await page.click('#low-data-toggle');
  await tool(page,'reports');
  await page.click('#alerts-panel > summary');
  const row = page.locator('#alert-list button').filter({hasText:'Wind Advisory'});
  await row.waitFor({timeout:3000});
  delete properties.status;
  await page.click('#refresh');
  await page.waitForFunction(() => !document.querySelector('#refresh').disabled);
  assert.match(await page.locator('#alert-list').innerText(), /cached report/);
  await context.setOffline(true);
  await row.click({timeout:2000});
  await page.locator('.wind-details').waitFor({timeout:2000});
  await page.clock.fastForward(65000);
  await page.locator('.wind-details').waitFor({state:'detached',timeout:1500});
});

test('an empty PSE mirror response is not a zero-outage report or a Tanner failure', async t => {
  const {server, origin} = await startTestServer();
  t.after(() => { server.close(); server.closeAllConnections(); });
  const browser = await chromium.launch({executablePath: process.env.PLOWMAP_BROWSER || undefined});
  t.after(() => browser.close());
  const context = await browser.newContext();
  await mockPublicServices(context, origin, []);
  await context.route('**/richardsondev/pse-outages/main/outages.json', route => route.fulfill({status:200, body:''}));
  const page = await context.newPage();
  await page.goto(origin);
  await page.waitForFunction(() => !document.querySelector('#refresh').disabled, null, {timeout:4000});
  await tool(page,'health');
  assert.match(await page.innerText('#feed-issues'), /PSE outages · third-party mirror \(unavailable\)/);
  assert.equal(await page.innerText('#health'), '1 issue');
  assert.match(await page.textContent('#outages-summary'), /PSE unavailable · Tanner 0/);
});

test('NWS source failure is not presented as a successful empty report', async t => {
  const { server, origin } = await startTestServer();
  t.after(() => { server.close(); server.closeAllConnections(); });
  const browser = await chromium.launch({ executablePath: process.env.PLOWMAP_BROWSER || undefined });
  t.after(() => browser.close());
  for (const unavailable of ['lock', 'network', false]) {
    const context = await browser.newContext();
    await mockPublicServices(context, origin, []);
    if (unavailable === 'network') await context.route('**/alerts/active?*', route => route.abort());
    if (unavailable === 'lock') await context.addInitScript(() => {
      const request = navigator.locks.request.bind(navigator.locks);
      navigator.locks.request = (name, ...args) => /:(nwsAlerts|redmondAlerts)$/.test(name)
        ? Promise.reject(new DOMException('busy', 'TimeoutError')) : request(name, ...args);
    });
    const page = await context.newPage();
    await page.goto(origin);
    await page.waitForFunction(() => !document.querySelector('#refresh').disabled);
    await tool(page,'reports');
    await page.click('#alerts-panel > summary',{timeout:1500});
    await page.locator('#alert-list').getByText(unavailable ? /National Weather Service · unavailable/ : /No alerts returned/).waitFor({timeout:3000});
    if (unavailable === 'lock') {
      assert.equal(await page.locator('#alert-count').textContent(), '— weather · — road');
      assert.equal(await page.innerText('#health'), '2 issues');
    }
    await tool(page,'health');
    assert.equal(await page.locator('#feed-status li').filter({hasText:/NOAA.*smoke/i}).count(), 1);
    assert.match(await page.innerText('#feed-status'), unavailable ? /National Weather Service · unavailable/ : /National Weather Service.*0 reported/);
    await context.close();
  }
});

test('filtered alerts follow map center and Locate me instead of the saved startup view', async t => {
  const { server, origin } = await startTestServer();
  t.after(() => { server.close(); server.closeAllConnections(); });
  const browser = await chromium.launch({ executablePath: process.env.PLOWMAP_BROWSER || undefined });
  t.after(() => browser.close());
  const context = await browser.newContext({geolocation:{latitude:47.5, longitude:-122.3}, permissions:['geolocation']});
  await mockPublicServices(context, origin, []);
  const page = await context.newPage();
  await page.addInitScript(() => localStorage.setItem('eastside-winter-roads-view-v1', JSON.stringify({
    startup:'saved', saved:{lat:47.7,lng:-122.3,zoom:11}
  })));
  await context.route('**/Traffic/Alerts/FeatureServer/0/query?*', route => route.fulfill({
    headers:{'access-control-allow-origin':'*'}, json:{type:'FeatureCollection', features:['North','South'].map((name,i) => ({
      type:'Feature', properties:{AlertID:i, AlertName:name}, geometry:{type:'Point', coordinates:[-122.3, i ? 47.5 : 47.7]}
    }))}
  }));
  await page.goto(origin);
  await tool(page,'reports');
  await page.click('#alerts-panel > summary');
  await page.click('[data-alert-filter=road]');
  const first = page.locator('#alert-list button').first();
  assert.match(await first.innerText(), /North/);
  await page.click('#map-locate');
  await page.waitForFunction(() => document.querySelector('#location-status').textContent.startsWith('Centered on your location'));
  assert.match(await first.innerText(), /South/);
  const dot = page.locator('.device-location');
  assert.equal(await dot.count(), 1);
  const position = () => dot.evaluate(el => {
    const d = el.getBoundingClientRect(), m = document.querySelector('#map').getBoundingClientRect();
    return Math.hypot(d.x+d.width/2-m.x-m.width/2, d.y+d.height/2-m.y-m.height/2);
  });
  assert.ok(await position() < 2);
  await page.evaluate(async () => (await import('/src/app.js')).map.panTo([47.69,-122.3], {animate:false}));
  assert.match(await first.innerText(), /North/);
  assert.ok(await position() > 50);
  await page.click('#map-locate');
  await page.waitForFunction(() => !document.querySelector('#map-locate').disabled);
  assert.equal(await dot.count(), 1);
  assert.ok(await position() < 2);
  await page.evaluate(() => { navigator.geolocation.getCurrentPosition = (_, fail) => fail({code:1}); });
  await page.click('#map-locate');
  assert.equal(await dot.count(), 0);
  assert.match(await page.locator('#alert-list .sort-note').innerText(), /Nearest map center/);
  assert.equal(await page.getAttribute('[data-alert-filter=road]', 'aria-pressed'), 'true');
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('eastside-winter-roads-view-v1')).saved.lat),47.7);
});

test('wind and road alerts share both lists and expire offline without hiding untimed alerts', { timeout: 25000 }, async t => {
  const { server, origin } = await startTestServer({pages: true});
  t.after(() => { server.close(); server.closeAllConnections(); });
  const browser = await chromium.launch({ executablePath: process.env.PLOWMAP_BROWSER || undefined });
  t.after(() => browser.close());
  const context = await browser.newContext();
  await mockPublicServices(context, origin, []);
  const page = await context.newPage();
  const now = Date.now();
  await page.clock.install({ time: now });
  await page.addInitScript(() => {
    localStorage.setItem('eastside-winter-roads-providers-v1-full-v3', JSON.stringify(['redmondAlerts']));
    localStorage.setItem('eastside-winter-roads-view-v1', JSON.stringify({startup:'saved',saved:{lat:47.6,lng:-122.1,zoom:11}}));
  });
  const reply = (route, json) => route.fulfill({json, headers:{'access-control-allow-origin':'*'}});
  const geometry = {type:'Polygon',coordinates:[[[-122.2,47.5],[-122,47.5],[-122,47.7],[-122.2,47.7],[-122.2,47.5]]]};
  const notices = [1,2].map(id => ({
    id:'https://api.weather.gov/alerts/urn:oid:' + id, geometry: id === 1 ? geometry : null,
    properties:{event:'Wind Advisory',status:'Actual',areaDesc:id === 1 ? 'Eastside' : 'Foothills',description:'Secure loose items.',
      expires:new Date(now + 60000).toISOString()}
  }));
  await context.route('**/alerts/active?*', route => reply(route, {features:notices}));
  await context.route('**/Traffic/Alerts/FeatureServer/0/query?*', route => reply(route, {type:'FeatureCollection',features:
    ['Expired','Timed','Untimed'].map((name,id) => ({type:'Feature',geometry:{type:'Point',coordinates:[-122.12,47.6]},
      properties:{AlertID:id,AlertName:name,AlertEndDate:[now-1000,now+30000,null][id]}}))}));
  await page.goto(origin + '/plowmap/');
  await page.waitForFunction(() => !document.querySelector('#refresh').disabled);
  const order = ['location-panel','alerts-panel','local-data-panel','fire-panel','rail-panel','outages-panel','water-panel','winter-panel','resources-panel'];
  assert.deepEqual(await page.locator('.sidebar-panel').evaluateAll(nodes => nodes.map(n => n.id)), order);
  assert.deepEqual(await page.locator('[data-mobile-report]').evaluateAll(nodes => nodes.map(n => n.dataset.mobileReport)), order);
  await tool(page,'reports');
  await page.click('#alerts-panel > summary');
  const list = page.locator('#alert-list');
  await list.locator('button').first().waitFor();
  assert.equal(await page.locator('#local-data-panel summary span').first().textContent(), 'Weather & Camera');
  assert.match(await page.locator('[data-mobile-report="local-data-panel"]').textContent(), /Weather & Camera/);
  assert.match(await list.innerText(), /Wind Advisory.*Eastside/);
  assert.match(await list.innerText(), /In alert area/);
  assert.match(await list.innerText(), /Map boundary unavailable/);
  assert.doesNotMatch(await list.innerText(), /Expired/);
  assert.equal(await page.locator('#alert-count').textContent(), '2 weather · 2 road');
  const filters = page.getByRole('group', {name:'Filter alerts'});
  const filter = name => filters.getByRole('button', {name, exact:true});
  assert.equal(await filter('All').getAttribute('aria-pressed',{timeout:1200}), 'true');
  await filter('Road').click();
  assert.equal(await list.locator('button').count(), 2);
  assert.match(await list.innerText(), /Untimed/);
  assert.doesNotMatch(await list.innerText(), /Wind Advisory/);
  assert.equal((await page.getAttribute('[data-layer=weatherAlerts]','aria-pressed')==='true'), true);
  await filter('Weather').click();
  assert.equal(await filter('Weather').getAttribute('aria-pressed'), 'true');
  assert.equal(await list.locator('button').count(), 2);
  assert.doesNotMatch(await list.innerText(), /Untimed/);
  assert.match(await list.locator('button').first().innerText(), /Eastside/);
  await filter('All').click();
  assert.equal(await list.locator('button').count(), 4);
  await tool(page,'layers');
  await page.click('[data-layer=weatherAlerts]');
  assert.equal((await page.getAttribute('[data-layer=weatherAlerts]','aria-pressed')==='true'),false);
  await tool(page,'reports');
  await list.getByText(/Wind Advisory.*Eastside/).first().click();
  assert.equal((await page.getAttribute('[data-layer=weatherAlerts]','aria-pressed')==='true'),true);
  assert.match(await page.locator('.leaflet-popup-content').innerText(), /Secure loose items/);
  await list.getByText(/Wind Advisory.*Foothills/).first().click();
  await page.locator('.leaflet-popup-content').filter({hasText:'Foothills'}).waitFor();
  await page.click('#low-data-toggle');
  const low = page.locator('#low-alert-list');
  await low.getByText(/Wind Advisory.*Eastside/).waitFor();
  assert.match(await low.innerText(), /Foothills/);
  assert.match(await low.innerText(), /Timed/);
  await context.setOffline(true);
  await page.clock.fastForward(35000);
  await page.waitForFunction(() => !document.querySelector('#low-alert-list').textContent.includes('Timed'));
  assert.match(await low.innerText(), /Eastside/);
  await page.clock.fastForward(30000);
  await page.waitForFunction(() => !document.querySelector('#low-alert-list').textContent.includes('Eastside'));
  assert.match(await low.innerText(), /Untimed/);
  await page.click('#low-data-full-map');
  assert.equal(await page.locator('#alert-count').textContent(), '0 weather · 1 road');
  await page.locator('.leaflet-popup-content').waitFor({state:'detached',timeout:2000});
  await tool(page,'settings');
  await page.click('#providers-toggle');
  await page.uncheck('[value=nwsAlerts]');
  await page.getByRole('button',{name:'Apply',exact:true}).click();
  await context.setOffline(false);
  await page.reload();
  await tool(page,'settings');
  await page.click('#providers-toggle');
  assert.equal(await page.isChecked('[value=nwsAlerts]'),false);
});

test('the map and weather share the selected startup location', { timeout: 60000 }, async t => {
  const { server, origin } = await startTestServer();
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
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

  await tool(page,'reports');
  await page.locator('#city-input').fill('Bellevue');
  await page.locator('#city-go').click();
  await verifyForecast('Bellevue');
  await page.locator('#save-view').click();
  await verifyForecast('Saved view');

  const shortcut = page.getByRole('button', {name:'Center map on my location'});
  const buttonBox = await shortcut.boundingBox({timeout:1500});
  assert.ok(buttonBox.y < (await page.locator('.leaflet-control-zoom').boundingBox()).y);
  await shortcut.click();
  await verifyForecast('Your location');
  assert.deepEqual(forecastRequests.at(-1), ['47.52', '-122.21']);
  assert.equal(await page.evaluate(async () => (await import('/src/app.js')).map.getZoom()), 14);
  await page.click('#restore-view');
  await verifyForecast('Saved view');

  // A retained saved view must not override an explicit county overview.
  await tool(page,'settings');
  await page.locator('#startup-mode').selectOption('county');
  await verifyForecast('King County map center');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await verifyForecast('King County map center');
  assert.equal(await page.locator('#startup-mode').inputValue(), 'county');

  await tool(page,'reports');
  await page.locator('#restore-view').click();
  await verifyForecast('Saved view');
  await tool(page,'settings');
  await page.locator('#startup-mode').selectOption('last');
  await verifyForecast('Last map view');
  assert.match(await page.innerText('#settings'), /last viewed location/i);
  await page.evaluate(async () => {
    const { map } = await import(document.querySelector('script[type=module]').src);
    map.setView([47.61, -122.33], 14, { animate: false });
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await verifyForecast('Last map view');
  assert.deepEqual(forecastRequests.at(-1), ['47.61', '-122.33']);

  await tool(page,'settings');
  await page.locator('#startup-mode').selectOption('location');
  await verifyForecast('Your location');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await verifyForecast('Your location');
  assert.deepEqual(forecastRequests.at(-1), ['47.52', '-122.21']);

  // The weather panel can deliberately request a different location.
  await tool(page,'settings');
  await page.locator('#startup-mode').selectOption('county');
  await verifyForecast('King County map center');
  const mapCenter = await page.evaluate(async () => (await import(document.querySelector('script[type=module]').src)).map.getCenter());
  await tool(page,'weather');
  await page.locator('#forecast-locate').click();
  await page.waitForFunction(() => document.querySelector('#forecast-location').textContent === 'Your location' &&
    document.querySelector('#forecast-status').textContent.startsWith('Fetched'));
  assert.deepEqual(forecastRequests.at(-1), ['47.52', '-122.21']);
  assert.deepEqual(await page.evaluate(async () => (await import(document.querySelector('script[type=module]').src)).map.getCenter()), mapCenter);
  assert.deepEqual(errors, []);
});

test('a failed feed retains its previous report while other feeds update, and tabs reuse fresh data', { timeout: 60000 }, async t => {
  const { server, origin } = await startTestServer();
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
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
  await tool(page,'health');
  assert.match(await page.innerText('#health'), /1 issue/);
  assert.match(await page.innerText('#feed-status'), /County cameras.*cached/i);
  assert.equal(await page.locator('#camera-count').textContent(), '(3)');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelector('#last-check').textContent.startsWith('Partial update'));
  assert.equal(await page.locator('#camera-count').textContent(), '(3)');
  assert.match(await page.locator('#feed-issues').textContent(), /County cameras/);
  await page.waitForFunction(() => !document.querySelector('#refresh').disabled);
  assert.equal(countyRequests, 2, 'a reload must respect the persisted cooldown');

  const { retryAt, failureCount } = await page.evaluate(async () =>
    (await import('/src/cache.js?v=2')).reportCache.read('retry:countyCameras'));
  assert.equal(failureCount, 1);
  await page.locator('#refresh').click();
  await page.waitForFunction(() => !document.querySelector('#refresh').disabled);
  assert.equal(countyRequests, 2, 'manual refresh must also respect the cooldown');

  await page.evaluate(time => { Date.now = () => time; }, retryAt + 1);
  await page.locator('#refresh').click();
  await page.waitForFunction(() => !document.querySelector('#refresh').disabled);
  assert.equal(countyRequests, 3);
  const secondRetry = await page.evaluate(async () =>
    (await import('/src/cache.js?v=2')).reportCache.read('retry:countyCameras'));
  assert.equal(secondRetry.failureCount, 2);
  assert.ok(secondRetry.retryAt - secondRetry.fetchedAt >= 10 * 60000);

  phase = 'recovered';
  await page.evaluate(time => { Date.now = () => time; }, secondRetry.retryAt + 1);
  await page.locator('#refresh').click();
  await page.waitForFunction(() => document.querySelector('#last-check').textContent.startsWith('Checked') && !document.querySelector('#refresh').disabled);
  assert.equal(countyRequests, 4);
  const recovered = await page.evaluate(async () =>
    (await import('/src/cache.js?v=2')).reportCache.read('retry:countyCameras'));
  assert.equal(recovered.failureCount, 0);
  assert.equal(recovered.retryAt, 0);
  assert.deepEqual(errors, []);
});

test('the Pages configuration works at a repository subpath with public-use restrictions', { timeout: 60000 }, async t => {
  const { server, origin } = await startTestServer({ pages: true });
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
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
  await tool(page,'settings');
  const basemapPicker = page.getByRole('combobox', { name: 'Map style' });
  assert.equal(await basemapPicker.inputValue(), 'osm');
  assert.deepEqual(await basemapPicker.locator('option').evaluateAll(options => options.map(option => option.value)), ['street', 'osm', 'terrain']);
  await basemapPicker.selectOption('terrain');
  assert.equal(await basemapPicker.inputValue(), 'terrain');
  assert.equal(await page.locator('#settings label:has(#pse-outage-color)').isVisible(), false);
  await tool(page,'layers');
  assert.equal(await page.locator('#outages-summary').textContent(), 'Official maps');
  assert.equal(await page.locator('#legend-outages').isVisible(), false);
  await tool(page,'layers');
  await page.locator('#legend-all').click();
  await page.locator('#legend-all').click();
  assert.equal((await page.getAttribute('[data-layer=pseOutages]','aria-pressed')==='true'), false);
  assert.equal((await page.getAttribute('[data-layer=tannerOutages]','aria-pressed')==='true'), false);
  assert.deepEqual(restrictedRequests, []);
  assert.deepEqual(errors, []);
});

test('older tabs cannot overwrite saved location or startup mode by navigating or closing', { timeout: 60000 }, async t => {
  const { server, origin } = await startTestServer();
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const browser = await chromium.launch({ executablePath: process.env.PLOWMAP_BROWSER || undefined, headless: true });
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 1440, height: 950 } });
  await mockPublicServices(context, origin, []);
  const oldTab = await context.newPage();
  await oldTab.goto(origin, { waitUntil: 'domcontentloaded' });
  const newTab = await context.newPage();
  await newTab.goto(origin, { waitUntil: 'domcontentloaded' });
  await tool(newTab,'reports');
  await newTab.locator('#city-input').fill('Bellevue');
  await newTab.locator('#city-go').click();
  await newTab.locator('#save-view').click();
  const saved = await newTab.evaluate(() => JSON.parse(localStorage.getItem('eastside-winter-roads-view-v1')));
  await oldTab.waitForFunction(() => document.querySelector('#startup-mode').value === 'saved');
  assert.equal(await oldTab.locator('#restore-view').isEnabled(), true);
  await oldTab.evaluate(async () => {
    const { map } = await import(document.querySelector('script[type=module]').src);
    map.setView([47.66, -121.92], 14, { animate: false });
  });
  await oldTab.close();
  const stillSaved = await newTab.evaluate(() => JSON.parse(localStorage.getItem('eastside-winter-roads-view-v1')));
  assert.deepEqual(stillSaved, saved);
  await newTab.reload({ waitUntil: 'domcontentloaded' });
  assert.equal(await newTab.locator('#startup-mode').inputValue(), 'saved');
  const center = await newTab.evaluate(async () => {
    const { map } = await import(document.querySelector('script[type=module]').src);
    return map.getCenter();
  });
  assert.ok(Math.abs(center.lat - saved.saved.lat) < 1e-8);
  assert.ok(Math.abs(center.lng - saved.saved.lng) < 1e-8);
});

test('legacy saved and last view settings migrate without losing the existing map location', { timeout: 60000 }, async t => {
  const { server, origin } = await startTestServer();
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const browser = await chromium.launch({ executablePath: process.env.PLOWMAP_BROWSER || undefined, headless: true });
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 1440, height: 950 } });
  await mockPublicServices(context, origin, []);
  const page = await context.newPage();
  await page.addInitScript(() => {
    if (!localStorage.getItem('eastside-winter-roads-view-v1')) localStorage.setItem('eastside-winter-roads-view-v1', JSON.stringify({
      startup: 'last', saved: { lat: 47.5, lng: -122.2, zoom: 13 }, last: { lat: 47.65, lng: -121.95, zoom: 14 }
    }));
  });
  await page.goto(origin, { waitUntil: 'domcontentloaded' });
  const migrated = await page.evaluate(() => JSON.parse(localStorage.getItem('eastside-winter-roads-last-view-v1')));
  assert.equal(migrated.lat, 47.65);
  assert.ok(Math.abs(migrated.lng + 121.95) < 1e-8);
  await tool(page,'reports');
  await page.locator('#restore-view').click();
  const center = await page.evaluate(async () => {
    const { map } = await import(document.querySelector('script[type=module]').src);
    return map.getCenter();
  });
  assert.equal(center.lat, 47.5);
  assert.ok(Math.abs(center.lng + 122.2) < 1e-8);
});

test('winter tracks, closures, and outage footprints render real-shaped provider fixtures', { timeout: 60000 }, async t => {
  const { server, origin } = await startTestServer();
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const browser = await chromium.launch({ executablePath: process.env.PLOWMAP_BROWSER || undefined, headless: true });
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 1440, height: 950 } });
  await mockPublicServices(context, origin, []);
  const now = Date.now();
  const hour = 3600000;
  const line = (properties, coordinates) => ({ type: 'Feature', properties, geometry: { type: 'LineString', coordinates } });
  const point = (properties, coordinates) => ({ type: 'Feature', properties, geometry: { type: 'Point', coordinates } });
  const track = (user, hours, label, lat) => line({
    UserID: user, StartTime: now - hours * hour - 60000, EndTime: now - hours * hour, Label: label
  }, [[-122.11, lat], [-122.10, lat]]);
  const fresh = track(1, 0.5, 'Plow', 47.61);
  const tracks = [
    fresh, fresh, track(1, 2, 'Plow', 47.62), track(2, 4, 'Spreader', 47.63),
    track(3, 13, 'Plow', 47.64), track(4, -1, 'Plow', 47.65), track(5, 1, 'Driving', 47.66)
  ];
  const countyAlert = (id, status, name, lat) => {
    const fields = {
      ClosureID: id, StatusID: status, ClosureName: name, LocationLimits: name,
      ClosureReason: 'Other', StatusOther: 'Downed tree and power lines', DBModDate: now,
      ActualClosedDate: now - hour, ActualOpenDate: status === 2 ? now : null
    };
    return line(Object.fromEntries(Object.entries(fields).map(([key, value]) => ['roads.CurrentClosures_View.' + key, value])),
      [[-122.12, lat], [-122.10, lat]]);
  };
  const json = (route, data) => route.fulfill({ contentType: 'application/json',
    headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(data) });
  const features = (route, values) => json(route, { type: 'FeatureCollection', features: values });
  await context.route('**/AVL_LiGOplowdata/MapServer/0/query?*', route => features(route, tracks));
  await context.route('**/SnowRoutes/MapServer/1/query?*', route => features(route, [
    line({ StreetName: 'City route', HoursSincePlowed: 2 }, [[-122.13, 47.61], [-122.12, 47.61]]),
    line({ StreetName: 'Old route', HoursSincePlowed: 13 }, [[-122.13, 47.62], [-122.12, 47.62]])
  ]));
  await context.route('**/SnowRoutes/MapServer/0/query?*', route => features(route, [
    point({ VehicleId: 'A', ReportTime: now - 2 * hour }, [-122.13, 47.62]),
    point({ VehicleId: 'A', ReportTime: now - 10000 }, [-122.12, 47.62])
  ]));
  await context.route('**/KingCo_Road_Alerts/MapServer/0/query?*', route => features(route, [
    countyAlert(1, 1, 'Test closure', 47.605), countyAlert(2, 2, 'Test reopening', 47.615)
  ]));
  function pseOutage(id, name, customers, lat, lon, radius) {
    const [dy, dx] = Array.isArray(radius) ? radius : [radius, radius];
    const corners = radius ? [[lat-dy,lon-dx], [lat-dy,lon+dx], [lat+dy,lon+dx], [lat+dy,lon-dx]] : [];
    return {
      DataProvider: { PointOfInterest: { Id: id, Title: name, MapType: 'Outage', Latitude: lat, Longitude: lon },
        Attributes: [{ RefName: 'Customers impacted', Value: String(customers) }, { RefName: 'Cause', Value: 'Tree' }] },
      Polygon: corners.map(([Latitude, Longitude]) => ({ Latitude, Longitude }))
    };
  }
  await context.route('**/richardsondev/pse-outages/**', route => json(route, { LastUpdated: new Date(now).toISOString(), PseMap: [
    pseOutage(1, 'Large area', 1500, 47.6, -122.1, 0.006),
    pseOutage(2, 'Small area', 20, 47.62, -122.1, 0.0001),
    pseOutage(3, 'Point only', 1, 47.63, -122.1, 0),
    pseOutage(5, 'Thin area', 1, 47.64, -122.1, [0.00002, 0.04])
  ] }));
  const originX = -13600000, originY = 5900000;
  function tannerPoint(lat, lon) {
    return [6378137 * lon * Math.PI / 180 - originX, 6378137 * Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) - originY];
  }
  const [x, y] = tannerPoint(47.60, -122.04);
  await context.route('**/Hosted_Outage_Map/summary.json', route => json(route, {
    lastUpdate: now, outages: [{ id: 4, x, y, nbrOut: 40, cause: 'Tree' }]
  }));
  await context.route('**/Hosted_Outage_Map/outage.bounds.json', route => json(route, {
    outageBoundaries: [{ outageId: 4, outageGeometry: [
      tannerPoint(47.598, -122.042), tannerPoint(47.598, -122.038),
      tannerPoint(47.602, -122.038), tannerPoint(47.602, -122.042)
    ] }]
  }));
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(origin, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelector('#last-check').textContent.startsWith('Checked'));
  assert.equal(await page.locator('#track-count').textContent(), '3');
  assert.equal(await page.locator('#unit-count').textContent(), '2');
  assert.match(await page.locator('#winter-summary').textContent(), /3 tracks · 1 city routes/);
  assert.match(await page.locator('#redmond-plow-time').textContent(), /1 reporting vehicles/);
  assert.equal(await page.locator('#alert-count').textContent(), '0 weather · 2 road');
  assert.equal(await page.locator('.closed-pin').count(), 1);
  assert.equal(await page.locator('.reopened-pin').count(), 1);
  const layers = await page.evaluate(async () => {
    const { map } = await import(document.querySelector('script[type=module]').src);
    map.setView([47.615, -122.08], 14, { animate: false });
    const paths = [];
    map.eachLayer(layer => {
      if (layer instanceof L.Path) paths.push({ pane: layer.options.pane, dash: layer.options.dashArray, weight: layer.options.weight, interactive: layer.options.interactive });
    });
    return paths;
  });
  assert.deepEqual(layers.filter(layer => layer.pane === 'tracks').map(layer => layer.dash).sort(), ['10 6', '3 5', null].sort());
  assert.ok(layers.some(layer => layer.pane === 'alerts' && layer.dash === '10 8' && layer.weight === 6));
  assert.ok(layers.some(layer => layer.pane === 'alerts' && layer.weight === 8 && !layer.interactive));
  assert.equal(await page.locator('#outages-summary').textContent(), 'PSE 4 · Tanner 1');
  assert.match(await page.locator('#pseOutages-summary').textContent(), /1,522 customers affected/);
  assert.match(await page.locator('#tannerOutages-summary').textContent(), /40 customers affected/);
  assert.equal(await page.locator('.leaflet-outages-pane path').count(), 4);
  assert.equal(await page.locator('.outage-count[data-provider="pseOutages"]').textContent(), '1.5k');
  const markerFor = name => page.locator(`.leaflet-outageMarkers-pane [aria-label^="PSE · ${name} ·"]`);
  const pointOnly = markerFor('Point only');
  const smallArea = markerFor('Small area');
  const largeArea = markerFor('Large area');
  const dotWidth = marker => marker.locator('.outage-point').evaluate(
    element => parseFloat(getComputedStyle(element, '::before').width)
  );
  for (const [size, pixels] of [[60, 10], [100, 14], [150, 21], [80, 11]]) {
    await page.locator('#marker-size').evaluate((input, value) => {
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }, size);
    assert.equal(await dotWidth(pointOnly), pixels, `point-only dot at ${size}%`);
    assert.equal(await dotWidth(smallArea), pixels, `tiny-polygon dot at ${size}%`);
  }
  assert.equal(await markerFor('Thin area').locator('.outage-point').isVisible(), true, 'a nearly hairline polygon still needs a dot');
  const hitBox = await smallArea.boundingBox();
  assert.equal(hitBox.width, 32);
  assert.equal(hitBox.height, 32);
  await smallArea.click({ position: { x: 4, y: 16 } });
  assert.match(await page.locator('.leaflet-popup-content').textContent(), /Small area.*20 customers affected/);
  await page.mouse.move(0, 0);
  const zoomCenter = await page.evaluate(async () => {
    const { map } = await import(document.querySelector('script[type=module]').src);
    map.setView([47.66, -122.1], 17, { animate: false });
    return map.getCenter().lat;
  });
  assert.ok(Math.abs(zoomCenter - 47.66) < 0.001, 'the open outage popup does not pull the map back on zoom');
  const setOutageZoom = zoom => page.evaluate(async zoom => {
    const { map } = await import(document.querySelector('script[type=module]').src);
    map.closePopup();
    map.setView([47.62, -122.1], zoom, { animate: false });
  }, zoom);
  await setOutageZoom(12);
  await page.locator('.leaflet-popup-content').waitFor({ state: 'detached' });
  assert.equal(await largeArea.isVisible(), false, 'large footprint needs neither a dot nor an unfitting count');
  assert.equal(await dotWidth(smallArea), 11);
  await setOutageZoom(17);
  assert.equal(await smallArea.isVisible(), false, 'a readable polygon stands on its own');
  await setOutageZoom(19);
  assert.equal(await smallArea.locator('.outage-count').textContent(), '20');
  assert.equal(await dotWidth(pointOnly), 11, 'the point-only dot does not grow with zoom');
  await page.evaluate(async () => {
    const { map } = await import(document.querySelector('script[type=module]').src);
    map.setView([47.615, -122.08], 14, { animate: false });
  });
  const polygonTooltipId = await page.evaluate(async () => {
    const { map } = await import(document.querySelector('script[type=module]').src);
    let small;
    map.eachLayer(layer => {
      if (layer instanceof L.Polygon && layer.options.pane === 'outages' &&
          layer.getBounds().contains([47.62, -122.1])) small = layer;
    });
    small.fire('mouseover', { latlng: L.latLng(47.62, -122.1) });
    return small.getTooltip().getElement().id;
  });
  assert.match(await page.locator(`#${polygonTooltipId}`).textContent(), /Small area · 20 customers affected/);
  await page.locator('.closed-pin').click();
  assert.match(await page.locator('.leaflet-popup-content').textContent(), /Downed tree and power lines/);
  await tool(page,'layers');
  await page.locator('[data-layer="closed"]').click();
  assert.equal(await page.locator('.closed-pin').count(), 0);
  assert.equal(await page.locator('.reopened-pin').count(), 1);

  await page.setViewportSize({ width: 390, height: 720 });
  const tooltipChecks = await page.evaluate(async () => {
    const { map } = await import(document.querySelector('script[type=module]').src);
    map.closePopup();
    map.invalidateSize();
    const target = L.latLng(47.60, -122.04);
    const zoom = 14;
    let outage;
    map.eachLayer(layer => {
      if (layer instanceof L.Polygon && layer.options.pane === 'outages' &&
          layer.getBounds().contains(target)) outage = layer;
    });
    const size = map.getSize();
    const checks = [];
    for (const corner of [L.point(5, 5), size.subtract([5, 5])]) {
      const center = map.unproject(map.project(target, zoom).subtract(corner).add(size.divideBy(2)), zoom);
      map.setView(center, zoom, { animate: false });
      outage.openTooltip(target);
      const tooltip = outage.getTooltip().getElement();
      const frame = map.getContainer().getBoundingClientRect();
      const box = tooltip.getBoundingClientRect();
      const title = tooltip.querySelector('.outage-tooltip-title').getBoundingClientRect();
      const count = tooltip.querySelector('.outage-tooltip-count').getBoundingClientRect();
      checks.push({
        text: tooltip.textContent,
        wrapped: count.top >= title.bottom - 1,
        contained: box.left >= frame.left && box.right <= frame.right &&
          box.top >= frame.top && box.bottom <= frame.bottom
      });
      outage.closeTooltip();
    }
    return checks;
  });
  for (const check of tooltipChecks) {
    assert.match(check.text, /Tanner Electric outage · 40 customers affected/);
    assert.equal(check.wrapped, true);
    assert.equal(check.contained, true);
  }
  assert.deepEqual(errors, []);
});

test('cold browser failures are shared by waiting tabs and recover after cooldown', { timeout: 60000 }, async t => {
  const { server, origin } = await startTestServer();
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const browser = await chromium.launch({ executablePath: process.env.PLOWMAP_BROWSER || undefined, headless: true });
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 1440, height: 950 } });
  await mockPublicServices(context, origin, []);
  let requests = 0;
  let release;
  let requested;
  const began = new Promise(resolve => { requested = resolve; });
  const blocked = new Promise(resolve => { release = resolve; });
  t.after(release);
  let failing = true;
  await context.route('**/KingCo_Road_Alerts/MapServer/3/query?*', async route => {
    requests++;
    if (failing) {
      requested();
      await blocked;
      return route.fulfill({ status: 429, headers: { 'access-control-allow-origin': '*',
        'access-control-expose-headers': 'Retry-After', 'Retry-After': '900' } });
    }
    return route.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({ type: 'FeatureCollection', features: [] }) });
  });
  const first = await context.newPage();
  await first.goto(origin, { waitUntil: 'domcontentloaded' });
  await began;
  const second = await context.newPage();
  await second.goto(origin, { waitUntil: 'domcontentloaded' });
  release();
  for (const page of [first, second]) {
    await page.waitForFunction(() => document.querySelector('#last-check').textContent.startsWith('Partial update') &&
      !document.querySelector('#refresh').disabled);
    assert.match(await page.locator('#feed-issues').textContent(), /County cameras \(unavailable\)/);
    await tool(page,'legend');
    assert.match(await page.innerText('#map-key'), /County cameras.*unavailable/);
    await tool(page,'layers');
    assert.match(await page.innerText('#legend-alerts'), /County cameras.*unavailable/);
  }
  assert.equal(requests, 1);
  const retry = await second.evaluate(async () => (await import('/src/cache.js?v=2')).reportCache.read('retry:countyCameras'));
  assert.equal(retry.failureCount, 1);
  assert.ok(retry.retryAt - retry.fetchedAt >= 899000, 'honor Retry-After when a provider advertises it');
  failing = false;
  await second.evaluate(time => { Date.now = () => time; }, retry.retryAt + 1);
  await second.locator('#refresh').click();
  await second.waitForFunction(() => document.querySelector('#last-check').textContent.startsWith('Checked') &&
    !document.querySelector('#refresh').disabled);
  assert.equal(requests, 2);
});

test('forecast failure backoff survives reloads and location changes', { timeout: 60000 }, async t => {
  const { server, origin } = await startTestServer();
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const browser = await chromium.launch({ executablePath: process.env.PLOWMAP_BROWSER || undefined, headless: true });
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 1440, height: 950 } });
  await mockPublicServices(context, origin, []);
  let calls = 0;
  let failing = true;
  await context.route('https://api.open-meteo.com/v1/forecast?*', route => {
    calls++;
    return route.fulfill(failing ? {
      status: 503, headers: { 'access-control-allow-origin': '*' }
    } : {
      contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(forecastFixture())
    });
  });
  const page = await context.newPage();
  await page.goto(origin, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(async () => {
    const { reportCache } = await import('/src/cache.js?v=2');
    return Boolean((await reportCache.read('retry:forecast'))?.failureCount);
  });
  assert.equal(calls, 1);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelector('#forecast-status').textContent.includes('Retrying later'));
  await tool(page,'reports');
  await page.locator('#city-input').fill('Bellevue');
  await page.locator('#city-go').click();
  await page.waitForFunction(() => document.querySelector('#forecast-location').textContent === 'Bellevue' &&
    document.querySelector('#forecast-status').textContent.includes('Retrying later'));
  assert.equal(calls, 1);
  const retry = await page.evaluate(async () => (await import('/src/cache.js?v=2')).reportCache.read('retry:forecast'));
  failing = false;
  await page.evaluate(time => { Date.now = () => time; }, retry.retryAt + 1);
  await page.locator('#refresh').click();
  await page.waitForFunction(() => document.querySelector('#forecast-status').textContent.startsWith('Fetched'));
  assert.equal(calls, 2);
});

test('PSE and Tanner social feeds are opt-in, dismissible and usable even when the embed is blocked', async t => {
  const { server, origin } = await startTestServer();
  t.after(() => { server.close(); server.closeAllConnections(); });
  const browser = await chromium.launch({ executablePath: process.env.PLOWMAP_BROWSER || undefined });
  t.after(() => browser.close());
  for (const phone of [false, true]) {
    const context = await browser.newContext(phone ? { viewport: { width: 320, height: 568 } } : {});
    await mockPublicServices(context, origin, []);
    const requests = [];
    const xRequests = [];
    context.on('request', request => {
      if (/(^|\.)(twitter|x)\.com$/.test(new URL(request.url()).hostname)) xRequests.push(request.url());
    });
    await context.route('https://www.facebook.com/**', route => {
      requests.push(new URL(route.request().url()));
      return phone ? route.abort() : route.fulfill({ contentType: 'text/html', body: 'Utility timeline' });
    });
    const page = await context.newPage();
    page.setDefaultTimeout(3000);
    await page.goto(origin);
    await tool(page,'reports');
    if (phone) {
      await page.click('#low-data-toggle');
      await page.click('#sidebar-toggle');
      await page.click('[data-mobile-report="outages-panel"]');
    } else await page.click('#outages-panel > summary');
    assert.equal(requests.length, 0);
    for (const [utility, account, handle, key] of [
      ['Puget Sound Energy', 'pugetsoundenergy', 'PSETalk', 'Escape'],
      ['Tanner Electric', 'TEC7200', 'tannerelectric', 'Close']
    ]) {
      const trigger = page.getByRole('button', { name: `${utility} Social feeds` });
      const dialog = page.getByRole('dialog', { name: `${utility} updates` });
      await Promise.all([page.waitForRequest('https://www.facebook.com/plugins/page.php?*'), trigger.click()]);
      const link = dialog.getByRole('link', { name: 'Open on Facebook' });
      await link.waitFor();
      await dialog.getByText(/browser may block/i).waitFor();
      assert.equal(await link.getAttribute('href'), `https://www.facebook.com/${account}`);
      assert.equal(await dialog.locator('iframe').getAttribute('title'), `${utility} Facebook timeline`);
      assert.equal(requests.at(-1).searchParams.get('href'), await link.getAttribute('href'));
      assert.equal(requests.at(-1).searchParams.get('tabs'), 'timeline');
      assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().bottom <= innerHeight));
      assert.ok(await dialog.locator('form').evaluate(form => form.querySelector('button').offsetTop === form.lastElementChild.offsetTop));
      const facebook = dialog.getByRole('button', { name: 'Facebook', exact: true });
      const x = dialog.getByRole('button', { name: 'X', exact: true });
      assert.equal(await facebook.getAttribute('aria-pressed'), 'true');
      const facebookBounds = await dialog.boundingBox();
      const close = dialog.getByRole('button', { name: 'Close' });
      const closeBounds = await close.boundingBox();
      await x.click();
      assert.deepEqual(await close.boundingBox(), closeBounds);
      assert.equal(await x.getAttribute('aria-pressed'), 'true');
      assert.equal(await facebook.getAttribute('aria-pressed'), 'false');
      assert.equal(await dialog.locator('iframe').count(), 0);
      assert.equal(await dialog.getByRole('link').count(), 1);
      const profile = dialog.getByRole('link', { name: 'View latest posts on X' });
      assert.equal(await profile.getAttribute('href'), 'https://x.com/' + handle);
      assert.equal(await profile.getAttribute('target'), '_blank');
      await dialog.getByText('@' + handle, {exact:true}).waitFor();
      const refresh = dialog.getByRole('button', { name: 'Refresh', exact: true });
      assert.equal(await refresh.isVisible(), false);
      assert.deepEqual(await dialog.boundingBox(), facebookBounds);
      await dialog.getByText(/rate limit.*HTTP 429/i).waitFor();
      assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth));
      if (key === 'Close') {
        await Promise.all([page.waitForRequest('https://www.facebook.com/plugins/page.php?*'), facebook.click()]);
        assert.deepEqual(await dialog.boundingBox(), facebookBounds);
        assert.equal(await dialog.getByText(/HTTP 429/).isVisible(), false);
        await Promise.all([page.waitForRequest('https://www.facebook.com/plugins/page.php?*'), refresh.click()]);
        assert.equal(await link.getAttribute('href'), 'https://www.facebook.com/' + account);
      }
      if (key === 'Escape') await page.keyboard.press(key);
      else await dialog.getByRole('button', { name: key }).click();
      await page.locator('dialog iframe').waitFor({ state: 'detached' });
      assert.ok(await trigger.evaluate(el => el === document.activeElement));
    }
    assert.equal(requests.length, 4);
    assert.deepEqual(xRequests, []);
    // A queued close event must not tear down a newly opened dialog.
    await page.evaluate(async () => {
      const dialog = document.querySelector('#updates-dialog');
      const triggers = document.querySelectorAll('.social-feeds');
      triggers[0].click();
      const closed = new Promise(resolve => dialog.addEventListener('close', resolve, { once: true }));
      dialog.close();
      triggers[1].click();
      await closed;
    });
    assert.equal(await page.locator('#updates-dialog iframe').count(), 1);
    await context.close();
  }
});

test('camera popup pans into view after delayed image load and a taller refresh', {timeout:20000}, async t => {
  const {server, origin} = await startTestServer();
  t.after(() => { server.close(); server.closeAllConnections(); });
  const browser = await chromium.launch({executablePath:process.env.PLOWMAP_BROWSER || undefined});
  t.after(() => browser.close());
  const context = await browser.newContext({viewport:{width:1500,height:900}});
  await mockPublicServices(context, origin, []);
  await context.route('**/KingCo_Road_Alerts/MapServer/3/query?*', route => route.fulfill({
    headers:{'access-control-allow-origin':'*'},
    json:{type:'FeatureCollection',features:[{
      type:'Feature', properties:{Location:'Edge camera',ImageURL:'https://example.com/edge.jpg'},
      geometry:{type:'Point',coordinates:[-122.1,47.6]}
    }]}
  }));
  const pending = [];
  await context.route('https://example.com/edge.jpg*', route => { pending.push(route); });
  const page = await context.newPage();
  page.setDefaultTimeout(4000);
  await page.goto(origin);
  const pin = page.locator('.camera-pin').first();
  await pin.waitFor();
  await page.evaluate(async () => {
    const {map} = await import('/src/app.js');
    map.setView([47.6,-122.1], 13, {animate:false});
    map.panBy([0, Math.round(map.getSize().y/2)-220], {animate:false});
  });
  await pin.click();
  for (const height of [180, 320]) {
    if (height === 320) await page.getByText('Refresh image',{exact:true}).click();
    await page.getByText('Loading camera image…').waitFor();
    await page.waitForTimeout(350); // Let the initial Leaflet pan finish before the image arrives.
    assert.equal(pending.length,1);
    await pending.shift().fulfill({contentType:'image/svg+xml',
      body:'<svg xmlns="http://www.w3.org/2000/svg" width="320" height="'+height+'"><rect width="100%" height="100%"/></svg>'});
    await page.getByText(/Image fetched/).waitFor();
    await page.waitForTimeout(400);
    const frame = await page.locator('#map').boundingBox();
    const box = await page.locator('.leaflet-popup').boundingBox();
    assert.ok(box.y >= frame.y, 'camera clipped by '+(frame.y-box.y)+'px');
    assert.ok(box.y+box.height <= frame.y+frame.height);
    assert.equal(pending.length,0);
  }
  await page.evaluate(async () => {
    const {map} = await import('/src/app.js');
    map.panBy([-490,0], {animate:false});
  });
  await tool(page,'settings');
  await page.waitForTimeout(400);
  const popup = await page.locator('.leaflet-popup').boundingBox();
  const rail = await page.locator('#tools').boundingBox();
  assert.ok(popup.x + popup.width <= rail.x, 'dock should not clip an open camera');
  assert.equal(pending.length,0);
});

test('phone layout opens reports and map controls as separate, usable panels', { timeout: 60000 }, async t => {
  const { server, origin } = await startTestServer();
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const browser = await chromium.launch({ executablePath: process.env.PLOWMAP_BROWSER || undefined, headless: true });
  t.after(() => browser.close());
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true
  });
  await mockPublicServices(context, origin, []);
  await context.route('**/KingCo_Road_Alerts/MapServer/3/query?*', route => route.fulfill({
    contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
    body: JSON.stringify({ type: 'FeatureCollection', features: [{
      type: 'Feature', properties: { Location: 'Phone test camera', ImageURL: 'https://example.com/test.jpg' },
      geometry: { type: 'Point', coordinates: [-122.1, 47.6] }
    }] })
  }));
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => {
    // Desktop settings must not force the phone to start with panels covering the map.
    localStorage.setItem('eastside-winter-roads-sidebar-visible-v1', 'true');
    localStorage.setItem('eastside-winter-roads-legend-panel-v1', 'open');
    localStorage.setItem('eastside-winter-roads-forecast-panel-v1', 'open');
  });
  await page.goto(origin, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelector('#last-check').textContent.startsWith('Checked'));
  assert.equal(await page.locator('#sidebar').isVisible(), false);
  assert.ok(await page.isHidden('#dock'));
  assert.ok((await page.locator('#map').boundingBox()).height > 700);
  const locate = page.locator('#map-locate');
  const locationBox = await locate.boundingBox({timeout:1500});
  assert.ok(locationBox.width >= 44);
  await page.evaluate(() => {
    navigator.geolocation.getCurrentPosition = (_, fail) => fail({code:1});
  });
  await locate.click();
  assert.match(await page.locator('#map-location-status').innerText(), /permission was denied/);
  assert.equal(await locate.isEnabled(), true);
  assert.ok(await page.isHidden('#dock'));

  await tool(page,'settings');
  const basemapPicker = page.getByRole('combobox', { name: 'Map style' });
  assert.deepEqual(await basemapPicker.locator('option').evaluateAll(options => options.map(option => option.value)), ['street', 'osm', 'aerial', 'hybrid', 'terrain']);
  assert.equal(await basemapPicker.inputValue(), 'osm');
  const pickerBounds = await basemapPicker.boundingBox();
  for (const value of ['aerial', 'hybrid', 'terrain']) {
    await basemapPicker.selectOption(value);
    assert.equal(await basemapPicker.inputValue(), value);
    assert.deepEqual(await basemapPicker.boundingBox(), pickerBounds);
  }

  await tool(page,'weather');
  assert.ok((await page.locator('#dock').boundingBox()).y > 300);
  await page.waitForFunction(() => document.querySelector('#forecast-status').textContent.startsWith('Fetched'));
  await page.locator('[data-forecast-range="10"]').click();
  assert.match(await page.locator('#forecast-caption').textContent(), /Daily totals/);
  await tool(page,'layers');

  await page.locator('[data-layer="cameras"]').click();
  assert.equal(await page.locator('[data-layer="cameras"]').getAttribute('aria-pressed'), 'false');
  await page.locator('[data-layer="cameras"]').click();
  await tool(page,'reports');
  assert.equal(await page.locator('#mobile-reports-menu button').count(), 9);
  const alertMenu = page.locator('#mobile-reports-menu button').nth(1);
  assert.match(await alertMenu.innerText(), /Road & weather alerts/);
  await alertMenu.click();
  assert.equal(await page.locator('#alerts-panel').isVisible(), true);
  await page.getByRole('group',{name:'Filter alerts'}).getByRole('button',{name:'Weather'}).click();
  assert.match(await page.locator('#alert-list').innerText(), /No weather alerts/);
  await page.click('#mobile-report-back');
  assert.equal(await page.locator('#mobile-reports-menu').isVisible(), true);
  assert.equal(await page.locator('.map-wrap').evaluate(el => el.inert), false);
  await page.locator('[data-mobile-report="location-panel"]').click();
  assert.equal(await page.locator('#location-panel').isVisible(), true);
  assert.equal(await page.locator('#winter-panel').isVisible(), false);
  await page.locator('#mobile-report-back').click();
  await page.locator('[data-mobile-report="local-data-panel"]').click();
  await page.locator('#details .list-item').filter({ hasText: 'Phone test camera' }).click();
  assert.equal(await page.locator('#sidebar').isVisible(), false);
  assert.equal(await page.locator('.map-wrap').evaluate(el => el.inert), false);
  assert.match(await page.locator('.leaflet-popup-content').textContent(), /Phone test camera/);

  const osmTile = /^https:\/\/tile\.openstreetmap\.org\/\d+\/\d+\/\d+\.png$/;
  const tileRequest = page.waitForRequest(osmTile);
  await tool(page,'settings');
  await basemapPicker.selectOption('osm');
  assert.equal((await tileRequest).headers().referer, origin + '/');
  assert.deepEqual(await basemapPicker.boundingBox(), pickerBounds);
  const osmCredit = page.locator('.leaflet-control-attribution').getByRole('link', { name: 'OpenStreetMap' });
  assert.ok(await osmCredit.isVisible());
  await page.click('[data-mode]');
  assert.equal(await osmCredit.count(), 0);
  await page.click('#sidebar-toggle');
  assert.ok(await page.isVisible('#mobile-reports-menu'));
  await page.click('#sidebar-toggle');
  assert.equal(await page.locator('.leaflet-tile-pane img').count(), 0);
  await page.click('#low-data-full-map');
  assert.ok(await osmCredit.isVisible());
  await page.locator('#sidebar-toggle').click();
  await page.locator('[data-mobile-report="resources-panel"]').click();
  await page.reload({ waitUntil: 'domcontentloaded' });
  assert.ok(await page.isHidden('#dock'));
  await tool(page,'settings');

  assert.equal(await basemapPicker.inputValue(), 'osm');
  assert.ok(await osmCredit.isVisible());

  await page.setViewportSize({ width: 320, height: 568 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
  assert.equal(await page.evaluate(() => document.documentElement.scrollHeight), 568);
  await page.setViewportSize({ width: 667, height: 375 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollHeight), 375);

  await page.setViewportSize({ width: 1100, height: 700 });
  await tool(page,'reports');
  assert.equal(await page.locator('#sidebar-all').isVisible(), true);
  assert.equal(await page.locator('#mobile-reports-menu').isVisible(), false);
  await tool(page,'settings');
  const desktopPickerBounds = await basemapPicker.boundingBox();
  await basemapPicker.selectOption('street');
  assert.equal(await osmCredit.count(), 0);
  assert.deepEqual(await basemapPicker.boundingBox(), desktopPickerBounds);
  await page.reload();
  await tool(page,'settings');
  assert.equal(await basemapPicker.inputValue(), 'street');
  const before = await page.evaluate(async () => {
    const { map } = await import(document.querySelector('script[type=module]').src);
    window.testViewResets = 0;
    map.on('viewreset', () => window.testViewResets++);
    return { center: map.getCenter(), zoom: map.getZoom() };
  });
  await page.click('#dock-close');
  await tool(page,'reports');
  const after = await page.evaluate(async () => {
    const { map } = await import(document.querySelector('script[type=module]').src);
    return { center: map.getCenter(), zoom: map.getZoom(), resets: window.testViewResets };
  });
  assert.equal(after.resets, 0);
  assert.equal(after.zoom, before.zoom);
  assert.ok(Math.abs(after.center.lat - before.center.lat) < .001);
  assert.ok(Math.abs(after.center.lng - before.center.lng) < .001);
  assert.deepEqual(errors, []);
});

test('low data prioritizes nearby outages, preserves cached reports offline, and saves provider choices by mode', { timeout: 60000 }, async t => {
  const { server, origin } = await startTestServer();
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const browser = await chromium.launch({ executablePath: process.env.PLOWMAP_BROWSER || undefined, headless: true });
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 410, height: 800 }, isMobile: true, hasTouch: true });
  await mockPublicServices(context, origin, []);
  const page = await context.newPage();
  const requests = [];
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => {
    if (!request.url().startsWith(origin)) requests.push(request.url());
  });
  await page.addInitScript(() => {
    if (localStorage.getItem('eastside-winter-roads-low-data-v1') === null) {
      localStorage.setItem('eastside-winter-roads-low-data-v1', 'true');
      localStorage.setItem('eastside-winter-roads-view-v1', JSON.stringify({
        startup: 'saved', saved: { lat: 47.61, lng: -122.1, zoom: 13 }
      }));
      localStorage.setItem('eastside-winter-roads-providers-v1-full', JSON.stringify(['countyAlerts']));
    }
  });
  function outage(id, name, lat, lng, customers) {
    return { DataProvider: {
      PointOfInterest: { Id: id, Title: name, MapType: 'Outage', Latitude: lat, Longitude: lng },
      Attributes: [{ RefName: 'Customers impacted', Value: String(customers) },
        { RefName: 'Est. Restoration time', Value: 'Tomorrow 8 AM' }]
    }, Polygon: [] };
  }
  let releaseOutages;
  let startOutages;
  const started = new Promise(resolve => { startOutages = resolve; });
  const blocked = new Promise(resolve => { releaseOutages = resolve; });
  t.after(releaseOutages);
  await context.route('**/richardsondev/pse-outages/**', async route => {
    startOutages();
    await blocked;
    return route.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({ LastUpdated: new Date().toISOString(), PseMap: [
        outage(1, 'Nearby example', 47.611, -122.10, 29),
        outage(2, 'Distant example', 47.81, -121.10, 600)
      ] }) });
  });
  await page.goto(origin, { waitUntil: 'domcontentloaded' });
  await started;
  assert.equal(await page.locator('#low-data-view').isVisible(), true);
  assert.equal(await page.locator('.ascii-plow').isVisible(), true);
  assert.equal(requests.some(url => /KingCo_Road_Alerts|TravelInfoRoadAlerts|\/Alerts\/FeatureServer/.test(url)), false);
  releaseOutages();
  await page.waitForFunction(() => document.querySelector('#last-check').textContent.startsWith('Checked') &&
    document.querySelector('#low-data-status').textContent.startsWith('Selected sources'));
  assert.match(await page.locator('#low-outage-list').textContent(), /Nearby example.*29 customers affected/);
  assert.match(await page.locator('#low-outage-list').textContent(), /Estimated restoration Tomorrow 8 AM/);
  assert.doesNotMatch(await page.locator('#low-outage-list').textContent(), /Distant example/);
  assert.equal(await page.locator('#low-outage-list a').count(), 0);
  assert.equal(await page.locator('#low-outage-status a').count(), 2);
  assert.match(await page.textContent('#low-outage-status'), /PSE outages · third-party mirror/);
  assert.equal(requests.some(url => /open-meteo|BaseMaps|SnowRoutes|LiGOplowdata|\/Cameras\/|TravelInfoCamerasWeather/i.test(url)), false);

  await tool(page,'settings');
  await page.locator('#providers-toggle').click();
  assert.equal(await page.locator('#providers-dialog').isVisible(), true);
  await page.locator('#provider-options input[value="tannerOutages"]').uncheck();
  await page.locator('#provider-options input[value="stateAlerts"]').uncheck();
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await page.waitForFunction(() => !document.querySelector('#refresh').disabled);
  requests.length = 0;
  await page.locator('#refresh').click();
  await page.waitForFunction(() => !document.querySelector('#refresh').disabled && document.querySelector('#last-check').textContent.startsWith('Checked'));
  assert.equal(requests.some(url => /outagemap-data\.cloud\.coop|TravelInfoRoadAlerts/.test(url)), false);
  assert.ok(requests.some(url => /richardsondev\/pse-outages/.test(url)));
  assert.ok(requests.some(url => /KingCo_Road_Alerts/.test(url)));

  // Switching back to the full map restores its separate provider selection.
  requests.length = 0;
  await page.getByRole('button', { name: 'View Nearby example on map' }).click();
  assert.equal(await page.locator('#low-data-view').isVisible(), false);
  assert.match(await page.locator('.leaflet-popup-content').textContent(), /Nearby example.*29 customers affected/);
  assert.match(await page.locator('.leaflet-popup-content').textContent(), /Tomorrow 8 AM/);
  assert.equal(await page.locator('.leaflet-popup-content a').textContent(), 'View official outage map');
  await page.waitForFunction(() => !document.querySelector('#refresh').disabled);
  await tool(page,'settings');
  await page.locator('#providers-toggle').click();
  assert.equal(await page.locator('#provider-options input[value="countyAlerts"]').isChecked(), true);
  assert.equal(await page.locator('#provider-options input[value="pseOutages"]').isChecked(), false);
  assert.equal(await page.locator('#provider-options input[value="forecast"]').isChecked(), false);
  await page.locator('#providers-cancel').click();
  await page.click('[data-mode]');
  await page.waitForFunction(() => !document.querySelector('#refresh').disabled);
  await tool(page,'settings');
  await page.locator('#providers-toggle').click();
  assert.equal(await page.locator('#provider-options input[value="pseOutages"]').isChecked(), true);
  assert.equal(await page.locator('#provider-options input[value="tannerOutages"]').isChecked(), false);
  await page.locator('#providers-cancel').click();

  // The local app still opens if the machine has lost internet. Only stored reports are used.
  await page.addInitScript(() => Object.defineProperty(navigator, 'onLine', { get: () => false }));
  requests.length = 0;
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelector('#low-data-status').textContent.includes('Offline') &&
    document.querySelector('#low-outage-list').textContent.includes('Nearby example'));
  assert.match(await page.locator('#low-outage-status').textContent(), /Cached/);
  assert.equal(requests.length, 0);
  assert.deepEqual(errors, []);
});

test('addresses resolve or offer local choices, and low data uses device or built-in locations', { timeout: 30000 }, async t => {
  const { server, origin } = await startTestServer();
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const browser = await chromium.launch({ executablePath: process.env.PLOWMAP_BROWSER || undefined });
  t.after(() => browser.close());
  const context = await browser.newContext({
    geolocation: { latitude: 47.52, longitude: -122.21 }, permissions: ['geolocation']
  });
  await mockPublicServices(context, origin, []);
  const page = await context.newPage();
  const lookups = [];
  page.on('request', request => {
    if (/findAddressCandidates|geocoding-api/.test(request.url())) lookups.push(request.url());
  });
  const match = { address: '400 BROAD ST, Seattle, WA, 98109', score: 100, location: { x: -122.3493, y: 47.6205 } };
  await context.route('**/findAddressCandidates?*', route => {
    const input = new URL(route.request().url()).searchParams.get('SingleLine');
    if (input === '999 Missing') return route.abort();
    const candidates = input === '400 Broad St' ? [match] : [match, { ...match, address: 'Second choice' }];
    return route.fulfill({ json: { candidates }, headers: { 'access-control-allow-origin': '*' } });
  });
  await page.goto(origin);
  await tool(page,'reports');
  async function search(value) {
    await page.fill('#city-input', value);
    await page.click('#city-go');
    await page.waitForFunction(() => !document.querySelector('#city-go').disabled);
  }
  await search('400 Broad St');
  assert.equal(await page.inputValue('#city-input'), match.address);
  await page.click('#save-view');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('eastside-winter-roads-view-v1')).saved);
  assert.equal(saved.zoom, 16);
  assert.equal(saved.lat, match.location.y);
  await search('123 Main St');
  assert.equal(await page.locator('#address-choices button').count(), 2);
  await page.click('#address-choices button:last-child');
  assert.equal(await page.inputValue('#city-input'), 'Second choice');
  await search('999 Missing');
  assert.ok(await page.isVisible('#city-fallback'));
  await page.selectOption('#city-fallback', 'Bellevue');
  assert.equal(await page.inputValue('#city-input'), 'Bellevue');
  await page.click('#low-data-toggle');
  assert.ok(await page.isHidden('#city-form'));
  await tool(page,'reports');
  await page.selectOption('#city-fallback', 'Redmond');
  await page.waitForFunction(() => document.querySelector('#low-data-context').textContent.startsWith('Redmond'));
  await page.click('#low-locate');
  await page.waitForFunction(() => document.querySelector('#low-data-context').textContent.includes('47.520, -122.210'));
  assert.equal(lookups.length, 3);
  await page.click('#restore-view');
  await page.waitForFunction(() => document.querySelector('#low-data-context').textContent.startsWith('Saved view'));
});

test('header starts with one centered, stationary vehicle and moves only on click', async t => {
  const { server, origin } = await startTestServer();
  t.after(() => { server.close(); server.closeAllConnections(); });
  const browser = await chromium.launch({ executablePath: process.env.PLOWMAP_BROWSER || undefined });
  t.after(() => browser.close());
  const context = await browser.newContext({ reducedMotion: 'no-preference' });
  await mockPublicServices(context, origin, []);
  const page = await context.newPage();
  await page.goto(origin);
  const truck = page.locator('#pixel-plow');
  const center = () => truck.evaluate(el => {
    const box = el.getBoundingClientRect();
    return box.x + box.width / 2;
  });
  assert.equal(await truck.getAttribute('aria-pressed'), 'true');
  assert.equal(await truck.locator('.plow-unit').count(), 1);
  assert.equal((await truck.locator('.snow-bank').boundingBox()).width, 0);
  for (const width of [1280, 761, 320, 375]) {
    await page.setViewportSize({width, height: 800});
    const [header, title, lane, refresh, tools] = await Promise.all(
      ['header','header h1','.plow-lane','#refresh','#health'].map(selector => page.locator(selector).boundingBox()));
    assert.ok(title.x + title.width <= lane.x && lane.x + lane.width <= refresh.x, 'lane fits between title and Refresh');
    assert.ok(title.y >= lane.y && title.y + title.height <= lane.y + lane.height);
    assert.ok(Math.abs(await center() - (lane.x + lane.width / 2)) < 1);
    assert.ok(header.height <= 106 && tools.height <= 44, JSON.stringify({width,header,tools}));
  }
  const skyline = page.locator('.plow-lane canvas');
  await page.emulateMedia({colorScheme:'light'});
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'light');
  const day = await skyline.evaluate(canvas => canvas.toDataURL());
  await page.emulateMedia({colorScheme:'dark'});
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark', null, {timeout:2000});
  assert.notEqual(await skyline.evaluate(canvas => canvas.toDataURL()), day);
  await truck.click({button:'right'});
  assert.equal(await page.inputValue('#plow-speed'), '0');
  assert.equal(await page.inputValue('#plow-snow'), '0');
  await page.click('#plow-dialog .primary');
  await page.reload();
  assert.equal(await truck.evaluate(el => el.getAnimations()[0].playbackRate), 0);
  await truck.click();
  await page.waitForFunction(() => document.querySelector('#pixel-plow').getBoundingClientRect().left > innerWidth / 2 - 25, null, {timeout:2000});
  await truck.press('Enter');
  assert.equal(await truck.getAttribute('aria-pressed'), 'true');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.waitForTimeout(100);
  assert.equal(await truck.getAttribute('aria-pressed'), 'true');
});

test('After Hours is isolated behind both garage secrets and supports local play', async t => {
  const {server,origin} = await startTestServer();
  t.after(() => {server.close();server.closeAllConnections();});
  const browser = await chromium.launch({executablePath:process.env.PLOWMAP_BROWSER || undefined});
  t.after(() => browser.close());
  const context = await browser.newContext();
  await mockPublicServices(context,origin,[]);
  const page = await context.newPage();
  page.setDefaultTimeout(4000);
  const raceLoads = [];
  page.on('request', r => { if (/after-hours|racing|race-art/.test(r.url())) raceLoads.push(r.url()); });
  await page.goto(origin);
  const garage = () => page.click('#pixel-plow',{button:'right'});
  const link = page.locator('#after-hours');
  await garage();
  assert.equal(await link.isVisible(),false);
  for (let i=0;i<4;i++) await page.click('#plow-title');
  assert.equal(await link.isVisible(),false);
  await page.click('#plow-title');
  assert.ok(await link.isVisible());
  assert.deepEqual(raceLoads,[]);
  await page.reload();
  await garage();
  const code = ['ArrowUp','ArrowUp','ArrowDown','ArrowDown','ArrowLeft','ArrowRight','ArrowLeft','ArrowRight','b','a'];
  await page.focus('#plow-url');
  for (const key of code) await page.keyboard.press(key);
  assert.equal(await link.isVisible(),false);
  await page.focus('#plow-title');
  for (const key of code) await page.keyboard.press(key);
  assert.ok(await link.isVisible());
  await link.click();
  await page.waitForURL('**/after-hours.html');
  await page.locator('#circuit option').first().waitFor({state:'attached'});
  assert.deepEqual(raceLoads.map(url => new URL(url).pathname).sort(),
    ['/after-hours.html','/src/after-hours.js','/src/race-art.js','/src/racing.js']);
  assert.equal(await page.locator('#circuit option').count(),20);
  assert.equal(await page.locator('#difficulty').count(),1);
  assert.equal(await page.inputValue('#difficulty'),'normal');
  await page.selectOption('#difficulty','hard');
  await page.reload();
  assert.equal(await page.inputValue('#difficulty'),'hard');
  await page.selectOption('#race-type','trial');
  assert.ok(await page.isHidden('#difficulty'));
  await page.selectOption('#race-type','quick');
  await page.selectOption('#circuit', {label:'Alki Beach'});
  assert.equal(await page.locator('#course-name').textContent(), 'Alki Beach');
  assert.equal(await page.inputValue('#bots'),'3');
  await page.selectOption('#players','2');
  assert.equal(await page.inputValue('#bots'),'2');
  assert.equal(await page.locator('#bots option[value="3"]').count(),0);
  await page.selectOption('#players','1');
  assert.equal(await page.inputValue('#bots'),'3');
  await page.selectOption('#race-type','cup');
  assert.equal(await page.locator('#cup option').count(),5);
  await page.evaluate(()=>localStorage.setItem('plowmap-after-hours-cup-v1:cascade',JSON.stringify({place:2,total:12})));
  await page.selectOption('#cup','cascade');
  assert.doesNotMatch(await page.innerText('#best'),/12 pts/);
  await page.selectOption('#difficulty','normal');
  assert.match(await page.innerText('#best'),/12 pts/);
  await page.selectOption('#difficulty','easy');
  assert.doesNotMatch(await page.innerText('#best'),/12 pts/);
  assert.equal(await page.locator('#course-name').textContent(),'Rattlesnake Ridge');
  assert.ok(await page.isDisabled('#bots'));
  await page.click('#start');
  assert.equal(await page.locator('#standings li').count(),4);
  assert.match(await page.locator('#mode').innerText(),/Cascade Cup.*1\/4/);
  await page.click('#setup-again');
  await page.selectOption('#race-type','quick');
  await page.selectOption('#players','2');
  await page.selectOption('#bots','0');
  assert.ok(await page.isHidden('#difficulty'));
  await page.click('#start');
  assert.equal(await page.locator('#standings li').count(),2);
  await page.keyboard.down('w');
  await page.keyboard.down('ArrowUp');
  await page.waitForFunction(() => document.querySelectorAll('#standings li[data-moving="true"]').length === 2, null, {timeout:6500});
  await page.keyboard.up('w');
  await page.keyboard.up('ArrowUp');
  await page.keyboard.down('Enter');
  await page.keyboard.press('Escape');
  await page.keyboard.down('Enter'); // repeat from P2 drifting must not activate Resume
  await page.keyboard.up('Enter');
  assert.ok(await page.locator('#resume').isVisible());
  await page.click('#setup-again');
  await page.selectOption('#players','1');
  await page.click('#start');
  await page.getByText('Time trial',{exact:true}).waitFor();
  assert.equal(await page.locator('#standings li').count(),1);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await page.locator('#resume').waitFor();
});

test('season resumes into the workshop with independent upgrades and a stock fallback', async t => {
  const {server,origin}=await startTestServer();
  t.after(()=>{server.close();server.closeAllConnections();});
  const browser=await chromium.launch({executablePath:process.env.PLOWMAP_BROWSER || undefined});
  t.after(()=>browser.close());
  const context=await browser.newContext({viewport:{width:360,height:800}});
  const page=await context.newPage();
  await page.goto(origin+'/after-hours.html');
  assert.equal(await page.locator('#race-type option[value=season]').count(),1);
  await page.evaluate(async()=>{
    const {newGarage}=await import('/src/racing.js');
    const garages=[newGarage(),newGarage()];
    garages[0].wrenches=2;
    garages[1].wrenches=2;
    localStorage.setItem('plowmap-after-hours-season-v1',JSON.stringify({
      players:['golf','golf'],difficulty:'easy',garages,results:[[0,2,1,3]]
    }));
  });
  await page.reload();
  await page.click('#continue-season');
  const stale=await page.context().newPage();
  await stale.goto(origin+'/after-hours.html');
  await stale.click('#continue-season');
  await stale.evaluate(()=>{
    const original=Storage.prototype.setItem;
    Storage.prototype.setItem=function() {
      Storage.prototype.setItem=original;
      throw new Error('temporary storage failure');
    };
  });
  await stale.click('#workshop-p2');
  await stale.click('[data-part=turbo]');
  assert.match(await stale.innerText('#checkpoint'),/unavailable/);
  await stale.click('#workshop-p1');
  await page.click('[data-part=tires]');
  await stale.click('[data-part=engine]');
  assert.match(await stale.innerText('#checkpoint'),/another tab/);
  assert.match(await page.innerText('[data-part=tires]'),/1\/5/);
  await page.reload();
  await page.click('#continue-season');
  assert.match(await page.innerText('[data-part=tires]'),/1\/5/);
  await page.click('#workshop-p2');
  assert.match(await page.innerText('[data-part=tires]'),/0\/5/);
  assert.ok(await page.isEnabled('[data-part=tires]'));
  await page.click('#next-race');
  assert.match(await page.innerText('#mode'),/2\/20.*Easy/);
  assert.equal(await page.innerText('#course-name'),'Carnation Farms');
  await page.click('#setup-again');
  await page.selectOption('#race-type','trial');
  assert.ok(await page.isHidden('#workshop'));
  assert.ok(await page.isHidden('#difficulty'));
});

for (const season of [false,true]) test(season ? 'all 20 races bank pickups once, save results and clear the season' :
  'a full Grand Prix scores once per round and retains a session record without storage', async t => {
  const {server,origin} = await startTestServer();
  t.after(() => {server.close();server.closeAllConnections();});
  const browser = await chromium.launch({executablePath:process.env.PLOWMAP_BROWSER || undefined});
  t.after(() => browser.close());
  const page = await browser.newPage({viewport:{width:390,height:844}});
  if (!season) await page.addInitScript(() => {
    Storage.prototype.setItem = () => { throw new Error('storage blocked'); };
  });
  await page.goto(origin+'/after-hours.html');
  await page.selectOption('#race-type',season?'season':'cup');
  if (!season) await page.selectOption('#cup','sound');
  // Drive the unmodified controller with key events and a manual frame clock.
  // A parallel simulation gives our test driver a position to steer from.
  const result = await page.evaluate(async season => {
    const {cups,ranking,startRace,step,dt,tuneSeason} = await import('/src/racing.js');
    const cup = season ? {tracks:cups.flatMap(c=>c.tracks)} : cups.find(c=>c.id==='sound');
    const checkpoint=()=>JSON.parse(localStorage.getItem('plowmap-after-hours-season-v1'));
    let collected=0;
    const get = id=>document.getElementById(id);
    // Fixed season seed so the pickup/banking assertion is repeatable.
    if (season) Math.random=()=>.314159;
    let tick=0, nextFrame, grid;
    performance.now=()=>tick*dt*1000;
    window.requestAnimationFrame=callback=>{ nextFrame=callback; return 1; };
    const advance = ticks=>{ tick+=ticks; nextFrame(performance.now()+.01); };
    const rounds=[];
    for (const [round,track] of cup.tracks.entries()) {
      get(round?'next-race':'start').click();
      const mirror=startRace(track,['skyline'],['wrx','bronco','evo'],grid);
      if (season) {
        tuneSeason(mirror,checkpoint().garages,round,checkpoint().seed);
        if (round===19) localStorage.setItem('plowmap-after-hours-cup-v1:season-20',JSON.stringify({place:1,total:100}));
        if (round===2) get('restart').click();
      }
      const car=mirror.cars[0];
      const keys=new Set();
      function press(code,on) {
        if (on===keys.has(code)) return;
        document.body.dispatchEvent(new KeyboardEvent(on?'keydown':'keyup',{code,bubbles:true}));
        if(on) keys.add(code); else keys.delete(code);
      }
      for(let i=0;i<30;i++) advance(12);
      advance(1);
      for(let i=0;i<3000&&!car.finish;i++) {
        const goal=track.at(car.progress+10);
        const steer=Math.sign(Math.sin(Math.atan2(goal.y-car.y,goal.x-car.x)-car.angle));
        const gas=car.speed<180?1:0;
        press('KeyW',!!gas); press('KeyA',steer<0); press('KeyD',steer>0);
        advance(6);
        for(let j=0;j<6;j++) step(mirror,[{gas,steer}]);
      }
      grid=ranking(mirror).map(c=>c.index);
      if (!car.finish || get('cup-results').hidden) throw new Error('Unfinished: '+track.name);
      if (season && round<19) {
        if (checkpoint().results[round].join()!==grid.join()) throw new Error('Wrong finish order: '+track.name);
        collected+=car.collected.size;
        if (checkpoint().garages[0].wrenches!==collected) throw new Error('Wrong balance: '+track.name);
      }
      rounds.push([...get('scores').rows].reduce((sum,row)=>sum+Number(row.lastChild.textContent),0));
    }
    const podium = get('podium').children.length;
    if (!season) get('restart').click();
    return {rounds,podium,collected,save:checkpoint(),mode:get('mode').textContent,record:get('best').textContent};
  },season);
  assert.deepEqual(result.rounds,Array.from({length:season?20:4},(_,i)=>11*(i+1)));
  assert.equal(result.podium,3);
  if (season) {
    assert.ok(result.collected>0);
    assert.equal(result.save,null);
    assert.match(result.record,/#1 · 100 pts/);
    assert.match(result.mode,/Interchange Cup.*20\/20/);
  } else assert.match(result.mode,/Sound Cup.*1\/4/);
  assert.match(result.record,/#\d · \d+ pts/);
});

test('garage collections preview and apply unique local sprites, icons and ASCII without changing the parked truck on cancel', async t => {
  const { server, origin } = await startTestServer();
  t.after(() => { server.close(); server.closeAllConnections(); });
  const browser = await chromium.launch({ executablePath: process.env.PLOWMAP_BROWSER || undefined });
  t.after(() => browser.close());
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  await mockPublicServices(context, origin, []);
  const page = await context.newPage();
  page.setDefaultTimeout(3000);
  await page.goto(origin);
  const truck = page.locator('#pixel-plow');
  const open = () => truck.click({button:'right'});
  await open();
  const groups = await page.locator('#plow-style optgroup').evaluateAll(groups =>
    groups.map(group => [group.label, [...group.children].map(option => option.value)]));
  assert.deepEqual(groups.map(([name, ids]) => [name, ids.length]), [['Underground',8],['All-weather',7],['Special edition',1]]);
  const images = new Set(), ascii = new Set();
  const preview = page.locator('#plow-preview');
  const icon = page.locator('link[rel=icon]');
  for (const id of groups.flatMap(([, ids]) => ids)) {
    const before = await icon.getAttribute('href');
    await page.selectOption('#plow-style', id);
    const image = await preview.evaluate(async img => { await img.decode(); return img.src; });
    assert.match(image, /^data:image\/svg/);
    assert.equal(await icon.getAttribute('href'), before);
    await page.click('#plow-dialog .primary');
    assert.equal(await truck.locator('img').getAttribute('src'), image);
    assert.equal(await icon.getAttribute('href'), image);
    images.add(image);
    ascii.add(await truck.locator('.ascii-plow').textContent());
    await open();
  }
  assert.equal(images.size,16);
  assert.equal(ascii.size,16);
  await page.selectOption('#plow-style','plow');
  await page.click('#plow-cancel');
  await page.reload();
  await open();
  assert.equal(await page.inputValue('#plow-style'), 'sr5');
  assert.equal(await preview.getAttribute('src'), await icon.getAttribute('href'));
  const leader = await icon.getAttribute('href');
  await page.press('#plow-count', 'End');
  const trailers = page.locator('#plow-followers select');
  assert.equal(await trailers.count(), 5);
  await trailers.first().selectOption('skyline');
  await trailers.nth(1).selectOption('snowcat');
  await trailers.last().selectOption('train');
  await page.press('#plow-count', 'Home');
  await page.press('#plow-count', 'End');
  assert.equal(await trailers.last().inputValue(), 'train');
  await page.click('#plow-dialog .primary');
  await page.reload();
  const convoy = await truck.locator('img').evaluateAll(nodes => nodes.map(n => n.src));
  assert.equal(convoy.length,6);
  assert.deepEqual(convoy.slice(1,3), [leader,leader]);
  assert.equal(convoy[5], leader);
  assert.equal(new Set(convoy).size, 4);
  await page.setViewportSize({width:320,height:640});
  const parked = await truck.boundingBox();
  const lane = await page.locator('.plow-lane').boundingBox();
  assert.ok(parked.x >= lane.x && parked.x + parked.width <= lane.x + lane.width, JSON.stringify({parked,lane}));
  assert.equal(await icon.getAttribute('href'),leader);
  await open();
  assert.equal(await trailers.first().inputValue(),'skyline');
  assert.equal(await trailers.nth(1).inputValue(),'snowcat');
  await page.click('#plow-reset');
  await page.press('#plow-count','End');
  assert.equal(await trailers.first().inputValue(),'follow');
  await page.selectOption('#plow-style','sr5');
  await trailers.first().selectOption('custom');
  await page.setInputFiles('#plow-file', path.join(root, 'snowplow.png'));
  assert.equal(await page.inputValue('#plow-style'), 'sr5');
  await page.press('#plow-count','Home');
  await page.click('#plow-dialog .primary');
  await page.locator('#plow-dialog').waitFor({state:'hidden'});
  await page.reload();
  await open();
  await page.press('#plow-count','End');
  assert.equal(await trailers.first().inputValue(),'custom');
  assert.equal(await page.locator('#plow-followers img').first().isVisible(),true);
  await page.click('#plow-dialog .primary');
  await page.locator('#plow-dialog').waitFor({state:'hidden'});
  await page.reload();
  assert.match(await truck.locator('img').nth(4).getAttribute('src'), /^data:image\/png/);
  assert.equal(await truck.locator('img').last().getAttribute('src'), leader);
  assert.equal(await icon.getAttribute('href'), leader);
  await tool(page,'reports');
  await page.click('#low-data-toggle');
  const text = await truck.locator('.ascii-plow').allTextContents();
  assert.equal(text[0], text[5]);
  assert.notEqual(text[4], text[5]);
  await open();
  await page.fill('#plow-url', origin + '/snowplow.png');
  await page.click('#plow-dialog .primary');
  await page.getByText(/Leave Low data to load an image URL/).waitFor();
});

test('paused plow garage saves custom images and built-in vehicles in a convoy, and supports reset', { timeout: 30000 }, async t => {
  const { server, origin } = await startTestServer();
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const browser = await chromium.launch({ executablePath: process.env.PLOWMAP_BROWSER || undefined });
  t.after(() => browser.close());
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  await mockPublicServices(context, origin, []);
  const page = await context.newPage();
  await page.goto(origin);
  const truck = page.locator('#pixel-plow');
  const garage = page.locator('#plow-dialog');
  await truck.click({ button: 'right' });
  await page.setInputFiles('#plow-file', path.join(root, 'snowplow.png'));
  await page.press('#plow-count', 'ArrowRight');
  await page.press('#plow-snow', 'End');
  await page.press('#plow-speed', 'End');
  await garage.locator('.primary').click();
  await garage.waitFor({ state: 'hidden' });
  await page.reload();
  assert.equal(await truck.locator('img').count(), 2);
  assert.match(await truck.locator('img').first().getAttribute('src'), /^data:image\/png/);
  assert.equal(await truck.evaluate(t => t.getAnimations()[0].playbackRate), 3);
  assert.equal(await truck.getAttribute('aria-pressed'), 'true');
  assert.ok((await truck.locator('.snow-bank').boundingBox()).width > 0);
  await truck.click({ button: 'right' });
  await page.fill('#plow-url', origin + '/snowplow.png');
  await garage.locator('.primary').click();
  await garage.waitFor({ state: 'hidden' });
  assert.equal(await truck.locator('img').first().getAttribute('src'), origin + '/snowplow.png');
  await truck.click({ button: 'right' });
  await page.selectOption('#plow-style', 'train');
  await garage.locator('.primary').click();
  await page.reload();
  const trainImage = await truck.locator('img').first().getAttribute('src');
  assert.match(trainImage, /^data:image\/svg/);
  assert.equal(await page.locator('link[rel=icon]').getAttribute('href'),trainImage);
  await truck.click({ button: 'right' });
  assert.equal(await page.locator('#plow-style option[value="golf"]').count(), 1);
  await page.selectOption('#plow-style', 'golf');
  await garage.locator('.primary').click();
  await garage.waitFor({ state: 'hidden' });
  await page.reload();
  const golfImages = truck.locator('img');
  assert.equal(await golfImages.count(), 2);
  const golfImage = await golfImages.first().getAttribute('src');
  assert.match(golfImage, /^data:image\/svg/);
  assert.notEqual(golfImage, trainImage);
  assert.equal(await page.locator('link[rel=icon]').getAttribute('href'),golfImage);
  assert.ok(await golfImages.first().evaluate(async img => { await img.decode(); return img.naturalWidth > 0; }));
  await tool(page,'reports');
  await page.click('#low-data-toggle');
  const ascii = truck.locator('.ascii-plow').first();
  assert.ok(await ascii.isVisible());
  assert.match(await ascii.textContent(), /_o_+o_/);
  await page.click('#low-data-full-map');
  await truck.click({ button: 'right' });
  assert.equal(await page.inputValue('#plow-style'), 'golf');
  await page.click('#plow-reset');
  assert.equal(await page.inputValue('#plow-speed'), '0');
  await garage.locator('.primary').click();
  assert.equal(await truck.locator('img').count(), 1);
  assert.equal(await page.locator('link[rel=icon]').getAttribute('href'),'snowplow.png');
  assert.equal(await truck.getAttribute('aria-pressed'), 'true');
  await truck.click();
  assert.equal(await truck.getAttribute('aria-pressed'), 'false');
});

test('Link shows shared stations, filters expired and unrelated alerts, and supports the legend', { timeout: 30000 }, async t => {
  const { server, origin } = await startTestServer();
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const browser = await chromium.launch({ executablePath: process.env.PLOWMAP_BROWSER || undefined });
  t.after(() => browser.close());
  const context = await browser.newContext();
  await mockPublicServices(context, origin, []);
  const now = Math.floor(Date.now() / 1000);
  function notice(route, title, end) {
    return { alert: {
      informed_entity: [{ route_id: route }], active_period: [{ end }],
      header_text: { translation: [{ language: 'en', text: title }] }
    } };
  }
  const stationAlert = notice('100479', 'Elevator closed', now + 30);
  stationAlert.alert.informed_entity = [{ stop_id: '1108' }, { stop_id: '1121' }, { stop_id: 'C03' }];
  const future = notice('2LINE', 'Planned work', now + 900);
  future.alert.active_period[0].start = now + 300;
  await context.route('**/alerts_pb.json', route => route.fulfill({
    headers: { 'access-control-allow-origin': '*' },
    json: { header: { timestamp: now }, entity: [
      notice('100479', 'Example change', now + 900), notice('2LINE', 'Expired change', now - 5),
      notice('SNDR_EV', 'Other service', now + 900), stationAlert, future,
      notice('2LINE', 'Elevator returned to service', now + 900)
    ] }
  }));
  const page = await context.newPage();
  await page.clock.install({time: now * 1000});
  await page.goto(origin);
  await page.waitForFunction(() => !document.querySelector('#refresh').disabled);
  await tool(page,'reports');
  await page.click('#rail-panel > summary');
  assert.deepEqual(await page.locator('#rail-notices summary').allTextContents(), [
    '⚠️ 1 Line · Line-wide · Example change', '⚠️ 1 Line · 2 Line · Westlake · Elevator closed',
    'Upcoming · 2 Line · Line-wide · Planned work', 'Update · 2 Line · Line-wide · Elevator returned to service'
  ]);
  assert.match(await page.locator('#rail-summary').textContent(), /⚠️ 2 · 1 upcoming/);
  assert.match(await page.locator('[data-rail-line="1"]').textContent(), /⚠️ 1/);
  assert.doesNotMatch(await page.locator('[data-rail-line="2"]').textContent(), /⚠️/);
  await tool(page,'layers');
  await page.click('[data-layer="rail"]');
  assert.equal((await page.getAttribute('[data-layer=rail]','aria-pressed')==='true'), false);
  assert.equal(await page.locator('.link-station').count(), 0);
  await tool(page,'reports');
  await page.click('[data-rail-line="2"]');
  assert.equal((await page.getAttribute('[data-layer=rail]','aria-pressed')==='true'), true);
  const station = page.locator('.link-station.rail-warning[title^="Westlake Station"]');
  await station.waitFor();
  await page.selectOption('#rail-station', 'Westlake');
  await station.locator('span').waitFor();
  assert.equal(await station.textContent(), 'Westlake');
  assert.equal(await page.locator('.leaflet-popup-content a').count(), 2);
  assert.match(await page.locator('.leaflet-popup-content').textContent(), /Elevator closed/);
  await page.clock.fastForward(35000);
  assert.equal(await page.locator('.leaflet-popup-content').filter({hasText:'Elevator closed'}).count(), 0);
  assert.match(await page.locator('#rail-summary').textContent(), /⚠️ 1 · 1 upcoming/);
  await context.setOffline(true);
  await page.locator('#low-data-view').waitFor();
  await tool(page,'reports');
  assert.match(await page.innerText('[data-rail-line="1"]'), /full map/i);
  assert.match(await page.locator('#rail-station option').first().textContent(), /full map/i);
  await tool(page,'settings');
  await page.click('#providers-toggle');
  await page.check('[value=railAlerts]');
  await page.getByRole('button',{name:'Apply',exact:true}).click();
  await page.locator('#low-other-status').getByText(/Sound Transit service alerts.*3 records/).waitFor({timeout:3000});
  await page.clock.fastForward(900000);
  await page.locator('#low-other-status').getByText(/Sound Transit service alerts.*0 records/).waitFor({timeout:3000});
});

test('hidden rail and outage feeds pause independently of low data, and train badges follow icon size', { timeout: 30000 }, async t => {
  const { server, origin } = await startTestServer();
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const browser = await chromium.launch({ executablePath: process.env.PLOWMAP_BROWSER || undefined });
  t.after(() => browser.close());
  const context = await browser.newContext();
  await mockPublicServices(context, origin, []);
  await context.route('**/api/link-positions.json', route => route.fulfill({ json: {
    entity: [
      ['100479', '623', 0], ['100479', '623', 1],
      ['2LINE', 'E07-T2', 0], ['2LINE', 'E07-T2', 1], ['100479', '623', undefined]
    ].map(([route_id, stop_id, direction_id], i) => ({ vehicle: {
      trip: { route_id, trip_id: String(i), direction_id }, stop_id,
      timestamp: Math.floor(Date.now() / 1000), position: { latitude: 47.61, longitude: -122.33 }
    } }))
  } }));
  const page = await context.newPage();
  const urls = [];
  page.on('request', request => urls.push(request.url()));
  await page.addInitScript(() => localStorage.setItem('eastside-winter-roads-layer-visibility-v1',
    JSON.stringify({ rail: false, pseOutages: false, tannerOutages: false })));
  await page.goto(origin);
  const idle = () => page.waitForFunction(() => !document.querySelector('#refresh').disabled);
  await idle();
  const hidden = /link-positions|Sound_Transit_Link_Light_|alerts_pb|pse-outages|outagemap-data/;
  assert.deepEqual(urls.filter(url => hidden.test(url)), []);
  await tool(page,'layers');
  await page.click('[data-layer="rail"]');
  const byDirection = direction => page.locator(`.link-train[aria-label*="${direction}"]`);
  const train = byDirection('Southbound');
  const arrowhead = badge => badge.locator('.train-heading');
  const arrowheadSize = badge => arrowhead(badge).evaluate(el => getComputedStyle(el).fontSize);
  assert.equal(await arrowheadSize(train), '9.6px');
  for (const [direction, glyph] of [
    ['Southbound', '▾'], ['Northbound', '▴'], ['Eastbound', '▸'], ['Westbound', '◂']
  ]) {
    const badge = byDirection(direction);
    const emoji = badge.locator('i');
    assert.equal(await emoji.textContent(), '🚆');
    assert.equal(await emoji.evaluate(el => getComputedStyle(el).transform), 'none');
    assert.equal(await arrowhead(badge).textContent(), glyph);
    const icon = await emoji.boundingBox();
    const tip = await arrowhead(badge).boundingBox();
    const pin = await badge.boundingBox();
    assert.ok(tip.y >= icon.y + icon.height && tip.y + tip.height <= pin.y + pin.height);
    assert.ok(tip.height < icon.height);
  }
  const unknown = page.locator('.link-train.line-1:not([aria-label*="bound"])');
  assert.equal(await unknown.textContent(), '🚆');
  assert.equal(await arrowhead(unknown).isVisible(), false);
  assert.match(await train.getAttribute('aria-label'), /1 Line train/);
  await page.locator('#train-1-color').evaluate(el => { el.value = '#bb2211'; el.dispatchEvent(new Event('input')); });
  assert.equal(await train.evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(187, 34, 17)');
  assert.equal(await page.locator('#train-2-color').inputValue(), '#1751aa');
  const before = await train.boundingBox();
  await page.locator('#marker-size').evaluate(el => { el.value = 150; el.dispatchEvent(new Event('input')); });
  const after = await train.boundingBox();
  assert.ok(after.width > before.width && after.height > before.height);
  assert.equal(await arrowhead(train).textContent(), '▾');
  assert.ok(await arrowhead(train).isVisible());
  assert.equal(await arrowheadSize(train), '18px');
  await idle();
  await page.click('[data-layer="rail"]');
  await page.click('[data-layer="pseOutages"]');
  await idle();
  assert.ok(urls.some(url => url.includes('pse-outages')));
  assert.ok(!urls.some(url => url.includes('outagemap-data')));
  await page.click('[data-layer="pseOutages"]');
  urls.length = 0;
  await page.click('#refresh');
  await idle();
  assert.deepEqual(urls.filter(url => hidden.test(url)), []);
  await tool(page,'reports');
  await page.click('#low-data-toggle');
  await idle();
  assert.ok(urls.some(url => url.includes('outagemap-data')));
  await page.reload();
  assert.equal(await page.locator('#train-1-color').inputValue(), '#bb2211');
  await page.locator('#reset-train-colors').evaluate(el => el.click());
  assert.equal(await page.locator('#train-1-color').inputValue(), '#007655');
});
