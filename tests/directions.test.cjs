const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { chromium } = require('playwright-core');

async function open(t, router, setup, expectTool=true) {
  const {createServer} = await import('../src/server.js');
  const server=createServer({router}).listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>{server.close(); server.closeAllConnections();});
  const origin='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({executablePath:process.env.PLOWMAP_BROWSER || undefined});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
  page.setDefaultTimeout(4000);
  await page.route('**/*', r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
  await page.addInitScript(()=>{navigator.geolocation.getCurrentPosition=cb=>{window.locationCallback=cb;};});
  await setup?.(page);
  await page.goto(origin);
  await page.waitForSelector('.leaflet-control-zoom');
  if(router && expectTool) await page.click('[data-tool=directions]');
  return page;
}
const result = {routes:['Head east','Turn left'].map((instruction,id)=>({id,profile:id?'shortest':'fastest',distanceMeters:id?11000:12500,durationSeconds:id?960:900,
  geometry:{type:'LineString',coordinates:[[-122.33,47.606],[-122.26,47.6+id/100],[-122.2,47.61]]}, steps:[{instruction,begin:0,end:2}]}))};

if (process.env.PLOWMAP_TEST_ROUTING_URL) test('Seattle to Bellevue through real Valhalla',async t=>{
  const {createRouter}=await import('../src/routing/server.js');
  const page=await open(t,createRouter(process.env.PLOWMAP_TEST_ROUTING_URL));
  for(const [id,lat,lng] of [['from',47.6062,-122.3321],['to',47.6101,-122.2015]]) {
    await page.click('#pick-'+id);
    await page.evaluate(async ({lat,lng})=>{
      const {map}=await import('/src/app.js');
      map.fire('click',{latlng:L.latLng(lat,lng)});
    },{lat,lng});
  }
  await page.click('#route-go');
  await page.waitForSelector('#route-steps li');
  assert.ok(await page.locator('#route-steps li').count()>1);
  assert.ok(await page.locator('.leaflet-directions-pane path').count()>0);
  await page.waitForSelector('#route-conditions summary');
  await page.waitForFunction(()=>!document.querySelector('#route-go').disabled);
  console.log(await page.innerText('#route-options'));
});

if (process.env.PLOWMAP_TEST_LOCATOR && process.env.PLOWMAP_TEST_ROUTING_URL) test('live county suggestions to all local engine profiles by touch',async t=>{
  const {createRouter}=await import('../src/routing/server.js');
  const calls=[];
  const router=createRouter(process.env.PLOWMAP_TEST_ROUTING_URL, (url,opts)=>{
    calls.push(JSON.parse(opts.body).costing_options.auto); return fetch(url,opts);
  });
  const page=await open(t,router,page=>page.route('https://gismaps.kingcounty.gov/**/Address_Points_locator/**',r=>r.continue()));
  page.setDefaultTimeout(15000);
  for(const [key,query] of [['from','400 Broa'],['to','600 4th Ave']]) {
    await page.fill('#route-'+key,query);
    await page.locator(`#route-${key}-suggestions [role=option]`).filter({hasText:/Seattle/i}).first().tap();
    await page.waitForFunction(key=>document.querySelector('#route-'+key).value.includes('Seattle'),key);
  }
  await page.click('#routing-trip summary');
  for(const id of ['highways','tolls','ferries']) await page.check(`#routing-trip [name=${id}]`);
  await page.click('#route-go');
  await page.waitForSelector('#route-steps li');
  await page.waitForFunction(()=>!document.querySelector('#route-go').disabled);
  assert.equal(calls.length,5);
  const options=await page.innerText('#route-options');
  for(const label of ['Fastest','Shortest','Avoid freeways','Avoid tolls','Avoid ferries']) assert.ok(options.includes(label));
  console.log(options);
});

