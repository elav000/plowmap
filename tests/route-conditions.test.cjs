const test = require('node:test');
const assert = require('node:assert/strict');
const degree = Math.PI * 6371000 / 180;
const xy = (x,y=0) => [-122 + x/(degree*Math.cos(47.5*Math.PI/180)),47.5+y/degree];
const line = (...coordinates) => ({type:'LineString',coordinates});
const route = {geometry:line(xy(0),xy(1000))};
const track = (a,b,y=0) => line(xy(a,y),xy(b,y));
const now = Date.UTC(2027,0,1,12);
const hour = 3600000;
const record = (geometry,properties={Label:'Plowing',EndTime:now-hour}) => ({geometry,properties});
function snapshot(data={tracks:[]}) {
  const active = Object.keys(data);
  return { data, active, fetched:new Map(active.map(id=>[id,now])), failures:new Map(), paused:()=>false,
    sources:active.map(id=>({id,name:id})), alerts:[], cameras:[], stations:[] };
}

test('matching uses sustained alignment and a union of route intervals',async()=>{
  const {indexRoute,unionMeters}=await import('../src/routing/geometry.js');
  const path=indexRoute(route.geometry.coordinates);
  const overlap=[track(0,400),track(200,600),track(0,400)];
  assert.ok(Math.abs(unionMeters(overlap.flatMap(path.match))-600)<2);
  assert.ok(Math.abs(unionMeters(path.match(track(600,200,2)))-400)<2);
  for(const geometry of [track(0,500,6),track(100,125),line(xy(500,-100),xy(500,100)),line(xy(0),xy(200,35))]) {
    assert.deepEqual(path.match(geometry),[]);
  }
  const elevated=indexRoute(route.geometry.coordinates.map(p=>[...p,10]));
  assert.deepEqual(elevated.match(line([...xy(0),0],[...xy(700),0])),[]);
  const divided=indexRoute([xy(0),xy(900),xy(900,5),xy(0,5)]);
  assert.deepEqual(divided.match(track(0,800,2.5)),[]);
});

test('shallow crossings are not treatment, including a vertex on the crossing',async()=>{
  const {indexRoute}=await import('../src/routing/geometry.js');
  const path=indexRoute(route.geometry.coordinates);
  assert.deepEqual(path.match(line(xy(0,-2),xy(100,2))),[]);
  assert.deepEqual(path.match(line(xy(0,-2),xy(100),xy(200,2))),[]);
});

test('sub-meter vertices do not turn ambiguous observations into two matches',async()=>{
  const {indexRoute}=await import('../src/routing/geometry.js');
  const divided=indexRoute([xy(0),xy(900),xy(900,5),xy(0,5)]);
  const fine=y=>line(...Array.from({length:1001},(_,i)=>xy(i*0.8,y)));
  assert.deepEqual(divided.match(fine(2.5)),[]);
  assert.equal(divided.match(fine(0)).length,1);
});

test('separate short runs cannot manufacture a continuous observation',async()=>{
  const {indexRoute}=await import('../src/routing/geometry.js');
  const path=indexRoute(route.geometry.coordinates);
  const parts=[track(0,40,-2).coordinates,track(40,80,2).coordinates];
  assert.deepEqual(path.match({type:'MultiLineString',coordinates:parts}),[]);
  assert.deepEqual(path.match(line(...parts[0],xy(40,50),...parts[1])),[]);
});

test('distance checks full lines, areas and holes rather than vertices or boxes',async()=>{
  const {indexRoute}=await import('../src/routing/geometry.js');
  const path=indexRoute(route.geometry.coordinates);
  assert.equal(path.distance(line(xy(500,-200),xy(500,200)),10),0);
  assert.equal(path.distance({type:'Point',coordinates:xy(500,120)},100),Infinity);
  const ring=(a,b,d)=>[xy(a,-d),xy(b,-d),xy(b,d),xy(a,d),xy(a,-d)];
  const polygon={type:'Polygon',coordinates:[ring(-300,1300,300),ring(-100,1100,100)]};
  assert.equal(path.distance(polygon,0),Infinity);
  assert.equal(path.distance({...polygon,coordinates:[ring(200,300,30)]},0),0);
  assert.equal(path.distance({type:'MultiPolygon',coordinates:[[ring(-300,1300,300)]]},0),0);
});