test('missing routing entry cannot break reports or local search',async t=>{
  const blocked=Promise.withResolvers();
  const page=await open(t,async()=>result, page=>page.route('**/src/routing/index.js',r=>{blocked.resolve();return r.abort();}),false);
  assert.equal(await page.locator('[data-tool=directions]').count(),0);
  await blocked.promise;
  await page.click('[data-tool=reports]');
  assert.ok(await page.isVisible('#sidebar'));
  await page.evaluate(()=>{
    document.querySelector('#city-input').value='Bellevue';
    document.querySelector('#city-form').requestSubmit();
  });
  assert.match(await page.textContent('#location-status'),/Bellevue/);
});

test('no Directions tool without routing',async t=>{
  const page=await open(t);
  assert.equal(await page.locator('[data-tool=directions]').isVisible(),false);
});

test('saved routing defaults survive reload, trip overrides do not',async t=>{
  const page=await open(t,async()=>result);
  await page.click('[data-tool=settings]');
  await page.click('#routing-settings summary');
  await page.selectOption('#routing-settings [name=primary]','tolls');
  await page.selectOption('#routing-settings [name=detour]','30');
  await page.reload();
  await page.click('[data-tool=directions]');
  await page.click('#routing-trip summary');
  const primary=page.locator('#routing-trip [name=primary]');
  assert.equal(await primary.inputValue(),'tolls');
  assert.equal(await page.inputValue('#routing-trip [name=detour]'),'30');
  await primary.selectOption('shortest');
  await page.click('[data-tool=settings]');
  assert.equal(await page.inputValue('#routing-settings [name=primary]'),'tolls');
  await page.click('[data-tool=directions]');
  assert.equal(await primary.inputValue(),'shortest');
  await page.click('#route-clear');
  assert.equal(await primary.inputValue(),'tolls');
  await page.click('[data-tool=settings]');
  await page.click('#routing-settings summary');
  await page.click('#routing-settings button');
  assert.equal(await primary.inputValue(),'fastest');
});

test('unavailable storage still permits preferences for the session',async t=>{
  const page=await open(t,async()=>result,page=>page.addInitScript(()=>{
    const original=Storage.prototype.setItem;
    Storage.prototype.setItem=function(key,value){if(key==='plowmap-routing-v1') throw Error('blocked'); original.call(this,key,value);};
  }));
  await page.click('[data-tool=settings]'); await page.click('#routing-settings summary');
  await page.selectOption('#routing-settings [name=primary]','winter');
  assert.match(await page.innerText('#routing-settings'),/session only/i);
  assert.equal(await page.inputValue('#routing-trip [name=primary]'),'winter');
});

async function drive(page) {
  for(const [key,x] of [['from',110],['to',200]]) {
    await page.click('#pick-'+key);
    await page.locator('#map').click({position:{x,y:130}});
  }
  await page.click('#route-go');
  await page.waitForSelector('#route-steps li');
}

test('identical drives combine labels and primary-only mode limits engine work',async t=>{
  const calls=[];
  const page=await open(t,async input=>{
    calls.push(input.profiles);
    return {routes:input.profiles.map(profile=>({...result.routes[0],profile}))};
  });
  await drive(page);
  assert.equal(await page.locator('#route-options button').count(),1);
  assert.match(await page.innerText('#route-options'),/Fastest.*Shortest/);
  await page.click('#routing-trip summary');
  await page.selectOption('#routing-trip [name=primary]','highways');
  await page.uncheck('#routing-trip [name=alternatives]');
  await page.uncheck('#routing-trip [name=conditions]');
  await page.click('#route-go'); await page.waitForSelector('#route-steps li');
  assert.deepEqual(calls,[['fastest'],['shortest'],['highways']]);
  assert.match(await page.innerText('#route-options'),/Avoid freeways/);
  assert.equal(await page.isVisible('#route-conditions'),false);
});

test('conditions follow selected alternative, refresh and inspect without rerouting',async t=>{
  let requests=0, road='First Street', images=0;
  const page=await open(t,async()=>{requests++;return result;},async page=>{
    const json=(r,features)=>r.fulfill({json:{type:'FeatureCollection',features}});
    await page.route('**/SnowRoutes/MapServer/1/query?*',r=>json(r,[{
      type:'Feature',geometry:{type:'LineString',coordinates:[[-122.26,47.61],[-122.24,47.61]]},properties:{StreetName:road,HoursSincePlowed:1}
    }]));
    await page.route('**/KingCo_Road_Alerts/MapServer/3/query?*',r=>json(r,[{
      type:'Feature',geometry:{type:'Point',coordinates:[-122.26,47.61]},properties:{Location:'Lake cam',ImageURL:'https://example.com/lake.jpg'}
    }]));
    await page.route('https://example.com/lake.jpg',r=>{images++;return r.abort();});
  });
  await page.waitForFunction(()=>!document.querySelector('#refresh').disabled);
  await drive(page);
  const panel=page.locator('#route-conditions');
  await panel.locator('summary').first().waitFor();
  assert.doesNotMatch(await panel.textContent(),/Lake cam|First Street/);
  await page.locator('#route-options button').last().click();
  await panel.getByText(/Winter maintenance/).click();
  await panel.getByText(/First Street/).waitFor();
  assert.match(await panel.innerText(),/mi of estimated track overlap/);
  assert.match(await panel.innerText(),/incomplete/i);
  await panel.getByText(/Weather and cameras/).click();
  const camera=panel.getByRole('button',{name:/Lake cam/});
  await camera.focus();
  road='Second Street';
  await page.evaluate(()=>document.querySelector('#refresh').click());
  await panel.getByText(/Second Street/).waitFor();
  assert.equal(requests,2);
  assert.equal(await page.innerText('#route-steps li'),'Turn left');
  assert.ok(await camera.evaluate(el=>el===document.activeElement));
  assert.equal(images,0);
  await panel.getByRole('button',{name:/Lake cam/}).click();
  await page.waitForSelector('.leaflet-popup');
  assert.match(await page.innerText('.leaflet-popup'),/Lake cam/);
  await page.click('[data-tool=directions]');
  await page.click('#route-clear');
  assert.equal(await panel.isVisible(),false);
  await drive(page);
  await page.evaluate(()=>document.querySelector('#low-data-toggle').click());
  await page.waitForTimeout(200);
  assert.equal(await panel.textContent(),'');
});

test('winter preference refresh moves the badge but not selection, order or turns',async t=>{
  let winner=1,calls=0;
  const page=await open(t,async()=>{calls++;return result;},async page=>{
    await page.route('**/AVL_LiGOplowdata/MapServer/*/query?*',r=>r.fulfill({json:{type:'FeatureCollection',features:[]}}));
    await page.route('**/SnowRoutes/MapServer/1/query?*',r=>r.fulfill({json:{type:'FeatureCollection',features:result.routes.map((route,i)=>{
      const [a,b]=route.geometry.coordinates;
      const end=a.map((n,j)=>n+(b[j]-n)*(i===winner ? 1 : .3));
      return {type:'Feature',geometry:{type:'LineString',coordinates:[a,end]},properties:{StreetName:'Lane '+i,HoursSincePlowed:1}};
    })}}));
  });
  await page.waitForFunction(()=>!document.querySelector('#refresh').disabled);
  await page.click('#routing-trip summary');
  await page.selectOption('#routing-trip [name=primary]','winter');
  await page.uncheck('#routing-trip [name=conditions]');
  await drive(page);
  const options=page.locator('#route-options button');
  assert.match(await options.first().innerText(),/Winter preferred/);
  assert.equal(await page.innerText('#route-steps li'),'Turn left');
  winner=0;
  await page.click('#refresh');
  await page.waitForFunction(()=>document.querySelector('#route-options button:last-child').textContent.includes('Winter preferred'));
  assert.equal(await options.first().getAttribute('aria-pressed'),'true');
  assert.equal(await page.innerText('#route-steps li'),'Turn left');
  assert.equal(calls,2);
});