test('reported overlap excludes invalid, expired, unknown and GPS-only observations',async()=>{
  const {summarizeRoute}=await import('../src/routing/conditions.js');
  const reports=snapshot({tracks:[record(track(0,400)),record(track(0,400)),
    ...[null,now+1,now-13*hour].map(EndTime=>record(track(600,900),{EndTime,Label:'sand'})),
    record(track(600,900),{EndTime:now,Label:'transit'})],
    redmondRoutes:[record(track(200,600),{HoursSincePlowed:1}),record(track(600,900),{HoursSincePlowed:11.95}),
      record(track(600,900),{HoursSincePlowed:-1})],redmondPositions:[record(track(600,900))]});
  reports.fetched.set('redmondRoutes',now-hour/10);
  const result=summarizeRoute(route,reports,now);
  assert.ok(Math.abs(result.matchedMeters-600)<2);
  assert.equal(result.maintenance.length,2);
  assert.equal(result.sources.some(s=>s.id==='redmondPositions'),false);
});

test('winter evidence filters age before union and never promotes nearby or stale reports',async()=>{
  const {winterEvidence}=await import('../src/routing/conditions.js');
  const fresh=record(track(0,300));
  const s=snapshot({tracks:[fresh,fresh,record(track(300,600),{Label:'Sand',EndTime:now-4*hour}),record(track(600,900,8))],redmondRoutes:[]});
  const result=winterEvidence(route,s,now,3);
  assert.ok(Math.abs(result.fraction-.3)<.001);
  assert.equal(result.oldestMatchAgeMs,hour);
  assert.ok(Math.abs(winterEvidence(route,s,now,6).fraction-.6)<.001);
  s.fetched.set('redmondRoutes',now-hour);
  assert.ok(winterEvidence(route,s,now,6).reason);
  s.fetched.set('redmondRoutes',now);
  s.data.tracks=[record(track(600,900,8))];
  assert.equal(winterEvidence(route,s,now,6).fraction,null);
});

test('empty is distinct from paused, stale, disabled, failed and missing',async()=>{
  const {summarizeRoute}=await import('../src/routing/conditions.js');
  assert.equal(summarizeRoute(route,snapshot(),now).matchedMeters,0);
  for(const state of ['paused','stale','off','failed','missing']) {
    const s=snapshot({tracks:[record(track(0,500))]});
    if(state==='paused') s.paused=()=>true;
    if(state==='stale') s.fetched.set('tracks',now-hour);
    if(state==='off') s.active=[];
    if(state==='failed') s.failures.set('tracks',true);
    if(state==='missing') s.fetched.clear();
    const result=summarizeRoute(route,s,now);
    assert.equal(result.matchedMeters,null);
    assert.equal(result.sources[0].state,state);
  }
});

test('keeps closure context and expiration; nearby points do not imply a closure on the route',async()=>{
  const {summarizeRoute}=await import('../src/routing/conditions.js');
  const s=snapshot({countyAlerts:[],stateAlerts:[],nwsAlerts:[],redmondAlerts:[],weather:[],countyCameras:[]});
  const features=[record({type:'Point',coordinates:xy(700,40)})];
  s.alerts=[{providerId:'countyAlerts',features,reopened:true},{providerId:'countyAlerts',features,status:'Reported restriction'},
    {providerId:'stateAlerts',features,name:'I-90 eastbound',closed:true},{providerId:'nwsAlerts',validUntil:now-1,features},
    {providerId:'redmondAlerts',validUntil:now,features}];
  s.cameras=[{providerId:'countyCameras',feature:features[0]}];
  s.stations=[{providerId:'weather',feature:record({type:'Point',coordinates:xy(500,900)},{WeatherReportDateTime:now-hour})}];
  const result=summarizeRoute(route,s,now);
  assert.deepEqual(result.alerts.map(a=>a.item),s.alerts.slice(0,3));
  assert.ok(result.alerts.every(a=>a.distance>30));
  assert.equal(result.stations.length,1);
  assert.equal(result.cameras.length,1);
});