test('primary appears before a slow comparison and a late winter winner respects manual choice',async t=>{
  let release;
  const page=await open(t,async ({profiles})=>{
    if (profiles.includes('shortest')) await new Promise(resolve=>{release=resolve;});
    return {routes:result.routes.filter(r=>profiles.includes(r.profile))};
  },page=>page.route('**/routing/conditions.js',r=>r.fulfill({contentType:'text/javascript',body:`
    export function winterEvidence(route){return {fraction:route.id===1 ? .7 : .2,oldestMatchAgeMs:1000}}`})));
  await page.click('#routing-trip summary');
  await page.selectOption('#routing-trip [name=primary]','winter');
  await page.uncheck('#routing-trip [name=conditions]');
  for(const manual of [false,true]) {
    release=null;
    if(!manual) await drive(page);
    else { await page.click('#route-go'); await page.waitForSelector('#route-steps li'); }
    assert.equal(await page.innerText('#route-steps li'),'Head east');
    if(manual) await page.locator('#route-options button').first().click();
    await page.waitForFunction(()=>document.querySelector('#route-status').textContent.includes('Comparing'));
    assert.ok(release); release();
    await page.waitForSelector('#route-options button:text("Winter preferred")');
    assert.equal(await page.innerText('#route-steps li'),manual?'Head east':'Turn left');
  }
});

test('closing during comparison keeps displayed winter evidence expiring',async t=>{
  const page=await open(t,async ({profiles},signal)=>{
    if(profiles.includes('tolls')) await new Promise(resolve=>signal.addEventListener('abort',resolve));
    return result;
  },page=>page.route('**/routing/conditions.js',r=>r.fulfill({contentType:'text/javascript',body:`
    export function winterEvidence(route){return window.expired ? {reason:'stale'} : {fraction:route.id===1 ? .7 : .2,oldestMatchAgeMs:1000}}`})));
  await page.click('#routing-trip summary'); await page.check('#routing-trip [name=tolls]');
  await page.uncheck('#routing-trip [name=conditions]'); await drive(page);
  await page.waitForSelector('#route-options button:text("Winter preferred")');
  await page.click('#dock-close');
  await page.evaluate(()=>{window.expired=true; document.querySelector('#refresh').click();});
  await page.click('#directions-tool');
  await page.waitForSelector('#route-winter:text("stale")');
  assert.doesNotMatch(await page.innerText('#route-options'),/Winter preferred/);
});

test('analysis failure leaves turns and selection usable',async t=>{
  const page=await open(t,async()=>result, page=>page.route('**/routing/conditions.js',r=>r.fulfill({
    contentType:'text/javascript',body:'export function summarizeRoute(){throw Error("analysis failed");}'
  })));
  await drive(page);
  await page.waitForSelector('#route-conditions:text("unavailable")');
  await page.locator('#route-options button').last().click();
  assert.equal(await page.innerText('#route-steps li'),'Turn left');
});

test('mobile map picks, alternatives, swap, clear, close and Low data',async t=>{
  const requests=[];
  const page=await open(t,async points=>{requests.push(points);return result;});
  for(const [id,x] of [['from',110],['to',200]]) {
    await page.click('#pick-'+id);
    await page.locator('#map').click({position:{x,y:130}});
  }
  await page.click('#route-go');
  await page.waitForSelector('#route-steps li');
  assert.match(await page.innerText('#route-options'),/7.8 mi.*15 min/);
  assert.equal(await page.locator('.leaflet-directions-pane path').count(),2);
  await page.locator('#route-options button').last().click();
  assert.equal(await page.innerText('#route-steps li'),'Turn left');
  await page.click('#route-swap'); await page.click('#route-go');
  await page.waitForSelector('#route-steps li');
  assert.deepEqual(requests.at(-1).from,requests[0].to);
  await page.click('#route-clear');
  assert.equal(await page.locator('.leaflet-directions-pane path').count(),0);
  await page.click('#pick-from'); await page.click('#dock-close');
  await page.evaluate(async()=>{const {map}=await import('/src/app.js'); L.marker(map.getCenter()).addTo(map).bindPopup('Report');});
  await page.click('.leaflet-marker-icon'); await page.waitForSelector('.leaflet-popup');
  assert.equal(await page.inputValue('#route-from'),'');
  await page.evaluate(()=>document.querySelector('#low-data-toggle').click());
  assert.equal(await page.locator('[data-tool=directions]').isVisible(),false);
});

test('map pick suppresses advisory popup only while picking',async t=>{
  const page=await open(t,async()=>result,async page=>{
    await page.route('**/alerts/active?*',route=>route.fulfill({json:{features:[{
      id:'https://api.weather.gov/alerts/urn:oid:1', properties:{event:'Wind Advisory',status:'Actual',areaDesc:'Eastside',expires:new Date(Date.now()+600000).toISOString()},
      geometry:{type:'Polygon',coordinates:[[[-122.2,47.5],[-122,47.5],[-122,47.7],[-122.2,47.7],[-122.2,47.5]]]}
    }]}}));
  });
  const tap=()=>page.evaluate(async()=>{
    const {map}=await import('/src/app.js');
    map.fire('click',{latlng:L.latLng(47.6,-122.1)});
  });
  await page.waitForFunction(()=>document.querySelector('#alert-count').textContent.includes('1 weather'));
  await page.click('#pick-from'); await tap();
  assert.equal(await page.locator('.leaflet-popup').count(),0);
  await tap(); await page.waitForSelector('.leaflet-popup');
});

test('autocomplete supports keyboard, Escape, selection, disabled mode and manual fallback',async t=>{
  let calls=0, fail=false;
  const keys=[];
  const page=await open(t,async()=>result,async page=>{
    await page.route('**/suggest?*',r=>{
      calls++;
      return fail ? r.abort() : r.fulfill({json:{suggestions:[{text:'400 Broad St',magicKey:'a'},{text:'400 Broadway',magicKey:'b'}]}});
    });
    await page.route('**/findAddressCandidates?*',r=>{
      const key=new URL(r.request().url()).searchParams.get('magicKey'); keys.push(key);
      return r.fulfill({json:{candidates:[{address:key==='a'?'400 Broad St':'400 Broadway',score:100,location:{x:-122.3,y:47.62}}]}});
    });
  });
  const from=page.locator('#route-from'),to=page.locator('#route-to');
  await from.fill('400'); await from.fill('400 Br');
  await page.waitForSelector('[role=option]');
  assert.equal(calls,1);
  await from.press('Escape');
  assert.ok(await from.isVisible());
  assert.equal(await from.getAttribute('aria-expanded'),'false');
  await from.fill('400 Bro'); await page.waitForSelector('[role=option]');
  await from.press('ArrowDown'); await from.press('ArrowDown'); await from.press('Enter');
  await page.waitForFunction(()=>document.querySelector('#route-from').value==='400 Broadway');
  await to.fill('400 Br'); await page.getByRole('option',{name:'400 Broad St'}).click();
  await page.waitForFunction(()=>!document.querySelector('#route-go').disabled);
  assert.deepEqual(keys,['b','a']);
  fail=true;
  await to.fill('400 B'); await page.waitForSelector('#route-status:text("Suggestions unavailable")');
  await page.click('#search-to'); await page.waitForFunction(()=>!document.querySelector('#route-go').disabled);
  assert.equal(keys.at(-1),null);
  await page.click('#routing-trip summary'); await page.uncheck('#routing-trip [name=autocomplete]');
  const before=calls;
  await to.fill('123 Main'); await page.waitForTimeout(400);
  assert.equal(calls,before);
});

test('typing a destination preserves an origin suggestion still resolving',async t=>{
  const page=await open(t,async()=>result);
  await page.evaluate(()=>{
    const real=window.fetch;
    window.fetch=(url,opts)=>String(url).includes('/suggest?') ? Promise.resolve(Response.json({suggestions:[{text:'Selected',magicKey:'a'}]})) :
      String(url).includes('/findAddressCandidates?') ? new Promise(resolve=>{window.resolveFrom=()=>resolve(Response.json({candidates:[{address:'Resolved origin',score:100,location:{x:-122.3,y:47.6}}]}));}) : real(url,opts);
  });
  await page.fill('#route-from','123'); await page.getByRole('option',{name:'Selected'}).click();
  await page.fill('#route-to','456');
  await page.evaluate(()=>window.resolveFrom());
  await page.waitForFunction(()=>document.querySelector('#route-from').value==='Resolved origin');
  await page.locator('#route-to-suggestions [role=option]').waitFor();
});

test('late suggestions and address resolutions cannot undo edit, swap, clear or Low data',async t=>{
  const page=await open(t,async()=>result);
  await page.evaluate(()=>{
    const real=window.fetch;
    window.deferred=[];
    window.fetch=(url,opts)=>/\/(suggest|findAddressCandidates)\?/.test(url) ? new Promise(resolve=>{
      window.deferred.push(()=>resolve(Response.json({suggestions:[{text:'Late address',magicKey:'late'}],candidates:[{address:'Late address',score:100,location:{x:-122.3,y:47.6}}]})));
    }):real(url,opts);
  });
  for(const [i,action] of ['edit','swap','clear','low'].entries()) {
    const count=await page.evaluate(()=>window.deferred.length);
    await page.fill('#route-from','123 Main '+i);
    await page.waitForFunction(n=>window.deferred.length>n,count);
    if(i) {
      await page.evaluate(()=>window.deferred.at(-1)());
      await page.getByRole('option',{name:'Late address'}).click();
      await page.waitForFunction(n=>window.deferred.length>n+1,count);
    }
    if(action==='edit') await page.fill('#route-from','x');
    else if(action==='low') await page.evaluate(()=>document.querySelector('#low-data-toggle').click());
    else await page.click('#route-'+action);
    await page.evaluate(()=>window.deferred.at(-1)());
    assert.notEqual(await page.inputValue('#route-from'),'Late address');
    assert.equal(await page.locator('#directions [role=option]').count(),0);
  }
});

test('search and location respect edits; stale routes, failure and retry',async t=>{
  let count=0;
  const page=await open(t,async()=>{if(++count<=2)throw Error('offline'); return result;});
  assert.equal(await page.evaluate(()=>!!window.locationCallback),false);
  await page.click('#route-locate');
  await page.fill('#route-from','123');
  await page.evaluate(()=>window.locationCallback({coords:{latitude:47.5,longitude:-122.3}}));
  assert.equal(await page.inputValue('#route-from'),'123');
  const candidates=['123 A','123 B'].map((address,i)=>({address,score:99,location:{x:-122.33+i/10,y:47.606}}));
  await page.route('**/findAddressCandidates*',r=>r.fulfill({json:{candidates}}));
  await page.click('#search-from'); await page.getByText('123 A',{exact:true}).click();
  await page.fill('#route-to','123'); await page.click('#search-to'); await page.getByText('123 B',{exact:true}).click();
  await page.route('**/findAddressCandidates*',r=>r.fulfill({json:{candidates:[]}}));
  await page.click('#search-from'); await page.waitForSelector('#route-status:text("No matching")');
  assert.ok(await page.isEnabled('#route-go'));
  await page.click('#route-go'); await page.waitForSelector('#route-status:text("unavailable")');
  await page.waitForFunction(()=>!document.querySelector('#route-go').disabled);
  await page.click('#route-go'); await page.waitForSelector('#route-steps li');
  await page.evaluate(()=>{
    const real=window.fetch;
    window.fetch=(url,opts)=>new Promise(resolve=>{window.finish=()=>resolve(Response.json(url==='/api/route'?{routes:[]}:{candidates:[{address:'Late',score:99,location:{x:-122.3,y:47.6}}]}));});
    window.restore=()=>{window.fetch=real;};
  });
  await page.click('#route-go');
  await page.waitForFunction(()=>typeof window.finish==='function');
  await page.fill('#route-to','456');
  await page.evaluate(()=>window.finish());
  assert.equal(await page.innerText('#route-status'),'');
  await page.click('#search-to'); await page.fill('#route-to','789'); await page.evaluate(()=>{window.finish();window.restore();});
  assert.equal(await page.inputValue('#route-to'),'789');
  assert.equal(await page.locator('#route-steps li').count(),0);
});
